import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  BarrioDoc,
  CaseStatus,
  ExactReportDoc,
  GenderOption,
  GenderRollupDoc,
  HeatmapAggregateDoc,
  LatLngPoint,
  ModerationStatus,
  PanicAlertDoc,
  PublicReportDoc,
  ReportCategory,
  ReportStatusDoc,
  SafePointDoc,
  TimeSlot,
} from '../types';
import {
  approximateCoordinate,
  getTimeSlotFromHour,
  pointInPolygon,
  sanitizePublicSummary,
} from './privacy';

export const FICTITIOUS_BARRIO_IDS = {
  CENTRO: 'barrio_fic_centro',
  NUPORA: 'barrio_fic_nupora',
  SANTA_HELENA: 'barrio_fic_santa_helena',
  SANTA_CLARA: 'barrio_fic_santa_clara',
  VILLA_LONGA: 'barrio_fic_villa_longa',
} as const;

const FICTITIOUS_BARRIOS: Array<Omit<BarrioDoc, 'createdAt' | 'updatedAt'>> = [
  {
    id: FICTITIOUS_BARRIO_IDS.CENTRO,
    name: 'Barrio Centro Garupá (Ficticio)',
    code: 'fic_centro',
    isFictitious: true,
    coordinates: [
      { lat: -27.4768, lng: -55.8415 },
      { lat: -27.4765, lng: -55.8225 },
      { lat: -27.4885, lng: -55.8215 },
      { lat: -27.4892, lng: -55.8395 },
    ],
  },
  {
    id: FICTITIOUS_BARRIO_IDS.NUPORA,
    name: 'Barrio Ñu Porá (Ficticio)',
    code: 'fic_nupora',
    isFictitious: true,
    coordinates: [
      { lat: -27.4645, lng: -55.8485 },
      { lat: -27.4642, lng: -55.8315 },
      { lat: -27.4760, lng: -55.8310 },
      { lat: -27.4765, lng: -55.8475 },
    ],
  },
  {
    id: FICTITIOUS_BARRIO_IDS.SANTA_HELENA,
    name: 'Barrio Santa Helena (Ficticio)',
    code: 'fic_santa_helena',
    isFictitious: true,
    coordinates: [
      { lat: -27.4628, lng: -55.8775 },
      { lat: -27.4625, lng: -55.8580 },
      { lat: -27.4695, lng: -55.8565 },
      { lat: -27.4755, lng: -55.8605 },
      { lat: -27.4748, lng: -55.8780 },
    ],
  },
  {
    id: FICTITIOUS_BARRIO_IDS.SANTA_CLARA,
    name: 'Barrio Santa Clara (Ficticio)',
    code: 'fic_santa_clara',
    isFictitious: true,
    coordinates: [
      { lat: -27.4502, lng: -55.8465 },
      { lat: -27.4495, lng: -55.8325 },
      { lat: -27.4548, lng: -55.8285 },
      { lat: -27.4635, lng: -55.8310 },
      { lat: -27.4638, lng: -55.8475 },
    ],
  },
  {
    id: FICTITIOUS_BARRIO_IDS.VILLA_LONGA,
    name: 'Barrio Villa Longa (Ficticio)',
    code: 'fic_villa_longa',
    isFictitious: true,
    coordinates: [
      { lat: -27.4500, lng: -55.8705 },
      { lat: -27.4495, lng: -55.8515 },
      { lat: -27.4560, lng: -55.8485 },
      { lat: -27.4622, lng: -55.8505 },
      { lat: -27.4618, lng: -55.8710 },
    ],
  },
];

