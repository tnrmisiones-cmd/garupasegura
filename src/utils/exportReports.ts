import { jsPDF } from 'jspdf';
import type { ExactReportDoc, HeatmapAggregateDoc, GenderRollupDoc } from '../types';
import { CASE_STATUS_LABELS, CATEGORY_LABELS, TIME_SLOT_LABELS } from '../types';
import { computeSafeGenderStats } from './privacy';

export function exportForumOnePagerPdf(params: {
  periodLabel: string;
  filterLabel: string;
  totalReports: number;
  verifiedCount: number;
  unverifiedCount: number;
  topZones: Array<{ barrioName: string; count: number; reason: string }>;
  barrioSummary: Array<{ name: string; count: number; topCategory: string; topSlot: string }>;
  genderRollups: GenderRollupDoc[];
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const genderStats = computeSafeGenderStats(params.genderRollups);

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(18);
  doc.text('Garupá Segura — Informe para Foro Vecinal', 14, 14);
  doc.setFontSize(10);
  doc.text(`Una ciudad más segura, barrio por barrio · ${params.periodLabel} · ${params.filterLabel}`, 14, 21);

  doc.setTextColor(11, 31, 58);
  doc.setFontSize(11);
  doc.text(`Total agregado de reportes: ${params.totalReports} (Revisados: ${params.verifiedCount} · Sin verificar: ${params.unverifiedCount})`, 14, 38);

  doc.setFontSize(13);
  doc.text('Las 5 zonas prioritarias a atender', 14, 50);
  doc.setFontSize(10);
  let y = 57;
  if (params.topZones.length === 0) {
    doc.text('Sin reportes suficientes en el período seleccionado.', 14, y);
    y += 7;
  } else {
    params.topZones.slice(0, 5).forEach((z, idx) => {
      doc.text(`${idx + 1}. ${z.barrioName} (${z.count} reportes): ${z.reason}`, 14, y, { maxWidth: 182 });
      y += 10;
    });
  }

  y += 4;
  doc.setFontSize(13);
  doc.text('Resumen por barrio', 14, y);
  y += 7;
  doc.setFontSize(10);
  params.barrioSummary.slice(0, 8).forEach((b) => {
    doc.text(`• ${b.name}: ${b.count} reportes · Principal: ${b.topCategory} · Horario crítico: ${b.topSlot}`, 14, y, { maxWidth: 182 });
    y += 7;
  });

  y += 4;
  doc.setFontSize(13);
  doc.text('Distribución agregada por género (regla de privacidad k ≥ 5)', 14, y);
  y += 7;
  doc.setFontSize(10);
  if (!genderStats.hasSufficientData) {
    doc.text('Datos insuficientes para mostrar desagregación sin comprometer el anonimato.', 14, y);
    y += 7;
  } else {
    genderStats.rows.forEach((row) => {
      const val = row.suppressed ? 'Datos insuficientes (< 5 casos o supresión)' : `${row.count} reportes`;
      doc.text(`• ${row.label}: ${val}`, 14, y);
      y += 6;
    });
  }

  doc.setFontSize(8);
  doc.setTextColor(90, 100, 115);
  doc.text(
    'Nota: Los datos reflejan exclusivamente a quienes reportaron y no a toda la población. Ubicaciones aproximadas; sin datos personales.',
    14,
    280,
    { maxWidth: 182 }
  );

  doc.save(`garupa-segura-informe-foro-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportSecurityWeeklyPdf(params: {
  aiSummary: string;
  reports: ExactReportDoc[];
  topZones: Array<{ barrioName: string; count: number; reason: string }>;
  genderRollups: GenderRollupDoc[];
}) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const genderStats = computeSafeGenderStats(params.genderRollups);

  doc.setFillColor(11, 31, 58);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(17);
  doc.text('Garupá Segura — Informe Operativo Semanal', 14, 14);
  doc.setFontSize(10);
  doc.text(`Uso interno autorizado · Generado ${new Date().toLocaleDateString('es-AR')} · Sin identidad de denunciantes`, 14, 21);

  doc.setTextColor(11, 31, 58);
  doc.setFontSize(12);
  doc.text('Resumen de tendencias (asistido por IA, validado por operador)', 14, 38);
  doc.setFontSize(10);
  const summaryLines = doc.splitTextToSize(
    params.aiSummary || 'Sin resumen IA generado. Revisar indicadores operativos adjuntos.',
    182
  );
  doc.text(summaryLines, 14, 45);

  let y = 45 + summaryLines.length * 5 + 8;
  doc.setFontSize(12);
  doc.text(`Indicadores operativos (${params.reports.length} casos en vista)`, 14, y);
  y += 7;
  doc.setFontSize(10);

  params.topZones.slice(0, 5).forEach((z, idx) => {
    doc.text(`${idx + 1}. ${z.barrioName}: ${z.count} casos — ${z.reason}`, 14, y, { maxWidth: 182 });
    y += 8;
  });

  y += 4;
  doc.setFontSize(12);
  doc.text('Desagregación de género agregada (regla k ≥ 5)', 14, y);
  y += 7;
  doc.setFontSize(10);
  genderStats.rows.forEach((row) => {
    const val = row.suppressed ? 'Datos insuficientes' : String(row.count);
    doc.text(`• ${row.label}: ${val}`, 14, y);
    y += 6;
  });

  doc.setFontSize(8);
  doc.setTextColor(90, 100, 115);
  doc.text(
    'Privacidad: Este informe excluye identificadores anónimos, direcciones IP y género individual. No reemplaza registros judiciales.',
    14,
    282,
    { maxWidth: 182 }
  );

  doc.save(`garupa-segura-informe-semanal-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function exportSecurityCsv(
  reports: ExactReportDoc[],
  genderRollups: GenderRollupDoc[]
) {
  // Never export reporterUid, IP, or individual gender!
  const headers = [
    'codigo_seguimiento',
    'categoria',
    'barrio',
    'fecha',
    'franja_horaria',
    'hora',
    'latitud_exacta',
    'longitud_exacta',
    'moderacion',
    'estado_caso',
    'prioridad_ia',
    'asignado_a',
    'apoyos',
    'ficticio',
  ];

  const escapeCsv = (val: string | number | boolean) =>
    `"${String(val).replace(/"/g, '""')}"`;

  const rows = reports.map((r) => [
    r.trackingCode,
    CATEGORY_LABELS[r.category],
    r.barrioName,
    r.dateStr,
    TIME_SLOT_LABELS[r.timeSlot],
    r.hour,
    r.exactLat,
    r.exactLng,
    r.moderationStatus,
    CASE_STATUS_LABELS[r.caseStatus],
    r.aiPriority,
    r.assignedTo || '-',
    r.supportCount,
    r.isFictitious ? 'SI' : 'NO',
  ]);

  const genderStats = computeSafeGenderStats(genderRollups);
  const genderFooter = [
    [],
    ['RESUMEN_AGREGADO_GENERO (Regla k>=5 - Sin vinculo individual)'],
    ['genero', 'cantidad'],
    ...genderStats.rows.map((g) => [
      g.label,
      g.suppressed ? 'datos insuficientes' : String(g.count),
    ]),
  ];

  const csvContent = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => row.map(escapeCsv).join(',')),
    ...genderFooter.map((row) => row.map(escapeCsv).join(',')),
  ].join('\n');

  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `garupa-segura-operativo-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function buildBarrioAnalytics(
  aggregates: HeatmapAggregateDoc[],
  publicReportsCountByBarrio: Record<string, number>
) {
  const byBarrio: Record<
    string,
    {
      barrioId: string;
      barrioName: string;
      total: number;
      verified: number;
      unverified: number;
      byCategory: Record<string, number>;
      bySlot: Record<string, number>;
      pendingMunicipal: number;
    }
  > = {};

  for (const a of aggregates) {
    const count = (a.verifiedCount || 0) + (a.unverifiedCount || 0);
    if (!byBarrio[a.barrioId]) {
      byBarrio[a.barrioId] = {
        barrioId: a.barrioId,
        barrioName: a.barrioName,
        total: 0,
        verified: 0,
        unverified: 0,
        byCategory: {},
        bySlot: {},
        pendingMunicipal: publicReportsCountByBarrio[a.barrioId] ?? 0,
      };
    }
    const b = byBarrio[a.barrioId];
    b.total += count;
    b.verified += a.verifiedCount || 0;
    b.unverified += a.unverifiedCount || 0;
    b.byCategory[a.category] = (b.byCategory[a.category] || 0) + count;
    b.bySlot[a.timeSlot] = (b.bySlot[a.timeSlot] || 0) + count;
  }

  return Object.values(byBarrio)
    .map((b) => {
      const topCatEntry = Object.entries(b.byCategory).sort((x, y) => y[1] - x[1])[0];
      const topSlotEntry = Object.entries(b.bySlot).sort((x, y) => y[1] - x[1])[0];
      const topCategory = topCatEntry ? CATEGORY_LABELS[topCatEntry[0] as keyof typeof CATEGORY_LABELS] : 'Sin datos';
      const topSlot = topSlotEntry ? TIME_SLOT_LABELS[topSlotEntry[0] as keyof typeof TIME_SLOT_LABELS] : 'Sin datos';
      return {
        ...b,
        topCategory,
        topSlot,
        reason: `Concentra ${b.total} reportes con foco en ${topCategory.toLowerCase()} durante la franja ${topSlot.toLowerCase()}.`,
      };
    })
    .sort((a, b) => b.total - a.total);
}
