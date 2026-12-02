import { NextResponse } from 'next/server';
import { evaluateVehicle } from '@/lib/engineRules';
import type { VehicleExtraction } from '@/lib/geminiExtractor';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      extraction?: VehicleExtraction;
      extraNotes?: string;
      listedPriceEur?: number | null;
    };

    if (!body?.extraction || typeof body.extraction !== 'object') {
      return NextResponse.json(
        { error: 'Paramètre "extraction" manquant ou invalide.' },
        { status: 400 }
      );
    }

    const evaluation = evaluateVehicle(
      body.extraction,
      body.extraNotes,
      body.listedPriceEur
    );

    return NextResponse.json({ evaluation }, { status: 200 });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Erreur lors de l’évaluation du véhicule.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}