const FICTITIOUS_SAFE_POINTS: Array<Omit<SafePointDoc, 'createdAt' | 'updatedAt'>> = [
  {
    id: 'sp_fic_1',
    name: 'Farmacia Misiones Centro (Ficticio)',
    category: 'Farmacia',
    address: 'Av. Las Américas 412, Garupá',
    lat: -27.4822,
    lng: -55.8318,
    hours: '08:00 a 22:00',
    isOpen24h: false,
    qrCodeId: 'GS-SP-FIC-001',
    barrioId: FICTITIOUS_BARRIO_IDS.CENTRO,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_2',
    name: 'Estación de Servicio Ruta 12 Centro (Ficticio)',
    category: 'Estación 24h',
    address: 'RN 12 Km 14.5, Garupá',
    lat: -27.4792,
    lng: -55.8262,
    hours: 'Abierto 24 horas',
    isOpen24h: true,
    qrCodeId: 'GS-SP-FIC-002',
    barrioId: FICTITIOUS_BARRIO_IDS.CENTRO,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_3',
    name: 'Almacén Don Tito Ñu Porá (Ficticio)',
    category: 'Despensa',
    address: 'Calle Los Lapachos 185, Ñu Porá',
    lat: -27.4682,
    lng: -55.8428,
    hours: '07:30 a 21:30',
    isOpen24h: false,
    qrCodeId: 'GS-SP-FIC-003',
    barrioId: FICTITIOUS_BARRIO_IDS.NUPORA,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_4',
    name: 'CAPS Santa Helena (Ficticio)',
    category: 'Centro de Salud',
    address: 'Av. Santa Helena 920, Santa Helena',
    lat: -27.4662,
    lng: -55.8685,
    hours: '07:00 a 20:00',
    isOpen24h: false,
    qrCodeId: 'GS-SP-FIC-004',
    barrioId: FICTITIOUS_BARRIO_IDS.SANTA_HELENA,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_5',
    name: 'Kiosco 24h Terminal Garupá (Ficticio)',
    category: 'Kiosco 24h',
    address: 'Acceso Sur y Av. Mitre, Garupá',
    lat: -27.4860,
    lng: -55.8358,
    hours: 'Abierto 24 horas',
    isOpen24h: true,
    qrCodeId: 'GS-SP-FIC-005',
    barrioId: FICTITIOUS_BARRIO_IDS.CENTRO,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_6',
    name: 'Librería y Copias El Norte (Ficticio)',
    category: 'Comercio adherido',
    address: 'Calle Yerba Mate 304, Ñu Porá',
    lat: -27.4728,
    lng: -55.8352,
    hours: '08:00 a 20:30',
    isOpen24h: false,
    qrCodeId: 'GS-SP-FIC-006',
    barrioId: FICTITIOUS_BARRIO_IDS.NUPORA,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_7',
    name: 'Posta Preventiva RP 105 Santa Helena (Ficticio)',
    category: 'Posta 24h',
    address: 'Colectora RP 105 y Calle 14, Santa Helena',
    lat: -27.4718,
    lng: -55.8732,
    hours: 'Abierto 24 horas',
    isOpen24h: true,
    qrCodeId: 'GS-SP-FIC-007',
    barrioId: FICTITIOUS_BARRIO_IDS.SANTA_HELENA,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_8',
    name: 'Farmacia del Sur Santa Helena (Ficticio)',
    category: 'Farmacia',
    address: 'Av. Las Américas y Calle 8, Santa Helena',
    lat: -27.4688,
    lng: -55.8608,
    hours: '08:00 a 22:00',
    isOpen24h: false,
    qrCodeId: 'GS-SP-FIC-008',
    barrioId: FICTITIOUS_BARRIO_IDS.SANTA_HELENA,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_9',
    name: 'Estación de Servicio Villa Longa (Ficticio)',
    category: 'Estación 24h',
    address: 'RN 12 Km 11.8, Villa Longa',
    lat: -27.4545,
    lng: -55.8635,
    hours: 'Abierto 24 horas',
    isOpen24h: true,
    qrCodeId: 'GS-SP-FIC-009',
    barrioId: FICTITIOUS_BARRIO_IDS.VILLA_LONGA,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_10',
    name: 'Autoservicio La Colectora Villa Longa (Ficticio)',
    category: 'Comercio adherido',
    address: 'Colectora RN 12 y Calle 22, Villa Longa',
    lat: -27.4582,
    lng: -55.8532,
    hours: '07:30 a 22:00',
    isOpen24h: false,
    qrCodeId: 'GS-SP-FIC-010',
    barrioId: FICTITIOUS_BARRIO_IDS.VILLA_LONGA,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_11',
    name: 'Farmacia Santa Clara (Ficticio)',
    category: 'Farmacia',
    address: 'Av. Santa Clara 450, Santa Clara',
    lat: -27.4538,
    lng: -55.8415,
    hours: '08:00 a 21:30',
    isOpen24h: false,
    qrCodeId: 'GS-SP-FIC-011',
    barrioId: FICTITIOUS_BARRIO_IDS.SANTA_CLARA,
    active: true,
    isFictitious: true,
  },
  {
    id: 'sp_fic_12',
    name: 'Kiosco 24h Plaza Santa Clara (Ficticio)',
    category: 'Kiosco 24h',
    address: 'Calle Horacio Quiroga 210, Santa Clara',
    lat: -27.4595,
    lng: -55.8338,
    hours: 'Abierto 24 horas',
    isOpen24h: true,
    qrCodeId: 'GS-SP-FIC-012',
    barrioId: FICTITIOUS_BARRIO_IDS.SANTA_CLARA,
    active: true,
    isFictitious: true,
  },
];

