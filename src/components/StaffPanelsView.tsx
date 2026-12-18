import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Database,
  Download,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Layers,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCog,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AppRole,
  AuditLogDoc,
  BarrioDoc,
  CaseStatus,
  CommerceRequestDoc,
  ExactReportDoc,
  GenderRollupDoc,
  HeatmapAggregateDoc,
  PanicAlertDoc,
  PublicReportDoc,
  RoleAssignmentDoc,
  SafePointDoc,
  StaffRole,
} from '../types';
import {
  CASE_STATUS_LABELS,
  CATEGORY_LABELS,
  TIME_SLOT_LABELS,
} from '../types';
import {
  blurPhotoDataUrl,
  generateRandomId,
  haversineMeters,
  sanitizePublicSummary,
} from '../utils/privacy';
import {
  buildBarrioAnalytics,
  exportSecurityCsv,
  exportSecurityWeeklyPdf,
} from '../utils/exportReports';
import { deleteFictitiousData, seedFictitiousData } from '../utils/seedData';
import { MainSafetyMap } from './map/MainSafetyMap';
import { BarrioPolygonEditor } from './BarrioPolygonEditor';

type StaffSubTab = 'moderacion' | 'seguridad' | 'municipio' | 'admin';

export const StaffPanelsView: React.FC<{
  userRole: AppRole;
  userUid: string;
  userEmail: string;
  barrios: BarrioDoc[];
  exactReports: ExactReportDoc[];
  publicReports: PublicReportDoc[];
  heatmapAggregates: HeatmapAggregateDoc[];
  genderRollups: GenderRollupDoc[];
  safePoints: SafePointDoc[];
  panicAlerts: PanicAlertDoc[];
  commerceRequests: CommerceRequestDoc[];
  rolesList: RoleAssignmentDoc[];
  auditLogs: AuditLogDoc[];
  onRefreshData: () => void;
  darkMode?: boolean;
}> = ({
  userRole,
  userUid,
  barrios,
  exactReports,
  publicReports,
  heatmapAggregates,
  genderRollups,
  safePoints,
  panicAlerts,
  commerceRequests,
  rolesList,
  auditLogs,
  onRefreshData,
  darkMode = true,
}) => {
  const defaultTab: StaffSubTab =
    userRole === 'moderador'
      ? 'moderacion'
      : userRole === 'seguridad'
        ? 'seguridad'
        : userRole === 'municipio'
          ? 'municipio'
          : 'admin';

  const [activeTab, setActiveTab] = useState<StaffSubTab>(defaultTab);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');

  // Security panel states
  const [secCategory, setSecCategory] = useState<string>('todo');
  const [secBarrio, setSecBarrio] = useState<string>('todo');
  const [secStatus, setSecStatus] = useState<string>('todo');
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [assignInput, setAssignInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [publicRespInput, setPublicRespInput] = useState('');
  const [nextCaseStatus, setNextCaseStatus] = useState<CaseStatus>('en_revision');
  const [aiWeeklyDraft, setAiWeeklyDraft] = useState('');
  const [generatingAiSummary, setGeneratingAiSummary] = useState(false);

  // Admin role form
  const [roleUid, setRoleUid] = useState('');
  const [roleEmail, setRoleEmail] = useState('');
  const [roleName, setRoleName] = useState('');
  const [roleValue, setRoleValue] = useState<StaffRole>('moderador');
  const [seedLoading, setSeedLoading] = useState(false);

  const canMod = userRole === 'moderador' || userRole === 'admin';
  const canSec = userRole === 'seguridad' || userRole === 'admin';
  const canMuni = userRole === 'municipio' || userRole === 'admin';
  const canAdmin = userRole === 'admin';

  const writeAudit = async (
    action: string,
    targetCollection: string,
    targetId: string,
    details: string
  ) => {
    try {
      await setDoc(doc(db, 'audit_logs', generateRandomId('aud')), {
        actorUid: userUid,
        actorRole: userRole,
        action: action.slice(0, 80),
        targetCollection: targetCollection.slice(0, 60),
        targetId: targetId.slice(0, 128),
        details: details.slice(0, 300),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking audit log fallback
    }
  };

  // --- MODERATION ACTIONS ---
  const pendingModeration = useMemo(
    () => exactReports.filter((r) => r.moderationStatus === 'pendiente'),
    [exactReports]
  );

  const approveReport = async (rep: ExactReportDoc, withBlur: boolean, approvePhoto: boolean) => {
    setBusyId(rep.id);
    setFeedback('');
    try {
      let finalPhoto = rep.photoDataUrl;
      let photoBlurred = rep.photoBlurred;
      if (rep.category === 'acoso' || !approvePhoto) {
        finalPhoto = '';
      } else if (withBlur && rep.photoDataUrl) {
        finalPhoto = await blurPhotoDataUrl(rep.photoDataUrl, 12);
        photoBlurred = true;
      }

      const photoApproved = rep.category !== 'acoso' && approvePhoto && Boolean(finalPhoto);

      await updateDoc(doc(db, 'reports_exact', rep.id), {
        moderationStatus: 'aprobado',
        photoDataUrl: finalPhoto,
        photoApproved,
        photoBlurred,
        updatedAt: serverTimestamp(),
      });

      const newHistory = [
        ...rep.statusHistory,
        {
          status: rep.caseStatus,
          at: new Date().toISOString(),
          note: 'Aprobado tras revisión de moderación.',
          actorRole: 'moderador',
        },
      ].slice(-20);

      await updateDoc(doc(db, 'report_status', rep.trackingCode), {
        moderationStatus: 'aprobado',
        caseStatus: rep.caseStatus,
        publicResponse: rep.publicResponse,
        statusHistory: newHistory,
        updatedAt: serverTimestamp(),
      });

      // Harassment ("acoso") NEVER enters reports_public
      if (rep.category !== 'acoso') {
        await setDoc(doc(db, 'reports_public', rep.id), {
          trackingCode: rep.trackingCode,
          category: rep.category,
          approxLat: rep.approxLat,
          approxLng: rep.approxLng,
          barrioId: rep.barrioId,
          barrioName: rep.barrioName,
          dateStr: rep.dateStr,
          timeSlot: rep.timeSlot,
          hour: rep.hour,
          summary: sanitizePublicSummary(rep.detail, CATEGORY_LABELS[rep.category], rep.barrioName),
          photoApprovedUrl: photoApproved ? finalPhoto : '',
          verifiedByModerator: true,
          caseStatus: rep.caseStatus,
          publicResponse: rep.publicResponse,
          supportCount: rep.supportCount,
          statusHistory: newHistory,
          isFictitious: rep.isFictitious,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Move 1 from unverifiedCount -> verifiedCount if matching aggregate bucket exists
      try {
        const hmSnap = await getDocs(
          query(
            collection(db, 'heatmap_aggregates'),
            where('barrioId', '==', rep.barrioId),
            where('dateStr', '==', rep.dateStr),
            where('category', '==', rep.category)
          )
        );
        const firstMatch = hmSnap.docs[0];
        if (firstMatch) {
          const data = firstMatch.data() as HeatmapAggregateDoc;
          await updateDoc(firstMatch.ref, {
            verifiedCount: increment(1),
            unverifiedCount: data.unverifiedCount > 0 ? increment(-1) : 0,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Optional aggregate adjustment
      }

      await writeAudit(
        'approve_report',
        'reports_exact',
        rep.id,
        `Aprobado ${rep.trackingCode} (${rep.category}). Foto aprobada: ${photoApproved ? 'sí' : 'no'}.`
      );
      setFeedback(`Reporte ${rep.trackingCode} aprobado.`);
      onRefreshData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports_exact/${rep.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const setModerationDisposition = async (rep: ExactReportDoc, status: 'oculto' | 'duplicado') => {
    setBusyId(rep.id);
    setFeedback('');
    try {
      await updateDoc(doc(db, 'reports_exact', rep.id), {
        moderationStatus: status,
        aiDuplicateOf: status === 'duplicado' ? rep.aiDuplicateOf || 'manual' : rep.aiDuplicateOf,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'report_status', rep.trackingCode), {
        moderationStatus: status,
        caseStatus: rep.caseStatus,
        publicResponse: rep.publicResponse,
        statusHistory: [
          ...rep.statusHistory,
          {
            status: rep.caseStatus,
            at: new Date().toISOString(),
            note: status === 'duplicado' ? 'Fusionado como duplicado.' : 'Ocultado por moderación.',
            actorRole: 'moderador',
          },
        ].slice(-20),
        updatedAt: serverTimestamp(),
      });
      await writeAudit(
        `mark_${status}`,
        'reports_exact',
        rep.id,
        `${rep.trackingCode} marcado como ${status}.`
      );
      setFeedback(`Reporte ${rep.trackingCode} marcado como ${status}.`);
      onRefreshData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports_exact/${rep.id}`);
    } finally {
      setBusyId(null);
    }
  };

  // --- SECURITY & MUNICIPALITY CASE MANAGEMENT ---
  const filteredSecurityReports = useMemo(() => {
    return exactReports.filter((r) => {
      if (secCategory !== 'todo' && r.category !== secCategory) return false;
      if (secBarrio !== 'todo' && r.barrioId !== secBarrio) return false;
      if (secStatus !== 'todo' && r.caseStatus !== secStatus) return false;
      return true;
    });
  }, [exactReports, secCategory, secBarrio, secStatus]);

  const selectedCase = useMemo(
    () => exactReports.find((r) => r.id === selectedCaseId) ?? null,
    [exactReports, selectedCaseId]
  );

  // Clustering alerts: detects >= 3 reports within 350m in last 7 days
  const spatialAlerts = useMemo(() => {
    const cutoff = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const recent = exactReports.filter((r) => r.dateStr >= cutoff && r.moderationStatus !== 'oculto');
    const alerts: Array<{ barrioName: string; category: string; count: number; sampleCode: string }> = [];
    const visited = new Set<string>();

    recent.forEach((base) => {
      if (visited.has(base.id)) return;
      const nearby = recent.filter(
        (other) =>
          haversineMeters(
            { lat: base.exactLat, lng: base.exactLng },
            { lat: other.exactLat, lng: other.exactLng }
          ) <= 350
      );
      if (nearby.length >= 3) {
        nearby.forEach((n) => visited.add(n.id));
        alerts.push({
          barrioName: base.barrioName,
          category: CATEGORY_LABELS[base.category],
          count: nearby.length,
          sampleCode: base.trackingCode,
        });
      }
    });
    return alerts;
  }, [exactReports]);

  const securityRanking = useMemo(() => {
    const byHourSlot: Record<string, number> = {};
    exactReports.forEach((r) => {
      const lbl = TIME_SLOT_LABELS[r.timeSlot];
      byHourSlot[lbl] = (byHourSlot[lbl] || 0) + 1;
    });
    const topSlots = Object.entries(byHourSlot).sort((a, b) => b[1] - a[1]);
    const topZones = buildBarrioAnalytics(heatmapAggregates, {});
    return { topSlots, topZones };
  }, [exactReports, heatmapAggregates]);

  const handleSaveCaseUpdate = async (rep: ExactReportDoc) => {
    setBusyId(rep.id);
    setFeedback('');
    try {
      const updatedHistory = [
        ...rep.statusHistory,
        {
          status: nextCaseStatus,
          at: new Date().toISOString(),
          note:
            publicRespInput.trim() ||
            `Estado actualizado a ${CASE_STATUS_LABELS[nextCaseStatus]}.`,
          actorRole: userRole,
        },
      ].slice(-20);

      await updateDoc(doc(db, 'reports_exact', rep.id), {
        caseStatus: nextCaseStatus,
        assignedTo: assignInput.trim().slice(0, 80),
        internalNotes: noteInput.trim().slice(0, 800),
        publicResponse: publicRespInput.trim().slice(0, 500),
        statusHistory: updatedHistory,
        updatedAt: serverTimestamp(),
      });

      await updateDoc(doc(db, 'report_status', rep.trackingCode), {
        moderationStatus: rep.moderationStatus,
        caseStatus: nextCaseStatus,
        publicResponse: publicRespInput.trim().slice(0, 500),
        statusHistory: updatedHistory,
        updatedAt: serverTimestamp(),
      });

      if (rep.moderationStatus === 'aprobado' && rep.category !== 'acoso') {
        const pubRef = doc(db, 'reports_public', rep.id);
        const pubSnap = await getDoc(pubRef);
        if (pubSnap.exists()) {
          await updateDoc(pubRef, {
            caseStatus: nextCaseStatus,
            publicResponse: publicRespInput.trim().slice(0, 500),
            statusHistory: updatedHistory,
            updatedAt: serverTimestamp(),
          });
        }
      }

      await writeAudit(
        'update_case_status',
        'reports_exact',
        rep.id,
        `${rep.trackingCode} → ${nextCaseStatus}.`
      );
      setFeedback(`Caso ${rep.trackingCode} actualizado a ${CASE_STATUS_LABELS[nextCaseStatus]}.`);
      onRefreshData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reports_exact/${rep.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const markPanicAttended = async (alert: PanicAlertDoc) => {
    try {
      await updateDoc(doc(db, 'panic_alerts', alert.id), {
        status: 'atendida',
        updatedAt: serverTimestamp(),
      });
      await writeAudit('attend_panic_alert', 'panic_alerts', alert.id, `Alerta en ${alert.barrioName} atendida.`);
      onRefreshData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `panic_alerts/${alert.id}`);
    }
  };

  const generateAiWeeklyReport = async () => {
    if (!auth.currentUser) return;
    setGeneratingAiSummary(true);
    setFeedback('');
    try {
      const token = await auth.currentUser.getIdToken();
      const catCounts: Record<string, number> = {};
      const slotCounts: Record<string, number> = {};
      exactReports.forEach((r) => {
        catCounts[CATEGORY_LABELS[r.category]] = (catCounts[CATEGORY_LABELS[r.category]] || 0) + 1;
        slotCounts[TIME_SLOT_LABELS[r.timeSlot]] = (slotCounts[TIME_SLOT_LABELS[r.timeSlot]] || 0) + 1;
      });
      const resp = await fetch('/api/ai/weekly-summary', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          periodLabel: 'Últimos 30 días',
          totalReports: exactReports.length,
          topBarrios: securityRanking.topZones.slice(0, 5).map((z) => ({
            name: z.barrioName,
            count: z.total,
            topCategory: z.topCategory,
          })),
          byCategory: Object.entries(catCounts).map(([category, count]) => ({ category, count })),
          byTimeSlot: Object.entries(slotCounts).map(([slot, count]) => ({ slot, count })),
        }),
      });
      if (!resp.ok) {
        const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
        setFeedback(errJson.error || 'No se pudo generar el borrador con Gemini.');
      } else {
        const json = (await resp.json()) as { summary?: string };
        setAiWeeklyDraft(json.summary || '');
      }
    } catch {
      setFeedback('Error de red al consultar el servicio IA del servidor.');
    } finally {
      setGeneratingAiSummary(false);
    }
  };

  // --- MUNICIPALITY COMMERCE APPROVALS ---
  const handleCommerceDecision = async (req: CommerceRequestDoc, decision: 'aprobado' | 'rechazado') => {
    setBusyId(req.id);
    setFeedback('');
    try {
      await updateDoc(doc(db, 'commerce_requests', req.id), {
        status: decision,
        reviewNote:
          decision === 'aprobado'
            ? 'Aprobado e incorporado como Punto Seguro.'
            : 'No cumple requisitos vigentes.',
        updatedAt: serverTimestamp(),
      });

      if (decision === 'aprobado') {
        const spId = generateRandomId('sp');
        await setDoc(doc(db, 'safe_points', spId), {
          name: req.businessName,
          category: req.category,
          address: req.address,
          lat: req.lat,
          lng: req.lng,
          hours: req.hours,
          isOpen24h: req.isOpen24h,
          qrCodeId: `GS-SP-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
          barrioId: barrios[0]?.id ?? 'garupa_general',
          active: true,
          isFictitious: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await writeAudit('review_commerce', 'commerce_requests', req.id, `${req.businessName}: ${decision}.`);
      setFeedback(`Comercio "${req.businessName}" marcado como ${decision}.`);
      onRefreshData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `commerce_requests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  };

  // --- ADMIN ROLE ASSIGNMENT & SEED DATA ---
  const handleAssignRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = roleUid.trim();
    if (!uid || !roleEmail.trim() || !roleName.trim()) return;
    try {
      await setDoc(doc(db, 'roles', uid), {
        uid,
        email: roleEmail.trim(),
        displayName: roleName.trim(),
        role: roleValue,
        updatedAt: serverTimestamp(),
        updatedBy: userUid,
      });
      await writeAudit('assign_role', 'roles', uid, `Rol "${roleValue}" asignado a ${roleEmail}.`);
      setRoleUid('');
      setRoleEmail('');
      setRoleName('');
      setFeedback(`Rol ${roleValue} asignado correctamente.`);
      onRefreshData();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `roles/${uid}`);
    }
  };

  const handleDeleteRole = async (uid: string) => {
    try {
      await deleteDoc(doc(db, 'roles', uid));
      await writeAudit('revoke_role', 'roles', uid, `Rol revocado para UID ${uid}.`);
      onRefreshData();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `roles/${uid}`);
    }
  };

  const handleSeedFictitious = async () => {
    setSeedLoading(true);
    setFeedback('');
    try {
      const res = await seedFictitiousData(userUid);
      setFeedback(
        `Listo: se cargaron ${res.createdReports} reportes dispersos, ${res.createdSafePoints} Puntos Seguros y ${res.createdBarrios} barrios marcados como FICTICIO.`
      );
      onRefreshData();
    } catch {
      setFeedback('Error al cargar los datos ficticios.');
    } finally {
      setSeedLoading(false);
    }
  };

  const handleDeleteFictitious = async () => {
    setSeedLoading(true);
    setFeedback('');
    try {
      const count = await deleteFictitiousData(userUid);
      setFeedback(`Se eliminaron ${count} documentos ficticios de la base de datos.`);
      onRefreshData();
    } catch {
      setFeedback('Error al borrar los datos ficticios.');
    } finally {
      setSeedLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1F3A] dark:text-white">
            Panel de gestión autorizada
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Rol activo: <strong className="capitalize">{userRole}</strong> · La identidad de quien reportó nunca se registra ni se muestra en ningún panel.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canMod && (
            <button
              type="button"
              onClick={() => setActiveTab('moderacion')}
              className={`min-h-[42px] rounded-xl px-4 text-xs font-bold ${
                activeTab === 'moderacion'
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]'
                  : 'border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              Moderación ({pendingModeration.length})
            </button>
          )}
          {canSec && (
            <button
              type="button"
              onClick={() => setActiveTab('seguridad')}
              className={`min-h-[42px] rounded-xl px-4 text-xs font-bold ${
                activeTab === 'seguridad'
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]'
                  : 'border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              Fuerza de seguridad
            </button>
          )}
          {canMuni && (
            <button
              type="button"
              onClick={() => setActiveTab('municipio')}
              className={`min-h-[42px] rounded-xl px-4 text-xs font-bold ${
                activeTab === 'municipio'
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]'
                  : 'border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              Municipio
            </button>
          )}
          {canAdmin && (
            <button
              type="button"
              onClick={() => setActiveTab('admin')}
              className={`min-h-[42px] rounded-xl px-4 text-xs font-bold ${
                activeTab === 'admin'
                  ? 'bg-[#0B1F3A] text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]'
                  : 'border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              }`}
            >
              Administración y Barrios
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-teal-300 bg-teal-50 p-3.5 text-sm font-semibold text-teal-950 dark:border-teal-800 dark:bg-teal-950/30 dark:text-teal-200">
          {feedback}
        </div>
      )}

      {/* === TAB 1: MODERATION === */}
      {activeTab === 'moderacion' && canMod && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-lg font-bold text-[#0B1F3A] dark:text-white">
              Cola de moderación ({pendingModeration.length} pendientes)
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Una persona confirma siempre las sugerencias de la IA. Los reportes de acoso nunca pasan al mapa público individual y las fotos con rostros/patentes deben difuminarse o rechazarse.
            </p>
          </div>

          {pendingModeration.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              No hay reportes pendientes de revisión en este momento.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {pendingModeration.map((rep) => (
                <article
                  key={rep.id}
                  className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-bold text-slate-500">
                      {rep.trackingCode} · {rep.barrioName}
                    </span>
                    <span className="font-bold text-[#0B1F3A] dark:text-[#12B8A6]">
                      {CATEGORY_LABELS[rep.category]} · {rep.dateStr} ({rep.hour}h)
                    </span>
                  </div>

                  <p className="text-sm text-slate-700 dark:text-slate-200">
                    {rep.detail || '(Sin detalle escrito por el vecino)'}
                  </p>

                  {/* Assistive Gemini Signals */}
                  <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1 dark:bg-slate-800/70">
                    <p className="flex items-center gap-1.5 font-semibold text-[#0B1F3A] dark:text-white">
                      <Bot className="h-4 w-4 text-[#12B8A6]" />
                      Sugerencia IA (confirmar manualmente): Categoría {CATEGORY_LABELS[rep.aiSuggestedCategory]} · Prioridad {rep.aiPriority}
                    </p>
                    {rep.aiPiiWarning && (
                      <p className="text-amber-700 dark:text-amber-300">
                        Aviso privacidad IA: {rep.aiPiiWarning}
                      </p>
                    )}
                    {rep.aiDuplicateOf && (
                      <p className="text-amber-700 dark:text-amber-300">
                        Posible duplicado de ID: {rep.aiDuplicateOf}
                      </p>
                    )}
                  </div>

                  {rep.photoDataUrl && (
                    <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700">
                      <img
                        src={rep.photoDataUrl}
                        alt="Foto pendiente de moderación"
                        className="max-h-44 w-full rounded-lg object-cover"
                      />
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {rep.photoHasWarning
                          ? 'Advertencia: posible rostro o patente. Aplicá difuminado o rechazá la foto.'
                          : 'Revisá que no haya personas ni datos sensibles visibles.'}
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => void approveReport(rep, false, Boolean(rep.photoDataUrl))}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#12B8A6] px-3.5 text-xs font-bold text-[#0B1F3A]"
                    >
                      <Check className="h-4 w-4" />
                      Aprobar
                    </button>

                    {rep.photoDataUrl && rep.category !== 'acoso' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void approveReport(rep, true, true)}
                          className="min-h-[42px] rounded-xl bg-[#0B1F3A] px-3.5 text-xs font-bold text-white dark:bg-slate-700"
                        >
                          Difuminar foto y aprobar
                        </button>
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void approveReport(rep, false, false)}
                          className="min-h-[42px] rounded-xl border border-slate-300 px-3 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
                        >
                          Aprobar sin foto
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => void setModerationDisposition(rep, 'duplicado')}
                      className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-amber-300 px-3 text-xs font-semibold text-amber-900 dark:border-amber-800 dark:text-amber-300"
                    >
                      <Layers className="h-3.5 w-3.5" /> Duplicado
                    </button>

                    <button
                      type="button"
                      disabled={busyId === rep.id}
                      onClick={() => void setModerationDisposition(rep, 'oculto')}
                      className="inline-flex min-h-[42px] items-center gap-1 rounded-xl border border-red-300 px-3 text-xs font-semibold text-[#E5484D] dark:border-red-900"
                    >
                      <EyeOff className="h-3.5 w-3.5" /> Ocultar
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* === TAB 2: SECURITY (POLICE) === */}
      {activeTab === 'seguridad' && canSec && (
        <div className="space-y-6">
          {/* Active Panic Alerts & Spatial Clustering */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-red-200 bg-red-50/70 p-5 dark:border-red-900 dark:bg-red-950/30">
              <h3 className="flex items-center gap-2 text-base font-bold text-[#E5484D]">
                <ShieldAlert className="h-5 w-5" />
                Alertas anónimas del Botón de Seguridad ({panicAlerts.filter((a) => a.status === 'activa').length} activas)
              </h3>
              <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
                {panicAlerts.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">Sin alertas registradas.</p>
                ) : (
                  panicAlerts.slice(0, 8).map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-white p-3 text-xs dark:bg-slate-900"
                    >
                      <div>
                        <p className="font-bold text-[#0B1F3A] dark:text-white">
                          {a.barrioName} {a.isFictitious ? '(FICTICIO)' : ''}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          Punto exacto: {a.exactLat.toFixed(5)}, {a.exactLng.toFixed(5)} · Estado: {a.status}
                        </p>
                      </div>
                      {a.status === 'activa' && (
                        <button
                          type="button"
                          onClick={() => void markPanicAttended(a)}
                          className="min-h-[36px] rounded-lg bg-[#0B1F3A] px-3 text-xs font-bold text-white"
                        >
                          Marcar atendida
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 dark:border-amber-900 dark:bg-amber-950/30">
              <h3 className="flex items-center gap-2 text-base font-bold text-amber-900 dark:text-amber-300">
                <AlertTriangle className="h-5 w-5 text-[#F5A524]" />
                Alertas por acumulación cercana (últimos 7 días)
              </h3>
              <div className="mt-3 max-h-48 space-y-2 overflow-y-auto">
                {spatialAlerts.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Sin acumulaciones ≥ 3 reportes dentro de 350 m en los últimos 7 días.
                  </p>
                ) : (
                  spatialAlerts.map((al, i) => (
                    <div key={i} className="rounded-xl bg-white p-3 text-xs dark:bg-slate-900">
                      <p className="font-bold text-[#0B1F3A] dark:text-white">
                        {al.count} reportes cercanos en {al.barrioName}
                      </p>
                      <p className="text-slate-600 dark:text-slate-300">
                        Foco cercano a caso {al.sampleCode} · Predomina {al.category}
                      </p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Live exact map + filters + exports */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Filtrar categoría operativa"
                  value={secCategory}
                  onChange={(e) => setSecCategory(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="todo">Todas las categorías</option>
                  <option value="robo">Robo</option>
                  <option value="acoso">Acoso (vista reservada)</option>
                  <option value="alumbrado">Alumbrado</option>
                  <option value="zona_insegura">Zona insegura</option>
                  <option value="otro">Otro</option>
                </select>
                <select
                  aria-label="Filtrar barrio operativo"
                  value={secBarrio}
                  onChange={(e) => setSecBarrio(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="todo">Todos los barrios</option>
                  {barrios.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filtrar estado operativo"
                  value={secStatus}
                  onChange={(e) => setSecStatus(e.target.value)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="todo">Todos los estados</option>
                  <option value="recibido">Recibido</option>
                  <option value="en_revision">En revisión</option>
                  <option value="derivado">Derivado</option>
                  <option value="respondido">Respondido</option>
                  <option value="resuelto">Resuelto</option>
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => exportSecurityCsv(filteredSecurityReports, genderRollups)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 px-3 text-xs font-bold text-[#0B1F3A] dark:border-slate-700 dark:text-white"
                >
                  <FileSpreadsheet className="h-4 w-4 text-[#12B8A6]" />
                  Exportar CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportSecurityWeeklyPdf({
                      aiSummary: aiWeeklyDraft,
                      reports: filteredSecurityReports,
                      topZones: securityRanking.topZones.slice(0, 5).map((z) => ({
                        barrioName: z.barrioName,
                        count: z.total,
                        reason: z.reason,
                      })),
                      genderRollups,
                    })
                  }
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0B1F3A] px-3.5 text-xs font-bold text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
                >
                  <Download className="h-4 w-4" />
                  Informe semanal PDF
                </button>
              </div>
            </div>

            <MainSafetyMap
              barrios={barrios}
              heatmapPoints={heatmapAggregates}
              publicReports={publicReports}
              exactReports={filteredSecurityReports}
              safePoints={safePoints}
              userRole="seguridad"
              showHeatmap={true}
              showClusters={true}
              showSafePoints={true}
              showBarrios={true}
              barrioCounts={{}}
              supportedReportIds={{}}
              darkMode={darkMode}
              heightClass="h-[380px]"
            />

            {/* Weekly AI summary generator */}
            <div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/70">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-1.5 text-xs font-bold text-[#0B1F3A] dark:text-white">
                  <Sparkles className="h-4 w-4 text-[#12B8A6]" />
                  Borrador semanal de tendencias (Gemini servidor · requiere validación humana)
                </p>
                <button
                  type="button"
                  disabled={generatingAiSummary}
                  onClick={() => void generateAiWeeklyReport()}
                  className="min-h-[36px] rounded-lg bg-[#12B8A6] px-3 text-xs font-bold text-[#0B1F3A] disabled:opacity-50"
                >
                  {generatingAiSummary ? 'Generando...' : 'Redactar resumen IA'}
                </button>
              </div>
              {aiWeeklyDraft && (
                <textarea
                  rows={4}
                  value={aiWeeklyDraft}
                  onChange={(e) => setAiWeeklyDraft(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                />
              )}
            </div>
          </div>

          {/* Ranking + Case Management */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
              <h3 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                Ranking de zonas y horarios
              </h3>
              <div className="space-y-2 text-xs">
                {securityRanking.topZones.slice(0, 4).map((z, idx) => (
                  <div
                    key={z.barrioId}
                    className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/70"
                  >
                    <span className="font-semibold text-[#0B1F3A] dark:text-white">
                      {idx + 1}. {z.barrioName}
                    </span>
                    <span className="font-mono font-bold text-[#0D9488] dark:text-[#12B8A6]">
                      {z.total} casos
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs dark:border-slate-800">
                {securityRanking.topSlots.map(([slot, cnt]) => (
                  <div key={slot} className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>{slot}</span>
                    <span className="font-mono font-bold">{cnt}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
              <h3 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                Casos operativos ({filteredSecurityReports.length}) — Seleccioná uno para asignar o anotar
              </h3>
              <div className="max-h-64 space-y-2 overflow-y-auto">
                {filteredSecurityReports.slice(0, 30).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedCaseId(r.id);
                      setAssignInput(r.assignedTo);
                      setNoteInput(r.internalNotes);
                      setPublicRespInput(r.publicResponse);
                      setNextCaseStatus(r.caseStatus);
                    }}
                    className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                      selectedCaseId === r.id
                        ? 'border-[#12B8A6] bg-teal-50/70 dark:bg-teal-950/30'
                        : 'border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0B1F3A] dark:text-white">
                        {r.trackingCode} · {CATEGORY_LABELS[r.category]}
                      </span>
                      <span className="font-semibold text-[#0D9488] dark:text-[#12B8A6]">
                        {CASE_STATUS_LABELS[r.caseStatus]}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-slate-600 dark:text-slate-300">
                      {r.barrioName} ({r.exactLat.toFixed(4)}, {r.exactLng.toFixed(4)}) · {r.dateStr}
                    </p>
                  </button>
                ))}
              </div>

              {selectedCase && (
                <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                  <p className="text-xs font-bold text-[#0B1F3A] dark:text-white">
                    Gestionando {selectedCase.trackingCode} ({selectedCase.barrioName})
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      aria-label="Estado del caso"
                      value={nextCaseStatus}
                      onChange={(e) => setNextCaseStatus(e.target.value as CaseStatus)}
                      className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="recibido">Recibido</option>
                      <option value="en_revision">En revisión</option>
                      <option value="derivado">Derivado</option>
                      <option value="respondido">Respondido</option>
                      <option value="resuelto">Resuelto</option>
                    </select>
                    <input
                      type="text"
                      value={assignInput}
                      onChange={(e) => setAssignInput(e.target.value)}
                      placeholder="Asignar a móvil / área..."
                      className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Notas internas (no visibles al público)"
                    className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <textarea
                    rows={2}
                    value={publicRespInput}
                    onChange={(e) => setPublicRespInput(e.target.value)}
                    placeholder="Respuesta pública para seguimiento ciudadano (sin datos personales)"
                    className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={busyId === selectedCase.id || (selectedCase.caseStatus === 'resuelto' && userRole !== 'admin')}
                    onClick={() => void handleSaveCaseUpdate(selectedCase)}
                    className="min-h-[44px] w-full rounded-xl bg-[#0B1F3A] px-4 text-xs font-bold text-white disabled:opacity-40 dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
                  >
                    Guardar gestión del caso
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* === TAB 3: MUNICIPALITY === */}
      {activeTab === 'municipio' && canMuni && (
        <div className="space-y-6">
          {/* Commerce requests approval */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="flex items-center gap-2 text-lg font-bold text-[#0B1F3A] dark:text-white">
              <ShieldCheck className="h-5 w-5 text-[#12B8A6]" />
              Solicitudes de comercios para Punto Seguro ({commerceRequests.filter((c) => c.status === 'pendiente').length} pendientes)
            </h3>
            <div className="mt-3 space-y-2.5">
              {commerceRequests.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400">Sin solicitudes cargadas.</p>
              ) : (
                commerceRequests.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:flex-row sm:items-center sm:justify-between dark:bg-slate-800/70"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                        {req.businessName} · {req.category}
                      </p>
                      <p className="text-slate-600 dark:text-slate-300">
                        {req.address} · {req.hours} · Solicitante: {req.applicantEmail}
                      </p>
                      <p className="mt-0.5 font-semibold capitalize text-[#0D9488] dark:text-[#12B8A6]">
                        Estado actual: {req.status}
                      </p>
                    </div>
                    {req.status === 'pendiente' && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => void handleCommerceDecision(req, 'aprobado')}
                          className="min-h-[40px] rounded-xl bg-[#12B8A6] px-4 font-bold text-[#0B1F3A]"
                        >
                          Aprobar y generar QR
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => void handleCommerceDecision(req, 'rechazado')}
                          className="min-h-[40px] rounded-xl border border-red-300 px-3 font-semibold text-[#E5484D]"
                        >
                          Rechazar
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          {/* Municipal report responses */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="text-lg font-bold text-[#0B1F3A] dark:text-white">
              Responder pedidos vecinales (alumbrado, zonas inseguras, otros)
            </h3>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {exactReports
                .filter((r) => r.category !== 'acoso' && r.caseStatus !== 'resuelto')
                .slice(0, 12)
                .map((r) => (
                  <div
                    key={r.id}
                    className="rounded-xl border border-slate-200 p-4 text-xs space-y-2 dark:border-slate-800"
                  >
                    <div className="flex justify-between font-bold">
                      <span>{r.trackingCode} · {CATEGORY_LABELS[r.category]}</span>
                      <span className="text-[#0D9488]">{CASE_STATUS_LABELS[r.caseStatus]}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">
                      {r.barrioName}: {r.detail || 'Sin texto.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCaseId(r.id);
                        setAssignInput(r.assignedTo || 'Obras Públicas / Alumbrado');
                        setNoteInput(r.internalNotes);
                        setPublicRespInput(r.publicResponse || 'Cuadrilla municipal asignada al sector.');
                        setNextCaseStatus('respondido');
                      }}
                      className="min-h-[38px] rounded-lg bg-[#0B1F3A] px-3 font-semibold text-white dark:bg-slate-800"
                    >
                      Cargar en editor de respuesta
                    </button>
                  </div>
                ))}
            </div>

            {selectedCase && (
              <div className="rounded-xl border border-[#12B8A6] bg-teal-50/50 p-4 space-y-2.5 dark:bg-teal-950/20">
                <p className="text-xs font-bold text-[#0B1F3A] dark:text-white">
                  Respondiendo {selectedCase.trackingCode}
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <select
                    value={nextCaseStatus}
                    onChange={(e) => setNextCaseStatus(e.target.value as CaseStatus)}
                    className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="en_revision">En revisión</option>
                    <option value="derivado">Derivado</option>
                    <option value="respondido">Respondido</option>
                    <option value="resuelto">Resuelto</option>
                  </select>
                  <input
                    type="text"
                    value={assignInput}
                    onChange={(e) => setAssignInput(e.target.value)}
                    placeholder="Área municipal responsable"
                    className="min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <textarea
                  rows={2}
                  value={publicRespInput}
                  onChange={(e) => setPublicRespInput(e.target.value)}
                  placeholder="Respuesta pública visible en el panel ciudadano"
                  className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  disabled={busyId === selectedCase.id}
                  onClick={() => void handleSaveCaseUpdate(selectedCase)}
                  className="min-h-[44px] rounded-xl bg-[#12B8A6] px-5 text-xs font-bold text-[#0B1F3A]"
                >
                  Publicar respuesta y actualizar estado
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* === TAB 4: ADMIN (ROLES, BARRIOS, FICTITIOUS SEED, AUDIT) === */}
      {activeTab === 'admin' && canAdmin && (
        <div className="space-y-8">
          {/* Fictitious Seed Data Panel */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A] dark:text-white">
                  <Database className="h-5 w-5 text-[#12B8A6]" />
                  Datos de prueba marcados como FICTICIO
                </h3>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Cargá o borrá en un clic 90 reportes dispersos, 12 Puntos Seguros y 5 barrios (Centro, Ñu Porá, Santa Clara, Villa Longa y Santa Helena).
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={seedLoading}
                  onClick={() => void handleSeedFictitious()}
                  className="min-h-[44px] rounded-xl bg-[#12B8A6] px-4 text-xs font-bold text-[#0B1F3A] hover:bg-[#0fa393] disabled:opacity-50"
                >
                  {seedLoading ? 'Procesando...' : 'Cargar datos FICTICIOS'}
                </button>
                <button
                  type="button"
                  disabled={seedLoading}
                  onClick={() => void handleDeleteFictitious()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-red-300 px-4 text-xs font-bold text-[#E5484D] hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/30 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  Borrar todos los datos ficticios
                </button>
              </div>
            </div>
          </section>

          {/* Role Assignments */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A] dark:text-white">
              <UserCog className="h-5 w-5 text-[#12B8A6]" />
              Asignación de roles privados (solo Google Auth)
            </h3>
            <form onSubmit={handleAssignRole} className="grid grid-cols-1 gap-3 md:grid-cols-4">
              <input
                type="text"
                required
                value={roleUid}
                onChange={(e) => setRoleUid(e.target.value)}
                placeholder="UID de Firebase Auth"
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <input
                type="email"
                required
                value={roleEmail}
                onChange={(e) => setRoleEmail(e.target.value)}
                placeholder="correo@garupa.gob.ar"
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <input
                type="text"
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="Nombre del operador"
                className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <div className="flex gap-2">
                <select
                  value={roleValue}
                  onChange={(e) => setRoleValue(e.target.value as StaffRole)}
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="moderador">Moderador</option>
                  <option value="seguridad">Seguridad</option>
                  <option value="foro">Foro</option>
                  <option value="municipio">Municipio</option>
                  <option value="comercio">Comercio</option>
                  <option value="admin">Administrador</option>
                </select>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-xl bg-[#0B1F3A] px-4 text-xs font-bold text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
                >
                  Asignar
                </button>
              </div>
            </form>

            {rolesList.length > 0 && (
              <div className="space-y-2">
                {rolesList.map((r) => (
                  <div
                    key={r.uid}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-slate-800/70"
                  >
                    <div>
                      <strong className="text-[#0B1F3A] dark:text-white">{r.displayName}</strong> ({r.email}) ·{' '}
                      <span className="font-mono text-[11px] text-slate-500">{r.uid}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-bold uppercase text-[#0D9488] dark:text-[#12B8A6]">
                        {r.role}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteRole(r.uid)}
                        className="text-[#E5484D] hover:underline"
                      >
                        Quitar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Barrio Polygon & GeoJSON Editor */}
          <section className="space-y-3">
            <h3 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A] dark:text-white">
              <MapPin className="h-5 w-5 text-[#12B8A6]" />
              Administración de polígonos de barrios
            </h3>
            <BarrioPolygonEditor
              barrios={barrios}
              actorUid={userUid}
              onWriteAudit={writeAudit}
              darkMode={darkMode}
            />
          </section>

          {/* Audit Logs */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A] dark:text-white">
              <FileText className="h-5 w-5 text-[#12B8A6]" />
              Registro de auditoría reciente ({auditLogs.length})
            </h3>
            <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto text-xs">
              {auditLogs.slice(0, 25).map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 dark:bg-slate-800/60"
                >
                  <span>
                    <strong className="uppercase">{log.actorRole}</strong> · {log.action} · {log.details}
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">{log.targetId}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
