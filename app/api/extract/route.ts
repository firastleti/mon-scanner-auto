import { NextResponse } from 'next/server';
import type { VehicleExtraction } from '@/lib/geminiExtractor';

const GEMINI_MODEL = process.env.GEMINI_EXTRACT_MODEL || 'gemini-3.5-flash-lite';

function buildExtractionPrompt(extraNotes?: string, pdfText?: string): string {
  const parts: string[] = [
    'Tu es un expert en analyse de véhicules d’occasion en France.',
    'Extrais les informations du véhicule et retourne UNIQUEMENT un objet JSON valide (sans markdown ```json, sans commentaire autour).',
    'Sois très tolérant aux fautes d’orthographe, abréviations et écritures phonétiques du texte libre (ex. "boîte a gang" = boîte à gants, "baterie" = batterie, "leve vitre" = lève-vitre, "pot dechapement ya un trou" = échappement percé, "joint de culasse", "marche arriere").',
    'Identifie la génération et motorisation exacte si possible sans répéter le nom du modèle (ex. "1.4 essence 60 ch atmosphérique", "1.7 CDTI 100 ch (Z17DTH)", "1.2 PureTech 110").',
    'Dans "defauts_texte_libre", liste chaque défaut, panne ou pièce à prévoir mentionné dans la description ou les notes (hors pièces déjà remplacées/neuves), avec une estimation réaliste en euros (cout_indep_estime et cout_concession_estime).',
    'Dans "points_vigilance_modele", fournis exactement 3 points de vigilance techniques ou documentaires spécifiques à ce modèle, à sa génération et à sa motorisation exacte :',
    '- Ne mentionne jamais de turbo sur un moteur atmosphérique, ni de voyant OBD2 moderne sur un véhicule d’avant 2001.',
    '- Ne mentionne pas de FAP sur les Diesel Euro 4 qui n’en sont pas équipés de série (ex. Opel Meriva A 1.7 CDTI 100 ch Z17DTH), et distingue bien les systèmes d’injection selon la génération exacte (ex. Bosch sur Z17DTH 100 ch vs Denso sur 110/125 ch, colonne de direction assistée électrique EPS sur Meriva A).',
    'Schéma JSON attendu :',
    JSON.stringify(
      {
        marque: 'string | null',
        modele: 'string | null',
        motorisation_texte: 'string | null',
        cnit: 'string | null',
        vin: 'string | null',
        mois_mec: 'number | null (1..12)',
        annee_mec: 'number | null (ex. 2008)',
        kilometrage_km: 'number | null',
        norme_euro: 'string | null',
        releves_kilometrage: [{ source: 'string', date: 'string | null', km: 'number' }],
        entretien_mentions: [
          {
            element: 'distribution | courroie | chaine | crepine | injecteur | turbo | adblue | autre',
            statut: 'fait_avec_facture | fait_declare | a_prevoir | defaut_signale | inconnu',
            detail: 'string',
          },
        ],
        defauts_utac: [
          {
            code: 'string | null',
            libelle: 'string',
            gravite: 'mineure | majeure | critique',
          },
        ],
        defauts_texte_libre: [
          {
            intitule: 'string',
            categorie: 'moteur | transmission | freinage_liaison | electrique | carrosserie | autre',
            gravite_estimee: 'faible | moyenne | elevee',
            cout_indep_estime: 'number',
            cout_concession_estime: 'number',
          },
        ],
        points_vigilance_modele: [
          {
            titre: 'string',
            detail: 'string',
          },
        ],
        confidence: {
          motorisation: 'high | low',
          cnit: 'high | low',
          vin: 'high | low',
          date_mec: 'high | low',
          kilometrage: 'high | low',
        },
      },
      null,
      2
    ),
  ];

  if (extraNotes?.trim()) {
    parts.push(`\nTexte annonce / notes utilisateur :\n${extraNotes.trim()}`);
  }
  if (pdfText?.trim()) {
    parts.push(`\nTexte extrait du PDF :\n${pdfText.trim().slice(0, 12000)}`);
  }

  return parts.join('\n');
}

