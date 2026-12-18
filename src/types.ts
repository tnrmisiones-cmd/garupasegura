export type ReportCategory = 'robo' | 'acoso' | 'alumbrado' | 'zona_insegura' | 'otro';
export type PublicReportCategory = 'robo' | 'alumbrado' | 'zona_insegura' | 'otro';
export type TimeSlot = 'manana' | 'tarde' | 'noche';
export type GenderOption = 'mujer' | 'hombre' | 'no_binario' | 'prefiero_no_decir';
export type ModerationStatus = 'pendiente' | 'aprobado' | 'oculto' | 'duplicado';
export type CaseStatus = 'recibido' | 'en_revision' | 'derivado' | 'respondido' | 'resuelto';
export type StaffRole = 'moderador' | 'seguridad' | 'foro' | 'municipio' | 'comercio' | 'admin';
export type AppRole = 'visitante' | 'vecino' | StaffRole;

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface StatusHistoryEntry {
  status: CaseStatus;
  at: string;
  note: string;
  actorRole: string;
}

export interface BarrioDoc {
  id: string;
  name: string;
  code: string;
  coordinates: LatLngPoint[];
  isFictitious: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SafePointDoc {
  id: string;
  name: string;
  category: string;
  address: string;
  lat: number;
  lng: number;
  hours: string;
  isOpen24h: boolean;
  qrCodeId: string;
  barrioId: string;
  active: boolean;
  isFictitious: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommerceRequestDoc {
  id: string;
  businessName: string;
  category: string;
  address: string;
  lat: number;
  lng: number;
  hours: string;
  isOpen24h: boolean;
  applicantUid: string;
  applicantEmail: string;
  status: 'pendiente' | 'aprobado' | 'rechazado';
  reviewNote: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExactReportDoc {
  id: string;
  trackingCode: string;
  category: ReportCategory;
  exactLat: number;
  exactLng: number;
  approxLat: number;
  approxLng: number;
  barrioId: string;
  barrioName: string;
  dateStr: string;
  timeSlot: TimeSlot;
  hour: number;
  detail: string;
  photoDataUrl: string;
  photoHasWarning: boolean;
  photoApproved: boolean;
  photoBlurred: boolean;
  aiPriority: 'baja' | 'media' | 'alta';
  aiSuggestedCategory: ReportCategory;
  aiPiiWarning: string;
  aiDuplicateOf: string;
  moderationStatus: ModerationStatus;
  caseStatus: CaseStatus;
  assignedTo: string;
  internalNotes: string;
  publicResponse: string;
  supportCount: number;
  statusHistory: StatusHistoryEntry[];
  isFictitious: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicReportDoc {
  id: string;
  trackingCode: string;
  category: PublicReportCategory;
  approxLat: number;
  approxLng: number;
  barrioId: string;
  barrioName: string;
  dateStr: string;
  timeSlot: TimeSlot;
  hour: number;
  summary: string;
  photoApprovedUrl: string;
  verifiedByModerator: boolean;
  caseStatus: CaseStatus;
  publicResponse: string;
  supportCount: number;
  statusHistory: StatusHistoryEntry[];
  isFictitious: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReportStatusDoc {
  trackingCode: string;
  category: ReportCategory;
  barrioName: string;
  moderationStatus: ModerationStatus;
  caseStatus: CaseStatus;
  publicResponse: string;
  statusHistory: StatusHistoryEntry[];
  isFictitious: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HeatmapAggregateDoc {
  id: string;
  approxLat: number;
  approxLng: number;
  barrioId: string;
  barrioName: string;
  category: ReportCategory;
  dateStr: string;
  timeSlot: TimeSlot;
  hour: number;
  verifiedCount: number;
  unverifiedCount: number;
  isFictitious: boolean;
  updatedAt?: unknown;
}

export interface GenderRollupDoc {
  id: string;
  barrioId: string;
  category: ReportCategory;
  timeSlot: TimeSlot;
  dateStr: string;
  mujer: number;
  hombre: number;
  no_binario: number;
  prefiero_no_decir: number;
  isFictitious: boolean;
  updatedAt?: unknown;
}

export interface PanicAlertDoc {
  id: string;
  approxLat: number;
  approxLng: number;
  exactLat: number;
  exactLng: number;
  barrioId: string;
  barrioName: string;
  status: 'activa' | 'atendida' | 'cancelada';
  cancelTokenHash: string;
  isFictitious: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AccompanySessionDoc {
  id: string;
  creatorUid: string;
  lat: number;
  lng: number;
  active: boolean;
  label: string;
  expiresAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface RoleAssignmentDoc {
  uid: string;
  email: string;
  displayName: string;
  role: StaffRole;
  updatedAt?: unknown;
  updatedBy: string;
}

export interface AuditLogDoc {
  id: string;
  actorUid: string;
  actorRole: string;
  action: string;
  targetCollection: string;
  targetId: string;
  details: string;
  createdAt?: unknown;
}

export interface TrustedContact {
  id: string;
  name: string;
  phone: string;
}

export interface ReportDraft {
  category?: ReportCategory;
  lat?: number;
  lng?: number;
  dateMode: 'ahora' | 'hoy' | 'ayer' | 'otra';
  dateStr: string;
  hour: number;
  detail: string;
  photoDataUrl: string;
  gender: GenderOption;
  consentAccepted: boolean;
  createdAtMs: number;
}

export const GARUPA_CENTER: LatLngPoint = { lat: -27.469, lng: -55.848 };

export const CATEGORY_LABELS: Record<ReportCategory, string> = {
  robo: 'Robo',
  acoso: 'Acoso',
  alumbrado: 'Alumbrado',
  zona_insegura: 'Zona insegura',
  otro: 'Otro',
};

export const TIME_SLOT_LABELS: Record<TimeSlot, string> = {
  manana: 'Mañana (06-12h)',
  tarde: 'Tarde (12-19h)',
  noche: 'Noche (19-06h)',
};

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  recibido: 'Recibido',
  en_revision: 'En revisión',
  derivado: 'Derivado',
  respondido: 'Respondido',
  resuelto: 'Resuelto',
};

export const GENDER_LABELS: Record<GenderOption, string> = {
  mujer: 'Mujer',
  hombre: 'Hombre',
  no_binario: 'No binario',
  prefiero_no_decir: 'Prefiero no decir',
};