const CATEGORIES: ReportCategory[] = ['robo', 'alumbrado', 'zona_insegura', 'acoso', 'otro'];
const GENDERS: GenderOption[] = ['mujer', 'hombre', 'no_binario', 'prefiero_no_decir'];
const SAMPLE_DETAILS: Record<ReportCategory, string[]> = {
  robo: [
    'FICTICIO: Arrebato cerca de la parada de colectivo.',
    'FICTICIO: Intento de robo de bicicleta en esquina poco iluminada.',
    'FICTICIO: Sustracción de pertenencias en horario de salida escolar.',
  ],
  alumbrado: [
    'FICTICIO: Tres luminarias apagadas hace más de una semana en la cuadra.',
    'FICTICIO: Poste con luz intermitente en cruce peatonal.',
    'FICTICIO: Tramo oscuro entre pasaje y avenida principal.',
  ],
  zona_insegura: [
    'FICTICIO: Baldío con pastizales altos sin cerco ni iluminación.',
    'FICTICIO: Esquina con visibilidad reducida y vereda rota.',
    'FICTICIO: Pasillo peatonal oscuro durante la noche.',
  ],
  acoso: ['FICTICIO: Situación de acoso callejero reportada de forma reservada.'],
  otro: [
    'FICTICIO: Semáforo peatonal sin funcionar en intersección transitada.',
    'FICTICIO: Pedido vecinal de mayor presencia preventiva en plaza.',
  ],
};

const CATEGORY_LABELS_MAP: Record<ReportCategory, string> = {
  robo: 'Robo',
  acoso: 'Acoso',
  alumbrado: 'Alumbrado',
  zona_insegura: 'Zona insegura',
  otro: 'Otro',
};

// Target report distribution across the 5 barrios (total: 90)
// Keeps Centro & Santa Clara >20 ("Muchos reportes"), Villa Longa & Santa Helena 9..20 ("Atención"), Ñu Porá <=8 ("Pocos reportes")
const BARRIO_REPORT_PLAN: Array<{ barrioIdx: number; count: number }> = [
  { barrioIdx: 0, count: 24 }, // Centro Garupá
  { barrioIdx: 3, count: 22 }, // Santa Clara
  { barrioIdx: 4, count: 18 }, // Villa Longa
  { barrioIdx: 2, count: 18 }, // Santa Helena
  { barrioIdx: 1, count: 8 }, // Ñu Porá
];

const TOTAL_FICTITIOUS_REPORTS = BARRIO_REPORT_PLAN.reduce((sum, item) => sum + item.count, 0);

