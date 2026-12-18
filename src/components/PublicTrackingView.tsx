import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Search,
  ThumbsUp,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { PublicReportDoc, ReportStatusDoc } from '../types';
import { CASE_STATUS_LABELS, CATEGORY_LABELS, TIME_SLOT_LABELS } from '../types';
import { getLocalReportStatus } from '../utils/localDemoStore';

const STATUS_PIPELINE = ['recibido', 'en_revision', 'derivado', 'respondido', 'resuelto'] as const;

export const PublicTrackingView: React.FC<{
  publicReports: PublicReportDoc[];
  supportedReportIds: Record<string, boolean>;
  onSupportReport: (reportId: string) => void;
  demoStatuses?: Record<string, ReportStatusDoc>;
}> = ({ publicReports, supportedReportIds, onSupportReport, demoStatuses }) => {
  const [trackingInput, setTrackingInput] = useState('');
  const [lookupResult, setLookupResult] = useState<ReportStatusDoc | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [lookingUp, setLookingUp] = useState(false);

  const [barrioQuery, setBarrioQuery] = useState('todos');

  const uniqueBarrios = useMemo(() => {
    const names = Array.from(new Set(publicReports.map((r) => r.barrioName))).sort();
    return names;
  }, [publicReports]);

  const filteredPublic = useMemo(() => {
    return publicReports.filter(
      (r) => barrioQuery === 'todos' || r.barrioName === barrioQuery
    );
  }, [publicReports, barrioQuery]);

  const stats = useMemo(() => {
    const total = publicReports.length;
    const responded = publicReports.filter(
      (r) => r.caseStatus === 'respondido' || r.caseStatus === 'resuelto'
    ).length;
    const resolved = publicReports.filter((r) => r.caseStatus === 'resuelto').length;
    return {
      total,
      respondedPct: total > 0 ? Math.round((responded / total) * 100) : 0,
      resolved,
    };
  }, [publicReports]);

  const handleTrackingSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = trackingInput.trim().toUpperCase();
    if (!cleaned) return;
    setLookingUp(true);
    setLookupError('');
    setLookupResult(null);
    try {
      const localFound = getLocalReportStatus(cleaned);
      if (localFound) {
        setLookupResult(localFound);
        setLookingUp(false);
        return;
      }
      const snap = await getDoc(doc(db, 'report_status', cleaned));
      if (!snap.exists()) {
        if (demoStatuses?.[cleaned]) {
          setLookupResult(demoStatuses[cleaned]);
        } else {
          setLookupError(
            'No encontramos ese código. Probá por ejemplo con GS-FC10-F0 (datos FICTICIOS) o el código de un reporte enviado.'
          );
        }
      } else {
        setLookupResult(snap.data() as ReportStatusDoc);
      }
    } catch (err) {
      if (demoStatuses?.[cleaned]) {
        setLookupResult(demoStatuses[cleaned]);
      } else {
        setLookupError('No pudimos consultar el código en este momento.');
        try {
          handleFirestoreError(err, OperationType.GET, `report_status/${cleaned}`);
        } catch {
          // handled
        }
      }
    } finally {
      setLookingUp(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-extrabold text-[#0B1F3A] dark:text-white">
          Seguimiento ciudadano y transparencia municipal
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Consultá el estado de tu reporte con el código de seguimiento o apoyá pedidos comunitarios aprobados en tu barrio.
        </p>
      </div>

      {/* Tracking Code Lookup */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-base font-bold text-[#0B1F3A] dark:text-white">
          Consultar mi código de seguimiento
        </h3>
        <form onSubmit={handleTrackingSearch} className="mt-3 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={trackingInput}
            onChange={(e) => setTrackingInput(e.target.value.toUpperCase())}
            placeholder="Ej. GS-FC10-F0"
            className="min-h-[48px] flex-1 rounded-xl border border-slate-300 bg-white px-4 font-mono text-sm uppercase text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
          <button
            type="submit"
            disabled={lookingUp}
            className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0B1F3A] px-6 text-sm font-bold text-white hover:bg-[#132f57] dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
          >
            <Search className="h-4 w-4" />
            <span>{lookingUp ? 'Buscando...' : 'Consultar estado'}</span>
          </button>
        </form>

        {lookupError && (
          <p className="mt-3 text-sm font-medium text-[#E5484D]">{lookupError}</p>
        )}

        {lookupResult && (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-mono text-sm font-extrabold text-[#0B1F3A] dark:text-white">
                  {lookupResult.trackingCode}
                </span>
                <span className="mx-2 text-slate-400">·</span>
                <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  {CATEGORY_LABELS[lookupResult.category]} en {lookupResult.barrioName}
                </span>
              </div>
              <span className="text-xs font-bold uppercase text-[#0D9488] dark:text-[#12B8A6]">
                Moderación: {lookupResult.moderationStatus}
              </span>
            </div>

            {/* Status Pipeline */}
            <div className="mt-4 grid grid-cols-5 gap-2">
              {STATUS_PIPELINE.map((st, idx) => {
                const currentIdx = STATUS_PIPELINE.indexOf(lookupResult.caseStatus);
                const reached = idx <= currentIdx;
                return (
                  <div
                    key={st}
                    className={`rounded-xl px-2 py-2 text-center text-[11px] font-bold ${
                      reached
                        ? 'bg-[#12B8A6] text-[#0B1F3A]'
                        : 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400'
                    }`}
                  >
                    {CASE_STATUS_LABELS[st]}
                  </div>
                );
              })}
            </div>

            {lookupResult.publicResponse && (
              <div className="mt-4 rounded-xl bg-white p-3.5 text-sm text-[#0B1F3A] dark:bg-slate-900 dark:text-slate-200">
                <strong>Respuesta municipal:</strong> {lookupResult.publicResponse}
              </div>
            )}

            <div className="mt-4 space-y-1.5">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Historial de cambios
              </p>
              {lookupResult.statusHistory.map((h, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#12B8A6]" />
                  <span>
                    <strong>{CASE_STATUS_LABELS[h.status]}</strong> ({h.at.slice(0, 10)}) — {h.note}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Response & Transparency Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Reportes comunitarios aprobados
          </p>
          <p className="mt-1 font-mono text-3xl font-extrabold tabular-nums text-[#0B1F3A] dark:text-white">
            {stats.total}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Reportes de acoso nunca se muestran individualmente.
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Pedidos con respuesta o cierre
          </p>
          <p className="mt-1 font-mono text-3xl font-extrabold tabular-nums text-[#0D9488] dark:text-[#12B8A6]">
            {stats.respondedPct}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Seguimiento trazable por el Municipio
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            Casos resueltos
          </p>
          <p className="mt-1 font-mono text-3xl font-extrabold tabular-nums text-[#0B1F3A] dark:text-white">
            {stats.resolved}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Con cierre registrado en historial
          </p>
        </div>
      </div>

      {/* Public Approved Feed + Support */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold text-[#0B1F3A] dark:text-white">
            Pedidos y reportes aprobados por barrio
          </h3>
          <select
            aria-label="Filtrar pedidos por barrio"
            value={barrioQuery}
            onChange={(e) => setBarrioQuery(e.target.value)}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          >
            <option value="todos">Todos los barrios</option>
            {uniqueBarrios.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        {filteredPublic.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            Aún no hay reportes públicos aprobados en esta vista.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredPublic.slice(0, 24).map((rep) => {
              const supported = Boolean(supportedReportIds[rep.id]);
              return (
                <article
                  key={rep.id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-bold text-[#0B1F3A] dark:text-slate-200">
                        {CATEGORY_LABELS[rep.category]} · {rep.barrioName}
                      </span>
                      <span className="font-mono">
                        {rep.dateStr} · {TIME_SLOT_LABELS[rep.timeSlot].split(' ')[0]}
                      </span>
                    </div>

                    <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
                      {rep.summary}
                    </p>

                    {rep.photoApprovedUrl && (
                      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                        <img
                          src={rep.photoApprovedUrl}
                          alt="Foto del lugar aprobada"
                          referrerPolicy="no-referrer"
                          className="h-36 w-full object-cover"
                        />
                        <p className="flex items-center gap-1 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          <Camera className="h-3 w-3" /> Foto del lugar · Zona aproximada
                        </p>
                      </div>
                    )}

                    {rep.publicResponse && (
                      <div className="mt-3 rounded-xl bg-teal-50 p-3 text-xs text-teal-950 dark:bg-teal-950/30 dark:text-teal-200">
                        <strong>Respuesta municipal:</strong> {rep.publicResponse}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 flex items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0D9488] dark:text-[#12B8A6]">
                      <CheckCircle2 className="h-4 w-4" />
                      {CASE_STATUS_LABELS[rep.caseStatus]}
                    </span>

                    <button
                      type="button"
                      disabled={supported}
                      onClick={() => onSupportReport(rep.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#0B1F3A] px-3.5 text-xs font-semibold text-white hover:bg-[#132f57] disabled:opacity-50 dark:bg-slate-800 dark:hover:bg-slate-700"
                    >
                      <ThumbsUp className="h-3.5 w-3.5" />
                      <span>
                        {supported ? 'Apoyado' : 'Apoyar'} ({rep.supportCount})
                      </span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
