import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Copy,
  EyeOff,
  Lightbulb,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, ensureAnonymousSession, handleFirestoreError, OperationType } from '../firebase';
import type {
  BarrioDoc,
  GenderOption,
  LatLngPoint,
  PublicReportDoc,
  ReportCategory,
  ReportDraft,
} from '../types';
import { CATEGORY_LABELS, GARUPA_CENTER } from '../types';
import {
  approximateCoordinate,
  findBarrioForPoint,
  generateRandomId,
  generateTrackingCode,
  getTimeSlotFromHour,
  stripExifAndCompressImage,
} from '../utils/privacy';
import { saveLocalDemoReport } from '../utils/localDemoStore';
import { MainSafetyMap } from './map/MainSafetyMap';

const DRAFTS_STORAGE_KEY = 'garupa_offline_drafts_v1';

const CATEGORY_CARDS: Array<{
  id: ReportCategory;
  label: string;
  color: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'robo', label: 'Robo', color: 'bg-red-50 border-red-200 text-[#E5484D] dark:bg-red-950/30 dark:border-red-900', icon: ShieldAlert },
  { id: 'acoso', label: 'Acoso', color: 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-300', icon: EyeOff },
  { id: 'alumbrado', label: 'Alumbrado', color: 'bg-yellow-50 border-yellow-200 text-amber-900 dark:bg-yellow-950/30 dark:border-yellow-900 dark:text-yellow-300', icon: Lightbulb },
  { id: 'zona_insegura', label: 'Zona insegura', color: 'bg-slate-100 border-slate-300 text-[#0B1F3A] dark:bg-slate-800 dark:border-slate-700 dark:text-white', icon: AlertTriangle },
  { id: 'otro', label: 'Otro', color: 'bg-teal-50 border-teal-200 text-[#0D9488] dark:bg-teal-950/30 dark:border-teal-900 dark:text-[#12B8A6]', icon: MapPin },
];

