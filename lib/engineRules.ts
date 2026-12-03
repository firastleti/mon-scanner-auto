import type {
  MaintenanceMention,
  MileageReading,
  UtacDefect,
  VehicleExtraction,
} from './geminiExtractor';

export type OrganGroup =
  | 'distribution'
  | 'injection'
  | 'depollution'
  | 'transmission'
  | 'liaison_sol'
  | 'autre';

export type HingeStatus =
  | 'none'
  | 'critical_before_fix'
  | 'hinge_to_verify'
  | 'fixed_after_fix';

export type EvaluationVerdict =
  | 'DONNEES_INCOMPLETES'
  | 'FAVORABLE'
  | 'VIGILANCE'
  | 'RISQUE_ELEVE';

export type CostTier = 'none' | 'low' | 'moderate' | 'high';

export interface MileageConsistencyResult {
  status: 'coherent' | 'suspicious_low' | 'high_mileage' | 'unknown';
  expectedAnnualKm: number | null;
  observedAnnualKm: number | null;
  note: string | null;
}

export interface PostOcrValidationResult {
  anomalieCompteurOuOcr: boolean;
  anomalieDetail: string | null;
  lowConfidenceFields: string[];
  cnitFallbackToManualEngine: boolean;
  needsManualConfirmation: boolean;
}

export interface EngineRule {
  id: string;
  label: string;
  organGroup: OrganGroup;
  matchKeywords: RegExp;
  excludeHybrid?: boolean;
  excludeDiesel?: boolean;
  cnitPrefixes?: string[];
  fixYear: number;
  fixMonth: number;
  riskTitle: string;
  riskSummary: string;
  repairScopeNote: string;
  costIndep: number;
  costDealer: number;
  relatedElements: MaintenanceMention['element'][];
}

export interface ListingDefectRule {
  id: string;
  pattern: RegExp;
  negativeContext?: RegExp;
  scorePenalty: number;
  costIndep: number;
  costDealer: number;
  isCorrective: boolean;
  alertMessage: string;
  sellerQuestion?: string;
  checklistItem?: string;
}

export interface EngineEvaluationResult {
  matchedEngine: {
    id: string;
    label: string;
    hingeStatus: HingeStatus;
    hingeNote: string | null;
  } | null;
  hasTurboOrForcedInduction: boolean;
  hasCorrectiveWork: boolean;
  hasInvalidOrMissingCt: boolean;
  hasExplicitInvalidCt: boolean;
  isNonRunning: boolean;
  declaredDefectsSummary: string[];
  dynamicChecklistItems: string[];
  mileageCheck: MileageConsistencyResult;
  postOcrValidation: PostOcrValidationResult;
  scoreRisque: number;
  incompleteData: boolean;
  verdict: EvaluationVerdict;
  costTier: CostTier;
  costTierLabel: string;
  estimatedRepairCost: {
    independant: number;
    concession: number;
    diyOrUsedParts: number;
  };
  critAir: {
    vignette:
      | 'Crit’Air 0'
      | 'Crit’Air 1'
      | 'Crit’Air 2'
      | 'Crit’Air 3'
      | 'Crit’Air 4'
      | 'Crit’Air 5'
      | 'Non classé / Inconnu';
    source: 'norme_euro_v9' | 'estimation_annee' | 'inconnu';
    zfeWarning: string | null;
  };
  alerts: string[];
  sellerQuestions: string[];
}

export const ENGINE_RULES: EngineRule[] = [
  {
    id: 'psa_1_2_puretech_eb2',
    label: '1.2 PureTech (EB2) — Courroie humide',
    organGroup: 'distribution',
    matchKeywords: /\bpuretech\b|1\.2\s*eb2|\beb2\b/i,
    excludeHybrid: true,
    excludeDiesel: true,
    cnitPrefixes: ['M10PGTVP'],
    fixYear: 2023,
    fixMonth: 3,
    riskTitle: 'Dégradation courroie de distribution dans l’huile & encrassement crépine',
    riskSummary:
      'La courroie immergée peut se dégrader prématurément, boucher la crépine de pompe à huile et provoquer une casse moteur ou une baisse de pression d’huile.',
    repairScopeNote:
      'Estimation indicative pour contrôle/remplacement du kit distribution, nettoyage de crépine et vidange (hors casse moteur ou turbo).',
    costIndep: 950,
    costDealer: 1450,
    relatedElements: ['distribution', 'courroie', 'crepine'],
  },
  {
    id: 'psa_1_5_bluehdi_dv5',
    label: '1.5 BlueHDi (DV5) — Chaîne d’arbres à cames (7mm vs 8mm)',
    organGroup: 'distribution',
    matchKeywords: /bluehdi|1\.5\s*hdi|dv5/i,
    cnitPrefixes: ['M10PGTVD', 'M10PGTVL'],
    fixYear: 2023,
    fixMonth: 2,
    riskTitle: 'Usure prématurée de la chaîne d’arbres à cames (7 mm) / tendeur',
    riskSummary:
      'Sur les millésimes avant modification, la chaîne de liaison entre arbres à cames peut s’allonger ou casser, entraînant des dégâts culasse importants.',
    repairScopeNote:
      'Estimation indicative pour remplacement kit chaîne/tendeur ou mise à niveau 8 mm (hors réfection culasse/moteur).',
    costIndep: 1150,
    costDealer: 1750,
    relatedElements: ['distribution', 'chaine'],
  },
  {
    id: 'psa_1_6_thp_ep6',
    label: '1.6 THP / PureTech 180+ (EP6) — Chaîne & encrassement',
    organGroup: 'distribution',
    matchKeywords: /\bthp\b|\bep6\b|1\.6\s*(thp|vti)/i,
    excludeDiesel: true,
    cnitPrefixes: ['M10PGTTH', 'M10PGTEP'],
    fixYear: 2016,
    fixMonth: 6,
    riskTitle: 'Allongement chaîne de distribution / tendeur & calamine admission',
    riskSummary:
      'Le tendeur de chaîne et l’encrassement de l’admission directe sont à surveiller particulièrement si l’entretien n’a pas été rapproché.',
    repairScopeNote:
      'Estimation indicative pour kit chaîne de distribution et nettoyage admission (hors turbo ou réfection moteur).',
    costIndep: 900,
    costDealer: 1400,
    relatedElements: ['distribution', 'chaine', 'turbo'],
  },
  {
    id: 'renault_1_2_tce_h5ft',
    label: '1.2 TCe (H5Ft) — Consommation d’huile & chaîne',
    organGroup: 'injection',
    matchKeywords: /1\.2\s*tce|h5ft|tce\s*(115|120|125|130)/i,
    excludeDiesel: true,
    cnitPrefixes: ['M10RNTCE', 'M10RNH5F'],
    fixYear: 2016,
    fixMonth: 7,
    riskTitle: 'Surconsommation d’huile moteur & usure chaîne de distribution',
    riskSummary:
      'Les blocs 1.2 TCe antérieurs à la fiabilisation nécessitent une vigilance accrue sur la consommation d’huile, les niveaux et la distribution.',
    repairScopeNote:
      'Estimation indicative pour intervention distribution/étanchéité (hors remplacement bloc moteur).',
    costIndep: 1200,
    costDealer: 1850,
    relatedElements: ['chaine', 'turbo', 'autre'],
  },
  {
    id: 'renault_1_5_dci_k9k',
    label: '1.5 dCi (K9K) — Injection / coussinets / FAP',
    organGroup: 'injection',
    matchKeywords: /1\.5\s*dci|dci\s*(75|90|95|110|115)|k9k|80\s*ch.*diesel/i,
    cnitPrefixes: ['M10RNDCI', 'M10RNK9K'],
    fixYear: 2012,
    fixMonth: 1,
    riskTitle: 'Contrôle circuit d’injection, FAP et périodicité de distribution',
    riskSummary:
      'Vérifier la régularité des vidanges et le remplacement de la courroie de distribution selon l’âge et le kilométrage.',
    repairScopeNote:
      'Estimation indicative pour kit distribution/pompe à eau ou contrôle injection.',
    costIndep: 750,
    costDealer: 1150,
    relatedElements: ['courroie', 'distribution', 'injecteur'],
  },
  {
    id: 'vag_tdi_ea189_ea288',
    label: '1.6 / 2.0 TDI (EA189 / EA288) — EGR / FAP / Pompe à eau',
    organGroup: 'depollution',
    matchKeywords: /(1\.6|2\.0)\s*tdi|ea189|ea288/i,
    cnitPrefixes: ['M10VWTDI', 'M10VWEA2'],
    fixYear: 2016,
    fixMonth: 1,
    riskTitle: 'Encrassement vanne EGR / FAP et contrôle kit distribution + pompe à eau',
    riskSummary:
      'Sur les trajets courts ou urbains, la vanne EGR et le FAP peuvent s’encrasser ; vérifier également l’échéance distribution/pompe à eau.',
    repairScopeNote:
      'Estimation indicative pour kit distribution + pompe à eau ou remise en état EGR/FAP.',
    costIndep: 800,
    costDealer: 1250,
    relatedElements: ['courroie', 'distribution', 'adblue'],
  },
  {
    id: 'adblue_scr_generic',
    label: 'Système antipollution SCR / AdBlue',
    organGroup: 'depollution',
    matchKeywords: /bluehdi|\badblue\b|\bscr\b/i,
    fixYear: 2024,
    fixMonth: 12,
    riskTitle: 'Défaillance injecteur / réservoir / pompe AdBlue',
    riskSummary:
      'Les cristallisations d’urée ou pannes de module AdBlue peuvent entraîner un message d’anti-démarrage.',
    repairScopeNote:
      'Estimation indicative pour remplacement réservoir/pompe ou injecteur AdBlue.',
    costIndep: 850,
    costDealer: 1350,
    relatedElements: ['adblue'],
  },
];

