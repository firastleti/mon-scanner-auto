'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import { processUploadedFile, ProcessedUpload } from '@/lib/fileProcessor';
import type { VehicleExtraction } from '@/lib/geminiExtractor';
import type { EngineEvaluationResult, HingeStatus } from '@/lib/engineRules';
import {
  buildFullReport,
  extractPriceFromText,
  FullVehicleReport,
  SellerMessageTone,
} from '@/lib/reportGenerator';

type ReportTab = 'diagnostic' | 'budget' | 'inspection' | 'achat';
type CheckStatus = 'pending' | 'ok' | 'defect' | 'verify';
type SellerProfile = 'particulier' | 'pro';

const PENDING_STRIPE_STATE_KEY = 'scanner_auto_pending_stripe_state';
const IS_DEV = process.env.NODE_ENV === 'development';

const DEMO_SCENARIO: {
  label: string;
  notes: string;
  priceEur: string;
  mockExtraction: VehicleExtraction;
} = {
  label: 'Exemple : Peugeot 208 1.2 PureTech (06/2019 — 88 000 km — 8 900 €)',
  notes: 'Peugeot 208 1.2 PureTech 06/2019, 88 000 km, 8 900 €, courroie à prévoir.',
  priceEur: '8900',
  mockExtraction: {
    marque: 'Peugeot',
    modele: '208',
    motorisation_texte: '1.2 PureTech 110',
    cnit: null,
    vin: null,
    mois_mec: 6,
    annee_mec: 2019,
    kilometrage_km: 88000,
    norme_euro: 'EURO6',
    releves_kilometrage: [
      { source: 'ct', date: '2023-06-12', km: 62400 },
      { source: 'ct', date: '2025-06-10', km: 84100 },
    ],
    entretien_mentions: [
      {
        element: 'courroie',
        statut: 'a_prevoir',
        detail: 'Mentionné dans l’annonce',
      },
    ],
    defauts_utac: [],
    points_vigilance_modele: [
      {
        titre: 'Courroie de distribution humide (EB2)',
        detail: 'Vérifier l’aspect de la courroie via le bouchon d’huile et les factures d’entretien rapproché.',
      },
      {
        titre: 'Pression d’huile & crépine',
        detail: 'Contrôler qu’aucun voyant ou message de pression d’huile n’est apparu lors de l’essai.',
      },
      {
        titre: 'Suivi CT & kilométrage',
        detail: 'Croiser les relevés kilométriques avec le rapport Histovec officiel.',
      },
    ],
    confidence: {
      motorisation: 'high',
      cnit: 'high',
      vin: 'high',
      date_mec: 'high',
      kilometrage: 'high',
    },
  },
};

function detectProSellerFromText(rawText?: string): boolean {
  if (!rawText) return false;
  return /\b(garage|concessionnaire|n[eé]gociant\s*auto|sarl\b|sas\b|eurl\b|siret|agr[eé][eé]s?\s*service\s*carte\s*grise|vendeur\s*professionnel|garantie\s*(3|6|12|24)\s*mois|frais\s*de\s*mise\s*à\s*la\s*route)\b/i.test(
    rawText
  );
}

function getHingeBadge(status: HingeStatus): { label: string; className: string } | null {
  if (status === 'critical_before_fix') {
    return {
      label: 'Alerte millésime à risque',
      className: 'bg-red-950 text-red-300 border-red-700',
    };
  }
  if (status === 'hinge_to_verify') {
    return {
      label: 'Millésime charnière — vérifier référence pièce',
      className: 'bg-amber-950 text-amber-300 border-amber-700',
    };
  }
  if (status === 'fixed_after_fix') {
    return {
      label: 'Version corrigée en usine',
      className: 'bg-emerald-950 text-emerald-300 border-emerald-700',
    };
  }
  return null;
}

function formatCritAirSource(rawSource: string): string {
  if (rawSource === 'norme_euro_v9') {
    return 'Selon la norme Euro inscrite sur le document';
  }
  if (rawSource === 'estimation_annee') {
    return 'Estimation selon l’année de mise en circulation';
  }
  return 'Estimation indicative';
}

function formatVerdictLabel(verdict: EngineEvaluationResult['verdict']): string {
  if (verdict === 'DONNEES_INCOMPLETES') return 'Données incomplètes';
  if (verdict === 'RISQUE_ELEVE') return 'Risque élevé';
  if (verdict === 'VIGILANCE') return 'Vigilance';
  return 'Favorable';
}

function formatFieldLabel(field: string): string {
  if (field === 'motorisation') return 'motorisation';
  if (field === 'date_mec') return 'date de mise en circulation';
  if (field === 'kilometrage') return 'kilométrage';
  if (field === 'cnit') return 'code CNIT';
  return field;
}

function slugifyFileName(value: string): string {
  const clean = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return clean || 'vehicule';
}

function sanitizeForPdf(value: string): string {
  return value
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d|\u00ab|\u00bb/g, '"');
}