export const ReportWizardModal: React.FC<{
  open: boolean;
  onClose: () => void;
  barrios: BarrioDoc[];
  publicReports: PublicReportDoc[];
  onSubmitted: (trackingCode: string) => void;
  initialCategory?: ReportCategory | null;
  initialLocation?: LatLngPoint | null;
  darkMode?: boolean;
}> = ({
  open,
  onClose,
  barrios,
  publicReports,
  onSubmitted,
  initialCategory = null,
  initialLocation = null,
  darkMode = true,
}) => {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [category, setCategory] = useState<ReportCategory>(initialCategory ?? 'robo');
  const [pickedLoc, setPickedLoc] = useState<LatLngPoint | null>(initialLocation ?? null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsMsg, setGpsMsg] = useState('');

  const [dateMode, setDateMode] = useState<'ahora' | 'hoy' | 'ayer' | 'otra'>('ahora');
  const [dateStr, setDateStr] = useState(() => new Date().toISOString().slice(0, 10));
  const [hour, setHour] = useState(() => new Date().getHours());

  const [detail, setDetail] = useState('');
  const [gender, setGender] = useState<GenderOption>('prefiero_no_decir');
  const [consentAccepted, setConsentAccepted] = useState(true);

  // Photo capture & EXIF stripping
  const [showPhotoWarning, setShowPhotoWarning] = useState(false);
  const [pendingPhoto, setPendingPhoto] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [aiWarningNote, setAiWarningNote] = useState('');
  const [trackingCode, setTrackingCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  React.useEffect(() => {
    if (!open) return;
    if (initialCategory) setCategory(initialCategory);
    if (initialLocation) {
      setPickedLoc(initialLocation);
      setGpsMsg('Punto marcado directamente en el mapa.');
    }
    if (initialCategory && initialLocation) {
      setStep(3);
    } else if (initialCategory) {
      setStep(2);
    } else {
      setStep(1);
    }
  }, [open, initialCategory, initialLocation]);

  const [savedDrafts, setSavedDrafts] = useState<ReportDraft[]>(() => {
    try {
      const raw = localStorage.getItem(DRAFTS_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as ReportDraft[]) : [];
    } catch {
      return [];
    }
  });

  const detectedBarrio = useMemo(() => {
    if (!pickedLoc) return null;
    return findBarrioForPoint(pickedLoc, barrios);
  }, [pickedLoc, barrios]);

  const useGpsLocation = () => {
    if (!navigator.geolocation) {
      setGpsMsg('Tu navegador no admite GPS. Tocá el mapa para marcar el punto.');
      return;
    }
    setGpsLoading(true);
    setGpsMsg('Obteniendo ubicación...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPickedLoc({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGpsLoading(false);
        setGpsMsg('Ubicación GPS guardada.');
      },
      () => {
        setGpsLoading(false);
        setGpsMsg('No se pudo obtener el GPS. Tocá un punto en el mapa.');
      },
      { enableHighAccuracy: true, timeout: 9000 }
    );
  };

  const selectDatePreset = (mode: 'ahora' | 'hoy' | 'ayer' | 'otra') => {
    setDateMode(mode);
    const now = new Date();
    if (mode === 'ahora') {
      setDateStr(now.toISOString().slice(0, 10));
      setHour(now.getHours());
    } else if (mode === 'hoy') {
      setDateStr(now.toISOString().slice(0, 10));
    } else if (mode === 'ayer') {
      const yesterday = new Date(now.getTime() - 86400000);
      setDateStr(yesterday.toISOString().slice(0, 10));
    }
  };

  const handlePhotoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const stripped = await stripExifAndCompressImage(file, 900, 0.7);
      setPendingPhoto(stripped);
      setShowPhotoWarning(false);
    } catch {
      setSubmitError('No pudimos procesar la foto. Probá de nuevo o continuá sin foto.');
    }
  };

  const saveDraftOffline = () => {
    const draft: ReportDraft = {
      category,
      lat: pickedLoc?.lat,
      lng: pickedLoc?.lng,
      dateMode,
      dateStr,
      hour,
      detail,
      photoDataUrl,
      gender,
      consentAccepted,
      createdAtMs: Date.now(),
    };
    const updated = [draft, ...savedDrafts].slice(0, 5);
    setSavedDrafts(updated);
    try {
      localStorage.setItem(DRAFTS_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors
    }
  };

  const loadDraft = (d: ReportDraft) => {
    if (d.category) setCategory(d.category);
    if (d.lat && d.lng) setPickedLoc({ lat: d.lat, lng: d.lng });
    setDateMode(d.dateMode);
    setDateStr(d.dateStr);
    setHour(d.hour);
    setDetail(d.detail);
    setPhotoDataUrl(d.photoDataUrl);
    setGender(d.gender);
    setConsentAccepted(d.consentAccepted);
    setStep(4);
  };

  const submitReport = async () => {
    if (!pickedLoc) {
      setSubmitError('Elegí una ubicación en el paso 2.');
      return;
    }
    if (!consentAccepted) {
      setSubmitError('Necesitamos tu confirmación de privacidad (Ley 25.326).');
      return;
    }

    if (!navigator.onLine) {
      saveDraftOffline();
      setSubmitError(
        'Sin conexión a internet. Guardamos tu borrador en este dispositivo; todavía no se envió.'
      );
      return;
    }

    setSubmitting(true);
    setSubmitError('');
    setAiWarningNote('');

    try {
      const authStatus = await ensureAnonymousSession();
      if (!authStatus.ok || !auth.currentUser) {
        const reportId = generateRandomId('rep_loc');
        const code = generateTrackingCode();
        const approx = approximateCoordinate(pickedLoc.lat, pickedLoc.lng, reportId);
        const barrio = detectedBarrio ?? {
          id: 'garupa_general',
          name: 'Garupá (zona general)',
        };
        const timeSlot = getTimeSlotFromHour(hour);
        const historyEntry = {
          status: 'recibido' as const,
          at: new Date().toISOString(),
          note: 'Reporte guardado en este dispositivo (modo demostración local).',
          actorRole: 'vecino',
        };
        saveLocalDemoReport(
          {
            id: reportId,
            trackingCode: code,
            category,
            exactLat: pickedLoc.lat,
            exactLng: pickedLoc.lng,
            approxLat: approx.lat,
            approxLng: approx.lng,
            barrioId: barrio.id,
            barrioName: barrio.name,
            dateStr,
            timeSlot,
            hour,
            detail: detail.trim().slice(0, 600),
            photoDataUrl: category === 'acoso' ? '' : photoDataUrl,
            photoHasWarning: false,
            photoApproved: false,
            photoBlurred: false,
            aiPriority: category === 'robo' || category === 'acoso' ? 'alta' : category === 'alumbrado' ? 'media' : 'baja',
            aiSuggestedCategory: category,
            aiPiiWarning: '',
            aiDuplicateOf: '',
            moderationStatus: 'pendiente',
            caseStatus: 'recibido',
            assignedTo: '',
            internalNotes: '',
            publicResponse: '',
            supportCount: 0,
            statusHistory: [historyEntry],
            isFictitious: false,
          },
          gender
        );
        setAiWarningNote(
          'Guardado en modo demostración local: ya aparece en el mapa y en Seguimiento. Para sincronizar en red activá Autenticación Anónima en Firebase.'
        );
        setTrackingCode(code);
        setStep(5);
        onSubmitted(code);
        setSubmitting(false);
        return;
      }

      const uid = auth.currentUser.uid;
      const nowMs = Date.now();

      // Rate limit check (max 5 reports per 15 minutes per anonymous UID)
      const rateRef = doc(db, 'rate_limits', uid);
      const rateSnap = await getDoc(rateRef);
      let countInWindow = 1;
      let windowStartMs = nowMs;
      if (rateSnap.exists()) {
        const rd = rateSnap.data() as { countInWindow: number; windowStartMs: number; lastReportAtMs: number };
        if (nowMs - rd.windowStartMs < 15 * 60 * 1000) {
          if (rd.countInWindow >= 5) {
            setSubmitError(
              'Alcanzaste el límite preventivo de envíos recientes. Esperá unos minutos antes de enviar otro reporte.'
            );
            setSubmitting(false);
            return;
          }
          countInWindow = rd.countInWindow + 1;
          windowStartMs = rd.windowStartMs;
        }
      }

      const reportId = generateRandomId('rep');
      const code = generateTrackingCode();
      const approx = approximateCoordinate(pickedLoc.lat, pickedLoc.lng, reportId);
      const barrio = detectedBarrio ?? {
        id: 'garupa_general',
        name: 'Garupá (zona general)',
      };
      const timeSlot = getTimeSlotFromHour(hour);

      // Optional Server-Side Gemini AI check (never blocks if offline/unavailable, human always confirms)
      let aiPriority: 'baja' | 'media' | 'alta' =
        category === 'robo' || category === 'acoso' ? 'alta' : category === 'alumbrado' ? 'media' : 'baja';
      let aiSuggestedCategory: ReportCategory = category;
      let aiPiiWarning = '';
      let aiDuplicateOf = '';
      let photoHasWarning = false;

      try {
        const idToken = await auth.currentUser.getIdToken();
        const recentSummaries = publicReports.slice(0, 8).map((r) => ({
          id: r.id,
          category: r.category,
          dateStr: r.dateStr,
          timeSlot: r.timeSlot,
          summary: r.summary,
        }));

        const aiResp = await fetch('/api/ai/analyze-report', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            category,
            detail,
            photoBase64: photoDataUrl || undefined,
            dateStr,
            timeSlot,
            barrioName: barrio.name,
            recentSummaries,
          }),
        });
        if (aiResp.ok) {
          const json = (await aiResp.json()) as {
            analysis?: {
              suggestedCategory?: ReportCategory;
              priority?: 'baja' | 'media' | 'alta';
              piiDetected?: boolean;
              piiWarning?: string;
              photoHasFacesOrPlates?: boolean;
              photoWarning?: string;
              duplicateCandidateId?: string;
            };
          };
          if (json.analysis) {
            aiSuggestedCategory = json.analysis.suggestedCategory ?? category;
            aiPriority = json.analysis.priority ?? aiPriority;
            if (json.analysis.piiDetected) {
              aiPiiWarning = json.analysis.piiWarning?.slice(0, 240) || 'Posibles datos personales detectados.';
            }
            if (json.analysis.photoHasFacesOrPlates) {
              photoHasWarning = true;
              aiPiiWarning = [aiPiiWarning, json.analysis.photoWarning].filter(Boolean).join(' · ').slice(0, 240);
            }
            if (json.analysis.duplicateCandidateId) {
              aiDuplicateOf = json.analysis.duplicateCandidateId.slice(0, 120);
            }
          }
        }
      } catch {
        // AI check is assistive only; submission continues safely to moderation queue
      }

      if (photoHasWarning || aiPiiWarning) {
        setAiWarningNote(
          'Aviso de revisión: la IA detectó posibles rostros, patentes o datos personales. La foto y el texto quedarán ocultos hasta que un moderador los revise.'
        );
      }

      const historyEntry = {
        status: 'recibido',
        at: new Date().toISOString(),
        note: 'Reporte recibido en cola de moderación.',
        actorRole: 'vecino',
      };

      const batch = writeBatch(db);
      batch.set(doc(db, 'reports_exact', reportId), {
        trackingCode: code,
        category,
        exactLat: pickedLoc.lat,
        exactLng: pickedLoc.lng,
        approxLat: approx.lat,
        approxLng: approx.lng,
        barrioId: barrio.id,
        barrioName: barrio.name,
        dateStr,
        timeSlot,
        hour,
        detail: detail.trim().slice(0, 600),
        photoDataUrl: category === 'acoso' ? '' : photoDataUrl,
        photoHasWarning,
        photoApproved: false,
        photoBlurred: false,
        aiPriority,
        aiSuggestedCategory,
        aiPiiWarning,
        aiDuplicateOf,
        moderationStatus: 'pendiente',
        caseStatus: 'recibido',
        assignedTo: '',
        internalNotes: '',
        publicResponse: '',
        supportCount: 0,
        statusHistory: [historyEntry],
        isFictitious: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'report_status', code), {
        trackingCode: code,
        category,
        barrioName: barrio.name,
        moderationStatus: 'pendiente',
        caseStatus: 'recibido',
        publicResponse: '',
        statusHistory: [historyEntry],
        isFictitious: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(rateRef, {
        uid,
        countInWindow,
        windowStartMs,
        lastReportAtMs: nowMs,
      });

      await batch.commit();

      // Update unlinked heatmap & gender rollup buckets cleanly
      const gridKey = `${Math.round(approx.lat * 350)}_${Math.round(approx.lng * 350)}`;
      const hmId = `hm_${dateStr}_${timeSlot}_${barrio.id}_${category}_${gridKey}`;
      const hmRef = doc(db, 'heatmap_aggregates', hmId);
      const hmSnap = await getDoc(hmRef);
      if (hmSnap.exists()) {
        await updateDoc(hmRef, {
          unverifiedCount: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(hmRef, {
          approxLat: approx.lat,
          approxLng: approx.lng,
          barrioId: barrio.id,
          barrioName: barrio.name,
          category,
          dateStr,
          timeSlot,
          hour,
          verifiedCount: 0,
          unverifiedCount: 1,
          isFictitious: false,
          updatedAt: serverTimestamp(),
        });
      }

      const grId = `gr_${dateStr}_${barrio.id}_${category}_${timeSlot}`;
      const grRef = doc(db, 'gender_rollups', grId);
      const grSnap = await getDoc(grRef);
      if (grSnap.exists()) {
        await updateDoc(grRef, {
          [gender]: increment(1),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(grRef, {
          barrioId: barrio.id,
          category,
          timeSlot,
          dateStr,
          mujer: gender === 'mujer' ? 1 : 0,
          hombre: gender === 'hombre' ? 1 : 0,
          no_binario: gender === 'no_binario' ? 1 : 0,
          prefiero_no_decir: gender === 'prefiero_no_decir' ? 1 : 0,
          isFictitious: false,
          updatedAt: serverTimestamp(),
        });
      }

      setTrackingCode(code);
      setStep(5);
      onSubmitted(code);
    } catch (err) {
      saveDraftOffline();
      setSubmitError(
        'No se pudo completar el envío ahora. Guardamos tu borrador localmente para que puedas reintentar sin perder datos.'
      );
      try {
        handleFirestoreError(err, OperationType.CREATE, 'reports_exact');
      } catch {
        // Logged by handleFirestoreError; keep user-friendly draft UI visible
      }
    } finally {
      setSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setStep(1);
    setSubmitError('');
    setTrackingCode('');
    setPhotoDataUrl('');
    setPendingPhoto('');
    setDetail('');
    onClose();
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Nuevo reporte ciudadano"
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="max-h-[94vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl">
        {/* Header & Progress Bar */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-[#0D9488] dark:text-[#12B8A6]">
              Reporte anónimo · {step <= 4 ? `Paso ${step} de 4` : 'Confirmación'}
            </p>
            <h2 className="text-xl font-extrabold text-[#0B1F3A] dark:text-white">
              {step === 1 && '¿Qué pasó?'}
              {step === 2 && '¿Dónde?'}
              {step === 3 && '¿Cuándo?'}
              {step === 4 && 'Opcional: detalle, foto y género'}
              {step === 5 && 'Reporte recibido'}
            </h2>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            aria-label="Cerrar asistente de reporte"
            className="min-h-[44px] min-w-[44px] rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-6 w-6" />
          </button>
        </div>

        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-[#12B8A6] transition-all duration-200"
            style={{ width: `${(Math.min(step, 4) / 4) * 100}%` }}
          />
        </div>

        {/* Offline Drafts Recovery */}
        {savedDrafts.length > 0 && step === 1 && (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-3.5 text-sm dark:border-amber-900 dark:bg-amber-950/30">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-amber-950 dark:text-amber-200">
                Tenés {savedDrafts.length} borrador(es) guardado(s) sin enviar
              </span>
              <button
                type="button"
                onClick={() => loadDraft(savedDrafts[0])}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#F5A524] px-3 py-1.5 text-xs font-bold text-[#0B1F3A]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retomar
              </button>
            </div>
          </div>
        )}

        {/* STEP 1 */}
        {step === 1 && (
          <div className="mt-6 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {CATEGORY_CARDS.map((card) => {
                const Icon = card.icon;
                const active = category === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setCategory(card.id);
                      setStep(2);
                    }}
                    className={`flex min-h-[68px] items-center gap-4 rounded-2xl border-2 px-5 py-4 text-left text-lg font-bold transition ${
                      active
                        ? 'ring-2 ring-[#12B8A6] ' + card.color
                        : card.color + ' hover:opacity-95'
                    }`}
                  >
                    <Icon className="h-7 w-7 shrink-0" />
                    <span>{card.label}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No pedimos nombre, correo, teléfono ni DNI. Podés completar todo sin escribir.
            </p>
          </div>
        )}

        {/* STEP 2 */}
        {step === 2 && (
          <div className="mt-5 space-y-4">
            <button
              type="button"
              onClick={useGpsLocation}
              disabled={gpsLoading}
              className="flex min-h-[60px] w-full items-center justify-center gap-3 rounded-2xl bg-[#12B8A6] px-5 py-3 text-lg font-bold text-[#0B1F3A] shadow-sm hover:bg-[#0fa393]"
            >
              <Navigation className="h-6 w-6" />
              <span>{gpsLoading ? 'Buscando GPS...' : 'Usar mi ubicación'}</span>
            </button>

            {gpsMsg && (
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{gpsMsg}</p>
            )}

            <MainSafetyMap
              barrios={barrios}
              heatmapPoints={[]}
              publicReports={[]}
              exactReports={[]}
              safePoints={[]}
              userRole="vecino"
              showHeatmap={false}
              showClusters={false}
              showSafePoints={false}
              showBarrios={true}
              showLegendControl={false}
              barrioCounts={{}}
              supportedReportIds={{}}
              pickLocationMode={true}
              pickedLocation={pickedLoc}
              onPickLocation={(loc) => setPickedLoc(loc)}
              heightClass="h-[280px]"
              darkMode={darkMode}
            />

            {pickedLoc && (
              <div className="rounded-xl bg-teal-50 p-3 text-sm font-semibold text-[#0D9488] dark:bg-teal-950/30 dark:text-[#12B8A6]">
                Punto marcado · {detectedBarrio ? detectedBarrio.name : 'Garupá'} ({pickedLoc.lat.toFixed(4)}, {pickedLoc.lng.toFixed(4)})
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex min-h-[56px] items-center gap-2 rounded-2xl border border-slate-300 px-5 text-lg font-semibold text-[#0B1F3A] dark:border-slate-700 dark:text-white"
              >
                <ArrowLeft className="h-5 w-5" />
                Atrás
              </button>
              <button
                type="button"
                disabled={!pickedLoc}
                onClick={() => setStep(3)}
                className="min-h-[56px] flex-1 rounded-2xl bg-[#0B1F3A] px-6 text-lg font-bold text-white disabled:opacity-40 dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}

        {/* STEP 3 */}
        {step === 3 && (
          <div className="animate-fade-up mt-5 space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(['ahora', 'hoy', 'ayer', 'otra'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => selectDatePreset(preset)}
                  className={`min-h-[54px] rounded-2xl border-2 px-3 text-base font-bold capitalize transition ${
                    dateMode === preset
                      ? 'border-[#0D9488] bg-teal-50 text-[#0A192F] dark:bg-teal-950/40 dark:text-white'
                      : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {preset === 'otra' ? 'Otra fecha' : preset}
                </button>
              ))}
            </div>

            {dateMode === 'otra' && (
              <div>
                <label className="block text-sm font-semibold text-slate-700 dark:text-slate-300">
                  Elegí la fecha
                </label>
                <input
                  type="date"
                  value={dateStr}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setDateStr(e.target.value)}
                  className="mt-1.5 min-h-[56px] w-full rounded-2xl border border-slate-300 bg-white px-4 text-lg text-[#0A192F] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50">
              <label className="flex items-center justify-between text-sm font-semibold text-slate-700 dark:text-slate-300">
                <span className="inline-flex items-center gap-2">
                  <Clock className="h-4 w-4 text-[#0D9488] dark:text-[#2DD4BF]" />
                  Momento aproximado
                </span>
                <span className="font-mono text-base font-bold text-[#0A192F] dark:text-white">
                  {String(hour).padStart(2, '0')}:00 hs
                </span>
              </label>

              <div className="mt-3 grid grid-cols-3 gap-2">
                {(
                  [
                    ['Mañana', 9],
                    ['Tarde', 16],
                    ['Noche', 22],
                  ] as const
                ).map(([lbl, presetHour]) => {
                  const active =
                    (lbl === 'Mañana' && hour >= 6 && hour < 12) ||
                    (lbl === 'Tarde' && hour >= 12 && hour < 19) ||
                    (lbl === 'Noche' && (hour >= 19 || hour < 6));
                  return (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setHour(presetHour)}
                      className={`min-h-[44px] rounded-xl border text-xs font-bold transition ${
                        active
                          ? 'border-[#0D9488] bg-white text-[#0A192F] shadow-xs dark:bg-slate-900 dark:text-[#2DD4BF]'
                          : 'border-slate-200 bg-transparent text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>

              <input
                type="range"
                min={0}
                max={23}
                value={hour}
                onChange={(e) => setHour(Number(e.target.value))}
                className="mt-3 h-3 w-full accent-[#0D9488]"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex min-h-[56px] items-center gap-2 rounded-2xl border border-slate-300 px-5 text-lg font-semibold text-[#0B1F3A] dark:border-slate-700 dark:text-white"
              >
                <ArrowLeft className="h-5 w-5" />
                Atrás
              </button>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="min-h-[56px] flex-1 rounded-2xl bg-[#0B1F3A] px-6 text-lg font-bold text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
              >
                Siguiente
              </button>
            </div>
          </div>
        )}

        {/* STEP 4: Detail, Photo, Gender (ALL OPTIONAL) */}
        {step === 4 && (
          <div className="mt-5 space-y-5">
            <div>
              <label className="block text-base font-semibold text-[#0B1F3A] dark:text-white">
                Detalle breve (opcional)
              </label>
              <textarea
                rows={2}
                maxLength={600}
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                placeholder="Podés enviar sin escribir nada. No incluyas nombres ni patentes."
                className="mt-1.5 w-full rounded-2xl border border-slate-300 bg-white p-3.5 text-base text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            {/* Optional Photo of the Place (blocked for harassment) */}
            {category !== 'acoso' && (
              <div className="rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handlePhotoFileChange(e)}
                  className="hidden"
                />

                {!photoDataUrl && !pendingPhoto && !showPhotoWarning && (
                  <button
                    type="button"
                    onClick={() => setShowPhotoWarning(true)}
                    className="flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-2xl border-2 border-dashed border-slate-300 px-4 text-lg font-semibold text-[#0B1F3A] hover:border-[#12B8A6] dark:border-slate-700 dark:text-white"
                  >
                    <Camera className="h-6 w-6 text-[#12B8A6]" />
                    <span>Sacar foto del lugar (opcional)</span>
                  </button>
                )}

                {showPhotoWarning && (
                  <div className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950/40 dark:text-amber-200">
                    <p className="font-bold">
                      Fotografiá solo el lugar: sin personas, rostros ni patentes. No te expongas al peligro.
                    </p>
                    <p className="text-xs">
                      Quitamos automáticamente los metadatos GPS/EXIF y ningún dato se publica sin aprobación de un moderador.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowPhotoWarning(false)}
                        className="min-h-[48px] flex-1 rounded-xl border border-amber-300 bg-white px-3 text-sm font-semibold text-amber-950"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[48px] flex-1 rounded-xl bg-[#0B1F3A] px-3 text-sm font-bold text-white"
                      >
                        Abrir cámara / foto
                      </button>
                    </div>
                  </div>
                )}

                {pendingPhoto && (
                  <div className="space-y-3">
                    <img
                      src={pendingPhoto}
                      alt="Vista previa del lugar"
                      className="max-h-48 w-full rounded-xl object-cover"
                    />
                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          setPendingPhoto('');
                          fileInputRef.current?.click();
                        }}
                        className="min-h-[52px] flex-1 rounded-xl border border-slate-300 text-base font-semibold text-[#0B1F3A] dark:border-slate-700 dark:text-white"
                      >
                        Repetir
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoDataUrl(pendingPhoto);
                          setPendingPhoto('');
                        }}
                        className="min-h-[52px] flex-1 rounded-xl bg-[#12B8A6] text-base font-bold text-[#0B1F3A]"
                      >
                        Usar foto
                      </button>
                    </div>
                  </div>
                )}

                {photoDataUrl && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-semibold text-[#0D9488] dark:text-[#12B8A6]">
                      Foto lista (sin metadatos EXIF · oculta hasta moderación)
                    </span>
                    <button
                      type="button"
                      onClick={() => setPhotoDataUrl('')}
                      className="text-xs font-semibold text-[#E5484D] underline"
                    >
                      Quitar
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Gender Optional */}
            <div>
              <p className="text-base font-semibold text-[#0B1F3A] dark:text-white">
                ¿Con qué género te identificás? (opcional)
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                Se usa únicamente en estadísticas agregadas para diseñar prevención; nunca aparece en reportes individuales.
              </p>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                {(
                  [
                    ['mujer', 'Mujer'],
                    ['hombre', 'Hombre'],
                    ['no_binario', 'No binario'],
                    ['prefiero_no_decir', 'Prefiero no decir'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setGender(val)}
                    className={`min-h-[56px] rounded-2xl border-2 px-3 text-base font-semibold transition ${
                      gender === val
                        ? 'border-[#12B8A6] bg-teal-50 text-[#0B1F3A] dark:bg-teal-950/40 dark:text-white'
                        : 'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Interactive Live Privacy Preview */}
            <div className="rounded-2xl border border-teal-200/80 bg-teal-50/70 p-3.5 text-xs text-slate-700 dark:border-teal-900/60 dark:bg-teal-950/25 dark:text-slate-300">
              <p className="font-bold text-[#0D9488] dark:text-[#2DD4BF]">
                Vista previa de lo que se publica (tras moderación):
              </p>
              <p className="mt-1">
                Tipo: <strong>{CATEGORY_LABELS[category]}</strong> · Barrio:{' '}
                <strong>{detectedBarrio ? detectedBarrio.name : 'Garupá'}</strong> ·{' '}
                {category === 'acoso'
                  ? 'Este tipo nunca se publica de forma individual ni con fotos.'
                  : 'Se muestra únicamente la zona aproximada (~140 m), sin identidad.'}
              </p>
            </div>

            {/* Ley 25.326 Consent */}
            <label className="flex items-start gap-3 rounded-2xl bg-slate-50 p-3.5 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#0D9488]"
              />
              <span>
                Entiendo que Garupá Segura no guarda nombre, teléfono, DNI ni IP (Ley 25.326), que el público solo ve zonas aproximadas tras moderación y que esto <strong>no reemplaza una denuncia formal ni el 911</strong>.
              </span>
            </label>

            {submitError && (
              <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                {submitError}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex min-h-[56px] items-center gap-2 rounded-2xl border border-slate-300 px-5 text-lg font-semibold text-[#0B1F3A] dark:border-slate-700 dark:text-white"
              >
                <ArrowLeft className="h-5 w-5" />
                Atrás
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitReport()}
                className="min-h-[56px] flex-1 rounded-2xl bg-[#12B8A6] px-6 text-lg font-extrabold text-[#0B1F3A] shadow-sm hover:bg-[#0fa393] disabled:opacity-50"
              >
                {submitting ? 'Enviando...' : 'Enviar reporte'}
              </button>
            </div>
          </div>
        )}

        {/* STEP 5: Confirmation */}
        {step === 5 && (
          <div className="mt-6 space-y-5 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-teal-50 text-[#12B8A6] dark:bg-teal-950/40">
              <ShieldCheck className="h-9 w-9" />
            </div>
            <div>
              <p className="text-base font-medium text-slate-600 dark:text-slate-300">
                Tu reporte anónimo de <strong>{CATEGORY_LABELS[category]}</strong> fue registrado y pasará por moderación antes de publicarse.
              </p>
              <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-800/70">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Código de seguimiento
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold tracking-wider text-[#0B1F3A] dark:text-white">
                  {trackingCode}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(trackingCode);
                    setCopiedCode(true);
                  }}
                  className="mt-3 inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#0B1F3A] px-5 py-2 text-sm font-semibold text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
                >
                  {copiedCode ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  <span>{copiedCode ? 'Código copiado' : 'Copiar código'}</span>
                </button>
              </div>
            </div>

            {aiWarningNote && (
              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                {aiWarningNote}
              </p>
            )}

            <p className="text-xs text-slate-500 dark:text-slate-400">
              Se envió ubicación, fecha/hora y categoría sin identidad personal. Ante una urgencia llamá al 911.
            </p>

            <button
              type="button"
              onClick={resetAndClose}
              className="min-h-[56px] w-full rounded-2xl bg-[#0B1F3A] text-lg font-bold text-white dark:bg-slate-800"
            >
              Volver al mapa
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
