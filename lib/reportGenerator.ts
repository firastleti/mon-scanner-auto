import type { ModelVigilancePoint, VehicleExtraction } from './geminiExtractor';
import type { EngineEvaluationResult } from './engineRules';

export type SellerMessageTone = 'courtois' | 'technique' | 'negotiation';

export interface CerfaAndLitigationPack {
  cessionAndRegistrationSteps: string[];
  paymentAntiFraudChecklist: string[];
  sellerTransparencyAttestation: string;
  registeredMailTemplate: string;
  litigationInformativeNote: string;
}

export interface FullVehicleReport {
  vehicleTitle: string;
  hunterVehicleLabel: string;
  generatedAt: string;
  executiveSummary: string;
  listedPriceEur: number | null;
  effectiveContractPriceEur: number | null;
  isBudgetSegment: boolean;
  workTypeLabel: 'Travaux correctifs à prévoir' | 'Travaux préventifs estimés';
  lowChannelLabel: string;
  highChannelLabel: string;
  residualFloorEur: number;
  maxRealisticDiscountEur: number;
  truePurchaseCostLow: number | null;
  truePurchaseCostHigh: number | null;
  modelVigilancePoints: ModelVigilancePoint[];
  negotiationAdvice: {
    suggestedDiscountLow: number;
    suggestedDiscountHigh: number;
    targetPriceLow: number | null;
    targetPriceHigh: number | null;
    isCappedAtResidualFloor: boolean;
    argumentSummary: string;
    repairScopeDetail: string;
  };
  inspectionChecklist: string[];
  sellerMessages: Record<SellerMessageTone, string>;
  cerfaAndLitigationPack: CerfaAndLitigationPack;
  legalDisclaimers: {
    notAnExpertNotice: string;
    withdrawalWaiverText: string;
  };
}

export function extractPriceFromText(rawText?: string): number | null {
  if (!rawText) return null;
  const matches = Array.from(
    rawText.matchAll(/(\d{1,3}(?:[\s\u00a0\u202f]\d{3})+|\d{3,6})\s*(?:€|eur\b)/gi)
  );
  for (const m of matches) {
    const cleaned = Number(m[1].replace(/[\s\u00a0\u202f]/g, ''));
    if (!Number.isNaN(cleaned) && cleaned >= 100 && cleaned <= 250000) {
      return cleaned;
    }
  }
  return null;
}

function formatCleanMotorLabel(
  marque: string | null,
  modele: string | null,
  motorisationTexte: string | null
): string {
  const baseMotor = motorisationTexte ?? 'motorisation indiquée';
  const modelClean = (modele ?? '').trim();
  const brandClean = (marque ?? '').trim();
  if (!modelClean) return baseMotor;

  const escapedModel = modelClean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const withoutModelPrefix = baseMotor
    .replace(new RegExp(`^(?:${brandClean}\\s+)?${escapedModel}\\s*[-—:]?\\s*`, 'i'), '')
    .trim();

  return withoutModelPrefix || baseMotor;
}

function buildFallbackModelVigilance(
  extraction: VehicleExtraction,
  hasTurbo: boolean
): ModelVigilancePoint[] {
  const label = `${extraction.marque ?? 'Ce modèle'} ${extraction.modele ?? ''}`.trim();
  return [
    {
      titre: 'Périodicité de distribution & factures',
      detail: `Vérifiez sur facture la date et le kilométrage du dernier remplacement de distribution (courroie ou chaîne selon version) sur ${label}.`,
    },
    {
      titre: 'Corrosion structurelle & châssis',
      detail:
        'Inspectez les bas de caisse, passages de roues, plancher et points de cric pour écarter toute corrosion perforante.',
    },
    {
      titre: hasTurbo
        ? 'Suralimentation, dépollution & injection'
        : 'Allumage, boîte de vitesses & liaisons au sol',
      detail: hasTurbo
        ? 'Contrôlez l’absence de jeu/sifflement turbo, l’état de la ligne d’échappement et la régularité des vidanges.'
        : 'Vérifiez la souplesse de passage des vitesses, la régularité du ralenti et l’état des amortisseurs/rotules.',
    },
  ];
}