export const LISTING_DEFECT_RULES: ListingDefectRule[] = [
  {
    id: 'head_gasket_overheating',
    pattern:
      /joint\s*de\s*culasse|surchauffe\s*moteur|mayonnaise\s*(dans\s*l['’\s])?huile|consommation\s*(d['’\s]eau|de\s*liquide\s*de\s*refroidissement)|pression\s*dans\s*le\s*vase/i,
    negativeContext:
      /joint\s*de\s*culasse\s*(refait|remplac[eé]|neuf|chang[eé])\s*(avec\s*facture|r[eé]cemment)?/i,
    scorePenalty: 34,
    costIndep: 950,
    costDealer: 1550,
    isCorrective: true,
    alertMessage:
      'Défaut moteur majeur signalé (joint de culasse / surchauffe) : prévoir une intervention lourde (dépose culasse, distribution, pompe à eau, fluides : ~950 € – 1 550 €) avec risque de culasse déformée.',
    sellerQuestion:
      'Depuis quand le symptôme de joint de culasse est-il apparu et le moteur a-t-il déjà chauffé jusqu’au voyant rouge ?',
    checklistItem:
      'Circuit de refroidissement : vérifier l’absence de mayonnaise sous le bouchon d’huile, de bulles ou de surpression dans le vase d’expansion à chaud.',
  },
  {
    id: 'engine_failure_knocking',
    pattern:
      /moteur\s*(hs|cass[eé]|serr[eé]|bloqu[eé]|claque|bruit\s*moteur)|probl[eè]me\s*(de\s*|avec\s*le\s*)?moteur|bielle|coussinet|fum[eé]e\s*(bleue|blanche\s*[eé]paisse)|perte\s*de\s*compression/i,
    scorePenalty: 40,
    costIndep: 1800,
    costDealer: 2800,
    isCorrective: true,
    alertMessage:
      'Avarie moteur critique mentionnée dans l’annonce : prévoir une réfection lourde ou un échange standard (~1 800 € – 2 800 €+).',
    sellerQuestion:
      'Un diagnostic mécanique a-t-il confirmé l’origine précise du bruit ou de la panne moteur ?',
  },
  {
    id: 'gearbox_failure',
    pattern:
      /bo[iî]te\s*(de\s*vitesses?|auto(matique)?|manuelle)?\s*(hs|cass[eé]e?|bloqu[eé]e?|[àa]\s*pr[eé]voir|[àa]\s*changer|[àa]\s*revoir|d[eé]faillante|patine)|probl[eè]me\s*(de\s*|avec\s*(la\s*)?)?(bo[iî]te|marche\s*arri[eè]re|passage\s*des\s*vitesses|rapports?)|souci\s*(de\s*|avec\s*(la\s*)?)?(bo[iî]te|marche\s*arri[eè]re)|(marche\s*arri[eè]re|vitesse|rapport)\s*(qui\s*)?(saute|craque|ne\s*passe\s*(pas|plus)|bloqu[eé]e?|hs)|convertisseur\s*hs|m[eé]catronique/i,
    negativeContext: /vidange\s*bo[iî]te\s*(faite|effectu[eé]e|ok)/i,
    scorePenalty: 32,
    costIndep: 1200,
    costDealer: 2100,
    isCorrective: true,
    alertMessage:
      'Défaut de transmission / boîte de vitesses ou passage de rapport signalé : coût de remise en état élevé (~1 200 € – 2 100 €).',
    sellerQuestion:
      'Quels rapports sont concernés sur la boîte de vitesses et un diagnostic boîte a-t-il été réalisé ?',
    checklistItem:
      'Boîte de vitesses : tester à froid et à chaud le verrouillage de chaque rapport (dont la marche arrière) sans craquement ni décrochage.',
  },
  {
    id: 'clutch_flywheel',
    pattern:
      /embrayage\s*(hs|fatigu[eé]|patine|[àa]\s*pr[eé]voir|[àa]\s*faire|[àa]\s*changer)|probl[eè]me\s*(d['’\s]|avec\s*l['’\s])?embrayage|but[eé]e\s*d['’\s]embrayage|volant\s*moteur\s*(hs|[àa]\s*pr[eé]voir|bruyant)/i,
    negativeContext: /embrayage\s*(neuf|remplac[eé]|chang[eé]|fait)/i,
    scorePenalty: 20,
    costIndep: 750,
    costDealer: 1200,
    isCorrective: true,
    alertMessage:
      'Usure ou panne d’embrayage / volant moteur signalée : prévoir ~750 € – 1 200 € en garage (kit embrayage + butée, voire volant moteur bi-masse).',
    sellerQuestion:
      'L’embrayage patine-t-il déjà en montée ou en accélération franche, et un bruit de volant moteur est-il audible au ralenti ?',
    checklistItem:
      'Embrayage & volant moteur : tester le patinage en 3e/4e à bas régime en côte et écouter au point mort (pédale relâchée puis enfoncée) tout claquement de butée ou bi-masse.',
  },
  {
    id: 'exhaust_hole_leak',
    pattern:
      /pot\s*d['’\s]?[eé]chappement[\s\S]{0,25}(trou|perc[eé]|fuite|hs|cass[eé]|rouill[eé])|[eé]chappement\s*(trou[eé]|perc[eé]|hs|cass[eé]|fuit)|silencieux\s*(trou[eé]|perc[eé]|hs|cass[eé])/i,
    negativeContext: /[eé]chappement\s*(neuf|remplac[eé]|chang[eé]|ok)/i,
    scorePenalty: 12,
    costIndep: 200,
    costDealer: 380,
    isCorrective: true,
    alertMessage:
      'Échappement percé / troué signalé (motif de contre-visite au contrôle technique) : prévoir ~200 € – 380 € selon la section atteinte (silencieux arrière vs intermédiaire/catalyseur).',
    sellerQuestion:
      'Où se situe exactement le trou sur l’échappement (silencieux arrière ou tube intermédiaire) ?',
    checklistItem:
      'Ligne d’échappement : inspecter sous le véhicule l’emplacement exact de la perforation (silencieux arrière simple vs tube intermédiaire / catalyseur) et l’état des fixations.',
  },
  {
    id: 'turbo_issue',
    pattern:
      /turbo\s*(hs|cass[eé]|siffle|[àa]\s*pr[eé]voir|[àa]\s*changer|jeu)|probl[eè]me\s*(de\s*|avec\s*le\s*)?turbo|durite\s*de\s*turbo\s*perc[eé]e/i,
    negativeContext: /turbo\s*(neuf|remplac[eé]|chang[eé])/i,
    scorePenalty: 24,
    costIndep: 850,
    costDealer: 1400,
    isCorrective: true,
    alertMessage:
      'Défaut sur le circuit de suralimentation / turbo signalé : prévoir ~850 € – 1 400 € (et vérifier l’absence de limaille dans l’huile).',
  },
  {
    id: 'injectors_fuel',
    pattern:
      /injecteurs?\s*(hs|[àa]\s*pr[eé]voir|[àa]\s*changer|grip[eé]|fuite)|probl[eè]me\s*(d['’\s]injection|d['’\s]injecteurs?)|pompe\s*[àa]\s*injection|rampe\s*commune/i,
    negativeContext: /injecteurs?\s*(neufs?|remplac[eé]s?|chang[eé]s?)/i,
    scorePenalty: 20,
    costIndep: 700,
    costDealer: 1150,
    isCorrective: true,
    alertMessage:
      'Anomalie d’injection mentionnée : prévoir ~700 € – 1 150 € selon le nombre d’injecteurs concernés.',
  },
  {
    id: 'dpf_egr_engine_light',
    pattern:
      /voyant\s*(moteur|antipollution|diag)|fap\s*(bouch[eé]|colmat[eé]|hs|[àa]\s*nettoyer|[àa]\s*changer)|vanne\s*egr\s*(hs|encrass[eé]e|[àa]\s*changer)|mode\s*d[eé]grad[eé]|refus\s*(au\s*)?(ct|contr[oô]le\s*technique)[\s\S]{0,30}pollu|pollu[\s\S]{0,30}refus\s*(au\s*)?(ct|contr[oô]le\s*technique)/i,
    negativeContext: /fap\s*(neuf|remplac[eé]|nettoy[eé])|vanne\s*egr\s*(neuve|remplac[eé]e)/i,
    scorePenalty: 18,
    costIndep: 550,
    costDealer: 950,
    isCorrective: true,
    alertMessage:
      'Alerte antipollution / refus CT pollution / FAP / EGR signalé : passage à la valise OBD et contrôle du système de dépollution indispensables (~550 € – 950 €).',
    sellerQuestion:
      'Quel est le motif exact du refus / de l’alerte antipollution (opacité des fumées, FAP, vanne EGR, injecteurs) ?',
  },
  {
    id: 'timing_belt_chain_due',
    pattern:
      /(distribution|courroie\s*de\s*distribution|cha[iî]ne\s*de\s*distribution)\s*([àa]\s*pr[eé]voir|[àa]\s*faire|[àa]\s*changer|d[eé]pass[eé]e)/i,
    scorePenalty: 16,
    costIndep: 600,
    costDealer: 950,
    isCorrective: false,
    alertMessage:
      'Kit distribution à prévoir selon l’annonce : prévoir ~600 € – 950 € (kit + pompe à eau) avant de rouler sereinement.',
  },
  {
    id: 'starter_alternator',
    pattern:
      /d[eé]marreur|alternateur\s*(hs|[àa]\s*pr[eé]voir|[àa]\s*changer)|probl[eè]me\s*(de\s*d[eé]marrage|d['’\s]alternateur|avec\s*le\s*d[eé]marreur)/i,
    negativeContext: /(d[eé]marreur|alternateur)\s*(neuf|remplac[eé]|chang[eé])/i,
    scorePenalty: 14,
    costIndep: 320,
    costDealer: 520,
    isCorrective: true,
    alertMessage:
      'Panne de démarrage / charge signalée (démarreur ou alternateur) : prévoir ~320 € – 520 € et vérifier que le véhicule démarre pour l’essai routier.',
  },
  {
    id: 'battery_issue',
    pattern:
      /\bbatt?erie\s*(hs|[àa]\s*pr[eé]voir|[àa]\s*changer|[àa]\s*remplacer|faible|morte|d[eé]charg[eé]e)|probl[eè]me\s*(de\s*)?batt?erie/i,
    negativeContext: /\bbatt?erie\s*(neuve|remplac[eé]e|chang[eé]e|ok)/i,
    scorePenalty: 6,
    costIndep: 110,
    costDealer: 170,
    isCorrective: true,
    alertMessage:
      'Batterie à prévoir / faible signalée : prévoir ~110 € – 170 € et vérifier au multimètre que l’alternateur charge correctement (~14 V moteur tournant).',
    sellerQuestion:
      'Le véhicule démarre-t-il avec des câbles ou un booster pour effectuer un essai routier complet ?',
    checklistItem:
      'Batterie & charge alternateur : démarrer le moteur et vérifier que la tension aux bornes de la batterie monte autour de 13,8 V – 14,4 V (alternateur fonctionnel).',
  },
  {
    id: 'brakes_tires_suspension',
    pattern:
      /(freins?|disques?|plaquettes?|amortisseurs?|rotules?|cardans?|train\s*arri[eè]re|roulement)\s*([àa]\s*pr[eé]voir|[àa]\s*faire|[àa]\s*changer|us[eé]s?|hs)/i,
    scorePenalty: 10,
    costIndep: 350,
    costDealer: 550,
    isCorrective: true,
    alertMessage:
      'Éléments de liaison au sol ou freinage à prévoir : chiffrer ~350 € – 550 € selon les essieux concernés.',
  },
  {
    id: 'window_regulator',
    pattern: /vitre\s*[eé]lectrique|l[eè]ve[- ]vitre/i,
    negativeContext: /(vitre\s*[eé]lectrique|l[eè]ve[- ]vitre)\s*(neuf|remplac[eé]|chang[eé]|ok|fonctionne)/i,
    scorePenalty: 5,
    costIndep: 180,
    costDealer: 300,
    isCorrective: true,
    alertMessage:
      'Mécanisme ou moteur de lève-vitre électrique à prévoir : compter ~180 € – 300 € en garage (~40 € – 70 € en pièce d’occasion).',
  },
  {
    id: 'ac_issue',
    pattern:
      /clim(atisation)?\s*(hs|[àa]\s*recharger|ne\s*fait\s*plus\s*de\s*froid|en\s*panne)/i,
    negativeContext: /clim(atisation)?\s*(ok|recharg[eé]e|fonctionne)/i,
    scorePenalty: 6,
    costIndep: 220,
    costDealer: 380,
    isCorrective: true,
    alertMessage:
      'Climatisation défaillante ou à recharger : prévoir ~220 € – 380 € (recharge + recherche de fuite éventuelle).',
  },
  {
    id: 'glovebox_latch',
    pattern: /bo[iî]te\s*[àa]\s*gan[gt]s?/i,
    scorePenalty: 2,
    costIndep: 45,
    costDealer: 90,
    isCorrective: true,
    alertMessage:
      'Poignée / serrure de boîte à gants signalée : petit défaut d’habitacle (~30 € – 60 € en pièce d’occasion).',
  },
  {
    id: 'hail_damage',
    pattern: /\bv[eé]hicule\s*gr[eê]l[eé]e?r?\b|\bgr[eê]l[eé]e?r?\b|impacts?\s*de\s*gr[eê]le/i,
    scorePenalty: 12,
    costIndep: 600,
    costDealer: 1250,
    isCorrective: false,
    alertMessage:
      'Véhicule grêlé / impacts de grêle signalés : prévoir ~600 € – 1 250 € de débosselage sans peinture (DSP) et vérifier que le véhicule n’a pas été classé VEI par une assurance.',
    sellerQuestion:
      'Les impacts de grêle ont-ils fait l’objet d’une déclaration d’assurance ou d’une procédure VEI ?',
  },
  {
    id: 'bodywork_scratches_dent',
    pattern:
      /carrosserie\s*(ray[eé]e?|ab[iî]m[eé]e?|caboss[eé]e?|enfonc[eé]e?)|rayures?|bosse|choc\s*(avant|arri[eè]re|lat[eé]ral)|pare[- ]choc\s*(cass[eé]|ab[iî]m[eé]|ray[eé])/i,
    scorePenalty: 6,
    costIndep: 250,
    costDealer: 450,
    isCorrective: false,
    alertMessage:
      'Défauts esthétiques / carrosserie mentionnés : vérifiez l’absence de corrosion perforante ou de déformation de structure.',
  },
];

const BRAND_MODEL_PATTERNS: { brand: string; regex: RegExp }[] = [
  { brand: 'peugeot', regex: /\bpeugeot\s+(106|107|108|206|207|208|306|307|308|406|407|508|2008|3008|5008|partner|rifter)\b/i },
  { brand: 'renault', regex: /\brenault\s+(twingo|clio|megane|mégane|scenic|scénic|laguna|talisman|captur|kadjar|kangoo|espace|zoe|zoé)\b/i },
  { brand: 'citroen', regex: /\bcitro[eë]n\s+(saxo|c1|c2|c3|c4|c5|xsara|picasso|berlingo|ds3|ds4|ds5)\b/i },
  { brand: 'opel', regex: /\bopel\s+(corsa|astra|zafira|meriva|mokka|insignia|vectra|adam|karl)\b/i },
  { brand: 'volkswagen', regex: /\b(?:volkswagen|vw)\s+(polo|golf|passat|tiguan|touran|up|scirocco|caddy|t-roc)\b/i },
  { brand: 'ford', regex: /\bford\s+(ka|fiesta|focus|mondeo|kuga|puma|c-max|s-max|galaxy)\b/i },
  { brand: 'toyota', regex: /\btoyota\s+(aygo|yaris|corolla|auris|avensis|rav4|prius|c-hr)\b/i },
  { brand: 'dacia', regex: /\bdacia\s+(sandero|duster|logan|lodgy|dokker|spring|jogger)\b/i },
  { brand: 'fiat', regex: /\bfiat\s+(500|panda|punto|tipo|bravo|doblo)\b/i },
  { brand: 'audi', regex: /\baudi\s+(a1|a3|a4|a5|a6|q2|q3|q5|tt)\b/i },
  { brand: 'bmw', regex: /\bbmw\s+(serie\s*[1-7]|série\s*[1-7]|x1|x3|x5|116d|118d|120d|318d|320d)\b/i },
  { brand: 'mercedes', regex: /\bmercedes\s+(classe\s*[abcegs]|gla|glc|cla|vito)\b/i },
];

function detectListingContradiction(
  extraction: VehicleExtraction,
  rawNotes?: string
): { penalty: number; alert: string | null } {
  if (!rawNotes || !rawNotes.trim()) {
    return { penalty: 0, alert: null };
  }

  const extractedBrand = (extraction.marque ?? '').toLowerCase().trim();
  const detectedPairs: string[] = [];

  for (const item of BRAND_MODEL_PATTERNS) {
    const match = rawNotes.match(item.regex);
    if (match) {
      detectedPairs.push(`${item.brand.toUpperCase()} ${match[1]}`);
    }
  }

  const uniqueBrands = Array.from(
    new Set(detectedPairs.map((p) => p.split(' ')[0].toLowerCase()))
  );

  if (uniqueBrands.length >= 2) {
    return {
      penalty: 18,
      alert: `Incohérence détectée dans l’annonce : deux véhicules distincts apparaissent dans le texte (${detectedPairs.join(
        ' vs '
      )}) — vérifiez avec le vendeur que la description correspond bien au véhicule vendu.`,
    };
  }

  if (
    extractedBrand &&
    uniqueBrands.length === 1 &&
    !extractedBrand.includes(uniqueBrands[0]) &&
    !uniqueBrands[0].includes(extractedBrand)
  ) {
    return {
      penalty: 18,
      alert: `Incohérence détectée dans l’annonce : la fiche indique ${
        extraction.marque
      } ${extraction.modele ?? ''} mais la description mentionne ${
        detectedPairs[0]
      } — demandez confirmation avant tout déplacement.`,
    };
  }

  return { penalty: 0, alert: null };
}

function isHybridText(text: string): boolean {
  return /\b(hybrid|mhev|phev|hybride|e-dcs6|136)\b/i.test(text);
}

export function detectTurboOrFap(extraction: VehicleExtraction): boolean {
  const txt = `${extraction.motorisation_texte ?? ''} ${extraction.modele ?? ''}`.toLowerCase();
  return /diesel|hdi|bluehdi|tdi|dci|cdti|jtd|multijet|d-4d|skyactiv-d|turbo|\btsi\b|\btfsi\b|\btce\b|puretech|\bthp\b|ecoboost|gpf|\bfap\b/i.test(
    txt
  );
}

function parseReadingDateToTimestamp(rawDate: string | null): number | null {
  if (!rawDate) return null;
  const trimmed = rawDate.trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ts = Date.parse(trimmed);
    return Number.isNaN(ts) ? null : ts;
  }

  if (/^\d{4}-\d{2}$/.test(trimmed)) {
    const ts = Date.parse(`${trimmed}-01`);
    return Number.isNaN(ts) ? null : ts;
  }

  const dmy = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) {
    const ts = Date.parse(`${dmy[3]}-${dmy[2]}-${dmy[1]}`);
    return Number.isNaN(ts) ? null : ts;
  }

  const my = trimmed.match(/^(\d{2})\/(\d{4})$/);
  if (my) {
    const ts = Date.parse(`${my[2]}-${my[1]}-01`);
    return Number.isNaN(ts) ? null : ts;
  }

  if (/^\d{4}$/.test(trimmed)) {
    const ts = Date.parse(`${trimmed}-06-01`);
    return Number.isNaN(ts) ? null : ts;
  }

  return null;
}

export function validatePostOcr(extraction: VehicleExtraction): PostOcrValidationResult {
  const readings: MileageReading[] = Array.isArray(extraction.releves_kilometrage)
    ? extraction.releves_kilometrage
    : [];

  const datedReadings = readings
    .map((r) => ({
      ...r,
      ts: parseReadingDateToTimestamp(r.date),
    }))
    .filter((r): r is MileageReading & { ts: number } => r.ts !== null && typeof r.km === 'number')
    .sort((a, b) => a.ts - b.ts);

  let anomalieCompteurOuOcr = false;
  let anomalieDetail: string | null = null;

  for (let i = 1; i < datedReadings.length; i++) {
    const prev = datedReadings[i - 1];
    const curr = datedReadings[i];
    if (curr.km < prev.km) {
      anomalieCompteurOuOcr = true;
      anomalieDetail = `ANOMALIE_COMPTEUR_OU_OCR : baisse de kilométrage détectée (${prev.km.toLocaleString(
        'fr-FR'
      )} km le ${prev.date} [${prev.source}] -> ${curr.km.toLocaleString(
        'fr-FR'
      )} km le ${curr.date} [${curr.source}]). Vérification visuelle indispensable.`;
      break;
    }
  }

  if (
    !anomalieCompteurOuOcr &&
    datedReadings.length > 0 &&
    typeof extraction.kilometrage_km === 'number'
  ) {
    const latest = datedReadings[datedReadings.length - 1];
    if (extraction.kilometrage_km < latest.km) {
      anomalieCompteurOuOcr = true;
      anomalieDetail = `ANOMALIE_COMPTEUR_OU_OCR : le kilométrage actuel déclaré (${extraction.kilometrage_km.toLocaleString(
        'fr-FR'
      )} km) est inférieur au relevé du ${latest.date} (${latest.km.toLocaleString(
        'fr-FR'
      )} km, ${latest.source}).`;
    }
  }

  const lowConfidenceFields: string[] = [];
  const conf = extraction.confidence;
  if (conf?.motorisation === 'low') lowConfidenceFields.push('motorisation');
  if (conf?.date_mec === 'low') lowConfidenceFields.push('date_mec');
  if (conf?.kilometrage === 'low') lowConfidenceFields.push('kilometrage');

  const cnitFallbackToManualEngine = Boolean(extraction.cnit && conf?.cnit === 'low');
  if (cnitFallbackToManualEngine) {
    lowConfidenceFields.push('cnit');
  }

  const needsManualConfirmation = anomalieCompteurOuOcr || lowConfidenceFields.length > 0;

  return {
    anomalieCompteurOuOcr,
    anomalieDetail,
    lowConfidenceFields,
    cnitFallbackToManualEngine,
    needsManualConfirmation,
  };
}

function evaluateHingeStatus(
  rule: EngineRule,
  anneeMec: number | null,
  moisMec: number | null
): { status: HingeStatus; note: string | null } {
  if (!anneeMec) {
    return { status: 'none', note: null };
  }

  if (anneeMec < rule.fixYear) {
    return { status: 'critical_before_fix', note: null };
  }

  if (anneeMec === rule.fixYear) {
    const month = moisMec ?? 6;
    if (month < rule.fixMonth) {
      return { status: 'critical_before_fix', note: null };
    }
    if (month <= Math.min(12, rule.fixMonth + 3)) {
      return {
        status: 'hinge_to_verify',
        note: `Millésime charnière (${month}/${anneeMec}) : vérifier le code moteur / la référence pièce sur facture ou certificat.`,
      };
    }
    return {
      status: 'fixed_after_fix',
      note: `Immatriculé après la période charnière (${month}/${anneeMec}) : version corrigée en usine (à confirmer sur facture).`,
    };
  }

  return { status: 'fixed_after_fix', note: null };
}

export function evaluateMileageConsistency(
  extraction: VehicleExtraction
): MileageConsistencyResult {
  const km = extraction.kilometrage_km;
  const year = extraction.annee_mec;

  if (typeof km !== 'number' || km <= 0 || !year) {
    return {
      status: 'unknown',
      expectedAnnualKm: null,
      observedAnnualKm: null,
      note: null,
    };
  }

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  const monthMec = extraction.mois_mec ?? 6;

  const ageMonths = Math.max(1, (currentYear - year) * 12 + (currentMonth - monthMec));
  const ageYears = ageMonths / 12;
  const observedAnnualKm = Math.round(km / ageYears);
  const expectedAnnualKm = 13500;

  if (ageYears >= 4 && observedAnnualKm < 4000) {
    return {
      status: 'suspicious_low',
      expectedAnnualKm,
      observedAnnualKm,
      note: `Kilométrage faible pour l’âge (${km.toLocaleString(
        'fr-FR'
      )} km sur ~${ageYears.toFixed(1)} ans, soit ~${observedAnnualKm.toLocaleString(
        'fr-FR'
      )} km/an) : vérifier la cohérence avec les rapports Histovec et CT.`,
    };
  }

  if (km >= 160000 || observedAnnualKm >= 28000) {
    const wearParts = detectTurboOrFap(extraction)
      ? 'embrayage, amortisseurs, freins, turbo/échappement'
      : 'embrayage, amortisseurs, freins, distribution';

    const severityPrefix =
      km >= 300000
        ? 'Très fort kilométrage'
        : km >= 220000
          ? 'Fort kilométrage'
          : 'Kilométrage élevé';

    return {
      status: 'high_mileage',
      expectedAnnualKm,
      observedAnnualKm,
      note: `${severityPrefix} (${km.toLocaleString(
        'fr-FR'
      )} km, ~${observedAnnualKm.toLocaleString(
        'fr-FR'
      )} km/an) : anticiper l’usure des organes mécaniques majeurs (${wearParts}).`,
    };
  }

  return {
    status: 'coherent',
    expectedAnnualKm,
    observedAnnualKm,
    note: null,
  };
}

export function evaluatePriceConsistency(
  extraction: VehicleExtraction,
  listedPriceEur?: number | null
): { penalty: number; alert: string | null } {
  if (typeof listedPriceEur !== 'number' || Number.isNaN(listedPriceEur) || listedPriceEur <= 0) {
    return { penalty: 0, alert: null };
  }

  const km = extraction.kilometrage_km ?? 0;
  const year = extraction.annee_mec;
  const currentYear = new Date().getFullYear();
  const ageYears = year ? Math.max(0, currentYear - year) : 0;

  if (listedPriceEur >= 8000 && (ageYears >= 14 || km >= 250000)) {
    return {
      penalty: 26,
      alert: `Prix élevé au regard de l’âge/kilométrage (${listedPriceEur.toLocaleString(
        'fr-FR'
      )} € pour un véhicule${year ? ` de ${year}` : ''}${
        km > 0 ? ` à ${km.toLocaleString('fr-FR')} km` : ''
      }) : vérifiez soigneusement la cote réelle, l’historique et les frais à prévoir.`,
    };
  }

  if (listedPriceEur >= 5000 && (ageYears >= 18 || km >= 350000)) {
    return {
      penalty: 22,
      alert: `Prix potentiellement surévalué (${listedPriceEur.toLocaleString(
        'fr-FR'
      )} € pour un véhicule ancien ou très kilométré) : comparez avec le marché et déduisez les travaux.`,
    };
  }

  return { penalty: 0, alert: null };
}

function hasPositiveMaintenanceProof(
  mentions: MaintenanceMention[],
  elements: MaintenanceMention['element'][]
): {
  hasInvoiceProof: boolean;
  hasDeclaredProof: boolean;
  hasToDo: boolean;
  hasDefect: boolean;
} {
  const relevant = mentions.filter((m) => elements.includes(m.element));
  return {
    hasInvoiceProof: relevant.some((m) => m.statut === 'fait_avec_facture'),
    hasDeclaredProof: relevant.some((m) => m.statut === 'fait_declare'),
    hasToDo: relevant.some((m) => m.statut === 'a_prevoir'),
    hasDefect: relevant.some((m) => m.statut === 'defaut_signale'),
  };
}

function mapUtacDefectToOrganAndCost(defect: UtacDefect): {
  organGroup: OrganGroup;
  costIndep: number;
  costDealer: number;
} {
  const txt = `${defect.code ?? ''} ${defect.libelle}`.toLowerCase();

  let organGroup: OrganGroup = 'autre';
  let baseIndep =
    defect.gravite === 'critique' ? 650 : defect.gravite === 'majeure' ? 350 : 120;
  let baseDealer =
    defect.gravite === 'critique' ? 950 : defect.gravite === 'majeure' ? 550 : 180;

  if (/courroie|distribution|cha[iî]ne|fuite.*huile|moteur/i.test(txt)) {
    organGroup = 'distribution';
    baseIndep = defect.gravite === 'mineure' ? 250 : 900;
    baseDealer = defect.gravite === 'mineure' ? 380 : 1350;
  } else if (/injecteur|carburant|admission|turbo/i.test(txt)) {
    organGroup = 'injection';
    baseIndep = defect.gravite === 'mineure' ? 220 : 750;
    baseDealer = defect.gravite === 'mineure' ? 350 : 1150;
  } else if (/échappement|echappement|opacité|fap|particule|adblue|nox/i.test(txt)) {
    organGroup = 'depollution';
    baseIndep = defect.gravite === 'mineure' ? 180 : 700;
    baseDealer = defect.gravite === 'mineure' ? 280 : 1100;
  } else if (/embrayage|bo[iî]te|transmission|cardan/i.test(txt)) {
    organGroup = 'transmission';
    baseIndep = defect.gravite === 'mineure' ? 200 : 800;
    baseDealer = defect.gravite === 'mineure' ? 320 : 1200;
  } else if (/frein|disque|plaquette|amortisseur|rotule|suspension|pneu/i.test(txt)) {
    organGroup = 'liaison_sol';
    baseIndep = defect.gravite === 'mineure' ? 150 : 450;
    baseDealer = defect.gravite === 'mineure' ? 240 : 680;
  }

  return { organGroup, costIndep: baseIndep, costDealer: baseDealer };
}

function buildZfeWarning(
  vignette: EngineEvaluationResult['critAir']['vignette'],
  year: number | null,
  source: EngineEvaluationResult['critAir']['source'],
  isDiesel?: boolean
): string | null {
  if (vignette === 'Crit’Air 3') {
    const caveats: string[] = [];
    if (source === 'estimation_annee' && year === 1997) {
      caveats.push(
        'un véhicule immatriculé début 1997 peut être homologué Euro 1 / Non classé — vérifiez le champ V.9'
      );
    } else if (source === 'estimation_annee' && isDiesel && year && year <= 2010) {
      caveats.push(
        'vérifiez le champ V.9 sur la carte grise (Euro 4 = Crit’Air 3, Euro 5 = Crit’Air 2)'
      );
    }
    const detail = caveats.length > 0 ? ` (${caveats.join(' ; ')})` : '';
    return `Restrictions ZFE : les véhicules Crit’Air 3 font l’objet de restrictions de circulation dans plusieurs métropoles (ex. Grand Paris, Lyon).${detail}`;
  }
  if (
    vignette === 'Crit’Air 4' ||
    vignette === 'Crit’Air 5' ||
    vignette === 'Non classé / Inconnu'
  ) {
    return `Restrictions ZFE strictes : vignette ${vignette} interdite dans la majorité des Zones à Faibles Émissions urbaines.`;
  }
  return null;
}

export function computeCritAir(
  extraction: VehicleExtraction,
  rawNotes?: string
): EngineEvaluationResult['critAir'] {
  const motorText = `${extraction.motorisation_texte ?? ''} ${extraction.modele ?? ''}`.toLowerCase();
  const isDiesel =
    /diesel|hdi|bluehdi|tdi|dci|cdti|jtd|multijet|d-4d|skyactiv-d/i.test(motorText) ||
    (rawNotes ? /\bdiesel\b|\bhdi\b|\bbluehdi\b|\btdi\b|\bdci\b/i.test(rawNotes) : false);
  const isElectricOrHydrogen =
    /\b(électrique|electrique|ev|100%\s*élec|hydrogène|hydrogene)\b/i.test(motorText);

  const year = extraction.annee_mec;

  if (isElectricOrHydrogen) {
    return { vignette: 'Crit’Air 0', source: 'estimation_annee', zfeWarning: null };
  }

  if (rawNotes && /crit['’]?air\s*[:\-\n\r]*\s*non\s*class[eé]/i.test(rawNotes)) {
    return {
      vignette: 'Non classé / Inconnu',
      source: 'estimation_annee',
      zfeWarning: buildZfeWarning('Non classé / Inconnu', year, 'estimation_annee', isDiesel),
    };
  }

  const explicitEuroInNotes = rawNotes ? /\beuro\s*[1-6]\b/i.test(rawNotes) : false;

  if (extraction.norme_euro && (explicitEuroInNotes || !rawNotes)) {
    const euroMatch = extraction.norme_euro.match(/euro\s*([1-6])/i);
    if (euroMatch) {
      const euroNum = Number(euroMatch[1]);
      if (euroNum <= 1) {
        return {
          vignette: 'Non classé / Inconnu',
          source: 'norme_euro_v9',
          zfeWarning: buildZfeWarning('Non classé / Inconnu', year, 'norme_euro_v9', isDiesel),
        };
      }
      if (!isDiesel) {
        if (euroNum >= 5) return { vignette: 'Crit’Air 1', source: 'norme_euro_v9', zfeWarning: null };
        if (euroNum === 4) return { vignette: 'Crit’Air 2', source: 'norme_euro_v9', zfeWarning: null };
        if (euroNum === 2 || euroNum === 3) {
          return {
            vignette: 'Crit’Air 3',
            source: 'norme_euro_v9',
            zfeWarning: buildZfeWarning('Crit’Air 3', year, 'norme_euro_v9', false),
          };
        }
      } else {
        if (euroNum >= 5) return { vignette: 'Crit’Air 2', source: 'norme_euro_v9', zfeWarning: null };
        if (euroNum === 4) {
          return {
            vignette: 'Crit’Air 3',
            source: 'norme_euro_v9',
            zfeWarning: buildZfeWarning('Crit’Air 3', year, 'norme_euro_v9', true),
          };
        }
        if (euroNum === 3) {
          return {
            vignette: 'Crit’Air 4',
            source: 'norme_euro_v9',
            zfeWarning: buildZfeWarning('Crit’Air 4', year, 'norme_euro_v9', true),
          };
        }
        if (euroNum === 2) {
          return {
            vignette: 'Crit’Air 5',
            source: 'norme_euro_v9',
            zfeWarning: buildZfeWarning('Crit’Air 5', year, 'norme_euro_v9', true),
          };
        }
      }
    }
  }

  if (!year) {
    return { vignette: 'Non classé / Inconnu', source: 'inconnu', zfeWarning: null };
  }

  if (!isDiesel) {
    if (year >= 2011) return { vignette: 'Crit’Air 1', source: 'estimation_annee', zfeWarning: null };
    if (year >= 2006) return { vignette: 'Crit’Air 2', source: 'estimation_annee', zfeWarning: null };
    if (year >= 1997) {
      return {
        vignette: 'Crit’Air 3',
        source: 'estimation_annee',
        zfeWarning: buildZfeWarning('Crit’Air 3', year, 'estimation_annee', false),
      };
    }
    return {
      vignette: 'Non classé / Inconnu',
      source: 'estimation_annee',
      zfeWarning: buildZfeWarning('Non classé / Inconnu', year, 'estimation_annee', false),
    };
  } else {
    if (year >= 2011) return { vignette: 'Crit’Air 2', source: 'estimation_annee', zfeWarning: null };
    if (year >= 2006) {
      return {
        vignette: 'Crit’Air 3',
        source: 'estimation_annee',
        zfeWarning: buildZfeWarning('Crit’Air 3', year, 'estimation_annee', true),
      };
    }
    if (year >= 2001) {
      return {
        vignette: 'Crit’Air 4',
        source: 'estimation_annee',
        zfeWarning: buildZfeWarning('Crit’Air 4', year, 'estimation_annee', true),
      };
    }
    if (year >= 1997) {
      return {
        vignette: 'Crit’Air 5',
        source: 'estimation_annee',
        zfeWarning: buildZfeWarning('Crit’Air 5', year, 'estimation_annee', true),
      };
    }
    return {
      vignette: 'Non classé / Inconnu',
      source: 'estimation_annee',
      zfeWarning: buildZfeWarning('Non classé / Inconnu', year, 'estimation_annee', true),
    };
  }
}

function buildCostTier(indepCost: number): { tier: CostTier; label: string } {
  if (indepCost <= 0) {
    return { tier: 'none', label: 'Aucun poste chiffré' };
  }
  if (indepCost > 900) {
    return { tier: 'high', label: 'Élevé (> 900 €)' };
  }
  if (indepCost >= 300) {
    return { tier: 'moderate', label: 'Modéré (300 € – 900 €)' };
  }
  return { tier: 'low', label: 'Faible (< 300 €)' };
}

function detectListingRedFlags(rawNotes?: string, anneeMec?: number | null): {
  scorePenalty: number;
  hasInvalidOrMissingCt: boolean;
  hasExplicitInvalidCt: boolean;
  hasCorrectiveWork: boolean;
  isNonRunning: boolean;
  extraIndepCost: number;
  extraDealerCost: number;
  matchedDefectIds: string[];
  declaredDefectsSummary: string[];
  dynamicChecklistItems: string[];
  alerts: string[];
  questions: string[];
} {
  if (!rawNotes || !rawNotes.trim()) {
    return {
      scorePenalty: 0,
      hasInvalidOrMissingCt: false,
      hasExplicitInvalidCt: false,
      hasCorrectiveWork: false,
      isNonRunning: false,
      extraIndepCost: 0,
      extraDealerCost: 0,
      matchedDefectIds: [],
      declaredDefectsSummary: [],
      dynamicChecklistItems: [],
      alerts: [],
      questions: [],
    };
  }

  let scorePenalty = 0;
  let hasInvalidOrMissingCt = false;
  let hasExplicitInvalidCt = false;
  let hasCorrectiveWork = false;
  let isNonRunning = false;
  let extraIndepCost = 0;
  let extraDealerCost = 0;
  const matchedDefectIds: string[] = [];
  const declaredDefectsSummary: string[] = [];
  const dynamicChecklistItems: string[] = [];
  const alerts: string[] = [];
  const questions: string[] = [];

  if (
    /carte\s*grise.*(retard|perdu|manquant|à\s*faire|a\s*faire|pas\s*à\s*mon\s*nom|pas\s*a\s*mon\s*nom)|2\s*cartes?\s*grises?/i.test(
      rawNotes
    )
  ) {
    scorePenalty += 22;
    alerts.push(
      'Red flag administratif (annonce) : mention de carte grise en retard, perdue ou non au nom du vendeur — risque majeur de blocage ANTS.'
    );
    questions.push(
      'La carte grise est-elle bien à votre nom exact et à jour avant la vente ?'
    );
  }

  const explicitInvalidCtOrAsIs =
    /contr[oô]le\s*technique\s*(valide)?\s*[:\-\n\r]*\s*non\b|ct\s*(valide)?\s*[:\-\n\r]*\s*non\b|ct\s*(de\s*)?plus\s*(de\s*)?6\s*mois|ct\s*(d[eé]pass[eé]|p[eé]rim[eé]|expir[eé]|non\s*valide|[àa]\s*refaire)|refus\s*(au\s*)?(ct|contr[oô]le\s*technique)|contre[- ]visite|\b(en|dans)\s*l['’\s][eé]tat\b|\bpour\s*(pi[eè]ces|m[eé]cano|bricoleur)\b|\bid[eé]al\s*(m[eé]cano|bricoleur)\b|\b[àa]\s*restaurer\b|\bsans\s*(ct|contr[oô]le\s*technique)\b/i.test(
      rawNotes
    );

  if (explicitInvalidCtOrAsIs) {
    hasInvalidOrMissingCt = true;
    hasExplicitInvalidCt = true;
    scorePenalty += 22;
    declaredDefectsSummary.push('Contrôle technique non valide / vente dans l’état');
    alerts.push(
      'Red flag juridique & immatriculation : la mention « vendu en l’état » n’exonère pas de la garantie des vices cachés, mais sans procès-verbal de CT valide (< 6 mois) ou de contre-visite (< 2 mois), l’immatriculation sur l’ANTS sera bloquée jusqu’aux réparations.'
    );
    questions.push(
      'Disposez-vous d’un procès-verbal de contrôle technique récent (même en contre-visite de moins de 2 mois) listant l’ensemble des points à corriger ?'
    );
    dynamicChecklistItems.push(
      'Procès-verbal de CT : vérifier la date exacte du dernier PV (un PV en contre-visite de moins de 2 mois permet de faire la carte grise ; au-delà ou sans PV, immatriculation impossible avant réparation).'
    );
  } else if (
    typeof anneeMec === 'number' &&
    anneeMec <= new Date().getFullYear() - 4 &&
    !/contr[oô]le\s*technique|\bct\b/i.test(rawNotes)
  ) {
    hasInvalidOrMissingCt = true;
    scorePenalty += 4;
    alerts.push(
      'Contrôle technique non mentionné dans l’annonce : exigez la preuve d’un CT de moins de 6 mois avant la vente.'
    );
    questions.push('Le contrôle technique a-t-il moins de 6 mois ?');
  }

  if (
    /nombre\s*de\s*portes\s*[:\-\n\r]*\s*5\b[\s\S]{0,60}nombre\s*de\s*place\(s\)\s*[:\-\n\r]*\s*1\b/i.test(
      rawNotes
    )
  ) {
    scorePenalty += 4;
    alerts.push(
      'Fiche annonce incohérente (5 portes / 1 place) : vérifiez le nombre de places assises (champ S.1) sur la carte grise.'
    );
    questions.push(
      'J’ai noté « 1 place » sur l’annonce pour 5 portes : la carte grise indique bien 5 places (champ S.1) ?'
    );
  }

  if (
    /non\s*roulant|ne\s*roule\s*pas|pas\s*roul[eé]e?\s*depuis|immobilis[eé]e?\s*depuis/i.test(
      rawNotes
    )
  ) {
    isNonRunning = true;
    hasCorrectiveWork = true;
    scorePenalty += 25;
    declaredDefectsSummary.push('Véhicule non roulant / immobilisé');
    alerts.push(
      'Véhicule non roulant / immobilisé : prévoir un transport sur plateau (essai routier impossible) et une remise en route complète (batterie, fluides, freins, pneus, distribution) — à réserver à un connaisseur ou à un prix cohérent avec l’état.'
    );
    questions.push(
      'Pourquoi le véhicule est-il non roulant, le moteur démarre-t-il et de quand datent les pièces récentes éventuelles ?'
    );
  }

  if (/état\s*du\s*véhicule[\s\S]{0,40}\bendommag[eé]\b|\bendommag[eé]\b/i.test(rawNotes)) {
    scorePenalty += 20;
    extraIndepCost += 450;
    extraDealerCost += 750;
    hasCorrectiveWork = true;
    declaredDefectsSummary.push('État « Endommagé » signalé');
    alerts.push(
      'État « Endommagé » signalé dans l’annonce : vérifiez l’origine des dégâts (carrosserie, châssis, choc ou mécanique), l’absence de procédure VGE/VEI et le coût réel de remise en état (~450 € – 750 € indicatif).'
    );
    questions.push(
      'En quoi consiste exactement l’état « endommagé » (carrosserie ou mécanique) et le véhicule a-t-il subi un sinistre déclaré ?'
    );
  }

  if (/r[eé]parations?\s*(mineures?|majeures?)?\s*[àa]\s*pr[eé]voir/i.test(rawNotes)) {
    scorePenalty += 12;
    extraIndepCost += 300;
    extraDealerCost += 500;
    hasCorrectiveWork = true;
    declaredDefectsSummary.push('Réparations à prévoir');
    alerts.push(
      'Annonce : « réparations à prévoir » mentionnées — vérifier si le contrôle technique est valide ou soumis à contre-visite.'
    );
  }

  for (const rule of LISTING_DEFECT_RULES) {
    if (rule.pattern.test(rawNotes)) {
      if (rule.negativeContext && rule.negativeContext.test(rawNotes)) {
        continue;
      }
      matchedDefectIds.push(rule.id);
      scorePenalty += rule.scorePenalty;
      extraIndepCost += rule.costIndep;
      extraDealerCost += rule.costDealer;
      if (rule.isCorrective) {
        hasCorrectiveWork = true;
      }
      declaredDefectsSummary.push(rule.alertMessage.split(':')[0].trim());
      alerts.push(rule.alertMessage);
      if (rule.sellerQuestion) {
        questions.push(rule.sellerQuestion);
      }
      if (rule.checklistItem) {
        dynamicChecklistItems.push(rule.checklistItem);
      }
    }
  }

  if (
    /\b(import[eé]?|importation|coc\b|certificat\s*de\s*conformit[eé]|malus|plaque\s*ww|quitus\s*fiscal)\b/i.test(
      rawNotes
    )
  ) {
    scorePenalty += 12;
    alerts.push(
      'Vigilance importation (annonce) : véhicule importé ou démarches COC/quitus mentionnées — vérifiez l’éventuel malus CO2/poids et la traçabilité du kilométrage étranger.'
    );
    questions.push(
      'Le véhicule dispose-t-il déjà de sa carte grise française définitive ou du quitus fiscal et du COC ?'
    );
  }

  return {
    scorePenalty,
    hasInvalidOrMissingCt,
    hasExplicitInvalidCt,
    hasCorrectiveWork,
    isNonRunning,
    extraIndepCost,
    extraDealerCost,
    matchedDefectIds,
    declaredDefectsSummary,
    dynamicChecklistItems,
    alerts,
    questions,
  };
}

export function evaluateVehicle(
  extraction: VehicleExtraction,
  sourceNotes?: string,
  listedPriceEur?: number | null
): EngineEvaluationResult {
  const entretienMentions = Array.isArray(extraction.entretien_mentions)
    ? extraction.entretien_mentions
    : [];
  const defautsUtac = Array.isArray(extraction.defauts_utac) ? extraction.defauts_utac : [];
  const freeTextDefects = Array.isArray(extraction.defauts_texte_libre)
    ? extraction.defauts_texte_libre
    : [];

  const combinedEngineText = `${extraction.marque ?? ''} ${extraction.modele ?? ''} ${
    extraction.motorisation_texte ?? ''
  }`.trim();
  const cnitUpper = (extraction.cnit ?? '').toUpperCase();
  const hybridDetected = isHybridText(combinedEngineText);
  const isDieselVehicle =
    /\bdiesel\b|\bhdi\b|\bbluehdi\b|\btdi\b|\bdci\b|\bcdti\b|\bjtd\b|\bmultijet\b/i.test(
      `${combinedEngineText} ${sourceNotes ?? ''}`
    );
  const hasTurboOrForcedInduction = detectTurboOrFap(extraction);

  const alerts: string[] = [];
  const sellerQuestions: string[] = [];

  const hasMotor = Boolean(extraction.motorisation_texte && extraction.motorisation_texte.trim());
  const hasYear = typeof extraction.annee_mec === 'number' && extraction.annee_mec > 0;
  const hasKm = typeof extraction.kilometrage_km === 'number' && extraction.kilometrage_km > 0;
  const hasReadingsOrDefects =
    (Array.isArray(extraction.releves_kilometrage) && extraction.releves_kilometrage.length > 0) ||
    defautsUtac.length > 0 ||
    freeTextDefects.length > 0;

  const listingFlags = detectListingRedFlags(sourceNotes, extraction.annee_mec);
  const priceCheck = evaluatePriceConsistency(extraction, listedPriceEur);
  const contradictionCheck = detectListingContradiction(extraction, sourceNotes);

  let hasCorrectiveWork = listingFlags.hasCorrectiveWork || defautsUtac.length > 0;

  const isVeryIncomplete =
    !hasMotor &&
    !hasYear &&
    !hasKm &&
    !hasReadingsOrDefects &&
    listingFlags.alerts.length === 0 &&
    !priceCheck.alert &&
    !contradictionCheck.alert;

  let rawScore =
    6 + listingFlags.scorePenalty + priceCheck.penalty + contradictionCheck.penalty;
  alerts.push(...listingFlags.alerts);
  if (contradictionCheck.alert) {
    alerts.push(contradictionCheck.alert);
  }
  if (priceCheck.alert) {
    alerts.push(priceCheck.alert);
  }
  sellerQuestions.push(...listingFlags.questions);

  let matchedEngineResult: EngineEvaluationResult['matchedEngine'] = null;
  let intrinsicRisk: {
    organGroup: OrganGroup;
    costIndep: number;
    costDealer: number;
  } | null = null;

  const postOcrValidation = validatePostOcr(extraction);
  if (postOcrValidation.anomalieCompteurOuOcr && postOcrValidation.anomalieDetail) {
    rawScore += 32;
    alerts.push(postOcrValidation.anomalieDetail);
    sellerQuestions.push(
      'Une incohérence chronologique de kilométrage apparaît dans les relevés : pouvez-vous fournir le rapport Histovec complet et l’explication ?'
    );
  }

  const mileageCheck = evaluateMileageConsistency(extraction);
  const kmVal = extraction.kilometrage_km ?? 0;
  if (mileageCheck.status === 'suspicious_low') {
    rawScore += 16;
    if (mileageCheck.note) alerts.push(mileageCheck.note);
    sellerQuestions.push(
      'Le kilométrage est faible par rapport à l’année du véhicule : pouvez-vous fournir l’historique complet des contrôles techniques et factures ?'
    );
  } else if (mileageCheck.status === 'high_mileage') {
    const kmPenalty = kmVal >= 350000 ? 32 : kmVal >= 250000 ? 22 : 12;
    rawScore += kmPenalty;
    if (mileageCheck.note) alerts.push(mileageCheck.note);
  }

  const readings = Array.isArray(extraction.releves_kilometrage)
    ? extraction.releves_kilometrage
    : [];
  const sortedReadings = readings
    .map((r) => ({ ...r, ts: parseReadingDateToTimestamp(r.date) }))
    .filter((r): r is MileageReading & { ts: number } => r.ts !== null && typeof r.km === 'number')
    .sort((a, b) => a.ts - b.ts);

  if (
    sortedReadings.length > 0 &&
    typeof extraction.kilometrage_km === 'number' &&
    !postOcrValidation.anomalieCompteurOuOcr
  ) {
    const latest = sortedReadings[sortedReadings.length - 1];
    const diffKm = extraction.kilometrage_km - latest.km;
    const elapsedDays = Math.max(1, (Date.now() - latest.ts) / (1000 * 60 * 60 * 24));
    const annualizedSinceLastReading = Math.round((diffKm / elapsedDays) * 365);

    if (elapsedDays > 180 && annualizedSinceLastReading > 35000) {
      rawScore += 10;
      alerts.push(
        `Croisement CT/Annonce : progression rapide depuis le dernier relevé (${latest.km.toLocaleString(
          'fr-FR'
        )} km le ${latest.date} -> ${extraction.kilometrage_km.toLocaleString(
          'fr-FR'
        )} km actuels, soit ~${annualizedSinceLastReading.toLocaleString('fr-FR')} km/an).`
      );
    }
  }

  for (const rule of ENGINE_RULES) {
    if (rule.excludeHybrid && hybridDetected) {
      continue;
    }
    if (rule.excludeDiesel && isDieselVehicle) {
      continue;
    }

    const matchesKeyword = combinedEngineText ? rule.matchKeywords.test(combinedEngineText) : false;
    const matchesCnit =
      !postOcrValidation.cnitFallbackToManualEngine && rule.cnitPrefixes
        ? rule.cnitPrefixes.some((prefix) => cnitUpper.startsWith(prefix))
        : false;

    if (matchesKeyword || matchesCnit) {
      const hinge = evaluateHingeStatus(rule, extraction.annee_mec, extraction.mois_mec);
      const proof = hasPositiveMaintenanceProof(entretienMentions, rule.relatedElements);
      const isBeforeFix =
        hinge.status === 'critical_before_fix' || hinge.status === 'hinge_to_verify';

      matchedEngineResult = {
        id: rule.id,
        label: rule.label,
        hingeStatus: hinge.status,
        hingeNote: hinge.note,
      };

      if (hinge.note) {
        alerts.push(hinge.note);
      }

      if (proof.hasToDo || proof.hasDefect) {
        const exposureBonus = isBeforeFix && kmVal >= 60000 ? 22 : 10;
        rawScore += 42 + exposureBonus;
        intrinsicRisk = {
          organGroup: rule.organGroup,
          costIndep: rule.costIndep,
          costDealer: rule.costDealer,
        };
        alerts.push(
          `${rule.label} : intervention à prévoir ou défaut signalé (${rule.riskTitle}).`
        );
        sellerQuestions.push(
          `Pouvez-vous préciser l’historique et le devis/facture concernant : ${rule.label} ?`
        );
      } else if (proof.hasInvoiceProof) {
        rawScore += 6;
        alerts.push(
          `${rule.label} : justificatif d’intervention relevé (vérifier date, kilométrage et détail des pièces sur la facture).`
        );
      } else if (proof.hasDeclaredProof) {
        const exposureBonus = isBeforeFix && kmVal >= 60000 ? 16 : 6;
        rawScore += 28 + exposureBonus;
        intrinsicRisk = {
          organGroup: rule.organGroup,
          costIndep: Math.round(rule.costIndep * 0.65),
          costDealer: Math.round(rule.costDealer * 0.65),
        };
        alerts.push(`${rule.label} : entretien déclaré sans facture jointe.`);
        sellerQuestions.push(
          `L’entretien lié à (${rule.label}) est mentionné : avez-vous la facture détaillée à transmettre ?`
        );
      } else if (isBeforeFix) {
        const exposureBonus = kmVal >= 75000 ? 24 : kmVal >= 50000 ? 14 : 6;
        rawScore += 36 + exposureBonus;
        intrinsicRisk = {
          organGroup: rule.organGroup,
          costIndep: rule.costIndep,
          costDealer: rule.costDealer,
        };
        alerts.push(`${rule.riskTitle} — aucun justificatif d’entretien détecté à ce stade.`);
        sellerQuestions.push(
          `Quel est l’historique d’entretien exact de ce moteur (${rule.label}) et avez-vous les factures correspondantes ?`
        );
      }

      break;
    }
  }

  let totalIndep = (intrinsicRisk ? intrinsicRisk.costIndep : 0) + listingFlags.extraIndepCost;
  let totalDealer = (intrinsicRisk ? intrinsicRisk.costDealer : 0) + listingFlags.extraDealerCost;
  let minorDefectsCount = 0;

  if (listingFlags.isNonRunning) {
    totalIndep = Math.max(totalIndep, 950);
    totalDealer = Math.max(totalDealer, 1450);
  }

  for (const defect of defautsUtac) {
    const mapped = mapUtacDefectToOrganAndCost(defect);
    const weight = defect.gravite === 'critique' ? 24 : defect.gravite === 'majeure' ? 14 : 5;
    rawScore += weight;

    if (defect.gravite === 'mineure') {
      minorDefectsCount += 1;
    } else {
      alerts.push(
        `Défaut CT (${defect.gravite}) : ${defect.libelle}${defect.code ? ` [${defect.code}]` : ''}.`
      );
    }

    if (intrinsicRisk && mapped.organGroup === intrinsicRisk.organGroup) {
      totalIndep =
        Math.max(totalIndep, mapped.costIndep) + Math.min(totalIndep, mapped.costIndep) * 0.2;
      totalDealer =
        Math.max(totalDealer, mapped.costDealer) + Math.min(totalDealer, mapped.costDealer) * 0.2;
    } else {
      totalIndep += mapped.costIndep;
      totalDealer += mapped.costDealer;
    }
  }

  if (minorDefectsCount >= 3) {
    alerts.push(
      `Contrôle technique : ${minorDefectsCount} défaillances mineures relevées (usure globale à chiffrer à moyen terme).`
    );
  }

  const declaredDefectsSummary = [...listingFlags.declaredDefectsSummary];

  for (const item of freeTextDefects) {
    const intituleLower = (item.intitule ?? '').toLowerCase();
    const alreadyCoveredByRule =
      (/batt?erie/i.test(intituleLower) && listingFlags.matchedDefectIds.includes('battery_issue')) ||
      (/vitre|l[eè]ve/i.test(intituleLower) &&
        listingFlags.matchedDefectIds.includes('window_regulator')) ||
      (/clim/i.test(intituleLower) && listingFlags.matchedDefectIds.includes('ac_issue')) ||
      (/gan[gt]s?/i.test(intituleLower) && listingFlags.matchedDefectIds.includes('glovebox_latch')) ||
      (/embrayage|volant/i.test(intituleLower) &&
        listingFlags.matchedDefectIds.includes('clutch_flywheel')) ||
      (/[eé]chappement|silencieux|pot\b/i.test(intituleLower) &&
        listingFlags.matchedDefectIds.includes('exhaust_hole_leak'));

    if (alreadyCoveredByRule || !item.intitule?.trim()) {
      continue;
    }

    hasCorrectiveWork = true;
    const penalty =
      item.gravite_estimee === 'elevee' ? 20 : item.gravite_estimee === 'moyenne' ? 10 : 4;
    rawScore += penalty;
    const indepVal = Math.max(0, Number(item.cout_indep_estime) || 0);
    const dealerVal = Math.max(indepVal, Number(item.cout_concession_estime) || indepVal);
    totalIndep += indepVal;
    totalDealer += dealerVal;
    declaredDefectsSummary.push(item.intitule.trim());
    alerts.push(
      `Défaut relevé dans l’annonce (${item.intitule.trim()}) : estimation ~${indepVal.toLocaleString(
        'fr-FR'
      )} € – ${dealerVal.toLocaleString('fr-FR')} €.`
    );
  }

  for (const mention of entretienMentions) {
    const detailLower = (mention.detail ?? '').toLowerCase();
    const isRoutineService = /vidange|filtres?|essuie[- ]glace|ampoule|balais/i.test(detailLower);
    const isAlreadyHandled =
      (/batt?erie/i.test(detailLower) && listingFlags.matchedDefectIds.includes('battery_issue')) ||
      (/vitre|l[eè]ve/i.test(detailLower) &&
        listingFlags.matchedDefectIds.includes('window_regulator')) ||
      (/clim/i.test(detailLower) && listingFlags.matchedDefectIds.includes('ac_issue')) ||
      (/gan[gt]s?/i.test(detailLower) && listingFlags.matchedDefectIds.includes('glovebox_latch')) ||
      (/embrayage|volant/i.test(detailLower) &&
        listingFlags.matchedDefectIds.includes('clutch_flywheel')) ||
      (/[eé]chappement|silencieux|pot\b/i.test(detailLower) &&
        listingFlags.matchedDefectIds.includes('exhaust_hole_leak'));

    if (isAlreadyHandled) {
      continue;
    }

    if (mention.statut === 'defaut_signale') {
      hasCorrectiveWork = true;
      rawScore += 18;
      const label = mention.detail ? `${mention.element} (${mention.detail})` : mention.element;
      declaredDefectsSummary.push(label);
      alerts.push(`Défaut signalé sur l’élément : ${label}.`);
      if (listingFlags.matchedDefectIds.length === 0 && freeTextDefects.length === 0) {
        totalIndep += 350;
        totalDealer += 550;
      }
    } else if (mention.statut === 'a_prevoir') {
      if (isRoutineService) {
        rawScore += 3;
        totalIndep += 110;
        totalDealer += 180;
      } else {
        rawScore += 10;
        if (
          listingFlags.matchedDefectIds.length === 0 &&
          freeTextDefects.length === 0 &&
          !intrinsicRisk
        ) {
          totalIndep += 250;
          totalDealer += 400;
        }
      }
    }
  }

  if (
    typeof listedPriceEur === 'number' &&
    listedPriceEur > 0 &&
    totalIndep > listedPriceEur
  ) {
    alerts.push(
      `Rentabilité défavorable : le budget de remise en état estimé (${Math.round(
        totalIndep
      ).toLocaleString('fr-FR')} € – ${Math.round(totalDealer).toLocaleString(
        'fr-FR'
      )} €) dépasse le prix affiché (${listedPriceEur.toLocaleString('fr-FR')} €).`
    );
  }

  const critAir = computeCritAir(extraction, sourceNotes);

  if (isVeryIncomplete) {
    alerts.unshift(
      'Informations insuffisantes pour conclure : précisez au moins la motorisation, la date de mise en circulation et le kilométrage (ou importez un document).'
    );
    return {
      matchedEngine: matchedEngineResult,
      hasTurboOrForcedInduction,
      hasCorrectiveWork: false,
      hasInvalidOrMissingCt: listingFlags.hasInvalidOrMissingCt,
      hasExplicitInvalidCt: listingFlags.hasExplicitInvalidCt,
      isNonRunning: listingFlags.isNonRunning,
      declaredDefectsSummary,
      dynamicChecklistItems: listingFlags.dynamicChecklistItems,
      mileageCheck,
      postOcrValidation,
      scoreRisque: 0,
      incompleteData: true,
      verdict: 'DONNEES_INCOMPLETES',
      costTier: 'none',
      costTierLabel: 'Aucun poste chiffré',
      estimatedRepairCost: {
        independant: 0,
        concession: 0,
        diyOrUsedParts: 0,
      },
      critAir,
      alerts,
      sellerQuestions,
    };
  }

  const clampedRaw = Math.max(0, rawScore);
  const scoreRisque = Math.min(100, Math.round(100 * (1 - Math.exp(-clampedRaw / 55))));

  let verdict: EvaluationVerdict = 'FAVORABLE';
  if (
    scoreRisque >= 60 ||
    postOcrValidation.anomalieCompteurOuOcr ||
    defautsUtac.some((d) => d.gravite === 'critique')
  ) {
    verdict = 'RISQUE_ELEVE';
  } else if (scoreRisque >= 30 || alerts.length > 0) {
    verdict = 'VIGILANCE';
  }

  const roundedIndep = Math.round(totalIndep / 10) * 10;
  const roundedDealer = Math.round(totalDealer / 10) * 10;
  const roundedDiy = Math.round((totalIndep * 0.55) / 10) * 10;
  const tierInfo = buildCostTier(roundedIndep);

  return {
    matchedEngine: matchedEngineResult,
    hasTurboOrForcedInduction,
    hasCorrectiveWork,
    hasInvalidOrMissingCt: listingFlags.hasInvalidOrMissingCt,
    hasExplicitInvalidCt: listingFlags.hasExplicitInvalidCt,
    isNonRunning: listingFlags.isNonRunning,
    declaredDefectsSummary,
    dynamicChecklistItems: listingFlags.dynamicChecklistItems,
    mileageCheck,
    postOcrValidation,
    scoreRisque,
    incompleteData: false,
    verdict,
    costTier: tierInfo.tier,
    costTierLabel: tierInfo.label,
    estimatedRepairCost: {
      independant: roundedIndep,
      concession: roundedDealer,
      diyOrUsedParts: roundedDiy,
    },
    critAir,
    alerts,
    sellerQuestions,
  };
}