function seededRandom(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

function fract(val: number): number {
  return val - Math.floor(val);
}

/**
 * Generates maximally dispersed coordinates inside a barrio polygon using a 2D R2 low-discrepancy
 * sequence (plastic constant) with clamping into the polygon boundary.
 */
function dispersedPointInBarrio(
  barrio: Omit<BarrioDoc, 'createdAt' | 'updatedAt'>,
  localIdx: number,
  barrioSeed: number
): LatLngPoint {
  const lats = barrio.coordinates.map((c) => c.lat);
  const lngs = barrio.coordinates.map((c) => c.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);

  const centroid = barrio.coordinates.reduce(
    (acc, cur) => ({
      lat: acc.lat + cur.lat / barrio.coordinates.length,
      lng: acc.lng + cur.lng / barrio.coordinates.length,
    }),
    { lat: 0, lng: 0 }
  );

  // R2 plastic-constant quasi-random sequence spreads points evenly across the entire polygon
  const R2_ALPHA = 0.7548776662466927;
  const R2_BETA = 0.5698402909980532;
  const u = fract(0.37 + localIdx * R2_ALPHA + barrioSeed * 0.173);
  const v = fract(0.61 + localIdx * R2_BETA + barrioSeed * 0.291);

  const jitterLat = (seededRandom(localIdx * 17 + barrioSeed * 53 + 7) - 0.5) * 0.04;
  const jitterLng = (seededRandom(localIdx * 31 + barrioSeed * 71 + 13) - 0.5) * 0.04;

  const normLat = Math.min(0.94, Math.max(0.06, 0.07 + u * 0.86 + jitterLat));
  const normLng = Math.min(0.94, Math.max(0.06, 0.07 + v * 0.86 + jitterLng));

  let candidate: LatLngPoint = {
    lat: Number((minLat + (maxLat - minLat) * normLat).toFixed(5)),
    lng: Number((minLng + (maxLng - minLng) * normLng).toFixed(5)),
  };

  for (let step = 0; step < 8 && !pointInPolygon(candidate, barrio.coordinates); step++) {
    candidate = {
      lat: Number((candidate.lat * 0.75 + centroid.lat * 0.25).toFixed(5)),
      lng: Number((candidate.lng * 0.75 + centroid.lng * 0.25).toFixed(5)),
    };
  }

  return candidate;
}

export function buildFictitiousDataset(): {
  barrios: BarrioDoc[];
  safePoints: SafePointDoc[];
  exactReports: ExactReportDoc[];
  publicReports: PublicReportDoc[];
  reportStatuses: Record<string, ReportStatusDoc>;
  heatmapAggregates: HeatmapAggregateDoc[];
  genderRollups: GenderRollupDoc[];
  panicAlerts: PanicAlertDoc[];
} {
  const now = new Date();
  const exactReports: ExactReportDoc[] = [];
  const publicReports: PublicReportDoc[] = [];
  const reportStatuses: Record<string, ReportStatusDoc> = {};
  const heatmapBuckets: Record<string, HeatmapAggregateDoc> = {};
  const genderBuckets: Record<string, GenderRollupDoc> = {};

  // Build ordered assignment slots interleaved across barrios so dates & categories distribute naturally
  const barrioAssignments: Array<{ barrioIdx: number; localIdx: number }> = [];
  const maxBarrioCount = Math.max(...BARRIO_REPORT_PLAN.map((p) => p.count));
  for (let round = 0; round < maxBarrioCount; round++) {
    for (const plan of BARRIO_REPORT_PLAN) {
      if (round < plan.count) {
        barrioAssignments.push({ barrioIdx: plan.barrioIdx, localIdx: round });
      }
    }
  }

  for (let i = 0; i < barrioAssignments.length; i++) {
    const { barrioIdx, localIdx } = barrioAssignments[i];
    const r3 = seededRandom(i + 201);
    const r4 = seededRandom(i + 301);

    const barrio = FICTITIOUS_BARRIOS[barrioIdx];
    const exactPoint = dispersedPointInBarrio(barrio, localIdx, barrioIdx + 1);
    const reportId = `rep_fic_${String(i + 1).padStart(3, '0')}`;
    const approx = approximateCoordinate(exactPoint.lat, exactPoint.lng, reportId);

    const catIdx = r3 < 0.34 ? 0 : r3 < 0.62 ? 1 : r3 < 0.80 ? 2 : r3 < 0.90 ? 3 : 4;
    const category = CATEGORIES[catIdx];

    const daysBack = Math.floor(r4 * 27);
    const d = new Date(now.getTime() - daysBack * 86400000);
    const dateStr = d.toISOString().slice(0, 10);

    const hour = Math.floor(seededRandom(i + 401) * 24);
    const timeSlot = getTimeSlotFromHour(hour);

    const gr = seededRandom(i + 501);
    const gender: GenderOption =
      gr < 0.44 ? GENDERS[0] : gr < 0.82 ? GENDERS[1] : gr < 0.97 ? GENDERS[3] : GENDERS[2];

    const isApproved = i % 5 !== 0;
    const moderationStatus: ModerationStatus = isApproved ? 'aprobado' : 'pendiente';
    const statuses: CaseStatus[] = ['recibido', 'en_revision', 'derivado', 'respondido', 'resuelto'];
    const caseStatus: CaseStatus = isApproved ? statuses[i % statuses.length] : 'recibido';

    const trackingCode = `GS-FC${String(i + 10).padStart(2, '0')}-F${i % 10}`;
    const detailsArr = SAMPLE_DETAILS[category];
    const detail = detailsArr[i % detailsArr.length];
    const publicResponse =
      caseStatus === 'respondido' || caseStatus === 'resuelto'
        ? 'FICTICIO: Cuadrilla municipal o patrullaje preventivo asignado al sector.'
        : '';

    const history = [
      {
        status: 'recibido' as CaseStatus,
        at: `${dateStr}T${String(hour).padStart(2, '0')}:15:00Z`,
        note: 'Reporte ficticio recibido.',
        actorRole: 'sistema',
      },
    ];
    if (caseStatus !== 'recibido') {
      history.push({
        status: caseStatus,
        at: `${dateStr}T${String(Math.min(23, hour + 1)).padStart(2, '0')}:30:00Z`,
        note: publicResponse || 'FICTICIO: Caso actualizado para seguimiento.',
        actorRole: 'municipio',
      });
    }

    const supportCount = Math.floor(seededRandom(i + 601) * 14);

    exactReports.push({
      id: reportId,
      trackingCode,
      category,
      exactLat: exactPoint.lat,
      exactLng: exactPoint.lng,
      approxLat: approx.lat,
      approxLng: approx.lng,
      barrioId: barrio.id,
      barrioName: barrio.name,
      dateStr,
      timeSlot,
      hour,
      detail,
      photoDataUrl: '',
      photoHasWarning: false,
      photoApproved: false,
      photoBlurred: false,
      aiPriority:
        category === 'robo' || category === 'acoso'
          ? 'alta'
          : category === 'alumbrado'
            ? 'media'
            : 'baja',
      aiSuggestedCategory: category,
      aiPiiWarning: '',
      aiDuplicateOf: '',
      moderationStatus,
      caseStatus,
      assignedTo: caseStatus === 'derivado' ? 'Patrulla Garupá Sur' : '',
      internalNotes: 'Dato FICTICIO de demostración.',
      publicResponse,
      supportCount,
      statusHistory: history,
      isFictitious: true,
    });

    reportStatuses[trackingCode] = {
      trackingCode,
      category,
      barrioName: barrio.name,
      moderationStatus,
      caseStatus,
      publicResponse,
      statusHistory: history,
      isFictitious: true,
    };

    if (isApproved && category !== 'acoso') {
      publicReports.push({
        id: reportId,
        trackingCode,
        category,
        approxLat: approx.lat,
        approxLng: approx.lng,
        barrioId: barrio.id,
        barrioName: barrio.name,
        dateStr,
        timeSlot,
        hour,
        summary: sanitizePublicSummary(detail, CATEGORY_LABELS_MAP[category], barrio.name),
        photoApprovedUrl: '',
        verifiedByModerator: true,
        caseStatus,
        publicResponse,
        supportCount,
        statusHistory: history,
        isFictitious: true,
      });
    }

    const gridKey = `${Math.round(approx.lat * 350)}_${Math.round(approx.lng * 350)}`;
    const hmId = `hm_fic_${dateStr}_${timeSlot}_${barrio.code}_${category}_${gridKey}`;
    if (!heatmapBuckets[hmId]) {
      heatmapBuckets[hmId] = {
        id: hmId,
        approxLat: approx.lat,
        approxLng: approx.lng,
        barrioId: barrio.id,
        barrioName: barrio.name,
        category,
        dateStr,
        timeSlot,
        hour,
        verifiedCount: 0,
        unverifiedCount: 0,
        isFictitious: true,
      };
    }
    if (isApproved) heatmapBuckets[hmId].verifiedCount += 1;
    else heatmapBuckets[hmId].unverifiedCount += 1;

    const grId = `gr_fic_${dateStr}_${barrio.code}_${category}_${timeSlot}`;
    if (!genderBuckets[grId]) {
      genderBuckets[grId] = {
        id: grId,
        barrioId: barrio.id,
        category,
        timeSlot,
        dateStr,
        mujer: 0,
        hombre: 0,
        no_binario: 0,
        prefiero_no_decir: 0,
        isFictitious: true,
      };
    }
    genderBuckets[grId][gender] += 1;
  }

  return {
    barrios: FICTITIOUS_BARRIOS,
    safePoints: FICTITIOUS_SAFE_POINTS,
    exactReports,
    publicReports,
    reportStatuses,
    heatmapAggregates: Object.values(heatmapBuckets),
    genderRollups: Object.values(genderBuckets),
    panicAlerts: [
      {
        id: 'panic_fic_01',
        approxLat: -27.481,
        approxLng: -55.831,
        exactLat: -27.4815,
        exactLng: -55.8308,
        barrioId: FICTITIOUS_BARRIO_IDS.CENTRO,
        barrioName: 'Barrio Centro Garupá (Ficticio)',
        status: 'activa',
        cancelTokenHash: 'fictitious_token_0001',
        isFictitious: true,
      },
      {
        id: 'panic_fic_02',
        approxLat: -27.4682,
        approxLng: -55.8682,
        exactLat: -27.4685,
        exactLng: -55.8686,
        barrioId: FICTITIOUS_BARRIO_IDS.SANTA_HELENA,
        barrioName: 'Barrio Santa Helena (Ficticio)',
        status: 'activa',
        cancelTokenHash: 'fictitious_token_0002',
        isFictitious: true,
      },
    ],
  };
}

async function clearFictitiousCollections(): Promise<number> {
  const collectionsToClean = [
    'barrios',
    'safe_points',
    'reports_exact',
    'reports_public',
    'report_status',
    'heatmap_aggregates',
    'gender_rollups',
    'panic_alerts',
  ];

  let deletedTotal = 0;
  for (const colName of collectionsToClean) {
    if (colName === 'report_status') {
      const batch = writeBatch(db);
      for (let i = 0; i < TOTAL_FICTITIOUS_REPORTS; i++) {
        const trackingCode = `GS-FC${String(i + 10).padStart(2, '0')}-F${i % 10}`;
        batch.delete(doc(db, 'report_status', trackingCode));
        deletedTotal++;
      }
      await batch.commit();
      continue;
    }

    const snap = await getDocs(query(collection(db, colName), where('isFictitious', '==', true)));
    if (snap.empty) continue;

    const docs = snap.docs;
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const d of docs.slice(i, i + 400)) {
        batch.delete(d.ref);
        deletedTotal++;
      }
      await batch.commit();
    }
  }
  return deletedTotal;
}

