import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Camera,
  CheckCircle2,
  Download,
  FilterX,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import type {
  AppRole,
  BarrioDoc,
  ExactReportDoc,
  GenderRollupDoc,
  HeatmapAggregateDoc,
  PublicReportDoc,
  ReportCategory,
  SafePointDoc,
  TimeSlot,
} from '../types';
import { CATEGORY_LABELS, TIME_SLOT_LABELS } from '../types';
import { computeSafeGenderStats } from '../utils/privacy';
import { buildBarrioAnalytics, exportForumOnePagerPdf } from '../utils/exportReports';
import { MainSafetyMap } from './map/MainSafetyMap';

type PeriodFilter = 'hoy' | '7d' | '30d';
type VerificationFilter = 'todos' | 'revisados' | 'sin_verificar';

function daysAgoStr(days: number): string {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

export const InteractiveDashboardView: React.FC<{
  barrios: BarrioDoc[];
  heatmapAggregates: HeatmapAggregateDoc[];
  genderRollups: GenderRollupDoc[];
  publicReports: PublicReportDoc[];
  exactReports: ExactReportDoc[];
  safePoints: SafePointDoc[];
  userRole: AppRole;
  supportedReportIds: Record<string, boolean>;
  onSupportReport: (reportId: string) => void;
  onOpenReportWizard?: () => void;
  darkMode?: boolean;
}> = ({
  barrios,
  heatmapAggregates,
  genderRollups,
  publicReports,
  exactReports,
  safePoints,
  userRole,
  supportedReportIds,
  onSupportReport,
  darkMode = true,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'todo' | ReportCategory>('todo');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('30d');
  const [slotFilter, setSlotFilter] = useState<'todo' | TimeSlot>('todo');
  const [barrioFilter, setBarrioFilter] = useState<string>('todo');
  const [verificationFilter, setVerificationFilter] = useState<VerificationFilter>('todos');

  // Map layers
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showClusters, setShowClusters] = useState(true);
  const [showSafePoints, setShowSafePoints] = useState(true);
  const [showBarrios, setShowBarrios] = useState(true);

  // Timeline animation slider
  const [timelineEnabled, setTimelineEnabled] = useState(false);
  const [timelineIndex, setTimelineIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  // Meeting projection mode & Barrio detail drawer
  const [meetingMode, setMeetingMode] = useState(false);
  const [selectedBarrio, setSelectedBarrio] = useState<BarrioDoc | null>(null);

  const periodDays = periodFilter === 'hoy' ? 1 : periodFilter === '7d' ? 7 : 30;
  const minDateStr = useMemo(() => daysAgoStr(periodDays - 1), [periodDays]);
  const prevMinDateStr = useMemo(() => daysAgoStr(periodDays * 2 - 1), [periodDays]);

  const sortedDatesInPeriod = useMemo(() => {
    const set = new Set<string>();
    heatmapAggregates.forEach((h) => {
      if (h.dateStr >= minDateStr) set.add(h.dateStr);
    });
    return Array.from(set).sort();
  }, [heatmapAggregates, minDateStr]);

  useEffect(() => {
    if (sortedDatesInPeriod.length > 0) {
      setTimelineIndex(sortedDatesInPeriod.length - 1);
    } else {
      setTimelineIndex(0);
    }
  }, [sortedDatesInPeriod.length]);

  useEffect(() => {
    if (!isPlaying || !timelineEnabled || sortedDatesInPeriod.length <= 1) return;
    const timer = window.setInterval(() => {
      setTimelineIndex((prev) => (prev + 1 >= sortedDatesInPeriod.length ? 0 : prev + 1));
    }, 900);
    return () => window.clearInterval(timer);
  }, [isPlaying, timelineEnabled, sortedDatesInPeriod.length]);

  const activeTimelineCutoff =
    timelineEnabled && sortedDatesInPeriod.length > 0
      ? sortedDatesInPeriod[Math.min(timelineIndex, sortedDatesInPeriod.length - 1)]
      : null;

  // Filtered Heatmap Aggregates (drives BOTH Map and Charts simultaneously)
  const filteredAggregates = useMemo(() => {
    return heatmapAggregates.filter((h) => {
      if (h.dateStr < minDateStr) return false;
      if (activeTimelineCutoff && h.dateStr > activeTimelineCutoff) return false;
      if (categoryFilter !== 'todo' && h.category !== categoryFilter) return false;
      if (slotFilter !== 'todo' && h.timeSlot !== slotFilter) return false;
      if (barrioFilter !== 'todo' && h.barrioId !== barrioFilter) return false;
      if (verificationFilter === 'revisados' && (h.verifiedCount || 0) === 0) return false;
      if (verificationFilter === 'sin_verificar' && (h.unverifiedCount || 0) === 0) return false;
      return true;
    });
  }, [
    heatmapAggregates,
    minDateStr,
    activeTimelineCutoff,
    categoryFilter,
    slotFilter,
    barrioFilter,
    verificationFilter,
  ]);

  const filteredPublicReports = useMemo(() => {
    return publicReports.filter((r) => {
      if (r.dateStr < minDateStr) return false;
      if (activeTimelineCutoff && r.dateStr > activeTimelineCutoff) return false;
      if (categoryFilter !== 'todo' && r.category !== categoryFilter) return false;
      if (slotFilter !== 'todo' && r.timeSlot !== slotFilter) return false;
      if (barrioFilter !== 'todo' && r.barrioId !== barrioFilter) return false;
      if (verificationFilter === 'sin_verificar') return false;
      return true;
    });
  }, [
    publicReports,
    minDateStr,
    activeTimelineCutoff,
    categoryFilter,
    slotFilter,
    barrioFilter,
    verificationFilter,
  ]);

  const filteredExactReports = useMemo(() => {
    return exactReports.filter((r) => {
      if (r.dateStr < minDateStr) return false;
      if (activeTimelineCutoff && r.dateStr > activeTimelineCutoff) return false;
      if (categoryFilter !== 'todo' && r.category !== categoryFilter) return false;
      if (slotFilter !== 'todo' && r.timeSlot !== slotFilter) return false;
      if (barrioFilter !== 'todo' && r.barrioId !== barrioFilter) return false;
      if (verificationFilter === 'revisados' && r.moderationStatus !== 'aprobado') return false;
      if (verificationFilter === 'sin_verificar' && r.moderationStatus !== 'pendiente') return false;
      return true;
    });
  }, [
    exactReports,
    minDateStr,
    activeTimelineCutoff,
    categoryFilter,
    slotFilter,
    barrioFilter,
    verificationFilter,
  ]);

  const filteredGenderRollups = useMemo(() => {
    return genderRollups.filter((g) => {
      if (g.dateStr < minDateStr) return false;
      if (activeTimelineCutoff && g.dateStr > activeTimelineCutoff) return false;
      if (categoryFilter !== 'todo' && g.category !== categoryFilter) return false;
      if (slotFilter !== 'todo' && g.timeSlot !== slotFilter) return false;
      if (barrioFilter !== 'todo' && g.barrioId !== barrioFilter) return false;
      return true;
    });
  }, [genderRollups, minDateStr, activeTimelineCutoff, categoryFilter, slotFilter, barrioFilter]);

  const totals = useMemo(() => {
    let verified = 0;
    let unverified = 0;
    const byBarrioCount: Record<string, number> = {};
    filteredAggregates.forEach((a) => {
      const v = verificationFilter === 'sin_verificar' ? 0 : a.verifiedCount || 0;
      const u = verificationFilter === 'revisados' ? 0 : a.unverifiedCount || 0;
      verified += v;
      unverified += u;
      byBarrioCount[a.barrioId] = (byBarrioCount[a.barrioId] || 0) + v + u;
    });
    return {
      total: verified + unverified,
      verified,
      unverified,
      byBarrioCount,
    };
  }, [filteredAggregates, verificationFilter]);

  const pendingMunicipalByBarrio = useMemo(() => {
    const counts: Record<string, number> = {};
    publicReports.forEach((r) => {
      if (r.caseStatus !== 'resuelto' && r.caseStatus !== 'respondido') {
        counts[r.barrioId] = (counts[r.barrioId] || 0) + 1;
      }
    });
    return counts;
  }, [publicReports]);

  const barrioAnalytics = useMemo(
    () => buildBarrioAnalytics(filteredAggregates, pendingMunicipalByBarrio),
    [filteredAggregates, pendingMunicipalByBarrio]
  );

  // Previous period counts per barrio for % change comparison
  const previousBarrioCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    heatmapAggregates.forEach((h) => {
      if (h.dateStr >= prevMinDateStr && h.dateStr < minDateStr) {
        if (categoryFilter !== 'todo' && h.category !== categoryFilter) return;
        if (slotFilter !== 'todo' && h.timeSlot !== slotFilter) return;
        counts[h.barrioId] =
          (counts[h.barrioId] || 0) + (h.verifiedCount || 0) + (h.unverifiedCount || 0);
      }
    });
    return counts;
  }, [heatmapAggregates, prevMinDateStr, minDateStr, categoryFilter, slotFilter]);

  // Charts data
  const categoryChartData = useMemo(() => {
    const map: Record<ReportCategory, number> = {
      robo: 0,
      acoso: 0,
      alumbrado: 0,
      zona_insegura: 0,
      otro: 0,
    };
    filteredAggregates.forEach((a) => {
      const c =
        (verificationFilter === 'sin_verificar' ? 0 : a.verifiedCount || 0) +
        (verificationFilter === 'revisados' ? 0 : a.unverifiedCount || 0);
      map[a.category] = (map[a.category] || 0) + c;
    });
    return (Object.keys(map) as ReportCategory[]).map((cat) => ({
      id: cat,
      name: CATEGORY_LABELS[cat],
      cantidad: map[cat],
    }));
  }, [filteredAggregates, verificationFilter]);

  const timeSlotChartData = useMemo(() => {
    const map: Record<TimeSlot, number> = { manana: 0, tarde: 0, noche: 0 };
    filteredAggregates.forEach((a) => {
      const c =
        (verificationFilter === 'sin_verificar' ? 0 : a.verifiedCount || 0) +
        (verificationFilter === 'revisados' ? 0 : a.unverifiedCount || 0);
      map[a.timeSlot] = (map[a.timeSlot] || 0) + c;
    });
    return (['manana', 'tarde', 'noche'] as TimeSlot[]).map((slot) => ({
      id: slot,
      name: TIME_SLOT_LABELS[slot].split(' ')[0],
      cantidad: map[slot],
    }));
  }, [filteredAggregates, verificationFilter]);

  const barrioChartData = useMemo(() => {
    return barrioAnalytics.slice(0, 7).map((b) => ({
      id: b.barrioId,
      name: b.barrioName.replace(' (Ficticio)', '').replace('Barrio ', ''),
      cantidad: b.total,
    }));
  }, [barrioAnalytics]);

  const evolutionChartData = useMemo(() => {
    const byDate: Record<string, { fecha: string; revisados: number; sinVerificar: number }> = {};
    filteredAggregates.forEach((a) => {
      if (!byDate[a.dateStr]) {
        byDate[a.dateStr] = { fecha: a.dateStr.slice(5), revisados: 0, sinVerificar: 0 };
      }
      if (verificationFilter !== 'sin_verificar') {
        byDate[a.dateStr].revisados += a.verifiedCount || 0;
      }
      if (verificationFilter !== 'revisados') {
        byDate[a.dateStr].sinVerificar += a.unverifiedCount || 0;
      }
    });
    return Object.entries(byDate)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, val]) => val);
  }, [filteredAggregates, verificationFilter]);

  const safeGenderStats = useMemo(
    () => computeSafeGenderStats(filteredGenderRollups),
    [filteredGenderRollups]
  );

  const hasActiveFilters =
    categoryFilter !== 'todo' ||
    slotFilter !== 'todo' ||
    barrioFilter !== 'todo' ||
    verificationFilter !== 'todos' ||
    timelineEnabled;

  const clearAllFilters = () => {
    setCategoryFilter('todo');
    setSlotFilter('todo');
    setBarrioFilter('todo');
    setVerificationFilter('todos');
    setTimelineEnabled(false);
    setIsPlaying(false);
  };

  const selectedBarrioStats = useMemo(() => {
    if (!selectedBarrio) return null;
    const found = barrioAnalytics.find((b) => b.barrioId === selectedBarrio.id);
    const currentCount = found?.total ?? 0;
    const prevCount = previousBarrioCounts[selectedBarrio.id] ?? 0;
    const diffPct =
      prevCount === 0
        ? currentCount > 0
          ? 100
          : 0
        : Math.round(((currentCount - prevCount) / prevCount) * 100);
    const photos = publicReports.filter(
      (r) => r.barrioId === selectedBarrio.id && Boolean(r.photoApprovedUrl)
    );
    return {
      currentCount,
      verified: found?.verified ?? 0,
      unverified: found?.unverified ?? 0,
      topCategory: found?.topCategory ?? 'Sin datos',
      topSlot: found?.topSlot ?? 'Sin datos',
      pendingMunicipal: pendingMunicipalByBarrio[selectedBarrio.id] ?? 0,
      diffPct,
      prevCount,
      photos,
    };
  }, [selectedBarrio, barrioAnalytics, previousBarrioCounts, pendingMunicipalByBarrio, publicReports]);

  const periodLabel =
    periodFilter === 'hoy' ? 'Hoy' : periodFilter === '7d' ? 'Últimos 7 días' : 'Últimos 30 días';

  const handleDownloadForumPdf = () => {
    exportForumOnePagerPdf({
      periodLabel,
      filterLabel: `${categoryFilter === 'todo' ? 'Todas las categorías' : CATEGORY_LABELS[categoryFilter]} · ${slotFilter === 'todo' ? 'Todo el día' : TIME_SLOT_LABELS[slotFilter]}`,
      totalReports: totals.total,
      verifiedCount: totals.verified,
      unverifiedCount: totals.unverified,
      topZones: barrioAnalytics.slice(0, 5).map((z) => ({
        barrioName: z.barrioName,
        count: z.total,
        reason: z.reason,
      })),
      barrioSummary: barrioAnalytics.map((b) => ({
        name: b.barrioName,
        count: b.total,
        topCategory: b.topCategory,
        topSlot: b.topSlot,
      })),
      genderRollups: filteredGenderRollups,
    });
  };

  return (
    <div className={meetingMode ? 'fixed inset-0 z-50 overflow-y-auto bg-[#F7F9FC] p-4 sm:p-6 dark:bg-[#071324]' : 'space-y-6'}>
      {/* Header row for Forum / Dashboard */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h2 className="text-2xl font-extrabold text-[#0B1F3A] dark:text-white">
            {meetingMode ? 'Modo reunión · Foro de Seguridad de Garupá' : 'Mapa comunitario y tablero interactivo'}
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
            Tocá cualquier barra de los gráficos o un barrio en el mapa para filtrar todo en simultáneo.
            {userRole === 'seguridad'
              ? ' Vista autorizada con puntos exactos (sin identidad de denunciantes).'
              : ' Datos aproximados y agregados para foros y vecinos.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMeetingMode((v) => !v)}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#0B1F3A] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700 whitespace-nowrap"
          >
            {meetingMode ? <Minimize2 className="h-4 w-4 text-[#12B8A6]" /> : <Maximize2 className="h-4 w-4 text-[#12B8A6]" />}
            <span>{meetingMode ? 'Salir de modo reunión' : 'Modo reunión'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadForumPdf}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0B1F3A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#132f57] dark:bg-[#12B8A6] dark:text-[#0B1F3A] whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Descargar informe (1 pág.)</span>
          </button>
        </div>
      </div>

      {/* Simple Forum & Citizen Controls */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Category selector */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar por tipo">
            {(
              [
                ['todo', 'Todo'],
                ['robo', 'Robos'],
                ['acoso', 'Acoso'],
                ['alumbrado', 'Alumbrado'],
                ['zona_insegura', 'Zona insegura'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setCategoryFilter(val)}
                className={`min-h-[40px] rounded-xl px-3.5 text-xs font-bold transition ${
                  categoryFilter === val
                    ? 'bg-[#0B1F3A] text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Period & Time slot selectors */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Período de tiempo"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as PeriodFilter)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="hoy">Hoy</option>
              <option value="7d">Últimos 7 días</option>
              <option value="30d">Últimos 30 días</option>
            </select>

            <select
              aria-label="Franja horaria"
              value={slotFilter}
              onChange={(e) => setSlotFilter(e.target.value as 'todo' | TimeSlot)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="todo">Todo el día</option>
              <option value="manana">Mañana (06-12h)</option>
              <option value="tarde">Tarde (12-19h)</option>
              <option value="noche">Noche (19-06h)</option>
            </select>

            <select
              aria-label="Estado de verificación"
              value={verificationFilter}
              onChange={(e) => setVerificationFilter(e.target.value as VerificationFilter)}
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="todos">Todos (revisados + sin verificar)</option>
              <option value="revisados">Solo revisados por moderador</option>
              <option value="sin_verificar">Solo vecinales sin verificar</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-amber-100 px-3 text-xs font-bold text-amber-950 hover:bg-amber-200 dark:bg-amber-950/50 dark:text-amber-200"
              >
                <FilterX className="h-3.5 w-3.5" />
                Limpiar
              </button>
            )}
          </div>
        </div>

        {/* Map Layer toggles + Animated Timeline slider */}
        <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center gap-1 font-semibold text-slate-500 dark:text-slate-400">
              <Layers className="h-3.5 w-3.5" /> Capas:
            </span>
            {[
              ['Mapa de calor', showHeatmap, setShowHeatmap],
              ['Marcadores agrupados', showClusters, setShowClusters],
              ['Puntos Seguros', showSafePoints, setShowSafePoints],
              ['Barrios', showBarrios, setShowBarrios],
            ].map(([label, state, setter]) => (
              <button
                key={String(label)}
                type="button"
                onClick={() => (setter as React.Dispatch<React.SetStateAction<boolean>>)((v) => !v)}
                className={`min-h-[34px] rounded-lg border px-2.5 font-semibold transition ${
                  state
                    ? 'border-[#12B8A6] bg-teal-50 text-[#0B1F3A] dark:bg-teal-950/40 dark:text-[#12B8A6]'
                    : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                }`}
              >
                {String(label)}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setTimelineEnabled((v) => !v);
                setIsPlaying(false);
              }}
              className={`min-h-[36px] rounded-lg border px-3 text-xs font-semibold ${
                timelineEnabled
                  ? 'border-[#0B1F3A] bg-[#0B1F3A] text-white dark:border-[#12B8A6] dark:bg-[#12B8A6] dark:text-[#0B1F3A]'
                  : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-300'
              }`}
            >
              {timelineEnabled ? 'Evolución activa' : 'Animar evolución'}
            </button>

            {timelineEnabled && sortedDatesInPeriod.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsPlaying((p) => !p)}
                  aria-label={isPlaying ? 'Pausar evolución' : 'Reproducir evolución'}
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#12B8A6] text-[#0B1F3A]"
                >
                  {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, sortedDatesInPeriod.length - 1)}
                  value={Math.min(timelineIndex, Math.max(0, sortedDatesInPeriod.length - 1))}
                  onChange={(e) => {
                    setIsPlaying(false);
                    setTimelineIndex(Number(e.target.value));
                  }}
                  className="w-32 accent-[#12B8A6]"
                />
                <span className="font-mono text-xs font-semibold tabular-nums text-[#0B1F3A] dark:text-slate-200">
                  Hasta {activeTimelineCutoff}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Map + Top 5 Priority Zones */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-8">
          <MainSafetyMap
            barrios={barrios}
            heatmapPoints={filteredAggregates}
            publicReports={filteredPublicReports}
            exactReports={filteredExactReports}
            safePoints={safePoints}
            userRole={userRole}
            showHeatmap={showHeatmap}
            showClusters={showClusters}
            showSafePoints={showSafePoints}
            showBarrios={showBarrios}
            barrioCounts={totals.byBarrioCount}
            supportedReportIds={supportedReportIds}
            onSelectBarrio={(b) => setSelectedBarrio(b)}
            onSupportReport={onSupportReport}
            darkMode={darkMode}
            heightClass={meetingMode ? 'h-[520px] lg:h-[600px]' : 'h-[420px] lg:h-[520px]'}
          />

          {/* Color Legend in Plain Words */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <span className="inline-flex items-center gap-2 font-medium">
              <span className="h-3 w-3 rounded-full bg-[#12B8A6]" /> Pocos reportes
            </span>
            <span className="inline-flex items-center gap-2 font-medium">
              <span className="h-3 w-3 rounded-full bg-[#F5A524]" /> Atención
            </span>
            <span className="inline-flex items-center gap-2 font-medium">
              <span className="h-3 w-3 rounded-full bg-[#E5484D]" /> Muchos reportes
            </span>
            <span className="inline-flex items-center gap-2 font-medium">
              <span className="h-3 w-3 rounded-full bg-slate-400" /> Sin reportes (no significa que sea seguro)
            </span>
          </div>
        </div>

        {/* Top 5 Priority Zones & KPI summary */}
        <div className="space-y-4 lg:col-span-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Total en vista
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#0B1F3A] dark:text-white">
                {totals.total}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {totals.verified} revisados · {totals.unverified} sin verificar
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Puntos Seguros
              </p>
              <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-[#0D9488] dark:text-[#12B8A6]">
                {safePoints.filter((s) => s.active).length}
              </p>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Comercios y centros activos
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="flex items-center gap-2 text-base font-bold text-[#0B1F3A] dark:text-white">
              <ShieldAlert className="h-5 w-5 text-[#F5A524]" />
              Las 5 zonas a atender
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tocá una zona para abrir su ficha completa del período.
            </p>

            {barrioAnalytics.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
                No hay reportes suficientes con los filtros actuales.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {barrioAnalytics.slice(0, 5).map((z, idx) => {
                  const barrioObj = barrios.find((b) => b.id === z.barrioId);
                  return (
                    <button
                      key={z.barrioId}
                      type="button"
                      onClick={() => {
                        if (barrioObj) setSelectedBarrio(barrioObj);
                        else setBarrioFilter(z.barrioId);
                      }}
                      className="w-full rounded-xl border border-slate-100 bg-slate-50 p-3 text-left transition hover:border-[#12B8A6] dark:border-slate-800 dark:bg-slate-800/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                          {idx + 1}. {z.barrioName}
                        </span>
                        <span className="font-mono text-xs font-bold tabular-nums text-[#0D9488] dark:text-[#12B8A6]">
                          {z.total}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{z.reason}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Recharts Dashboard */}
      {!meetingMode && (
        <section className="space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="text-lg font-bold text-[#0B1F3A] dark:text-white">
                Tablero interactivo de datos
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Aviso metodológico: los datos reflejan únicamente a quienes reportaron en la app y no representan a toda la población de Garupá.
              </p>
            </div>
            {barrioFilter !== 'todo' && (
              <span className="text-xs font-semibold text-[#0D9488] dark:text-[#12B8A6]">
                Filtrando barrio seleccionado
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* 1. By Category */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h4 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                Reportes por tipo
              </h4>
              <div className="mt-3 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1E293B' : '#E2E8F0'} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                    <Tooltip
                      contentStyle={
                        darkMode
                          ? { backgroundColor: '#0D1B2E', borderColor: '#1E293B', color: '#F1F5F9', borderRadius: '12px' }
                          : { borderRadius: '12px' }
                      }
                    />
                    <Bar
                      dataKey="cantidad"
                      radius={[8, 8, 0, 0]}
                      cursor="pointer"
                      onClick={(entry) => {
                        const id = (entry as unknown as { id?: ReportCategory })?.id;
                        if (id) setCategoryFilter((prev) => (prev === id ? 'todo' : id));
                      }}
                    >
                      {categoryChartData.map((entry) => (
                        <Cell
                          key={entry.id}
                          fill={
                            categoryFilter === entry.id
                              ? '#14B8A6'
                              : entry.id === 'robo' || entry.id === 'acoso'
                                ? '#E11D48'
                                : darkMode
                                  ? '#38BDF8'
                                  : '#0B1F3A'
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Tocá una barra para filtrar el mapa de calor y los demás gráficos por tipo de situación.
              </p>
            </div>

            {/* 2. By Time Slot */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h4 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                Reportes por franja horaria
              </h4>
              <div className="mt-3 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={timeSlotChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1E293B' : '#E2E8F0'} />
                    <XAxis dataKey="name" tick={{ fontSize: 12, fill: darkMode ? '#94A3B8' : '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                    <Tooltip
                      contentStyle={
                        darkMode
                          ? { backgroundColor: '#0D1B2E', borderColor: '#1E293B', color: '#F1F5F9', borderRadius: '12px' }
                          : { borderRadius: '12px' }
                      }
                    />
                    <Bar
                      dataKey="cantidad"
                      radius={[8, 8, 0, 0]}
                      cursor="pointer"
                      onClick={(entry) => {
                        const id = (entry as unknown as { id?: TimeSlot })?.id;
                        if (id) setSlotFilter((prev) => (prev === id ? 'todo' : id));
                      }}
                    >
                      {timeSlotChartData.map((entry) => (
                        <Cell
                          key={entry.id}
                          fill={slotFilter === entry.id ? '#14B8A6' : '#F5A524'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Muestra en qué momentos del día se registran más avisos para priorizar luminarias y recorridos.
              </p>
            </div>

            {/* 3. By Barrio */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h4 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                Reportes por barrio
              </h4>
              <div className="mt-3 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={barrioChartData} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1E293B' : '#E2E8F0'} />
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                    <YAxis dataKey="name" type="category" width={110} tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                    <Tooltip
                      contentStyle={
                        darkMode
                          ? { backgroundColor: '#0D1B2E', borderColor: '#1E293B', color: '#F1F5F9', borderRadius: '12px' }
                          : { borderRadius: '12px' }
                      }
                    />
                    <Bar
                      dataKey="cantidad"
                      radius={[0, 8, 8, 0]}
                      cursor="pointer"
                      onClick={(entry) => {
                        const id = (entry as unknown as { id?: string })?.id;
                        if (id) setBarrioFilter((prev) => (prev === id ? 'todo' : id));
                      }}
                    >
                      {barrioChartData.map((entry) => (
                        <Cell
                          key={entry.id}
                          fill={barrioFilter === entry.id ? '#14B8A6' : darkMode ? '#38BDF8' : '#0B1F3A'}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Tocá un barrio para enfocar el mapa y ver únicamente sus tendencias agregadas.
              </p>
            </div>

            {/* 4. Evolution over time */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h4 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                Evolución en el tiempo
              </h4>
              <div className="mt-3 h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={evolutionChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1E293B' : '#E2E8F0'} />
                    <XAxis dataKey="fecha" tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                    <Tooltip
                      contentStyle={
                        darkMode
                          ? { backgroundColor: '#0D1B2E', borderColor: '#1E293B', color: '#F1F5F9', borderRadius: '12px' }
                          : { borderRadius: '12px' }
                      }
                    />
                    <Area
                      type="monotone"
                      dataKey="revisados"
                      stackId="1"
                      stroke="#12B8A6"
                      fill="#12B8A6"
                      fillOpacity={0.35}
                      name="Revisados"
                    />
                    <Area
                      type="monotone"
                      dataKey="sinVerificar"
                      stackId="1"
                      stroke="#F5A524"
                      fill="#F5A524"
                      fillOpacity={0.25}
                      name="Sin verificar"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Distingue reportes revisados por moderación de avisos vecinales aún sin verificar.
              </p>
            </div>

            {/* 5. Aggregated Gender with k >= 5 privacy */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                  Participación agregada por género (regla de anonimato k ≥ 5)
                </h4>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  Total opcional respondido: {safeGenderStats.total}
                </span>
              </div>

              {!safeGenderStats.hasSufficientData ? (
                <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                  <strong>Datos insuficientes:</strong> Para proteger el anonimato, esta distribución solo se muestra cuando hay al menos 5 reportes por grupo con los filtros actuales.
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12 md:items-center">
                  <div className="h-52 md:col-span-7">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={safeGenderStats.rows.map((r) => ({
                          name: r.label,
                          cantidad: r.suppressed ? 0 : r.count ?? 0,
                          suppressed: r.suppressed,
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#1E293B' : '#E2E8F0'} />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: darkMode ? '#94A3B8' : '#475569' }} />
                        <Tooltip
                          contentStyle={
                            darkMode
                              ? { backgroundColor: '#0D1B2E', borderColor: '#1E293B', color: '#F1F5F9', borderRadius: '12px' }
                              : { borderRadius: '12px' }
                          }
                        />
                        <Bar dataKey="cantidad" fill="#14B8A6" radius={[8, 8, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-2 md:col-span-5">
                    {safeGenderStats.rows.map((r) => (
                      <div
                        key={r.key}
                        className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2 text-xs dark:bg-slate-800/70"
                      >
                        <span className="font-semibold text-[#0B1F3A] dark:text-white">
                          {r.label}
                        </span>
                        <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {r.suppressed ? 'Datos insuficientes (< 5 o supresión)' : r.count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                El género es opcional al reportar y se almacena desvinculado de cada caso. Si una categoría tiene menos de 5 respuestas (o permite deducir otra), se oculta automáticamente.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Barrio Detail Sheet / Modal */}
      {selectedBarrio && selectedBarrioStats && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Ficha de ${selectedBarrio.name}`}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#0D9488] dark:text-[#12B8A6]">
                  Ficha del barrio · {periodLabel}
                </p>
                <h3 className="text-xl font-extrabold text-[#0B1F3A] dark:text-white">
                  {selectedBarrio.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedBarrio(null)}
                aria-label="Cerrar ficha"
                className="min-h-[44px] min-w-[44px] rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                <p className="text-xs text-slate-500 dark:text-slate-400">Reportes</p>
                <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-[#0B1F3A] dark:text-white">
                  {selectedBarrioStats.currentCount}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {selectedBarrioStats.verified} revisados · {selectedBarrioStats.unverified} sin verificar
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70">
                <p className="text-xs text-slate-500 dark:text-slate-400">Variación vs anterior</p>
                <p className="mt-1 flex items-center gap-1 font-mono text-xl font-extrabold tabular-nums text-[#0B1F3A] dark:text-white">
                  {selectedBarrioStats.diffPct > 0 ? (
                    <TrendingUp className="h-4 w-4 text-[#E5484D]" />
                  ) : (
                    <TrendingDown className="h-4 w-4 text-[#12B8A6]" />
                  )}
                  {selectedBarrioStats.diffPct > 0 ? '+' : ''}
                  {selectedBarrioStats.diffPct}%
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Período previo: {selectedBarrioStats.prevCount}
                </p>
              </div>
              <div className="col-span-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/70 sm:col-span-1">
                <p className="text-xs text-slate-500 dark:text-slate-400">Pedidos pendientes</p>
                <p className="mt-1 font-mono text-xl font-extrabold tabular-nums text-[#F5A524]">
                  {selectedBarrioStats.pendingMunicipal}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">En curso</p>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-2xl border border-slate-200 p-4 text-sm dark:border-slate-800">
              <p className="text-slate-700 dark:text-slate-300">
                <strong>Problema principal:</strong> {selectedBarrioStats.topCategory}
              </p>
              <p className="text-slate-700 dark:text-slate-300">
                <strong>Horario crítico:</strong> {selectedBarrioStats.topSlot}
              </p>
            </div>

            {selectedBarrioStats.photos.length > 0 && (
              <div className="mt-4 space-y-2">
                <h4 className="flex items-center gap-1.5 text-sm font-bold text-[#0B1F3A] dark:text-white">
                  <Camera className="h-4 w-4 text-[#12B8A6]" />
                  Fotos aprobadas del lugar (ubicación aproximada)
                </h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {selectedBarrioStats.photos.slice(0, 4).map((p) => (
                    <div
                      key={p.id}
                      className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800"
                    >
                      <img
                        src={p.photoApprovedUrl}
                        alt={`Lugar en ${p.barrioName}`}
                        referrerPolicy="no-referrer"
                        className="h-32 w-full object-cover"
                      />
                      <div className="flex items-center justify-between bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <span>{CATEGORY_LABELS[p.category]}</span>
                        <span className="font-mono">{p.dateStr}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setBarrioFilter(selectedBarrio.id);
                  setSelectedBarrio(null);
                }}
                className="min-h-[48px] flex-1 rounded-xl bg-[#0B1F3A] px-4 text-sm font-bold text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
              >
                Filtrar mapa por este barrio
              </button>
              <button
                type="button"
                onClick={() => setSelectedBarrio(null)}
                className="min-h-[48px] rounded-xl border border-slate-300 px-4 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