export function buildFullReport(
  extraction: VehicleExtraction,
  evaluation: EngineEvaluationResult,
  sourceNotes?: string,
  manualPriceEur?: number | null,
  scoreOverride?: number,
  negotiatedPriceOverride?: number | null,
  hasVinCriticalDefect?: boolean
): FullVehicleReport {
  const marque = extraction.marque ?? 'Véhicule';
  const modele = extraction.modele ?? '';
  const motor = formatCleanMotorLabel(
    extraction.marque,
    extraction.modele,
    extraction.motorisation_texte
  );
  const mec = extraction.annee_mec
    ? extraction.mois_mec
      ? `${String(extraction.mois_mec).padStart(2, '0')}/${extraction.annee_mec}`
      : `${extraction.annee_mec}`
    : 'année indiquée';
  const kmText =
    typeof extraction.kilometrage_km === 'number'
      ? `${extraction.kilometrage_km.toLocaleString('fr-FR')} km`
      : 'kilométrage indiqué';

  const vehicleTitle = `${marque} ${modele} — ${motor} (${mec}, ${kmText})`.trim();
  const shortVehicleLabel = `${marque} ${modele} (${mec}, ${kmText})`.trim();
  const hunterVehicleLabel = `${marque} ${modele} (${extraction.annee_mec ?? mec}, ${kmText})`.trim();

  const displayedScore =
    typeof scoreOverride === 'number' ? scoreOverride : evaluation.scoreRisque;

  const effectiveVerdict =
    evaluation.incompleteData
      ? 'DONNEES_INCOMPLETES'
      : hasVinCriticalDefect || displayedScore >= 60
        ? 'RISQUE_ELEVE'
        : displayedScore >= 30 || evaluation.alerts.length > 0
          ? 'VIGILANCE'
          : 'FAVORABLE';

  const listedPriceEur =
    typeof manualPriceEur === 'number' && manualPriceEur > 0
      ? manualPriceEur
      : extractPriceFromText(sourceNotes);

  const effectiveContractPriceEur =
    typeof negotiatedPriceOverride === 'number' && negotiatedPriceOverride > 0
      ? negotiatedPriceOverride
      : listedPriceEur;

  const isBudgetSegment =
    (listedPriceEur !== null && listedPriceEur < 3000) ||
    (typeof extraction.annee_mec === 'number' && extraction.annee_mec <= 2008);

  const suggestedDiscountLow = isBudgetSegment
    ? evaluation.estimatedRepairCost.diyOrUsedParts
    : evaluation.estimatedRepairCost.independant;
  const suggestedDiscountHigh = isBudgetSegment
    ? evaluation.estimatedRepairCost.independant
    : evaluation.estimatedRepairCost.concession;

  const workTypeLabel: FullVehicleReport['workTypeLabel'] = evaluation.hasCorrectiveWork
    ? 'Travaux correctifs à prévoir'
    : 'Travaux préventifs estimés';

  const lowChannelLabel = isBudgetSegment
    ? 'Pièces / auto-réparation'
    : 'Garagiste indépendant';
  const highChannelLabel = isBudgetSegment
    ? 'Garagiste indépendant'
    : 'Concession';

  const truePurchaseCostLow =
    listedPriceEur !== null ? listedPriceEur + suggestedDiscountLow : null;
  const truePurchaseCostHigh =
    listedPriceEur !== null ? listedPriceEur + suggestedDiscountHigh : null;

  const residualFloorEur = evaluation.isNonRunning
    ? 200
    : evaluation.hasInvalidOrMissingCt
      ? 300
      : 450;

  const maxRealisticDiscountEur =
    listedPriceEur !== null ? Math.max(0, listedPriceEur - residualFloorEur) : 2500;

  let targetPriceLow: number | null = null;
  let targetPriceHigh: number | null = null;
  let isCappedAtResidualFloor = false;

  if (listedPriceEur !== null && suggestedDiscountHigh > 0) {
    const rawHigh = listedPriceEur - Math.round(suggestedDiscountLow * 0.8);
    const rawLow = listedPriceEur - Math.round(suggestedDiscountHigh * 0.8);
    targetPriceHigh = Math.max(residualFloorEur, rawHigh);
    targetPriceLow = Math.max(residualFloorEur, rawLow);
    if (targetPriceLow > targetPriceHigh) {
      targetPriceLow = targetPriceHigh;
    }
    isCappedAtResidualFloor =
      targetPriceLow === residualFloorEur && targetPriceHigh === residualFloorEur;
  }

  const aiPoints = Array.isArray(extraction.points_vigilance_modele)
    ? extraction.points_vigilance_modele.filter(
        (p) => p && typeof p.titre === 'string' && typeof p.detail === 'string'
      )
    : [];

  const modelVigilancePoints =
    aiPoints.length >= 2
      ? aiPoints.slice(0, 3)
      : buildFallbackModelVigilance(extraction, evaluation.hasTurboOrForcedInduction);

  const executiveSummary = hasVinCriticalDefect
    ? `ALERTE BLOQUANTE (score ${displayedScore}/100) : une non-concordance du numéro de série (VIN) a été relevée. N’achetez pas ce véhicule tant que l’identification officielle n’est pas éclaircie (risque de véhicule maquillé ou litige administratif grave).`
    : effectiveVerdict === 'DONNEES_INCOMPLETES'
      ? `Données trop partielles pour poser un diagnostic fiable. Ajoutez la motorisation, la date de mise en circulation, le kilométrage ou un document (carte grise, contrôle technique, Histovec) pour affiner l’analyse.`
      : effectiveVerdict === 'RISQUE_ELEVE'
        ? `Dossier à fort niveau de vigilance (score ${displayedScore}/100). Des éléments techniques ou documentaires nécessitent une vérification stricte des preuves d’entretien et une marge de négociation avant tout engagement.`
        : effectiveVerdict === 'VIGILANCE'
          ? suggestedDiscountHigh > 0
            ? `Dossier nécessitant de la vigilance (score ${displayedScore}/100). Le véhicule présente des points à contrôler ou à chiffrer avant achat, particulièrement sur la remise à niveau estimée.`
            : `Dossier nécessitant de la vigilance (score ${displayedScore}/100). Vérifiez attentivement les points d’attention administratifs, l’historique d’entretien et l’état général lors de la visite.`
          : `Dossier globalement favorable (score ${displayedScore}/100) sur les éléments analysés, sous réserve de vérifier les documents officiels et l’historique d’entretien.`;

  const severeDamageTail = evaluation.hasTurboOrForcedInduction
    ? 'En cas d’encrassement avancé ou de casse moteur/turbo, les frais réels peuvent être nettement supérieurs.'
    : 'En cas d’avarie moteur interne ou de corrosion structurelle découverte au démontage, les frais réels peuvent être nettement supérieurs.';

  const repairScopeDetail =
    suggestedDiscountHigh > 0
      ? `L’estimation couvre la remise à niveau (${lowChannelLabel.toLowerCase()} : ${suggestedDiscountLow.toLocaleString(
          'fr-FR'
        )} € ; ${highChannelLabel.toLowerCase()} : ${suggestedDiscountHigh.toLocaleString(
          'fr-FR'
        )} €). ${severeDamageTail}`
      : '';

  let argumentSummary =
    'Aucun poste de réparation majeur chiffré automatiquement à ce stade ; basez votre négociation sur l’état réel constaté lors de l’essai, l’usure des consommables (pneus, freins) et l’historique des factures.';

  if (suggestedDiscountHigh > 0) {
    if (listedPriceEur !== null && isCappedAtResidualFloor) {
      argumentSummary =
        maxRealisticDiscountEur > 0
          ? `À ${listedPriceEur.toLocaleString(
              'fr-FR'
            )} €, le tarif intègre déjà l’état du véhicule : la marge de négociation réaliste est limitée à ${maxRealisticDiscountEur.toLocaleString(
              'fr-FR'
            )} € (prix cible plancher ~${residualFloorEur} €). Au-delà, l’opération n’est rentable que si vous réalisez les réparations vous-même.`
          : `À ${listedPriceEur.toLocaleString(
              'fr-FR'
            )} €, le véhicule est déjà au niveau de sa valeur plancher (~${residualFloorEur} €) ; l’achat ne se justifie que pour pièces ou auto-réparation à moindre coût.`;
    } else if (isBudgetSegment && listedPriceEur !== null && listedPriceEur <= 1500) {
      const cappedLow = Math.min(suggestedDiscountLow, maxRealisticDiscountEur);
      const cappedHigh = Math.min(suggestedDiscountHigh, maxRealisticDiscountEur);
      argumentSummary = `À ${listedPriceEur.toLocaleString(
        'fr-FR'
      )} €, le tarif tient déjà compte de l’âge du véhicule, mais vous pouvez viser une baisse de ${cappedLow.toLocaleString(
        'fr-FR'
      )} € à ${cappedHigh.toLocaleString(
        'fr-FR'
      )} € (sans descendre sous la valeur plancher ~${residualFloorEur} €) pour couvrir les pièces à remplacer.`;
    } else {
      argumentSummary = `Visez une remise ou prise en charge entre ${suggestedDiscountLow.toLocaleString(
        'fr-FR'
      )} € (${lowChannelLabel.toLowerCase()}) et ${suggestedDiscountHigh.toLocaleString(
        'fr-FR'
      )} € (${highChannelLabel.toLowerCase()}) pour couvrir les travaux à prévoir et sécuriser votre budget.`;
    }
  }

  const isPreObd2Petrol =
    typeof extraction.annee_mec === 'number' &&
    extraction.annee_mec < 2001 &&
    !evaluation.hasTurboOrForcedInduction;

  const roadTestCheck = evaluation.isNonRunning
    ? 'Véhicule non roulant : ne pas compter sur un essai routier — vérifier si le moteur démarre, tourne rond au ralenti sans fumée excessive et identifier la cause exacte de l’immobilisation.'
    : isPreObd2Petrol
      ? 'Lors de l’essai routier : tester le freinage en ligne droite, l’absence de vibrations au volant, le passage souple des rapports et la stabilité du ralenti à chaud.'
      : 'Lors de l’essai routier : tester le freinage en ligne droite, l’absence de vibrations au volant, le passage des rapports et l’absence de voyant moteur/antipollution.';

  const baseChecklist: string[] = [
    'Vérifier la concordance stricte entre le VIN / numéro de série sur le pare-brise ou châssis, la carte grise et le rapport Histovec.',
    'Exiger l’intégralité des factures d’entretien datées et kilométrées (pièces et main-d’œuvre) ainsi que les procès-verbaux de contrôle technique.',
    'À froid (moteur non démarré avant votre arrivée), tirer la jauge pour contrôler le niveau et l’aspect de l’huile, et écouter le démarrage sans fumée ni claquement.',
    'Contrôler l’état des pneus (usure régulière), des disques/plaquettes de frein, de la carrosserie (alignement, corrosion des bas de caisse) et tester les équipements électriques.',
    roadTestCheck,
  ];

  const inspectionChecklist = [...baseChecklist, ...evaluation.dynamicChecklistItems];

  if (evaluation.matchedEngine?.id === 'psa_1_2_puretech_eb2') {
    inspectionChecklist.push(
      '1.2 PureTech : ouvrir le bouchon de remplissage d’huile et observer la courroie à la lampe du téléphone — si elle est craquelée, gonflée ou effilochée, passez votre chemin. Contrôlez aussi le niveau d’huile à froid et les factures datées/kilométrées (norme d’huile et périodicité).'
    );
  }

  if (evaluation.mileageCheck.status === 'suspicious_low') {
    inspectionChecklist.push(
      'Cohérence kilométrique : croiser chaque relevé kilométrique avec les dates des contrôles techniques et factures d’entretien.'
    );
  }

  const hasMileageReadings =
    Array.isArray(extraction.releves_kilometrage) && extraction.releves_kilometrage.length > 0;
  const hasUtacDefects =
    Array.isArray(extraction.defauts_utac) && extraction.defauts_utac.length > 0;

  const docRequests: string[] = [];
  if (!hasMileageReadings) {
    docRequests.push('le rapport Histovec complet');
  }
  if (!hasUtacDefects) {
    docRequests.push(
      evaluation.hasExplicitInvalidCt
        ? 'le dernier procès-verbal de contrôle technique (même en contre-visite)'
        : 'le dernier contrôle technique'
    );
  }
  docRequests.push('les factures d’entretien');

  const docsPhrase = docRequests.join(', ').replace(/, ([^,]*)$/, ' et $1');

  const specificQuestionsTail =
    evaluation.sellerQuestions.length > 0
      ? ` Par ailleurs : ${evaluation.sellerQuestions.slice(0, 2).join(' ')}`
      : '';

  const primaryRiskFocus = evaluation.matchedEngine
    ? ` — notamment concernant ${evaluation.matchedEngine.label.toLowerCase()}`
    : evaluation.alerts.length > 0
      ? ` — notamment sur les points d’attention relevés`
      : '';

  const courtois = `Bonjour, je suis intéressé par votre ${shortVehicleLabel}. Avant de me déplacer pour voir le véhicule, pourriez-vous me transmettre ${docsPhrase} ?${specificQuestionsTail} Merci beaucoup pour votre retour.`;

  const technique = `Bonjour, au sujet de votre ${shortVehicleLabel}${primaryRiskFocus}, pouvez-vous me confirmer l’historique d’entretien complet (dates, kilométrages et factures détaillées), me partager ${
    !hasMileageReadings ? 'le rapport Histovec ainsi que ' : ''
  }${
    evaluation.hasExplicitInvalidCt
      ? 'le dernier procès-verbal de contrôle technique (même en contre-visite)'
      : 'le dernier contrôle technique'
  } ?${specificQuestionsTail}`;

  const proposedTarget =
    targetPriceHigh !== null ? `${targetPriceHigh.toLocaleString('fr-FR')} €` : null;

  const negotiation =
    suggestedDiscountHigh > 0
      ? `Bonjour, après étude du dossier de votre ${shortVehicleLabel}, j’anticipe environ ${suggestedDiscountLow.toLocaleString(
          'fr-FR'
        )} € à ${suggestedDiscountHigh.toLocaleString(
          'fr-FR'
        )} € de frais de remise à niveau à prévoir. Seriez-vous ouvert à ${
          proposedTarget ? `une proposition autour de ${proposedTarget}` : 'une proposition ajustée'
        } si la transaction se conclut rapidement ?`
      : `Bonjour, après revue des éléments disponibles pour votre ${shortVehicleLabel}, je souhaite m’assurer de l’absence de frais proches sur l’entretien courant. Seriez-vous disponible pour un échange rapide afin d’affiner ensemble une offre ferme ?`;

  const cessionAndRegistrationSteps: string[] = [
    'Avant le paiement : exiger un certificat de non-gage / situation administrative récent et vérifier l’identité du vendeur sur la carte grise.',
    'Le jour de la vente : remplir ensemble le formulaire Cerfa n° 15776*02 (déclaration de cession) en deux exemplaires, barrer la carte grise avec la mention "Vendu le [date] à [heure]" et signer.',
    'Code de cession : demander au vendeur le code de cession remis après l’enregistrement de la cession (ou vérifier l’enregistrement sur France Titres / ANTS).',
    'Immatriculation : effectuer la demande de certificat d’immatriculation à votre nom dans un délai d’1 mois maximum avec justificatif d’identité, justificatif de domicile, assurance et procès-verbal de contrôle technique valide (< 6 mois, ou en contre-visite < 2 mois).',
  ];

  const paymentAntiFraudChecklist: string[] = [
    'Ne jamais verser d’acompte avant d’avoir vu physiquement le véhicule, la carte grise originale et la pièce d’identité du vendeur.',
    'Vérifier que le titulaire du compte bancaire (RIB) ou du chèque correspond exactement au nom inscrit sur la carte grise.',
    'Privilégier un virement bancaire instantané le jour J devant le vendeur (ou le paiement sécurisé Leboncoin) plutôt que des espèces au-delà de 1 000 €.',
    'En cas de chèque de banque : vérifier l’authenticité en appelant le numéro officiel de l’agence (trouvé par vous-même, jamais celui inscrit sur le chèque) aux heures d’ouverture.',
  ];

  const attestationPriceText =
    effectiveContractPriceEur !== null
      ? `${effectiveContractPriceEur.toLocaleString('fr-FR')} €`
      : '[Prix convenu en €]';

  const attestationVinText = extraction.vin ? extraction.vin : '[Numéro VIN]';

  const knownDefectsText =
    evaluation.declaredDefectsSummary.length > 0
      ? evaluation.declaredDefectsSummary.join(' ; ')
      : '[Lister ou indiquer « Aucun défaut connu à ce jour »]';

  const sellerTransparencyAttestation = `ATTESTATION DE TRANSPARENCE — VENTE DE VÉHICULE D’OCCASION

Véhicule : ${vehicleTitle}
Immatriculation : [Numéro d’immatriculation] — VIN : ${attestationVinText}
Date de la vente : [Date] — Prix convenu : ${attestationPriceText}

Je soussigné(e) [Prénom Nom du vendeur], vendeur du véhicule désigné ci-dessus, déclare sur l’honneur :
1. Que le kilométrage affiché au compteur (${kmText}) est sincère à ma connaissance.
2. Que le véhicule n’a pas subi de sinistre grave non déclaré (VGE / VEI / marbre).
3. Concernant l’entretien majeur (distribution / courroie / chaîne / embrayage) : [Préciser : remplacé le ... à ... km avec facture / à prévoir par l’acheteur].
4. Défauts connus et portés à la connaissance de l’acheteur ce jour : ${knownDefectsText}.

Fait en deux exemplaires à [Ville], le [Date].

Signature du vendeur : __________________________
Signature de l’acheteur : ________________________`;

  const registeredMailTemplate = `Objet : Réclamation relative à l’achat du véhicule ${vehicleTitle} — Lettre recommandée avec avis de réception

Madame, Monsieur [Nom du vendeur],

En date du [Date d’achat], je me suis porté(e) acquéreur auprès de vous du véhicule ${vehicleTitle} (immatriculé [Numéro d’immatriculation] / VIN : ${attestationVinText}), au prix de ${attestationPriceText}.

À la suite de l’achat / des contrôles effectués, j’ai constaté la situation suivante : [Décrire précisément le problème constaté, les symptômes, la date d’apparition et le kilométrage actuel].

Ces éléments n’avaient pas été portés à ma connaissance de manière claire avant la transaction et affectent l’usage normal ou la valeur du véhicule (notamment au regard des dispositions des articles 1641 et suivants du Code civil relatives à la garantie des vices cachés, ou de l’obligation de délivrance conforme).

Je vous joins à ce courrier : [Lister les pièces jointes : copie de la carte grise, certificat de cession Cerfa, devis/facture de diagnostic ou réparation, photos/relevés].

En conséquence, je vous mets en demeure de me faire connaître sous un délai de [15 jours — adapter selon la situation] votre proposition amiable (prise en charge des réparations estimées à [Montant] €, réduction du prix ou résolution de la vente). À défaut de retour satisfaisant dans ce délai, je me réserve le droit de saisir mon assurance protection juridique et les juridictions compétentes.

Veuillez agréer, Madame, Monsieur, l’expression de mes salutations distinguées.

[Prénom Nom]
[Adresse postale]
[Téléphone / Email]
[Signature]`;

  const ageCaveat =
    typeof extraction.annee_mec === 'number' && extraction.annee_mec <= 2008
      ? ' Attention : sur un véhicule ancien à petit budget (ou vendu avec défauts déclarés), les tribunaux apprécient strictement la notion de vice caché au regard de la vétusté normale et du prix payé.'
      : '';

  const litigationInformativeNote = `Note informative (à ne pas inclure dans le courrier) : Ce modèle est fourni à titre purement documentaire et ne constitue pas un conseil juridique personnalisé. En matière de vice caché, la charge de la preuve (constat, diagnostic ou expertise contradictoire) est déterminante ; rapprochez-vous de votre protection juridique ou d’un avocat avant envoi.${ageCaveat}`;

  return {
    vehicleTitle,
    hunterVehicleLabel,
    generatedAt: new Date().toISOString(),
    executiveSummary,
    listedPriceEur,
    effectiveContractPriceEur,
    isBudgetSegment,
    workTypeLabel,
    lowChannelLabel,
    highChannelLabel,
    residualFloorEur,
    maxRealisticDiscountEur,
    truePurchaseCostLow,
    truePurchaseCostHigh,
    modelVigilancePoints,
    negotiationAdvice: {
      suggestedDiscountLow,
      suggestedDiscountHigh,
      targetPriceLow,
      targetPriceHigh,
      isCappedAtResidualFloor,
      argumentSummary,
      repairScopeDetail,
    },
    inspectionChecklist,
    sellerMessages: {
      courtois,
      technique,
      negotiation,
    },
    cerfaAndLitigationPack: {
      cessionAndRegistrationSteps,
      paymentAntiFraudChecklist,
      sellerTransparencyAttestation,
      registeredMailTemplate,
      litigationInformativeNote,
    },
    legalDisclaimers: {
      notAnExpertNotice:
        'Outil d’aide à la décision fondé sur l’analyse automatisée de données et documents fournis. Ne constitue en aucun cas une expertise automobile réglementée au sens de l’article L. 326-1 du Code de la route.',
      withdrawalWaiverText:
        'Je demande l’exécution immédiate de la prestation numérique et renonce expressément à mon droit de rétractation de 14 jours conformément à l’article L. 221-28 13° du Code de la consommation.',
    },
  };
}