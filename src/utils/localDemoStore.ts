import type {
  AccompanySessionDoc,
  ExactReportDoc,
  GenderOption,
  GenderRollupDoc,
  HeatmapAggregateDoc,
  PanicAlertDoc,
  PublicReportDoc,
  ReportStatusDoc,
} from '../types';
import { sanitizePublicSummary } from './privacy';

const LOCAL_REPORTS_KEY = 'garupa_local_reports_v1';
const LOCAL_HEATMAP_KEY = 'garupa_local_heatmap_v1';
const LOCAL_GENDER_KEY = 'garupa_local_gender_v1';
const LOCAL_STATUS_KEY = 'garupa_local_status_v1';
const LOCAL_SUPPORTS_KEY = 'garupa_local_supports_v1';
const LOCAL_PANIC_KEY = 'garupa_local_panic_v1';
const LOCAL_ACCOMPANY_KEY = 'garupa_local_accompany_v1';

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore quota errors
  }
}

export function getLocalDemoReports(): ExactReportDoc[] {
  return readJson<ExactReportDoc[]>(LOCAL_REPORTS_KEY, []);
}

export function getLocalDemoPublicReports(): PublicReportDoc[] {
  return getLocalDemoReports()
    .filter((r) => r.category !== 'acoso')
    .map((r) => ({
      id: r.id,
      trackingCode: r.trackingCode,
      category: r.category as PublicReportDoc['category'],
      approxLat: r.approxLat,
      approxLng: r.approxLng,
      barrioId: r.barrioId,
      barrioName: r.barrioName,
      dateStr: r.dateStr,
      timeSlot: r.timeSlot,
      hour: r.hour,
      summary: sanitizePublicSummary(r.detail, r.category, r.barrioName),
      photoApprovedUrl: '',
      verifiedByModerator: false,
      caseStatus: r.caseStatus,
      publicResponse: r.publicResponse,
      supportCount: r.supportCount,
      statusHistory: r.statusHistory,
      isFictitious: false,
    }));
}

export function getLocalDemoHeatmaps(): HeatmapAggregateDoc[] {
  return readJson<HeatmapAggregateDoc[]>(LOCAL_HEATMAP_KEY, []);
}

export function getLocalDemoGenderRollups(): GenderRollupDoc[] {
  return readJson<GenderRollupDoc[]>(LOCAL_GENDER_KEY, []);
}

export function getLocalReportStatus(trackingCode: string): ReportStatusDoc | null {
  const map = readJson<Record<string, ReportStatusDoc>>(LOCAL_STATUS_KEY, {});
  return map[trackingCode.toUpperCase()] ?? null;
}

export function saveLocalDemoReport(
  rep: ExactReportDoc,
  gender: GenderOption
): void {
  const reps = getLocalDemoReports();
  writeJson(LOCAL_REPORTS_KEY, [rep, ...reps].slice(0, 60));

  const statuses = readJson<Record<string, ReportStatusDoc>>(LOCAL_STATUS_KEY, {});
  statuses[rep.trackingCode] = {
    trackingCode: rep.trackingCode,
    category: rep.category,
    barrioName: rep.barrioName,
    moderationStatus: rep.moderationStatus,
    caseStatus: rep.caseStatus,
    publicResponse: rep.publicResponse,
    statusHistory: rep.statusHistory,
    isFictitious: false,
  };
  writeJson(LOCAL_STATUS_KEY, statuses);

  const heatmaps = getLocalDemoHeatmaps();
  heatmaps.push({
    id: `hm_local_${rep.id}`,
    approxLat: rep.approxLat,
    approxLng: rep.approxLng,
    barrioId: rep.barrioId,
    barrioName: rep.barrioName,
    category: rep.category,
    dateStr: rep.dateStr,
    timeSlot: rep.timeSlot,
    hour: rep.hour,
    verifiedCount: 0,
    unverifiedCount: 1,
    isFictitious: false,
  });
  writeJson(LOCAL_HEATMAP_KEY, heatmaps);

  const genders = getLocalDemoGenderRollups();
  genders.push({
    id: `gr_local_${rep.id}`,
    barrioId: rep.barrioId,
    category: rep.category,
    timeSlot: rep.timeSlot,
    dateStr: rep.dateStr,
    mujer: gender === 'mujer' ? 1 : 0,
    hombre: gender === 'hombre' ? 1 : 0,
    no_binario: gender === 'no_binario' ? 1 : 0,
    prefiero_no_decir: gender === 'prefiero_no_decir' ? 1 : 0,
    isFictitious: false,
  });
  writeJson(LOCAL_GENDER_KEY, genders);
}

export function getLocalSupportedMap(): Record<string, boolean> {
  return readJson<Record<string, boolean>>(LOCAL_SUPPORTS_KEY, {});
}

export function markLocalSupported(reportId: string): void {
  const map = getLocalSupportedMap();
  map[reportId] = true;
  writeJson(LOCAL_SUPPORTS_KEY, map);
}

export function getLocalPanicAlerts(): PanicAlertDoc[] {
  return readJson<PanicAlertDoc[]>(LOCAL_PANIC_KEY, []);
}

export function saveLocalPanicAlert(alert: PanicAlertDoc): void {
  const list = getLocalPanicAlerts();
  writeJson(LOCAL_PANIC_KEY, [alert, ...list].slice(0, 20));
}

export function cancelLocalPanicAlert(id: string): void {
  const list = getLocalPanicAlerts().map((a) =>
    a.id === id ? { ...a, status: 'cancelada' as const } : a
  );
  writeJson(LOCAL_PANIC_KEY, list);
}

export function saveLocalAccompanySession(session: AccompanySessionDoc): void {
  const map = readJson<Record<string, AccompanySessionDoc>>(LOCAL_ACCOMPANY_KEY, {});
  map[session.id] = session;
  writeJson(LOCAL_ACCOMPANY_KEY, map);
}

export function getLocalAccompanySession(id: string): AccompanySessionDoc | null {
  const map = readJson<Record<string, AccompanySessionDoc>>(LOCAL_ACCOMPANY_KEY, {});
  return map[id] ?? null;
}