export default function HomePage() {
  const [loadingFile, setLoadingFile] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [loadingCheckout, setLoadingCheckout] = useState(false);
  const [verifyingCheckout, setVerifyingCheckout] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProcessedUpload | null>(null);
  const [extraNotes, setExtraNotes] = useState('');
  const [listedPriceInput, setListedPriceInput] = useState('');
  const [extraction, setExtraction] = useState<VehicleExtraction | null>(null);
  const [evaluation, setEvaluation] = useState<EngineEvaluationResult | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [isLocalHost, setIsLocalHost] = useState(false);
  const [showLbcGuide, setShowLbcGuide] = useState(false);

  const [manualMotor, setManualMotor] = useState('');
  const [manualYear, setManualYear] = useState('');
  const [manualMonth, setManualMonth] = useState('');
  const [manualKm, setManualKm] = useState('');

  const [waiverAccepted, setWaiverAccepted] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [restoredAccess, setRestoredAccess] = useState(false);
  const [activeTab, setActiveTab] = useState<ReportTab>('diagnostic');
  const [isPrinting, setIsPrinting] = useState(false);
  const [sellerProfile, setSellerProfile] = useState<SellerProfile>('particulier');
  const [simulatedDiscount, setSimulatedDiscount] = useState(0);
  const [expandLetter, setExpandLetter] = useState(false);
  const [messageTone, setMessageTone] = useState<SellerMessageTone>('courtois');
  const [checklistStates, setChecklistStates] = useState<Record<number, CheckStatus>>({});
  const [fieldNote, setFieldNote] = useState('');
  const [noteSaved, setNoteSaved] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'seller' | 'rar' | 'magic' | 'attestation' | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);

  const [hunterEmail, setHunterEmail] = useState('');
  const [hunterVehicle, setHunterVehicle] = useState('');
  const [loadingMagic, setLoadingMagic] = useState(false);
  const [magicUrl, setMagicUrl] = useState<string | null>(null);
  const [magicEmailSent, setMagicEmailSent] = useState(false);
  const [magicEmailError, setMagicEmailError] = useState<string | null>(null);
  const [restoredBanner, setRestoredBanner] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleAfterPrint = () => setIsPrinting(false);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => window.removeEventListener('afterprint', handleAfterPrint);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const local =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const params = new URLSearchParams(window.location.search);
    setIsLocalHost(local || params.get('test') === '1');

    const checkoutStatus = params.get('checkout');
    const sessionId = params.get('session_id');
    if (checkoutStatus === 'cancelled') {
      setError('Paiement annulé. Votre analyse reste prête ci-dessous si vous souhaitez réessayer.');
    } else if (checkoutStatus === 'success' && sessionId) {
      setVerifyingCheckout(true);
      fetch(`/api/checkout/verify?session_id=${encodeURIComponent(sessionId)}`)
        .then(async (res) => {
          const data = await res.json();
          if (!res.ok) {
            throw new Error(data.error || 'Impossible de vérifier le paiement Stripe.');
          }
          if (data.paid) {
            try {
              const savedRaw = window.sessionStorage.getItem(PENDING_STRIPE_STATE_KEY);
              if (savedRaw) {
                const saved = JSON.parse(savedRaw) as {
                  extraction?: VehicleExtraction;
                  evaluation?: EngineEvaluationResult;
                  extraNotes?: string;
                  listedPriceInput?: string;
                  isDemoMode?: boolean;
                };
                if (saved.extraction) {
                  setExtraction(saved.extraction);
                  syncManualInputs(saved.extraction);
                }
                if (saved.evaluation) {
                  setEvaluation(saved.evaluation);
                }
                if (typeof saved.extraNotes === 'string') {
                  setExtraNotes(saved.extraNotes);
                  setSellerProfile(detectProSellerFromText(saved.extraNotes) ? 'pro' : 'particulier');
                }
                if (typeof saved.listedPriceInput === 'string') {
                  setListedPriceInput(saved.listedPriceInput);
                }
                if (typeof saved.isDemoMode === 'boolean') {
                  setIsDemoMode(saved.isDemoMode);
                }
                window.sessionStorage.removeItem(PENDING_STRIPE_STATE_KEY);
              }
            } catch {
              // Ignore sessionStorage parse errors
            }

            setIsUnlocked(true);
            setRestoredAccess(true);
            setWaiverAccepted(true);
            setRestoredBanner('Paiement confirmé ! Votre Pass 30 jours et votre rapport complet sont débloqués.');
            window.history.replaceState({}, '', '/');
          } else {
            setError('Le paiement Stripe n’est pas encore marqué comme réglé.');
          }
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Erreur de vérification Stripe.');
        })
        .finally(() => {
          setVerifyingCheckout(false);
        });
    }

    const mlToken = params.get('ml');
    if (mlToken) {
      fetch(`/api/magic-link?token=${encodeURIComponent(mlToken)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.payload) {
            const rawRestoredNotes =
              typeof data.payload.notes === 'string' && data.payload.notes.trim()
                ? data.payload.notes.trim()
                : data.payload.vehicleHint || '';
            setExtraNotes(rawRestoredNotes);
            setSellerProfile(detectProSellerFromText(rawRestoredNotes) ? 'pro' : 'particulier');
            setHunterEmail(data.payload.email || '');
            setHunterVehicle(data.payload.vehicleHint || '');

            if (
              typeof data.payload.listedPrice === 'number' &&
              data.payload.listedPrice >= 50
            ) {
              setListedPriceInput(String(data.payload.listedPrice));
            } else {
              const extractedPrice = extractPriceFromText(rawRestoredNotes);
              if (extractedPrice !== null) {
                setListedPriceInput(String(extractedPrice));
              }
            }

            const hasPass = Boolean(data.payload.passUnlocked);
            if (hasPass) {
              setRestoredAccess(true);
              setIsUnlocked(true);
              setWaiverAccepted(true);
            }

            const vehicleLabelClean = String(data.payload.vehicleHint || '').replace(/\)+$/, ')');

            setRestoredBanner(
              hasPass
                ? `Dossier et accès rapport débloqué repris via Magic Link pour ${data.payload.email} (${vehicleLabelClean}). Ajoutez maintenant le PDF/photo du contrôle technique ou de l’Histovec.`
                : `Dossier repris via Magic Link pour ${data.payload.email} (${vehicleLabelClean}). Ajoutez maintenant le PDF/photo du contrôle technique ou de l’Histovec.`
            );
          }
        })
        .catch(() => {});
    }
  }, []);

  const parsedManualPrice = useMemo(() => {
    const cleaned = Number(listedPriceInput.replace(/[^\d]/g, ''));
    if (!Number.isNaN(cleaned) && cleaned >= 50 && cleaned <= 250000) {
      return cleaned;
    }
    return extractPriceFromText(extraNotes);
  }, [listedPriceInput, extraNotes]);

  const missingFreeDescription = useMemo(() => {
    if (result || !extraNotes.trim()) return false;
    const hasCriteriaBlock =
      /marque/i.test(extraNotes) &&
      /mod[eè]le/i.test(extraNotes) &&
      /kilom[eé]trage/i.test(extraNotes);
    if (!hasCriteriaBlock) return false;
    const afterPermis = extraNotes.split(/avec\s*permis|sans\s*permis/i)[1]?.trim() ?? '';
    const beforeMarque = extraNotes.split(/\bmarque\b/i)[0]?.trim() ?? '';
    return beforeMarque.length < 15 && afterPermis.length < 15;
  }, [extraNotes, result]);

  const totalPrice = '19,90';

  const hasVinCriticalDefect = checklistStates[0] === 'defect';

  const nonVinDefectCount = useMemo(() => {
    return Object.entries(checklistStates).filter(
      ([idx, status]) => Number(idx) !== 0 && status === 'defect'
    ).length;
  }, [checklistStates]);

  const totalDefectCount = (hasVinCriticalDefect ? 1 : 0) + nonVinDefectCount;

  const effectiveScoreRisque = useMemo(() => {
    if (!evaluation || evaluation.incompleteData) return 0;
    if (hasVinCriticalDefect) return 95;
    return Math.min(100, evaluation.scoreRisque + nonVinDefectCount * 10);
  }, [evaluation, hasVinCriticalDefect, nonVinDefectCount]);

  const terrainScoreBonus = useMemo(() => {
    if (!evaluation || evaluation.incompleteData) return 0;
    return Math.max(0, effectiveScoreRisque - evaluation.scoreRisque);
  }, [evaluation, effectiveScoreRisque]);

  const negotiatedPriceEur = useMemo(() => {
    if (parsedManualPrice === null) return null;
    return Math.max(0, parsedManualPrice - simulatedDiscount);
  }, [parsedManualPrice, simulatedDiscount]);

  const fullReport: FullVehicleReport | null = useMemo(() => {
    if (!extraction || !evaluation) return null;
    return buildFullReport(
      extraction,
      evaluation,
      extraNotes,
      parsedManualPrice,
      effectiveScoreRisque,
      negotiatedPriceEur,
      hasVinCriticalDefect
    );
  }, [
    extraction,
    evaluation,
    extraNotes,
    parsedManualPrice,
    effectiveScoreRisque,
    negotiatedPriceEur,
    hasVinCriticalDefect,
  ]);

  const maxSimulatedDiscount = useMemo(() => {
    if (!fullReport || fullReport.listedPriceEur === null) return 2500;
    return Math.min(
      Math.max(2500, Math.round(fullReport.negotiationAdvice.suggestedDiscountHigh * 1.5)),
      fullReport.maxRealisticDiscountEur
    );
  }, [fullReport]);

  useEffect(() => {
    if (!fullReport) return;
    const defaultDiscount = Math.min(
      fullReport.negotiationAdvice.suggestedDiscountLow,
      fullReport.maxRealisticDiscountEur
    );
    setSimulatedDiscount(defaultDiscount);
    setHunterVehicle((prev) => (prev.trim() ? prev : fullReport.hunterVehicleLabel));
  }, [fullReport?.vehicleTitle, fullReport?.maxRealisticDiscountEur]);

  const visitStorageKey = useMemo(() => {
    if (!fullReport) return null;
    return `scanner_auto_visit_${fullReport.vehicleTitle}`;
  }, [fullReport]);

  useEffect(() => {
    if (!visitStorageKey || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(visitStorageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          states?: Record<number, CheckStatus>;
          note?: string;
        };
        setChecklistStates(parsed.states ?? {});
        setFieldNote(parsed.note ?? '');
      } else {
        setChecklistStates({});
        setFieldNote('');
      }
    } catch {
      setChecklistStates({});
      setFieldNote('');
    }
  }, [visitStorageKey]);

  function saveVisitState(nextStates: Record<number, CheckStatus>, nextNote: string) {
    if (!visitStorageKey || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        visitStorageKey,
        JSON.stringify({ states: nextStates, note: nextNote })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  function updateCheckStatus(idx: number, status: CheckStatus) {
    setChecklistStates((prev) => {
      const nextStatus: CheckStatus = prev[idx] === status ? 'pending' : status;
      const next = { ...prev, [idx]: nextStatus };
      saveVisitState(next, fieldNote);
      return next;
    });
  }

  function handleFieldNoteChange(value: string) {
    setFieldNote(value);
    saveVisitState(checklistStates, value);
    setNoteSaved(true);
    setTimeout(() => setNoteSaved(false), 1800);
  }

  const checklistSummary = useMemo(() => {
    const total = fullReport?.inspectionChecklist.length ?? 0;
    const values = Object.values(checklistStates);
    const okCount = values.filter((s) => s === 'ok').length;
    const verifyCount = values.filter((s) => s === 'verify').length;
    const completed = okCount + totalDefectCount + verifyCount;
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
    const okPercent = total > 0 ? (okCount / total) * 100 : 0;
    const verifyPercent = total > 0 ? (verifyCount / total) * 100 : 0;
    const defectPercent = total > 0 ? (totalDefectCount / total) * 100 : 0;

    let verdictLabel = 'Inspection en cours';
    let verdictClass = 'bg-slate-800 text-slate-300 border-slate-700';

    if (hasVinCriticalDefect) {
      verdictLabel = 'STOP — Discordance VIN (risque fraude / véhicule maquillé)';
      verdictClass = 'bg-red-950 text-red-200 border-red-600';
    } else if (totalDefectCount >= 2) {
      verdictLabel = `Stop : ${totalDefectCount} défauts critiques relevés`;
      verdictClass = 'bg-red-950 text-red-300 border-red-700';
    } else if (totalDefectCount === 1) {
      verdictLabel = 'Vigilance : 1 défaut constaté (à négocier ou éclaircir)';
      verdictClass = 'bg-red-950/80 text-red-200 border-red-700';
    } else if (verifyCount > 0) {
      verdictLabel = `À éclaircir : ${verifyCount} point(s) à vérifier avant signature`;
      verdictClass = 'bg-amber-950 text-amber-300 border-amber-700';
    } else if (total > 0 && okCount === total) {
      verdictLabel = 'Feu vert terrain : tous les points sont OK';
      verdictClass = 'bg-emerald-950 text-emerald-300 border-emerald-700';
    }

    return {
      total,
      completed,
      okCount,
      defectCount: totalDefectCount,
      verifyCount,
      percent,
      okPercent,
      verifyPercent,
      defectPercent,
      verdictLabel,
      verdictClass,
    };
  }, [fullReport, checklistStates, totalDefectCount, hasVinCriticalDefect]);

  const effectiveVerdict = useMemo((): EngineEvaluationResult['verdict'] => {
    if (!evaluation) return 'FAVORABLE';
    if (evaluation.incompleteData) return 'DONNEES_INCOMPLETES';
    if (hasVinCriticalDefect || effectiveScoreRisque >= 60) return 'RISQUE_ELEVE';
    if (effectiveScoreRisque >= 30 || evaluation.alerts.length > 0 || totalDefectCount > 0) {
      return 'VIGILANCE';
    }
    return 'FAVORABLE';
  }, [evaluation, hasVinCriticalDefect, effectiveScoreRisque, totalDefectCount]);

  const hasOfficialDocData = useMemo(() => {
    return Boolean(
      result &&
        (result.kind === 'pdf' ||
          extraction?.vin ||
          extraction?.cnit ||
          (extraction?.releves_kilometrage && extraction.releves_kilometrage.length > 0) ||
          (extraction?.defauts_utac && extraction.defauts_utac.length > 0))
    );
  }, [result, extraction]);

  const confidenceMeter = useMemo(() => {
    if (!evaluation) return null;
    if (evaluation.incompleteData) {
      return {
        percent: 15,
        label: 'Confiance : 15 % — Données incomplètes (ajoutez motorisation, année et km)',
        barClass: 'bg-slate-500',
      };
    }
    if (isDemoMode) {
      return {
        percent: 65,
        label: 'Confiance : 65 % — Simulation d’exemple (Peugeot 208)',
        barClass: 'bg-indigo-400',
      };
    }

    if (hasOfficialDocData) {
      return {
        percent: 85,
        label: 'Confiance : 85 % — Document officiel analysé (croisez avec Histovec & factures)',
        barClass: 'bg-emerald-400',
      };
    }

    if (result?.kind === 'image') {
      return {
        percent: 40,
        label:
          'Confiance : 40 % — Photo analysée sans document officiel (ajoutez CT ou Histovec pour atteindre 85 %+)',
        barClass: 'bg-amber-400',
      };
    }

    return {
      percent: 35,
      label: 'Confiance : 35 % — Texte seul (ajoutez CT + Histovec pour atteindre 85 %+)',
      barClass: 'bg-amber-400',
    };
  }, [evaluation, hasOfficialDocData, isDemoMode, result]);

  const trueCostDisplay = useMemo(() => {
    if (
      !fullReport ||
      fullReport.truePurchaseCostLow === null ||
      fullReport.truePurchaseCostHigh === null
    ) {
      return null;
    }
    const low = fullReport.truePurchaseCostLow;
    const high = fullReport.truePurchaseCostHigh;
    return low === high
      ? `${low.toLocaleString('fr-FR')} €`
      : `${low.toLocaleString('fr-FR')} € – ${high.toLocaleString('fr-FR')} €`;
  }, [fullReport]);

  const unifiedCostRangeText = useMemo(() => {
    if (!fullReport || fullReport.negotiationAdvice.suggestedDiscountHigh <= 0) {
      return null;
    }
    const low = fullReport.negotiationAdvice.suggestedDiscountLow;
    const high = fullReport.negotiationAdvice.suggestedDiscountHigh;
    return low === high
      ? `${high.toLocaleString('fr-FR')} €`
      : `${low.toLocaleString('fr-FR')} € – ${high.toLocaleString('fr-FR')} €`;
  }, [fullReport]);

  const targetPriceRange = useMemo(() => {
    if (!fullReport || fullReport.listedPriceEur === null) return null;
    const {
      suggestedDiscountHigh,
      targetPriceLow,
      targetPriceHigh,
      isCappedAtResidualFloor,
    } = fullReport.negotiationAdvice;

    if (suggestedDiscountHigh <= 0 || targetPriceLow === null || targetPriceHigh === null) {
      return {
        isCappedAtFloor: false,
        displayText: `${fullReport.listedPriceEur.toLocaleString('fr-FR')} € (aucun travail chiffré à déduire)`,
      };
    }

    const displayText =
      targetPriceLow === targetPriceHigh
        ? `${targetPriceHigh.toLocaleString('fr-FR')} € max (valeur plancher)`
        : `${targetPriceLow.toLocaleString('fr-FR')} € – ${targetPriceHigh.toLocaleString('fr-FR')} €`;

    return {
      isCappedAtFloor: isCappedAtResidualFloor,
      displayText,
    };
  }, [fullReport]);

  const documentCrossChecks = useMemo(() => {
    if (!extraction || !result) return [];
    const items: string[] = [];

    if (extraction.releves_kilometrage.length > 0) {
      const formattedReadings = extraction.releves_kilometrage
        .map((r) => `${r.km.toLocaleString('fr-FR')} km (${r.source}${r.date ? `, ${r.date}` : ''})`)
        .join(' → ');
      items.push(`Relevés kilométriques détectés : ${formattedReadings}.`);
    }

    if (extraction.defauts_utac.length > 0) {
      const defectLabels = extraction.defauts_utac
        .slice(0, 3)
        .map((d) => `${d.libelle} (${d.gravite})`)
        .join(' ; ');
      items.push(`Contrôle technique : ${defectLabels}.`);
    }

    if (extraction.vin || extraction.cnit || extraction.norme_euro) {
      const metaParts = [
        extraction.vin ? `VIN : ${extraction.vin}` : null,
        extraction.cnit ? `CNIT : ${extraction.cnit}` : null,
        extraction.norme_euro ? `Norme : ${extraction.norme_euro}` : null,
      ].filter(Boolean);
      items.push(`Identification documentaire : ${metaParts.join(' • ')}.`);
    }

    if (items.length === 0) {
      items.push(
        `Fichier importé (${result.kind === 'pdf' ? 'PDF' : 'Image'}) : aucune donnée officielle de CT ou Histovec détectée. Ajoutez le contrôle technique ou l’Histovec pour croiser l’historique.`
      );
    }

    return items;
  }, [extraction, result]);

  const diagnosticAlertsWithoutDuplicateMileage = useMemo(() => {
    if (!evaluation) return [];
    const mileageNote = evaluation.mileageCheck.note;
    if (!mileageNote) return evaluation.alerts;
    return evaluation.alerts.filter((a) => a !== mileageNote);
  }, [evaluation]);

  function syncManualInputs(ext: VehicleExtraction) {
    setManualMotor(ext.motorisation_texte ?? '');
    setManualYear(ext.annee_mec ? String(ext.annee_mec) : '');
    setManualMonth(ext.mois_mec ? String(ext.mois_mec) : '');
    setManualKm(typeof ext.kilometrage_km === 'number' ? String(ext.kilometrage_km) : '');
  }

  function resetAnalysisStates() {
    setError(null);
    setExtraction(null);
    setEvaluation(null);
    setIsDemoMode(false);
    setExpandLetter(false);
    setActiveTab('diagnostic');
    setShareFeedback(null);
    setMagicUrl(null);
    if (!restoredAccess) {
      setIsUnlocked(false);
    }
    setCopiedKey(null);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    resetAnalysisStates();
    setResult(null);
    setLoadingFile(true);

    try {
      const processed = await processUploadedFile(file);
      setResult(processed);
    } catch (err) {
      const message =
        err instanceof Error
          ? `${err.message} Si le document est partiel ou flou, ajoutez le texte de l’annonce ou une photo plus nette.`
          : 'Erreur lors du traitement du fichier. Ajoutez le texte de l’annonce ou une photo plus nette.';
      setError(message);
    } finally {
      setLoadingFile(false);
    }
  }

  async function runEvaluationOnExtraction(
    extractedVehicle: VehicleExtraction,
    notesOverride?: string
  ) {
    const notesToSend = typeof notesOverride === 'string' ? notesOverride : extraNotes;
    const priceToSend =
      parsedManualPrice !== null ? parsedManualPrice : extractPriceFromText(notesToSend);

    const evalRes = await fetch('/api/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        extraction: extractedVehicle,
        extraNotes: notesToSend.trim() || undefined,
        listedPriceEur: priceToSend,
      }),
    });

    const rawEvalText = await evalRes.text();
    const evalData = rawEvalText ? JSON.parse(rawEvalText) : {};
    if (!evalRes.ok) {
      throw new Error(
        evalData.error || `Erreur /api/evaluate (HTTP ${evalRes.status})`
      );
    }

    setEvaluation(evalData.evaluation);
  }

  async function handleAnalyze() {
    resetAnalysisStates();
    setHunterVehicle('');
    setSellerProfile(detectProSellerFromText(extraNotes) ? 'pro' : 'particulier');
    setLoadingAi(true);

    try {
      const extractRes = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: result?.kind === 'image' ? result.imageDataUrl : undefined,
          pdfText: result?.kind === 'pdf' ? result.pdfText : undefined,
          extraNotes: extraNotes.trim() || undefined,
        }),
      });

      const rawExtractText = await extractRes.text();
      const extractData = rawExtractText ? JSON.parse(rawExtractText) : {};
      if (!extractRes.ok) {
        throw new Error(
          extractData.error || `Erreur /api/extract (HTTP ${extractRes.status})`
        );
      }

      const extractedVehicle: VehicleExtraction = extractData.extraction;
      setExtraction(extractedVehicle);
      syncManualInputs(extractedVehicle);
      await runEvaluationOnExtraction(extractedVehicle);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur réseau.';
      setError(message);
    } finally {
      setLoadingAi(false);
    }
  }

  async function handleApplyManualCorrection(e: React.FormEvent) {
    e.preventDefault();
    if (!extraction) return;

    setError(null);
    setLoadingAi(true);

    try {
      const updatedExtraction: VehicleExtraction = {
        ...extraction,
        motorisation_texte: manualMotor.trim() || extraction.motorisation_texte,
        annee_mec: manualYear ? Number(manualYear) : extraction.annee_mec,
        mois_mec: manualMonth ? Number(manualMonth) : extraction.mois_mec,
        kilometrage_km: manualKm ? Number(manualKm) : extraction.kilometrage_km,
        confidence: {
          ...extraction.confidence,
          motorisation: 'high',
          cnit: 'high',
          date_mec: 'high',
          kilometrage: 'high',
        },
      };

      setExtraction(updatedExtraction);
      await runEvaluationOnExtraction(updatedExtraction);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur lors du recalcul.';
      setError(message);
    } finally {
      setLoadingAi(false);
    }
  }

  async function handleRunDemo() {
    resetAnalysisStates();
    setResult(null);
    setIsDemoMode(true);
    setHunterVehicle('');
    setSellerProfile('particulier');
    setExtraNotes(DEMO_SCENARIO.notes);
    setListedPriceInput(DEMO_SCENARIO.priceEur);
    setLoadingAi(true);

    try {
      setExtraction(DEMO_SCENARIO.mockExtraction);
      syncManualInputs(DEMO_SCENARIO.mockExtraction);
      await runEvaluationOnExtraction(DEMO_SCENARIO.mockExtraction, DEMO_SCENARIO.notes);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur lors de la démo.';
      setError(message);
    } finally {
      setLoadingAi(false);
    }
  }

  async function handleGenerateMagicLink(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMagicUrl(null);
    setMagicEmailSent(false);
    setMagicEmailError(null);
    setLoadingMagic(true);

    try {
      const hint =
        hunterVehicle.trim() ||
        fullReport?.hunterVehicleLabel ||
        extraNotes.trim();
      const res = await fetch('/api/magic-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: hunterEmail.trim(),
          vehicleHint: hint,
          notes: extraNotes.trim() || undefined,
          listedPrice: parsedManualPrice,
          passUnlocked: isUnlocked || restoredAccess,
          includeCerfa: true,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Impossible de créer le Magic Link.');
      }

      setMagicUrl(data.magicUrl);
      setMagicEmailSent(Boolean(data.emailSent));
      setMagicEmailError(typeof data.emailError === 'string' ? data.emailError : null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Erreur réseau.';
      setError(message);
    } finally {
      setLoadingMagic(false);
    }
  }

  async function handleStripeCheckout() {
    if (!waiverAccepted) {
      setError(
        'Merci de cocher la case de renonciation au droit de rétractation (Art. L. 221-28 13°) pour continuer.'
      );
      return;
    }

    setError(null);
    setLoadingCheckout(true);

    try {
      if (typeof window !== 'undefined' && extraction && evaluation) {
        try {
          window.sessionStorage.setItem(
            PENDING_STRIPE_STATE_KEY,
            JSON.stringify({
              extraction,
              evaluation,
              extraNotes,
              listedPriceInput,
              isDemoMode,
            })
          );
        } catch {
          // Ignore sessionStorage errors
        }
      }

      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          includeCerfaBump: false,
          waiverAccepted,
          vehicleTitle: fullReport?.vehicleTitle ?? 'Rapport Scanner Auto',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Impossible de démarrer le paiement Stripe.');
      }

      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error('URL de paiement Stripe manquante.');
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Erreur lors de la redirection Stripe.';
      setError(message);
      setLoadingCheckout(false);
    }
  }

  function handleLocalTestUnlock() {
    if (!waiverAccepted) {
      setError(
        'Merci de cocher la case de renonciation au droit de rétractation (Art. L. 221-28 13°) pour débloquer le rapport.'
      );
      return;
    }
    setError(null);
    setIsUnlocked(true);
    setActiveTab('diagnostic');
  }

  async function handleCopyText(
    text: string,
    key: 'seller' | 'rar' | 'magic' | 'attestation'
  ) {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  async function handleShareReport() {
    if (!fullReport || !evaluation || typeof window === 'undefined') return;
    const summaryShare = `${fullReport.vehicleTitle} — Verdict : ${formatVerdictLabel(
      effectiveVerdict
    )} (${effectiveScoreRisque}/100). ${fullReport.executiveSummary}`;

    if (navigator.share) {
      try {
        await navigator.share({
          title: `Scanner Auto — ${fullReport.vehicleTitle}`,
          text: summaryShare,
          url: window.location.href,
        });
        setShareFeedback('Partagé ✓');
        setTimeout(() => setShareFeedback(null), 2000);
        return;
      } catch {
        // Fallback to clipboard if user cancels or share fails
      }
    }

    await navigator.clipboard.writeText(summaryShare);
    setShareFeedback('Copié ✓');
    setTimeout(() => setShareFeedback(null), 2000);
  }

  function handlePrintReport() {
    if (typeof window === 'undefined') return;
    setExpandLetter(true);
    setIsPrinting(true);
    setTimeout(() => {
      window.print();
    }, 150);
  }

  function handleDownloadPdf() {
    if (!fullReport || !evaluation) return;

    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 15;
    const maxLineWidth = pageWidth - margin * 2;
    let y = 18;

    const addSectionTitle = (title: string) => {
      if (y > pageHeight - 25) {
        doc.addPage();
        y = 18;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(15, 23, 42);
      doc.text(sanitizeForPdf(title), margin, y);
      y += 6;
    };

    const addParagraph = (text: string, fontSize = 9.5, isBold = false) => {
      doc.setFont('helvetica', isBold ? 'bold' : 'normal');
      doc.setFontSize(fontSize);
      doc.setTextColor(30, 41, 59);
      const cleanText = sanitizeForPdf(text);
      const paragraphs = cleanText.split('\n');
      for (const para of paragraphs) {
        const lines = doc.splitTextToSize(para, maxLineWidth) as string[];
        for (const line of lines) {
          if (y > pageHeight - 16) {
            doc.addPage();
            y = 18;
          }
          doc.text(line, margin, y);
          y += fontSize * 0.48;
        }
        y += 1.5;
      }
      y += 1.5;
    };

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    doc.setTextColor(6, 95, 70);
    doc.text(sanitizeForPdf('Scanner Auto — Dossier d’aide à l’achat'), margin, y);
    y += 7;

    const scoreBreakdownText = evaluation.incompleteData
      ? 'À compléter'
      : terrainScoreBonus > 0
        ? `${effectiveScoreRisque} / 100 (Annonce ${evaluation.scoreRisque} + Terrain ${terrainScoreBonus})`
        : `${effectiveScoreRisque} / 100`;

    addParagraph(fullReport.vehicleTitle, 11, true);
    addParagraph(
      `Verdict : ${formatVerdictLabel(effectiveVerdict)} | Score de risque : ${scoreBreakdownText} | Vignette : ${evaluation.critAir.vignette}`,
      9.5,
      true
    );

    addSectionTitle('1. Synthèse & Budget prévisionnel');
    addParagraph(fullReport.executiveSummary);
    if (fullReport.negotiationAdvice.suggestedDiscountHigh > 0) {
      addParagraph(
        `${fullReport.workTypeLabel} : ${fullReport.negotiationAdvice.suggestedDiscountLow.toLocaleString(
          'fr-FR'
        )} € (${fullReport.lowChannelLabel.toLowerCase()}) à ${fullReport.negotiationAdvice.suggestedDiscountHigh.toLocaleString(
          'fr-FR'
        )} € (${fullReport.highChannelLabel.toLowerCase()}).`
      );
    } else {
      addParagraph(
        'Travaux estimés : aucun défaut chiffré automatiquement (à budgéter selon l’essai et les factures d’entretien).'
      );
    }

    if (
      fullReport.listedPriceEur !== null &&
      trueCostDisplay &&
      targetPriceRange
    ) {
      addParagraph(
        `Coût réel estimé : ${trueCostDisplay} | Prix cible recommandé : ${targetPriceRange.displayText}.`,
        9.5,
        true
      );
    }

    addSectionTitle('2. Stratégie de négociation');
    addParagraph(fullReport.negotiationAdvice.argumentSummary);

    if (fullReport.modelVigilancePoints.length > 0) {
      addSectionTitle('3. Points de vigilance spécifiques au modèle');
      for (const pt of fullReport.modelVigilancePoints) {
        addParagraph(`• ${pt.titre} : ${pt.detail}`);
      }
    }

    if (evaluation.alerts.length > 0) {
      addSectionTitle('4. Points d’attention détectés sur l’annonce');
      for (const alert of evaluation.alerts) {
        addParagraph(`• ${alert}`);
      }
    }

    addSectionTitle('5. Check-list terrain (à cocher devant le véhicule)');
    fullReport.inspectionChecklist.forEach((item, idx) => {
      const st = checklistStates[idx];
      const prefix =
        st === 'ok'
          ? '[OK] '
          : st === 'defect'
            ? '[DEFAUT] '
            : st === 'verify'
              ? '[A VERIFIER] '
              : '[ ] ';
      addParagraph(`${prefix}${item}`);
    });

    if (fieldNote.trim()) {
      addParagraph(`Notes de visite : ${fieldNote.trim()}`, 9, true);
    }

    addSectionTitle('6. Message vendeur sélectionné');
    addParagraph(fullReport.sellerMessages[messageTone]);

    addSectionTitle('7. Pack Achat Serein — Démarches, Anti-fraude & Attestation');
    for (let i = 0; i < fullReport.cerfaAndLitigationPack.cessionAndRegistrationSteps.length; i++) {
      addParagraph(
        `${i + 1}. ${fullReport.cerfaAndLitigationPack.cessionAndRegistrationSteps[i]}`
      );
    }
    y += 2;
    addParagraph('Sécurité paiement :', 9.5, true);
    for (const rule of fullReport.cerfaAndLitigationPack.paymentAntiFraudChecklist) {
      addParagraph(`• ${rule}`, 9);
    }
    y += 2;
    addParagraph(fullReport.cerfaAndLitigationPack.sellerTransparencyAttestation, 8.8, false);

    doc.addPage();
    y = 18;
    addSectionTitle('8. Modèle de Lettre Recommandée (LRAR — Litige / Vice caché)');
    addParagraph(fullReport.cerfaAndLitigationPack.registeredMailTemplate, 9, false);
    y += 3;
    addParagraph(fullReport.cerfaAndLitigationPack.litigationInformativeNote, 8.2, false);

    y += 2;
    addParagraph(fullReport.legalDisclaimers.notAnExpertNotice, 8, false);

    const modelSlug = slugifyFileName(
      `${extraction?.marque ?? ''} ${extraction?.modele ?? fullReport.vehicleTitle}`
    );
    doc.save(`rapport-${modelSlug}.pdf`);
  }

  const verdictBadgeClass =
    effectiveVerdict === 'RISQUE_ELEVE'
      ? 'bg-red-950 text-red-300 border-red-700'
      : effectiveVerdict === 'VIGILANCE'
        ? 'bg-amber-950 text-amber-300 border-amber-700'
        : effectiveVerdict === 'DONNEES_INCOMPLETES'
          ? 'bg-slate-800 text-slate-300 border-slate-600'
          : 'bg-emerald-950 text-emerald-300 border-emerald-700';

  const gaugeBarClass =
    effectiveVerdict === 'RISQUE_ELEVE'
      ? 'bg-red-500'
      : effectiveVerdict === 'VIGILANCE'
        ? 'bg-amber-400'
        : 'bg-emerald-500';

  const hingeBadge = evaluation?.matchedEngine
    ? getHingeBadge(evaluation.matchedEngine.hingeStatus)
    : null;

  const isLowRiskHealthy =
    evaluation &&
    !evaluation.incompleteData &&
    effectiveVerdict === 'FAVORABLE' &&
    effectiveScoreRisque < 30;

  const hasEstimatedRepairCost = Boolean(
    fullReport && fullReport.negotiationAdvice.suggestedDiscountHigh > 0
  );

  const isLowValueVehicle =
    parsedManualPrice !== null && parsedManualPrice <= 1500;

  const roiAnchorText = !fullReport
    ? ''
    : isLowRiskHealthy
      ? `Véhicule globalement fiable, mais sécurisez les 5 points qui piègent 80 % des acheteurs (kilométrage réel, historique, papiers) pour ${totalPrice} €.`
      : isLowValueVehicle
        ? `Investissez ${totalPrice} € pour éviter une mauvaise surprise mécanique ou une contre-visite à plus de 500 € et obtenir votre dossier d’achat complet.`
        : fullReport.negotiationAdvice.suggestedDiscountHigh > 0
          ? `Investissez ${totalPrice} € pour sécuriser votre achat et économiser jusqu’à ${fullReport.negotiationAdvice.suggestedDiscountHigh.toLocaleString(
              'fr-FR'
            )} € en négociation.`
          : `Investissez ${totalPrice} € pour obtenir la check-list terrain, la stratégie de négociation et les messages vendeur prêts à l’envoi.`;

  const isPassActive = isUnlocked || restoredAccess;

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6 pb-24 sm:pb-8 flex flex-col items-center justify-center print:bg-white print:text-black print:p-0">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 space-y-5 print:border-0 print:bg-white print:max-w-none print:p-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 print:hidden">
          <div>
            <h1 className="text-xl font-bold">Scanner Auto</h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Collez le texte d’une annonce (Leboncoin, La Centrale…) ou importez un document/photo pour estimer les risques.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunDemo}
            disabled={loadingFile || loadingAi}
            className="shrink-0 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-3.5 py-2 text-xs font-semibold text-emerald-300 transition cursor-pointer"
          >
            Exemple Démo 1-clic
          </button>
        </div>

        {verifyingCheckout && (
          <div className="rounded-xl bg-emerald-950/50 border border-emerald-700/60 p-3 text-xs text-emerald-200">
            Vérification de votre paiement Stripe en cours...
          </div>
        )}

        {restoredBanner && (
          <div className="rounded-xl bg-emerald-950/50 border border-emerald-700/60 p-3 text-xs text-emerald-200 print:hidden">
            {restoredBanner}
          </div>
        )}

        <label className="block cursor-pointer rounded-xl border border-dashed border-slate-600 hover:border-emerald-400 transition p-5 text-center print:hidden">
          <span className="text-sm font-medium text-emerald-400">
            Choisir un fichier (Image, HEIC, PDF)
          </span>
          <p className="text-xs text-slate-400 mt-1">
            Carte grise, rapport Histovec, contrôle technique ou photo
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">
            🔒 Confidentialité : vos documents sont traités instantanément et ne sont jamais conservés sur nos serveurs.
          </p>
          <input
            type="file"
            accept="image/*,.heic,.heif,application/pdf,.pdf"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        <div className="space-y-3 print:hidden">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="block text-xs text-slate-400">
                Copiez-collez le texte de l’annonce ou vos notes (optionnel)
              </label>
              <button
                type="button"
                onClick={() => setShowLbcGuide((prev) => !prev)}
                className="text-[11px] text-emerald-400 hover:underline cursor-pointer shrink-0"
              >
                {showLbcGuide ? 'Masquer l’aide' : 'Comment importer depuis Leboncoin ?'}
              </button>
            </div>

            {showLbcGuide && (
              <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-300 space-y-1">
                <p className="font-semibold text-emerald-300">2 façons rapides sur mobile :</p>
                <p>1. <strong>Capture d’écran :</strong> prenez une capture de l’annonce ou du CT et importez l’image ci-dessus.</p>
                <p>2. <strong>Copier-coller :</strong> copiez les critères + la description libre du vendeur, et indiquez le prix ci-dessous si besoin.</p>
              </div>
            )}

            <textarea
              rows={3}
              value={extraNotes}
              onChange={(e) => setExtraNotes(e.target.value)}
              placeholder="Ex. Peugeot 208 1.2 PureTech 06/2019, 88 000 km, 8 900 €, courroie à prévoir..."
              className="w-full rounded-xl bg-slate-950 border border-slate-800 p-3 text-sm text-slate-100 focus:outline-none focus:border-emerald-400"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <label className="text-xs text-slate-400 shrink-0">
              Prix affiché de l’annonce (optionnel) :
            </label>
            <input
              type="number"
              min={50}
              max={250000}
              value={listedPriceInput}
              onChange={(e) => setListedPriceInput(e.target.value)}
              placeholder="Ex. 8900 €"
              className="w-full sm:w-44 rounded-lg bg-slate-950 border border-slate-800 px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-emerald-400"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={handleAnalyze}
          disabled={loadingFile || loadingAi || (!result && !extraNotes.trim())}
          className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 font-semibold py-2.5 text-sm transition cursor-pointer print:hidden"
        >
          {loadingAi ? 'Analyse IA + Moteur en cours...' : 'Analyser le véhicule'}
        </button>

        {loadingFile && (
          <p className="text-sm text-amber-300">Traitement du fichier en cours...</p>
        )}

        {error && (
          <div className="rounded-lg bg-red-950/60 border border-red-700 p-3 text-sm text-red-200 break-words">
            {error}
          </div>
        )}

        {result && (
          <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-2 text-sm print:hidden">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Fichier :</span>
              <span className="font-mono text-xs sm:text-sm truncate">
                {result.fileName} ({result.sizeKb} Ko)
              </span>
            </div>
            {result.kind === 'pdf' && (
              <p className="text-xs text-slate-400">
                PDF analysé : {result.pdfPageCount ?? 1} page(s)
              </p>
            )}
          </div>
        )}

        {evaluation && (
          <div className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-4 print:bg-white print:border-0 print:p-0 print:text-black">
            {isDemoMode && (
              <div className="rounded-lg bg-indigo-950/50 border border-indigo-700/60 px-3 py-2 text-xs text-indigo-200 flex items-center justify-between print:hidden">
                <span>💡 Ceci est une simulation d’exemple (Peugeot 208 — 8 900 €).</span>
                <button
                  type="button"
                  onClick={() => {
                    resetAnalysisStates();
                    setExtraNotes('');
                    setListedPriceInput('');
                    setHunterVehicle('');
                  }}
                  className="underline hover:text-white ml-2 shrink-0 cursor-pointer"
                >
                  Effacer
                </button>
              </div>
            )}

            {missingFreeDescription && (
              <div className="rounded-lg bg-amber-950/40 border border-amber-700/50 px-3 py-2 text-xs text-amber-200 print:hidden">
                💡 Astuce Leboncoin : vous semblez n’avoir collé que le tableau « Critères ». Pensez à copier aussi le texte de « Description » du vendeur pour détecter d’éventuelles pannes ou travaux mentionnés.
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`px-3 py-1 rounded-full border text-xs font-bold ${verdictBadgeClass}`}
                >
                  {formatVerdictLabel(effectiveVerdict)}
                </span>
                <span className="text-sm font-mono text-slate-300 whitespace-nowrap print:text-black">
                  {evaluation.incompleteData ? (
                    <>
                      Score de risque : <strong>À compléter</strong>
                    </>
                  ) : (
                    <>
                      Score de risque : <strong>{effectiveScoreRisque} / 100</strong>
                      {terrainScoreBonus > 0 && (
                        <span className="text-xs text-red-300 ml-1 print:text-red-800">
                          (Annonce {evaluation.scoreRisque} + Terrain {terrainScoreBonus})
                        </span>
                      )}
                    </>
                  )}
                </span>
              </div>

              {!evaluation.incompleteData && (
                <div className="space-y-1">
                  <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden print:bg-slate-200">
                    <div
                      className={`h-full transition-all duration-300 ${gaugeBarClass}`}
                      style={{ width: `${effectiveScoreRisque}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 flex justify-between print:text-slate-600">
                    <span>0 = risque faible</span>
                    <span>100 = risque critique</span>
                  </p>
                </div>
              )}
            </div>

            {confidenceMeter && (
              <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-1.5 print:bg-slate-100 print:border-slate-300">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-300 print:text-black">{confidenceMeter.label}</span>
                  <span className="font-mono font-semibold text-slate-200 shrink-0 print:text-black">
                    {confidenceMeter.percent}%
                  </span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden print:bg-slate-200">
                  <div
                    className={`h-full transition-all duration-300 ${confidenceMeter.barClass}`}
                    style={{ width: `${confidenceMeter.percent}%` }}
                  />
                </div>
              </div>
            )}

            {evaluation.postOcrValidation.needsManualConfirmation && (
              <form
                onSubmit={handleApplyManualCorrection}
                className="rounded-xl bg-amber-950/40 border border-amber-600/60 p-4 space-y-3 print:hidden"
              >
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-300">
                    Vérification manuelle recommandée (Garde-fou OCR)
                  </p>
                  {evaluation.postOcrValidation.anomalieDetail && (
                    <p className="text-xs text-red-200 mt-1">
                      {evaluation.postOcrValidation.anomalieDetail}
                    </p>
                  )}
                  {evaluation.postOcrValidation.lowConfidenceFields.length > 0 && (
                    <p className="text-xs text-amber-200 mt-1">
                      Champs à vérifier :{' '}
                      <strong>
                        {evaluation.postOcrValidation.lowConfidenceFields
                          .map(formatFieldLabel)
                          .join(', ')}
                      </strong>
                      . Confirmez ou corrigez les valeurs ci-dessous :
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={manualMotor}
                    onChange={(e) => setManualMotor(e.target.value)}
                    placeholder="Motorisation (ex. 1.2 PureTech 110)"
                    className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                  <input
                    type="number"
                    value={manualKm}
                    onChange={(e) => setManualKm(e.target.value)}
                    placeholder="Kilométrage exact (km)"
                    className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={manualMonth}
                    onChange={(e) => setManualMonth(e.target.value)}
                    placeholder="Mois de mise en circulation (1-12)"
                    className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                  <input
                    type="number"
                    min={1980}
                    max={2030}
                    value={manualYear}
                    onChange={(e) => setManualYear(e.target.value)}
                    placeholder="Année de mise en circulation (ex. 2019)"
                    className="rounded-lg bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-slate-100"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loadingAi}
                  className="w-full rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold py-2 text-xs transition cursor-pointer"
                >
                  Recalculer avec mes valeurs vérifiées
                </button>
              </form>
            )}

            {!isUnlocked && fullReport && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div className="rounded-lg bg-slate-900 p-3 border border-slate-800">
                    <p className="text-xs text-slate-400">{fullReport.workTypeLabel}</p>
                    <p className="mt-1 font-semibold">
                      {unifiedCostRangeText ?? evaluation.costTierLabel}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {hasEstimatedRepairCost
                        ? `${fullReport.lowChannelLabel} vs ${fullReport.highChannelLabel.toLowerCase()}.`
                        : 'Aucun défaut chiffré automatiquement ; à affiner selon l’essai et les factures.'}
                    </p>
                  </div>

                  <div className="rounded-lg bg-slate-900 p-3 border border-slate-800">
                    <p className="text-xs text-slate-400">Vignette Crit’Air</p>
                    <p className="mt-1 font-semibold">{evaluation.critAir.vignette}</p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {formatCritAirSource(evaluation.critAir.source)}
                    </p>
                    {evaluation.critAir.zfeWarning && (
                      <p className="text-[11px] text-amber-300 mt-1">
                        {evaluation.critAir.zfeWarning}
                      </p>
                    )}
                  </div>
                </div>

                {evaluation.matchedEngine && (
                  <div className="rounded-lg bg-slate-900 p-3 border border-slate-800 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-slate-400">Motorisation identifiée :</p>
                        <p className="font-semibold text-slate-100">
                          {evaluation.matchedEngine.label}
                        </p>
                      </div>
                      {hingeBadge && (
                        <span
                          className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${hingeBadge.className}`}
                        >
                          {hingeBadge.label}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {evaluation.alerts.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-amber-300">Points d’attention :</p>
                    <ul className="list-disc list-inside text-xs text-slate-200 space-y-1">
                      {evaluation.alerts.map((alert, idx) => (
                        <li key={idx}>{alert}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div
                  id="paywall-card"
                  className="rounded-xl bg-slate-900 border border-emerald-700/50 p-4 space-y-4 print:hidden"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-bold text-emerald-300">
                        Pass 30 jours — Rapport complet & Pack Achat Serein inclus
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Valable 30 jours (analyses multiples incluses). Montants détaillés, prix cible, check-list terrain, messages vendeur et pack administratif.
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-lg font-bold text-white whitespace-nowrap block">
                        {totalPrice} €
                      </span>
                    </div>
                  </div>

                  <p className="text-xs font-medium text-emerald-200 bg-emerald-950/30 border border-emerald-800/40 rounded-lg px-3 py-2">
                    {roiAnchorText}
                  </p>

                  <div className="rounded-lg bg-slate-950/80 border border-slate-800 p-3 space-y-2 relative overflow-hidden">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Inclus dans votre rapport complet :
                    </p>
                    <ul className="list-disc list-inside text-xs text-slate-200 space-y-1">
                      <li>3 points de vigilance spécifiques au modèle, budget réel & prix cible recommandé</li>
                      <li>Check-list interactive sur place, messages vendeur contextualisés & Pack Achat Serein (Cerfa, anti-fraude, attestation, LRAR)</li>
                    </ul>
                  </div>

                  <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={waiverAccepted}
                      onChange={(e) => setWaiverAccepted(e.target.checked)}
                      className="mt-0.5 accent-emerald-500 shrink-0"
                    />
                    <span>{fullReport.legalDisclaimers.withdrawalWaiverText}</span>
                  </label>

                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleStripeCheckout}
                      disabled={loadingCheckout}
                      className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold py-2.5 text-sm transition cursor-pointer"
                    >
                      {loadingCheckout
                        ? 'Redirection vers Stripe...'
                        : `Débloquer le rapport complet — ${totalPrice} €`}
                    </button>

                    {isLocalHost && (
                      <button
                        type="button"
                        onClick={handleLocalTestUnlock}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-300 py-1.5 text-[11px] transition cursor-pointer"
                      >
                        Simuler le déblocage (mode test sans Stripe)
                      </button>
                    )}

                    <p className="text-[11px] text-center text-slate-400">
                      Paiement sécurisé Stripe / Apple Pay • Accès instantané • Sans abonnement (aucun renouvellement automatique)
                    </p>
                  </div>
                </div>
              </>
            )}

            {isUnlocked && fullReport && (
              <div className="rounded-xl bg-slate-900 border border-emerald-600/60 p-4 space-y-4 text-sm print:bg-white print:border-0 print:p-0 print:text-black">
                <div className="flex flex-col gap-3 border-b border-slate-800 pb-4 print:border-slate-300">
                  <div className="w-full">
                    <p className="text-[11px] uppercase tracking-wider text-emerald-400 font-semibold print:text-black">
                      Pass 30 jours actif — Rapport complet & Pack Achat Serein
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5 print:text-slate-700">
                      Valable 30 jours • analyses multiples incluses • Expire dans 30 jours
                    </p>
                    <p className="text-base font-semibold mt-1.5 text-slate-100 print:text-black">
                      {fullReport.vehicleTitle}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 print:hidden">
                    <button
                      type="button"
                      onClick={handleShareReport}
                      className="text-xs px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-100 cursor-pointer"
                    >
                      {shareFeedback ?? 'Partager'}
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintReport}
                      className="text-xs px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-100 cursor-pointer"
                    >
                      Imprimer
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadPdf}
                      className="text-xs px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-emerald-700/60 text-emerald-300 font-medium cursor-pointer"
                    >
                      Télécharger PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setResult(null);
                        setExtraNotes('');
                        setListedPriceInput('');
                        setHunterVehicle('');
                        resetAnalysisStates();
                      }}
                      className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 cursor-pointer"
                    >
                      + Analyser un autre véhicule
                    </button>
                  </div>
                </div>

                {terrainScoreBonus > 0 && (
                  <div className="rounded-lg bg-red-950/50 border border-red-700/70 px-3 py-2 text-xs text-red-200 flex flex-wrap items-center justify-between gap-2 print:hidden">
                    <span>
                      <strong>Score global actualisé : {effectiveScoreRisque} / 100</strong> (Annonce {evaluation.scoreRisque} + Terrain {terrainScoreBonus})
                    </span>
                    <span className="font-semibold uppercase tracking-wide text-[11px]">
                      {formatVerdictLabel(effectiveVerdict)}
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => setActiveTab('diagnostic')}
                    className={`rounded-lg px-2.5 py-2 text-xs font-semibold border transition cursor-pointer ${
                      activeTab === 'diagnostic'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    1. Diagnostic
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('budget')}
                    className={`rounded-lg px-2.5 py-2 text-xs font-semibold border transition cursor-pointer ${
                      activeTab === 'budget'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    2. Budget & Négo
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('inspection')}
                    className={`rounded-lg px-2.5 py-2 text-xs font-semibold border transition cursor-pointer ${
                      activeTab === 'inspection'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    3. Terrain ({checklistSummary.completed}/{checklistSummary.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('achat')}
                    className={`rounded-lg px-2.5 py-2 text-xs font-semibold border transition cursor-pointer ${
                      activeTab === 'achat'
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    4. Achat & LRAR
                  </button>
                </div>

                {(activeTab === 'diagnostic' || isPrinting) && (
                  <div className="space-y-4">
                    <p className="hidden print:block text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1">
                      1. Diagnostic & Points d’attention
                    </p>
                    <p className="text-xs text-slate-300 print:text-black">
                      {fullReport.executiveSummary}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                      <div className="rounded-lg bg-slate-950 p-3 border border-slate-800 print:bg-slate-100 print:border-slate-300">
                        <p className="text-xs text-slate-400 print:text-slate-700">
                          {fullReport.workTypeLabel}
                        </p>
                        {hasEstimatedRepairCost ? (
                          <>
                            <p className="mt-1 font-semibold">
                              {fullReport.highChannelLabel} : {fullReport.negotiationAdvice.suggestedDiscountHigh.toLocaleString('fr-FR')} €
                            </p>
                            <p className="text-xs text-slate-300 print:text-black">
                              {fullReport.lowChannelLabel} : {fullReport.negotiationAdvice.suggestedDiscountLow.toLocaleString('fr-FR')} €
                            </p>
                          </>
                        ) : (
                          <>
                            <p className="mt-1 font-semibold">Aucun défaut chiffré</p>
                            <p className="text-xs text-slate-400 mt-0.5 print:text-slate-700">
                              À budgéter selon l’essai routier et les factures d’entretien.
                            </p>
                          </>
                        )}
                      </div>

                      <div className="rounded-lg bg-slate-950 p-3 border border-slate-800 print:bg-slate-100 print:border-slate-300">
                        <p className="text-xs text-slate-400 print:text-slate-700">Vignette Crit’Air</p>
                        <p className="mt-1 font-semibold">{evaluation.critAir.vignette}</p>
                        <p className="text-xs text-slate-400 mt-0.5 print:text-slate-700">
                          {formatCritAirSource(evaluation.critAir.source)}
                        </p>
                        {evaluation.critAir.zfeWarning && (
                          <p className="text-[11px] text-amber-300 mt-1 print:text-amber-900">
                            {evaluation.critAir.zfeWarning}
                          </p>
                        )}
                      </div>
                    </div>

                    {fullReport.modelVigilancePoints.length > 0 && (
                      <div className="rounded-lg bg-slate-950 p-3 border border-emerald-800/40 text-xs space-y-2 print:bg-slate-100 print:border-slate-300">
                        <p className="font-semibold text-emerald-300 print:text-black">
                          Points de vigilance spécifiques au modèle ({fullReport.vehicleTitle})
                        </p>
                        <ul className="space-y-1.5 text-slate-200 print:text-black">
                          {fullReport.modelVigilancePoints.map((pt, idx) => (
                            <li key={idx} className="leading-relaxed">
                              <strong>• {pt.titre} :</strong> {pt.detail}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {evaluation.matchedEngine && (
                      <div className="rounded-lg bg-slate-950 p-3 border border-slate-800 text-xs space-y-2 print:bg-slate-100 print:border-slate-300">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-slate-400 print:text-slate-700">Motorisation identifiée :</p>
                            <p className="font-semibold text-slate-100 print:text-black">
                              {evaluation.matchedEngine.label}
                            </p>
                          </div>
                          {hingeBadge && (
                            <span
                              className={`px-2.5 py-1 rounded-full border text-[11px] font-semibold ${hingeBadge.className}`}
                            >
                              {hingeBadge.label}
                            </span>
                          )}
                        </div>
                        {evaluation.matchedEngine.hingeNote && (
                          <p className="text-amber-300 print:text-amber-900">
                            {evaluation.matchedEngine.hingeNote}
                          </p>
                        )}
                      </div>
                    )}

                    {evaluation.mileageCheck.note && (
                      <div className="rounded-lg bg-slate-950 p-3 border border-slate-800 text-xs print:bg-slate-100 print:border-slate-300">
                        <p className="text-slate-400 print:text-slate-700">Cohérence kilométrique :</p>
                        <p className="text-slate-200 mt-0.5 print:text-black">
                          {evaluation.mileageCheck.note}
                        </p>
                      </div>
                    )}

                    {documentCrossChecks.length > 0 && (
                      <div className="rounded-lg bg-slate-950 p-3 border border-slate-800 text-xs space-y-1.5 print:bg-slate-100 print:border-slate-300">
                        <p className="font-semibold text-emerald-300 print:text-black">
                          Contrôles & recoupements sur le fichier importé
                        </p>
                        <ul className="list-disc list-inside text-slate-200 space-y-1 print:text-black">
                          {documentCrossChecks.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {diagnosticAlertsWithoutDuplicateMileage.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-amber-300 print:text-amber-900">
                          Points d’attention :
                        </p>
                        <ul className="list-disc list-inside text-xs text-slate-200 space-y-1 print:text-black">
                          {diagnosticAlertsWithoutDuplicateMileage.map((alert, idx) => (
                            <li key={idx}>{alert}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {(activeTab === 'budget' || isPrinting) && (
                  <div className="space-y-4 print:pt-2">
                    <p className="hidden print:block text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1">
                      2. Budget & Stratégie de négociation
                    </p>
                    <div className="rounded-lg bg-slate-950 p-3 border border-slate-800 space-y-2 print:bg-slate-100 print:border-slate-300">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-200 print:text-black">
                          Profil du vendeur
                        </p>
                        <div className="flex gap-1.5 print:hidden">
                          <button
                            type="button"
                            onClick={() => setSellerProfile('particulier')}
                            className={`text-xs px-2.5 py-1 rounded-md border cursor-pointer ${
                              sellerProfile === 'particulier'
                                ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                                : 'bg-slate-900 text-slate-300 border-slate-700'
                            }`}
                          >
                            Particulier
                          </button>
                          <button
                            type="button"
                            onClick={() => setSellerProfile('pro')}
                            className={`text-xs px-2.5 py-1 rounded-md border cursor-pointer ${
                              sellerProfile === 'pro'
                                ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                                : 'bg-slate-900 text-slate-300 border-slate-700'
                            }`}
                          >
                            Professionnel
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-300 print:text-black">
                        {sellerProfile === 'pro'
                          ? 'Vendeur professionnel : vous bénéficiez de la garantie légale de conformité de 2 ans sur les biens d’occasion (en plus des vices cachés). Exigez la remise à niveau écrite sur le bon de commande ou une remise équivalente.'
                          : 'Vendeur particulier : aucune garantie commerciale obligatoire ; seule la garantie des vices cachés (Art. 1641 du Code civil) s’applique. Négociez le prix en amont pour couvrir les travaux à prévoir.'}
                      </p>
                    </div>

                    {fullReport.listedPriceEur === null ? (
                      <div className="rounded-lg bg-slate-950 p-3 border border-amber-700/40 space-y-2 print:hidden">
                        <p className="text-xs font-semibold text-amber-300">
                          Prix de l’annonce non détecté
                        </p>
                        <p className="text-[11px] text-slate-300">
                          Saisissez le prix affiché pour calculer automatiquement le coût réel estimé, le prix cible recommandé et activer le simulateur de négociation :
                        </p>
                        <input
                          type="number"
                          min={50}
                          max={250000}
                          value={listedPriceInput}
                          onChange={(e) => setListedPriceInput(e.target.value)}
                          placeholder="Ex. 6500 €"
                          className="w-full sm:w-48 rounded-lg bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-emerald-400"
                        />
                      </div>
                    ) : (
                      trueCostDisplay &&
                      targetPriceRange && (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="rounded-lg bg-slate-950 p-3 border border-amber-700/50 space-y-1 print:bg-slate-100 print:border-slate-300">
                              <p className="text-xs font-semibold text-amber-300 print:text-black">
                                Coût réel estimé
                              </p>
                              <p className="text-sm font-bold text-white print:text-black">
                                {trueCostDisplay}
                              </p>
                              <p className="text-[11px] text-slate-400 print:text-slate-700">
                                Prix affiché ({fullReport.listedPriceEur.toLocaleString('fr-FR')} €) + {fullReport.workTypeLabel.toLowerCase()}.
                              </p>
                            </div>

                            <div className="rounded-lg bg-slate-950 p-3 border border-emerald-700/50 space-y-1 print:bg-slate-100 print:border-slate-300">
                              <p className="text-xs font-semibold text-emerald-300 print:text-black">
                                Prix cible recommandé
                              </p>
                              <p className="text-sm font-bold text-white print:text-black">
                                {targetPriceRange.displayText}
                              </p>
                              <p className="text-[11px] text-slate-400 print:text-slate-700">
                                {targetPriceRange.isCappedAtFloor
                                  ? `Plafonné à la valeur résiduelle minimale (${fullReport.residualFloorEur} €).`
                                  : 'Fourchette réaliste après déduction partielle des travaux.'}
                              </p>
                            </div>
                          </div>

                          <div className="rounded-lg bg-slate-950 p-3 border border-slate-800 space-y-2 print:hidden">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-semibold text-emerald-300">
                                Simulateur de négociation
                              </span>
                              <span className="font-mono text-slate-200">
                                Remise obtenue : <strong>-{simulatedDiscount.toLocaleString('fr-FR')} €</strong>
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={maxSimulatedDiscount}
                              step={50}
                              value={simulatedDiscount}
                              onChange={(e) => setSimulatedDiscount(Number(e.target.value))}
                              className="w-full accent-emerald-500 cursor-pointer"
                            />
                            <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-300">
                              <span>
                                Prix négocié (reporté sur attestation/LRAR) :{' '}
                                <strong className="text-white">
                                  {Math.max(0, fullReport.listedPriceEur - simulatedDiscount).toLocaleString('fr-FR')} €
                                </strong>
                              </span>
                              <span>
                                Coût réel final :{' '}
                                <strong className="text-emerald-300">
                                  {(
                                    Math.max(0, fullReport.listedPriceEur - simulatedDiscount) +
                                    fullReport.negotiationAdvice.suggestedDiscountLow
                                  ).toLocaleString('fr-FR')}{' '}
                                  €
                                </strong>
                              </span>
                            </div>
                          </div>
                        </>
                      )
                    )}

                    <div className="rounded-lg bg-slate-950 p-3 border border-slate-800 space-y-1 print:bg-slate-100 print:border-slate-300 print:break-inside-avoid">
                      <p className="text-xs font-semibold text-emerald-400 print:text-black">
                        Stratégie de négociation
                      </p>
                      <p className="text-xs text-slate-200 print:text-black">
                        {fullReport.negotiationAdvice.argumentSummary}
                      </p>
                      {fullReport.negotiationAdvice.repairScopeDetail && (
                        <p className="text-[11px] text-slate-400 print:text-slate-700">
                          {fullReport.negotiationAdvice.repairScopeDetail}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2 print:break-inside-avoid">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-emerald-400 print:text-black">
                          Message prêt à envoyer au vendeur
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyText(fullReport.sellerMessages[messageTone], 'seller')
                          }
                          className="text-xs px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer shrink-0 print:hidden"
                        >
                          {copiedKey === 'seller' ? 'Copié ✓' : 'Copier'}
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5 print:hidden">
                        <button
                          type="button"
                          onClick={() => setMessageTone('courtois')}
                          className={`text-xs px-2.5 py-1 rounded-lg border cursor-pointer ${
                            messageTone === 'courtois'
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                              : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          Courtois & curieux
                        </button>
                        <button
                          type="button"
                          onClick={() => setMessageTone('technique')}
                          className={`text-xs px-2.5 py-1 rounded-lg border cursor-pointer ${
                            messageTone === 'technique'
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                              : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          Factuel & technique
                        </button>
                        <button
                          type="button"
                          onClick={() => setMessageTone('negotiation')}
                          className={`text-xs px-2.5 py-1 rounded-lg border cursor-pointer ${
                            messageTone === 'negotiation'
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-semibold'
                              : 'bg-slate-950 text-slate-300 border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          Négociation douce
                        </button>
                      </div>

                      <pre className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-200 whitespace-pre-wrap print:bg-slate-100 print:text-black print:border-slate-300">
                        {fullReport.sellerMessages[messageTone]}
                      </pre>
                    </div>
                  </div>
                )}

                {(activeTab === 'inspection' || isPrinting) && (
                  <div className="space-y-4 print:pt-2">
                    <p className="hidden print:block text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1">
                      3. Check-list terrain ({checklistSummary.completed}/{checklistSummary.total})
                    </p>
                    <div className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2.5 print:bg-slate-100 print:border-slate-300">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`px-2.5 py-1 rounded-full border text-[11px] font-bold ${checklistSummary.verdictClass}`}
                        >
                          {checklistSummary.verdictLabel}
                        </span>
                        <span className="font-mono text-xs text-slate-300 print:text-black">
                          {checklistSummary.completed} / {checklistSummary.total} inspectés
                        </span>
                      </div>

                      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden flex print:bg-slate-200">
                        {checklistSummary.okPercent > 0 && (
                          <div
                            className="h-full bg-emerald-500 transition-all duration-300"
                            style={{ width: `${checklistSummary.okPercent}%` }}
                          />
                        )}
                        {checklistSummary.verifyPercent > 0 && (
                          <div
                            className="h-full bg-amber-400 transition-all duration-300"
                            style={{ width: `${checklistSummary.verifyPercent}%` }}
                          />
                        )}
                        {checklistSummary.defectPercent > 0 && (
                          <div
                            className="h-full bg-red-500 transition-all duration-300"
                            style={{ width: `${checklistSummary.defectPercent}%` }}
                          />
                        )}
                      </div>

                      <div className="flex flex-wrap gap-3 text-[11px] text-slate-400 print:text-black">
                        <span>OK : <strong className="text-emerald-300 print:text-black">{checklistSummary.okCount}</strong></span>
                        <span>Défauts : <strong className="text-red-300 print:text-black">{checklistSummary.defectCount}</strong></span>
                        <span>À vérifier : <strong className="text-amber-300 print:text-black">{checklistSummary.verifyCount}</strong></span>
                      </div>
                    </div>

                    <ul className="space-y-2.5 text-xs">
                      {fullReport.inspectionChecklist.map((item, idx) => {
                        const status = checklistStates[idx] ?? 'pending';
                        const statusPrintPrefix =
                          status === 'ok'
                            ? '[OK] '
                            : status === 'defect'
                              ? '[DÉFAUT] '
                              : status === 'verify'
                                ? '[À VÉRIFIER] '
                                : '[ ] ';
                        return (
                          <li
                            key={idx}
                            className="rounded-lg bg-slate-950 border border-slate-800 p-3 space-y-2 print:bg-slate-100 print:border-slate-300 print:break-inside-avoid"
                          >
                            <p
                              className={
                                status === 'ok'
                                  ? 'text-slate-300 line-through decoration-emerald-500/70 print:no-underline print:text-black'
                                  : 'text-slate-200 print:text-black'
                              }
                            >
                              <span className="hidden print:inline font-mono font-bold">
                                {statusPrintPrefix}
                              </span>
                              {item}
                            </p>
                            <div className="flex flex-wrap gap-1.5 print:hidden">
                              <button
                                type="button"
                                onClick={() => updateCheckStatus(idx, 'ok')}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                                  status === 'ok'
                                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                                }`}
                              >
                                OK ✓
                              </button>
                              <button
                                type="button"
                                onClick={() => updateCheckStatus(idx, 'defect')}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                                  status === 'defect'
                                    ? 'bg-red-500 text-slate-950 border-red-400'
                                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                                }`}
                              >
                                Défaut ✕
                              </button>
                              <button
                                type="button"
                                onClick={() => updateCheckStatus(idx, 'verify')}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                                  status === 'verify'
                                    ? 'bg-amber-400 text-slate-950 border-amber-300'
                                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                                }`}
                              >
                                À vérifier ?
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="space-y-1.5 print:break-inside-avoid">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-xs font-semibold text-slate-200 print:text-black">
                          Note rapide de visite (incluse dans le PDF)
                        </label>
                        {noteSaved && (
                          <span className="text-[11px] text-emerald-400 font-medium print:hidden">
                            Enregistré ✓
                          </span>
                        )}
                      </div>
                      <textarea
                        rows={3}
                        value={fieldNote}
                        onChange={(e) => handleFieldNoteChange(e.target.value)}
                        placeholder="Ex. Pneus avant à 40 %, petit bruit à froid, carnet complet jusqu'à 72 000 km..."
                        className="w-full rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-100 focus:outline-none focus:border-emerald-400 print:bg-slate-100 print:text-black print:border-slate-300"
                      />
                    </div>
                  </div>
                )}

                {(activeTab === 'achat' || isPrinting) && (
                  <div className="space-y-3 print:pt-2">
                    <p className="hidden print:block text-xs font-bold uppercase tracking-wider text-slate-900 border-b border-slate-300 pb-1">
                      4. Démarches Achat & Protection Litige
                    </p>
                    <div className="rounded-xl bg-slate-950 border border-amber-600/50 p-4 space-y-3 print:bg-white print:border-0 print:p-0 print:text-black">
                      <p className="text-xs font-bold uppercase tracking-wider text-amber-300 print:text-black">
                        Pack Achat Serein — Sécurité jour J & Protection Litige
                      </p>

                      <details open className="rounded-lg bg-slate-900/70 border border-slate-800 p-3 print:bg-slate-50 print:border-slate-300 print:break-inside-avoid">
                        <summary className="text-xs font-semibold text-slate-100 cursor-pointer list-none print:text-black">
                          1. Démarches cession (Cerfa 15776*02) & immatriculation
                        </summary>
                        <ol className="mt-2.5 list-decimal list-inside text-xs text-slate-300 space-y-1.5 print:text-black">
                          {fullReport.cerfaAndLitigationPack.cessionAndRegistrationSteps.map(
                            (step, idx) => (
                              <li key={idx}>{step}</li>
                            )
                          )}
                        </ol>
                      </details>

                      <details open={isPrinting} className="rounded-lg bg-slate-900/70 border border-slate-800 p-3 print:bg-slate-50 print:border-slate-300 print:break-inside-avoid">
                        <summary className="text-xs font-semibold text-emerald-300 cursor-pointer list-none print:text-black">
                          2. Check-list anti-fraude au paiement
                        </summary>
                        <ul className="mt-2.5 list-disc list-inside text-xs text-slate-300 space-y-1.5 print:text-black">
                          {fullReport.cerfaAndLitigationPack.paymentAntiFraudChecklist.map(
                            (rule, idx) => (
                              <li key={idx}>{rule}</li>
                            )
                          )}
                        </ul>
                      </details>

                      <details open={isPrinting} className="rounded-lg bg-slate-900/70 border border-slate-800 p-3 print:bg-slate-50 print:border-slate-300 print:break-inside-avoid">
                        <summary className="text-xs font-semibold text-emerald-300 cursor-pointer list-none print:text-black">
                          3. Attestation de transparence vendeur (à faire signer le jour J)
                        </summary>
                        <div className="mt-2.5 space-y-2">
                          <div className="flex justify-end print:hidden">
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  fullReport.cerfaAndLitigationPack.sellerTransparencyAttestation,
                                  'attestation'
                                )
                              }
                              className="text-xs px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
                            >
                              {copiedKey === 'attestation' ? 'Copié ✓' : 'Copier l’attestation'}
                            </button>
                          </div>
                          <pre className="rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-200 whitespace-pre-wrap break-words print:bg-slate-100 print:text-black print:border-slate-300">
                            {fullReport.cerfaAndLitigationPack.sellerTransparencyAttestation}
                          </pre>
                        </div>
                      </details>

                      <details open={isPrinting} className="rounded-lg bg-slate-900/70 border border-slate-800 p-3 print:bg-slate-50 print:border-slate-300 print:break-inside-avoid">
                        <summary className="text-xs font-semibold text-amber-300 cursor-pointer list-none print:text-black">
                          4. Modèle de Lettre Recommandée (LRAR — Litige / Vice caché)
                        </summary>
                        <div className="mt-2.5 space-y-2">
                          <div className="flex items-center justify-end gap-2 print:hidden">
                            <button
                              type="button"
                              onClick={() => setExpandLetter((prev) => !prev)}
                              className="text-xs px-2.5 py-1 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer"
                            >
                              {expandLetter ? 'Réduire' : 'Afficher tout'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText(
                                  fullReport.cerfaAndLitigationPack.registeredMailTemplate,
                                  'rar'
                                )
                              }
                              className="text-xs px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
                            >
                              {copiedKey === 'rar' ? 'Copié ✓' : 'Copier la lettre'}
                            </button>
                          </div>
                          <p className="text-[11px] text-amber-200/80 bg-amber-950/30 p-2 rounded border border-amber-800/40 print:bg-slate-100 print:text-black print:border-slate-300">
                            ⚠️ {fullReport.cerfaAndLitigationPack.litigationInformativeNote}
                          </p>
                          <pre
                            style={{ colorScheme: 'dark' }}
                            className={`rounded-lg bg-slate-950 border border-slate-800 p-3 text-xs text-slate-200 whitespace-pre-wrap break-words print:bg-slate-100 print:text-black print:border-slate-300 print:overflow-visible ${
                              expandLetter || isPrinting
                                ? 'overflow-visible'
                                : 'max-h-64 overflow-y-auto overflow-x-hidden'
                            }`}
                          >
                            {fullReport.cerfaAndLitigationPack.registeredMailTemplate}
                          </pre>
                        </div>
                      </details>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {evaluation && !hasOfficialDocData && (
          <form
            onSubmit={handleGenerateMagicLink}
            className="rounded-xl bg-slate-950 border border-slate-800 p-4 space-y-3 print:hidden"
          >
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                Chasseur de CT — Revenir quand le vendeur répond
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                {isPassActive
                  ? 'Pas encore le rapport Histovec ou le procès-verbal de contrôle technique ? Recevez un lien par email (avec votre Pass 30 jours conservé) pour ajouter le document dès réception.'
                  : 'Pas encore le rapport Histovec ou le procès-verbal de contrôle technique ? Recevez un lien par email (avec un message vendeur prêt à copier) pour relancer l’analyse dès réception.'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                🔒 Votre adresse e-mail et le rappel du véhicule servent uniquement à vous envoyer le lien de reprise et ne sont pas utilisés à d’autres fins.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="email"
                value={hunterEmail}
                onChange={(e) => setHunterEmail(e.target.value)}
                placeholder="votre.email@exemple.fr"
                className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-400"
              />
              <input
                type="text"
                value={hunterVehicle}
                onChange={(e) => setHunterVehicle(e.target.value)}
                placeholder="Véhicule visé (ex. Clio 4 0.9 TCe 2018)"
                className="rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-emerald-400"
              />
            </div>

            <button
              type="submit"
              disabled={loadingMagic}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 py-2 text-xs font-semibold text-emerald-300 transition cursor-pointer"
            >
              {loadingMagic ? 'Création du lien...' : 'Recevoir mon Magic Link de reprise'}
            </button>

            {magicUrl && (
              <div className="rounded-lg bg-slate-900 border border-emerald-700/50 p-3 space-y-2 text-xs">
                {magicEmailSent ? (
                  <p className="text-emerald-300 font-semibold">
                    Email envoyé à {hunterEmail} avec votre Magic Link.
                  </p>
                ) : (
                  <p className="text-emerald-300 font-semibold">Magic Link prêt :</p>
                )}
                {magicEmailError && (
                  <p className="text-amber-300">
                    Envoi email non effectué ({magicEmailError}). Vous pouvez utiliser le bouton ci-dessous :
                  </p>
                )}
                {IS_DEV && (
                  <p className="font-mono break-all text-slate-300">{magicUrl}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyText(magicUrl, 'magic')}
                    className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-100 cursor-pointer"
                  >
                    {copiedKey === 'magic' ? 'Lien copié ✓' : 'Copier le lien'}
                  </button>
                  <a
                    href={magicUrl}
                    className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold"
                  >
                    Ouvrir le lien de reprise
                  </a>
                </div>
              </div>
            )}
          </form>
        )}

        {extraction && IS_DEV && (
          <details className="rounded-xl bg-slate-950 border border-slate-800 p-3 print:hidden">
            <summary className="text-xs font-semibold text-slate-400 cursor-pointer">
              Voir les données techniques extraites (JSON — développement uniquement)
            </summary>
            <pre
              style={{ colorScheme: 'dark' }}
              className="mt-2 max-h-72 overflow-auto rounded bg-slate-900 p-3 text-xs text-slate-200"
            >
              {JSON.stringify(extraction, null, 2)}
            </pre>
          </details>
        )}

        <footer className="pt-2 border-t border-slate-800 text-[11px] text-slate-400 print:text-black print:border-slate-300">
          {fullReport?.legalDisclaimers.notAnExpertNotice ??
            'Outil d’aide à la décision basé sur l’analyse automatisée de données et documents fournis. Ne constitue pas une expertise automobile au sens de l’article L. 326-1 du Code de la route.'}
        </footer>
      </div>

      {evaluation && !isUnlocked && fullReport && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 border-t border-slate-800 px-4 py-2.5 flex items-center justify-between gap-3 print:hidden">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] text-slate-400 truncate">Pass 30 jours</p>
            <p className="text-sm font-bold text-white">{totalPrice} €</p>
          </div>
          <a
            href="#paywall-card"
            className="shrink-0 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-4 py-2 text-xs transition"
          >
            Débloquer le rapport — {totalPrice} €
          </a>
        </div>
      )}

      {evaluation && isUnlocked && fullReport && (
        <div className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-slate-950/95 backdrop-blur border-t border-slate-800 px-4 py-2.5 flex items-center justify-between gap-3 print:hidden">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-100 truncate">
              {fullReport.vehicleTitle}
            </p>
            <p className="text-[11px] text-slate-400">
              Score :{' '}
              <strong>
                {evaluation.incompleteData ? 'À compléter' : `${effectiveScoreRisque}/100`}
              </strong>
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold px-3 py-1.5 text-xs transition cursor-pointer"
            >
              PDF
            </button>
            <button
              type="button"
              onClick={() => {
                setResult(null);
                setExtraNotes('');
                setListedPriceInput('');
                setHunterVehicle('');
                resetAnalysisStates();
              }}
              className="rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 font-semibold px-3 py-1.5 text-xs transition cursor-pointer"
            >
              + Autre
            </button>
          </div>
        </div>
      )}
    </main>
  );
}