export async function seedFictitiousData(
  actorUid: string
): Promise<{ createdReports: number; createdBarrios: number; createdSafePoints: number }> {
  const dataset = buildFictitiousDataset();

  try {
    // Remove previous fictitious documents cleanly so relocated zones/buckets don't leave stale coords
    await clearFictitiousCollections();

    const headerBatch = writeBatch(db);
    for (const b of dataset.barrios) {
      headerBatch.set(doc(db, 'barrios', b.id), {
        name: b.name,
        code: b.code,
        coordinates: b.coordinates,
        isFictitious: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const sp of dataset.safePoints) {
      headerBatch.set(doc(db, 'safe_points', sp.id), {
        name: sp.name,
        category: sp.category,
        address: sp.address,
        lat: sp.lat,
        lng: sp.lng,
        hours: sp.hours,
        isOpen24h: sp.isOpen24h,
        qrCodeId: sp.qrCodeId,
        barrioId: sp.barrioId,
        active: true,
        isFictitious: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    for (const alert of dataset.panicAlerts) {
      headerBatch.set(doc(db, 'panic_alerts', alert.id), {
        approxLat: alert.approxLat,
        approxLng: alert.approxLng,
        exactLat: alert.exactLat,
        exactLng: alert.exactLng,
        barrioId: alert.barrioId,
        barrioName: alert.barrioName,
        status: alert.status,
        cancelTokenHash: alert.cancelTokenHash,
        isFictitious: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await headerBatch.commit();

    // Commit reports in safe chunks (up to 45 reports -> max 135 writes per batch)
    const publicById = new Map(dataset.publicReports.map((p) => [p.id, p]));
    for (let i = 0; i < dataset.exactReports.length; i += 45) {
      const slice = dataset.exactReports.slice(i, i + 45);
      const batch = writeBatch(db);
      for (const rep of slice) {
        batch.set(doc(db, 'reports_exact', rep.id), {
          ...rep,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const statusDoc = dataset.reportStatuses[rep.trackingCode];
        if (statusDoc) {
          batch.set(doc(db, 'report_status', rep.trackingCode), {
            ...statusDoc,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        const pubDoc = publicById.get(rep.id);
        if (pubDoc) {
          batch.set(doc(db, 'reports_public', pubDoc.id), {
            ...pubDoc,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }

    // Commit heatmap & gender aggregates in chunks of 400
    const aggOps: Array<{ col: 'heatmap_aggregates' | 'gender_rollups'; id: string; data: object }> = [
      ...dataset.heatmapAggregates.map((h) => ({
        col: 'heatmap_aggregates' as const,
        id: h.id,
        data: { ...h, updatedAt: serverTimestamp() },
      })),
      ...dataset.genderRollups.map((g) => ({
        col: 'gender_rollups' as const,
        id: g.id,
        data: { ...g, updatedAt: serverTimestamp() },
      })),
    ];

    for (let i = 0; i < aggOps.length; i += 400) {
      const slice = aggOps.slice(i, i + 400);
      const aggBatch = writeBatch(db);
      for (const op of slice) {
        aggBatch.set(doc(db, op.col, op.id), op.data);
      }
      if (i + 400 >= aggOps.length) {
        aggBatch.set(doc(db, 'audit_logs', `audit_seed_${Date.now()}`), {
          actorUid,
          actorRole: 'admin',
          action: 'seed_fictitious_data',
          targetCollection: 'multiple',
          targetId: 'fictitious_pack',
          details: `Carga de ${dataset.exactReports.length} reportes, ${dataset.safePoints.length} Puntos Seguros y ${dataset.barrios.length} barrios FICTICIOS.`,
          createdAt: serverTimestamp(),
        });
      }
      await aggBatch.commit();
    }

    return {
      createdReports: dataset.exactReports.length,
      createdBarrios: dataset.barrios.length,
      createdSafePoints: dataset.safePoints.length,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'seedFictitiousData');
  }
}

export async function deleteFictitiousData(actorUid: string): Promise<number> {
  try {
    const deletedTotal = await clearFictitiousCollections();

    const auditBatch = writeBatch(db);
    auditBatch.set(doc(db, 'audit_logs', `audit_clean_${Date.now()}`), {
      actorUid,
      actorRole: 'admin',
      action: 'delete_fictitious_data',
      targetCollection: 'multiple',
      targetId: 'fictitious_pack',
      details: `Eliminación completa de datos FICTICIOS (${deletedTotal} documentos).`,
      createdAt: serverTimestamp(),
    });
    await auditBatch.commit();

    return deletedTotal;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'deleteFictitiousData');
  }
}