function parseJsonResponse(rawText: string): VehicleExtraction {
  const trimmed = rawText.trim();
  const withoutFences = trimmed
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = withoutFences.indexOf('{');
  const lastBrace = withoutFences.lastIndexOf('}');
  const jsonCandidate =
    firstBrace !== -1 && lastBrace !== -1
      ? withoutFences.slice(firstBrace, lastBrace + 1)
      : withoutFences;

  const parsed = JSON.parse(jsonCandidate) as Partial<VehicleExtraction>;

  return {
    marque: typeof parsed.marque === 'string' ? parsed.marque : null,
    modele: typeof parsed.modele === 'string' ? parsed.modele : null,
    motorisation_texte:
      typeof parsed.motorisation_texte === 'string' ? parsed.motorisation_texte : null,
    cnit: typeof parsed.cnit === 'string' ? parsed.cnit : null,
    vin: typeof parsed.vin === 'string' ? parsed.vin : null,
    mois_mec: typeof parsed.mois_mec === 'number' ? parsed.mois_mec : null,
    annee_mec: typeof parsed.annee_mec === 'number' ? parsed.annee_mec : null,
    kilometrage_km: typeof parsed.kilometrage_km === 'number' ? parsed.kilometrage_km : null,
    norme_euro: typeof parsed.norme_euro === 'string' ? parsed.norme_euro : null,
    releves_kilometrage: Array.isArray(parsed.releves_kilometrage)
      ? parsed.releves_kilometrage
      : [],
    entretien_mentions: Array.isArray(parsed.entretien_mentions)
      ? parsed.entretien_mentions
      : [],
    defauts_utac: Array.isArray(parsed.defauts_utac) ? parsed.defauts_utac : [],
    defauts_texte_libre: Array.isArray(parsed.defauts_texte_libre)
      ? parsed.defauts_texte_libre.slice(0, 10)
      : [],
    points_vigilance_modele: Array.isArray(parsed.points_vigilance_modele)
      ? parsed.points_vigilance_modele.slice(0, 3)
      : [],
    confidence: {
      motorisation: parsed.confidence?.motorisation === 'low' ? 'low' : 'high',
      cnit: parsed.confidence?.cnit === 'low' ? 'low' : 'high',
      vin: parsed.confidence?.vin === 'low' ? 'low' : 'high',
      date_mec: parsed.confidence?.date_mec === 'low' ? 'low' : 'high',
      kilometrage: parsed.confidence?.kilometrage === 'low' ? 'low' : 'high',
    },
  };
}

export async function POST(req: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'Clé GEMINI_API_KEY manquante côté serveur.' },
        { status: 500 }
      );
    }

    const body = (await req.json()) as {
      imageDataUrl?: string;
      pdfText?: string;
      extraNotes?: string;
    };

    const prompt = buildExtractionPrompt(body.extraNotes, body.pdfText);
    const contentParts: Array<Record<string, unknown>> = [{ text: prompt }];

    if (body.imageDataUrl) {
      const match = body.imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (match) {
        contentParts.push({
          inline_data: {
            mime_type: match[1],
            data: match[2],
          },
        });
      }
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    const geminiRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: contentParts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    const geminiData = await geminiRes.json();
    if (!geminiRes.ok) {
      return NextResponse.json(
        {
          error:
            geminiData?.error?.message ||
            `Erreur API Gemini (HTTP ${geminiRes.status})`,
        },
        { status: 502 }
      );
    }

    const rawText: string | undefined =
      geminiData?.candidates?.[0]?.content?.parts?.[0]?.text;

    if (!rawText) {
      return NextResponse.json(
        { error: 'Réponse Gemini vide lors de l’extraction.' },
        { status: 502 }
      );
    }

    const extraction = parseJsonResponse(rawText);
    return NextResponse.json({ extraction }, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erreur lors de l’extraction du véhicule.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}