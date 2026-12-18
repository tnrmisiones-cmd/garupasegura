import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  InfoWindow,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { HeatmapLayer } from '@deck.gl/aggregation-layers';
import { MarkerClusterer, SuperClusterAlgorithm } from '@googlemaps/markerclusterer';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Lightbulb,
  LocateFixed,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  ThumbsUp,
} from 'lucide-react';
import { DeckGlOverlay } from './DeckGlOverlay';
import type {
  AppRole,
  BarrioDoc,
  ExactReportDoc,
  HeatmapAggregateDoc,
  LatLngPoint,
  PublicReportDoc,
  ReportCategory,
  SafePointDoc,
} from '../../types';
import { CASE_STATUS_LABELS, CATEGORY_LABELS, GARUPA_CENTER } from '../../types';

export interface MainSafetyMapProps {
  barrios: BarrioDoc[];
  heatmapPoints: HeatmapAggregateDoc[];
  publicReports: PublicReportDoc[];
  exactReports: ExactReportDoc[];
  safePoints: SafePointDoc[];
  userRole: AppRole;
  showHeatmap: boolean;
  showClusters: boolean;
  showSafePoints: boolean;
  showBarrios: boolean;
  barrioCounts: Record<string, number>;
  supportedReportIds: Record<string, boolean>;
  onSelectBarrio?: (barrio: BarrioDoc) => void;
  onSupportReport?: (reportId: string) => void;
  pickLocationMode?: boolean;
  pickedLocation?: LatLngPoint | null;
  onPickLocation?: (loc: LatLngPoint) => void;
  accompanyPoint?: LatLngPoint | null;
  heightClass?: string;
  darkMode?: boolean;
  showLegendControl?: boolean;
  isDemoData?: boolean;
}

const GARUPA_BOUNDS = {
  north: -27.425,
  south: -27.545,
  west: -55.895,
  east: -55.765,
};

function getBarrioLevelColor(count: number): {
  fill: string;
  stroke: string;
  fillOpacity: number;
  strokeOpacity: number;
  label: string;
} {
  if (count === 0) {
    return {
      fill: '#64748B',
      stroke: '#64748B',
      fillOpacity: 0.04,
      strokeOpacity: 0.45,
      label: 'Sin reportes (no implica seguridad)',
    };
  }
  if (count <= 8) {
    return {
      fill: '#0F8F83',
      stroke: '#0F8F83',
      fillOpacity: 0.08,
      strokeOpacity: 0.55,
      label: 'Pocos reportes',
    };
  }
  if (count <= 20) {
    return {
      fill: '#E69500',
      stroke: '#E69500',
      fillOpacity: 0.1,
      strokeOpacity: 0.6,
      label: 'Atención',
    };
  }
  return {
    fill: '#D92D4B',
    stroke: '#D92D4B',
    fillOpacity: 0.13,
    strokeOpacity: 0.65,
    label: 'Muchos reportes',
  };
}

function buildSvgBadgeElement(options: {
  sizePx: number;
  bg: string;
  borderColor: string;
  iconColor: string;
  svgPaths: Array<{ tag: 'path' | 'circle' | 'line'; attrs: Record<string, string> }>;
  title: string;
}): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.style.width = `${options.sizePx}px`;
  wrapper.style.height = `${options.sizePx}px`;
  wrapper.style.backgroundColor = options.bg;
  wrapper.style.border = `2px solid ${options.borderColor}`;
  wrapper.style.borderRadius = '9999px';
  wrapper.style.display = 'flex';
  wrapper.style.alignItems = 'center';
  wrapper.style.justifyContent = 'center';
  wrapper.style.boxShadow = '0 3px 10px rgba(15, 27, 51, 0.35)';
  wrapper.style.cursor = 'pointer';
  wrapper.title = options.title;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const iconDim = Math.round(options.sizePx * 0.54);
  svg.setAttribute('width', String(iconDim));
  svg.setAttribute('height', String(iconDim));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', options.iconColor);
  svg.setAttribute('stroke-width', '2.3');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  options.svgPaths.forEach(({ tag, attrs }) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, v));
    svg.appendChild(node);
  });

  wrapper.appendChild(svg);
  return wrapper;
}

function createReportMarkerElement(category: ReportCategory, title: string): HTMLDivElement {
  if (category === 'robo' || category === 'acoso') {
    return buildSvgBadgeElement({
      sizePx: 30,
      bg: '#D92D4B',
      borderColor: '#FFFFFF',
      iconColor: '#FFFFFF',
      title,
      svgPaths: [
        { tag: 'path', attrs: { d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z' } },
        { tag: 'path', attrs: { d: 'M12 9v4' } },
        { tag: 'path', attrs: { d: 'M12 17h.01' } },
      ],
    });
  }
  if (category === 'alumbrado') {
    return buildSvgBadgeElement({
      sizePx: 30,
      bg: '#E69500',
      borderColor: '#FFFFFF',
      iconColor: '#0F1B33',
      title,
      svgPaths: [
        { tag: 'path', attrs: { d: 'M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5' } },
        { tag: 'path', attrs: { d: 'M9 18h6' } },
        { tag: 'path', attrs: { d: 'M10 22h4' } },
      ],
    });
  }
  return buildSvgBadgeElement({
    sizePx: 30,
    bg: '#0F1B33',
    borderColor: '#FFFFFF',
    iconColor: '#FFFFFF',
    title,
    svgPaths: [
      { tag: 'path', attrs: { d: 'M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z' } },
      { tag: 'circle', attrs: { cx: '12', cy: '10', r: '2.8' } },
    ],
  });
}

function createSafePointMarkerElement(title: string): HTMLDivElement {
  return buildSvgBadgeElement({
    sizePx: 34,
    bg: '#0F8F83',
    borderColor: '#FFFFFF',
    iconColor: '#FFFFFF',
    title,
    svgPaths: [
      { tag: 'path', attrs: { d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z' } },
      { tag: 'path', attrs: { d: 'm9 12 2 2 4-4' } },
    ],
  });
}

function createClusterBadgeElement(count: number): HTMLDivElement {
  const isHigh = count >= 15;
  const isMed = count >= 6 && count < 15;
  const bg = isHigh ? '#D92D4B' : isMed ? '#E69500' : '#0F1B33';
  const textColor = isMed ? '#0F1B33' : '#FFFFFF';
  const size = count >= 20 ? 44 : count >= 8 ? 38 : 34;

  const badge = document.createElement('div');
  badge.style.width = `${size}px`;
  badge.style.height = `${size}px`;
  badge.style.borderRadius = '9999px';
  badge.style.backgroundColor = bg;
  badge.style.color = textColor;
  badge.style.border = '2.5px solid #FFFFFF';
  badge.style.boxShadow = '0 4px 12px rgba(15, 27, 51, 0.35)';
  badge.style.display = 'flex';
  badge.style.alignItems = 'center';
  badge.style.justifyContent = 'center';
  badge.style.fontWeight = '800';
  badge.style.fontSize = count >= 100 ? '11px' : '13px';
  badge.style.fontVariantNumeric = 'tabular-nums';
  badge.style.cursor = 'pointer';
  badge.textContent = String(count);
  badge.title = `${count} reportes agrupados (tocá para acercar)`;
  return badge;
}

const RecenterGarupaControl: React.FC = () => {
  const map = useMap();
  return (
    <button
      type="button"
      onClick={() => {
        if (!map) return;
        map.panTo(GARUPA_CENTER);
        map.setZoom(14.5);
      }}
      aria-label="Centrar mapa en Garupá"
      className="absolute top-3 right-3 z-20 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-3.5 text-xs font-bold text-[#0F1B33] shadow-md backdrop-blur-md transition hover:bg-white dark:border-slate-700 dark:bg-[#0F1B33]/95 dark:text-white whitespace-nowrap"
    >
      <LocateFixed className="h-4 w-4 text-[#0F8F83] dark:text-[#2DD4BF]" />
      <span>Garupá</span>
    </button>
  );
};

const CollapsibleLegendControl: React.FC<{ isDemoData?: boolean }> = ({ isDemoData }) => {
  const [open, setOpen] = useState(false);

  return (
    <div className="absolute top-3 left-3 z-20 max-w-[calc(100vw-9.5rem)]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-3.5 text-xs font-bold text-[#0F1B33] shadow-md backdrop-blur-md transition hover:bg-white dark:border-slate-700 dark:bg-[#0F1B33]/95 dark:text-white whitespace-nowrap"
      >
        <Info className="h-4 w-4 text-[#0F8F83] dark:text-[#2DD4BF]" />
        <span>Leyenda</span>
        {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>

      {open && (
        <div className="animate-fade-up mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 bg-white/96 p-4 text-xs text-[#0F1B33] shadow-xl backdrop-blur-md dark:border-slate-700 dark:bg-[#0F1B33]/96 dark:text-slate-100 space-y-3">
          <div>
            <p className="font-bold text-[#0F1B33] dark:text-white">Marcadores en el mapa</p>
            <ul className="mt-2 space-y-2">
              <li className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white bg-[#0F8F83] text-white shadow-xs">
                  <ShieldCheck className="h-3.5 w-3.5" />
                </span>
                <span><strong>Punto Seguro</strong> · Comercio o centro adherido</span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white bg-[#D92D4B] text-white shadow-xs">
                  <ShieldAlert className="h-3.5 w-3.5" />
                </span>
                <span><strong>Robo o emergencia</strong></span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white bg-[#E69500] text-[#0F1B33] shadow-xs">
                  <Lightbulb className="h-3.5 w-3.5" />
                </span>
                <span><strong>Alumbrado público</strong></span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white bg-[#0F1B33] text-white shadow-xs">
                  <MapPin className="h-3.5 w-3.5" />
                </span>
                <span><strong>Zona insegura / Otro</strong></span>
              </li>
              <li className="flex items-center gap-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white bg-[#0F1B33] text-[10px] font-extrabold text-white shadow-xs">
                  12
                </span>
                <span><strong>Grupo de reportes</strong> · Acercá para ver detalle</span>
              </li>
            </ul>
          </div>

          <div className="border-t border-slate-200 pt-2.5 dark:border-slate-700/80">
            <p className="font-bold text-[#0F1B33] dark:text-white">Áreas por nivel de reportes</p>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#0F8F83]" /> Pocos reportes
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#E69500]" /> Atención
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#D92D4B]" /> Muchos reportes
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-400" /> Sin reportes
              </span>
            </div>
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
              Que un sector no tenga reportes no significa que sea seguro.
              {isDemoData ? ' · Datos de prueba FICTICIO activos.' : ''}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

const BarrioPolygonsLayer: React.FC<{
  barrios: BarrioDoc[];
  barrioCounts: Record<string, number>;
  visible: boolean;
  onSelectBarrio?: (barrio: BarrioDoc) => void;
}> = ({ barrios, barrioCounts, visible, onSelectBarrio }) => {
  const map = useMap();
  const polygonsRef = useRef<google.maps.Polygon[]>([]);
  const onSelectRef = useRef(onSelectBarrio);
  onSelectRef.current = onSelectBarrio;

  useEffect(() => {
    polygonsRef.current.forEach((p) => p.setMap(null));
    polygonsRef.current = [];
    if (!map || !visible) return;

    const created = barrios.map((barrio) => {
      const count = barrioCounts[barrio.id] ?? 0;
      const palette = getBarrioLevelColor(count);
      const poly = new google.maps.Polygon({
        paths: barrio.coordinates,
        strokeColor: palette.stroke,
        strokeOpacity: palette.strokeOpacity,
        strokeWeight: 1.5,
        fillColor: palette.fill,
        fillOpacity: palette.fillOpacity,
        map,
        clickable: true,
        zIndex: 1,
      });
      poly.addListener('click', () => {
        onSelectRef.current?.(barrio);
      });
      return poly;
    });

    polygonsRef.current = created;
    return () => {
      created.forEach((p) => {
        google.maps.event.clearInstanceListeners(p);
        p.setMap(null);
      });
    };
  }, [map, barrios, barrioCounts, visible]);

  return null;
};

const MapClickPicker: React.FC<{
  active: boolean;
  pickedLocation?: LatLngPoint | null;
  onPickLocation?: (loc: LatLngPoint) => void;
}> = ({ active, pickedLocation, onPickLocation }) => {
  const map = useMap();
  const markerLib = useMapsLibrary('marker');
  const markerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const onPickRef = useRef(onPickLocation);
  onPickRef.current = onPickLocation;

  useEffect(() => {
    if (!map || !active) return;
    const listener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (!e.latLng) return;
      onPickRef.current?.({
        lat: Number(e.latLng.lat().toFixed(6)),
        lng: Number(e.latLng.lng().toFixed(6)),
      });
    });
    return () => google.maps.event.removeListener(listener);
  }, [map, active]);

  useEffect(() => {
    if (!map || !markerLib || !pickedLocation) {
      if (markerRef.current) {
        markerRef.current.map = null;
        markerRef.current = null;
      }
      return;
    }

    const pin = new markerLib.PinElement({
      background: '#0F8F83',
      borderColor: '#0F1B33',
      glyphColor: '#FFFFFF',
      scale: 1.25,
    });

    const marker = new markerLib.AdvancedMarkerElement({
      map,
      position: pickedLocation,
      title: 'Ubicación elegida',
    });
    marker.append(pin);
    markerRef.current = marker;

    return () => {
      marker.map = null;
    };
  }, [map, markerLib, pickedLocation]);

  return null;
};

const ClusteredReportAndSafeMarkers: React.FC<{
  publicReports: PublicReportDoc[];
  exactReports: ExactReportDoc[];
  safePoints: SafePointDoc[];
  accompanyPoint?: LatLngPoint | null;
  showClusters: boolean;
  showSafePoints: boolean;
  isAuthorizedExact: boolean;
  onSelectPublicReport: (r: PublicReportDoc, anchor: google.maps.marker.AdvancedMarkerElement) => void;
  onSelectExactReport: (r: ExactReportDoc, anchor: google.maps.marker.AdvancedMarkerElement) => void;
  onSelectSafePoint: (sp: SafePointDoc, anchor: google.maps.marker.AdvancedMarkerElement) => void;
}> = ({
  publicReports,
  exactReports,
  safePoints,
  accompanyPoint,
  showClusters,
  showSafePoints,
  isAuthorizedExact,
  onSelectPublicReport,
  onSelectExactReport,
  onSelectSafePoint,
}) => {
  const map = useMap();
  const markerLib = useMapsLibrary('marker');
  const clustererRef = useRef<MarkerClusterer | null>(null);
  const safeMarkersRef = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);
  const accompanyMarkerRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);

  useEffect(() => {
    if (!map || !markerLib) return;
    const clusterer = new MarkerClusterer({
      map,
      algorithm: new SuperClusterAlgorithm({
        radius: 95,
        maxZoom: 16,
        minPoints: 2,
      }),
      renderer: {
        render: ({ count, position }) => {
          const clusterMarker = new markerLib.AdvancedMarkerElement({
            position,
            zIndex: 1000 + count,
          });
          clusterMarker.append(createClusterBadgeElement(count));
          return clusterMarker;
        },
      },
    });
    clustererRef.current = clusterer;
    return () => {
      clusterer.clearMarkers();
      clustererRef.current = null;
    };
  }, [map, markerLib]);

  useEffect(() => {
    const clusterer = clustererRef.current;
    if (!map || !markerLib || !clusterer) return;

    clusterer.clearMarkers();
    const createdMarkers: google.maps.marker.AdvancedMarkerElement[] = [];

    if (showClusters) {
      if (isAuthorizedExact && exactReports.length > 0) {
        exactReports.forEach((rep) => {
          const title = `${CATEGORY_LABELS[rep.category]} (${rep.trackingCode})`;
          const m = new markerLib.AdvancedMarkerElement({
            position: { lat: rep.exactLat, lng: rep.exactLng },
            title,
          });
          m.append(createReportMarkerElement(rep.category, title));
          m.addListener('click', () => onSelectExactReport(rep, m));
          createdMarkers.push(m);
        });
      } else {
        publicReports.forEach((rep) => {
          const title = `${CATEGORY_LABELS[rep.category]} · ${rep.barrioName}`;
          const m = new markerLib.AdvancedMarkerElement({
            position: { lat: rep.approxLat, lng: rep.approxLng },
            title,
          });
          m.append(createReportMarkerElement(rep.category, title));
          m.addListener('click', () => onSelectPublicReport(rep, m));
          createdMarkers.push(m);
        });
      }
      clusterer.addMarkers(createdMarkers);
    }

    return () => {
      clusterer.clearMarkers();
      createdMarkers.forEach((m) => {
        google.maps.event.clearInstanceListeners(m);
        m.map = null;
      });
    };
  }, [
    map,
    markerLib,
    showClusters,
    isAuthorizedExact,
    publicReports,
    exactReports,
    onSelectPublicReport,
    onSelectExactReport,
  ]);

  useEffect(() => {
    safeMarkersRef.current.forEach((m) => {
      google.maps.event.clearInstanceListeners(m);
      m.map = null;
    });
    safeMarkersRef.current = [];
    if (!map || !markerLib || !showSafePoints) return;

    const created = safePoints.map((sp) => {
      const m = new markerLib.AdvancedMarkerElement({
        map,
        position: { lat: sp.lat, lng: sp.lng },
        title: `Punto Seguro: ${sp.name}`,
        zIndex: 40,
      });
      m.append(createSafePointMarkerElement(`Punto Seguro: ${sp.name}`));
      m.addListener('click', () => onSelectSafePoint(sp, m));
      return m;
    });

    safeMarkersRef.current = created;
    return () => {
      created.forEach((m) => {
        google.maps.event.clearInstanceListeners(m);
        m.map = null;
      });
    };
  }, [map, markerLib, safePoints, showSafePoints, onSelectSafePoint]);

  useEffect(() => {
    if (accompanyMarkerRef.current) {
      accompanyMarkerRef.current.map = null;
      accompanyMarkerRef.current = null;
    }
    if (!map || !markerLib || !accompanyPoint) return;

    const pin = new markerLib.PinElement({
      background: '#0F8F83',
      borderColor: '#FFFFFF',
      glyphColor: '#FFFFFF',
      scale: 1.2,
    });
    const m = new markerLib.AdvancedMarkerElement({
      map,
      position: accompanyPoint,
      title: 'Ubicación compartida en vivo',
      zIndex: 50,
    });
    m.append(pin);
    accompanyMarkerRef.current = m;
    map.panTo(accompanyPoint);

    return () => {
      m.map = null;
    };
  }, [map, markerLib, accompanyPoint]);

  return null;
};

export const MainSafetyMap: React.FC<MainSafetyMapProps> = ({
  barrios,
  heatmapPoints,
  publicReports,
  exactReports,
  safePoints,
  userRole,
  showHeatmap,
  showClusters,
  showSafePoints,
  showBarrios,
  barrioCounts,
  supportedReportIds,
  onSelectBarrio,
  onSupportReport,
  pickLocationMode = false,
  pickedLocation = null,
  onPickLocation,
  accompanyPoint = null,
  heightClass = 'h-[480px] lg:h-[580px]',
  darkMode = true,
  showLegendControl = true,
  isDemoData = false,
}) => {
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [selectedPublic, setSelectedPublic] = useState<{
    report: PublicReportDoc;
    anchor: google.maps.marker.AdvancedMarkerElement;
  } | null>(null);
  const [selectedExact, setSelectedExact] = useState<{
    report: ExactReportDoc;
    anchor: google.maps.marker.AdvancedMarkerElement;
  } | null>(null);
  const [selectedSafe, setSelectedSafe] = useState<{
    point: SafePointDoc;
    anchor: google.maps.marker.AdvancedMarkerElement;
  } | null>(null);

  const isAuthorizedExact =
    userRole === 'seguridad' ||
    userRole === 'moderador' ||
    userRole === 'municipio' ||
    userRole === 'admin';

  const deckLayers = useMemo(() => {
    if (!showHeatmap || heatmapPoints.length === 0) return [];
    return [
      new HeatmapLayer<HeatmapAggregateDoc>({
        id: 'garupa-heatmap-layer',
        data: heatmapPoints,
        getPosition: (d) => [d.approxLng, d.approxLat],
        getWeight: (d) => Math.max(1, (d.verifiedCount || 0) * 1.15 + (d.unverifiedCount || 0) * 0.7),
        radiusPixels: 34,
        intensity: 0.9,
        threshold: 0.08,
        colorRange: [
          [15, 143, 131, 55],
          [15, 143, 131, 105],
          [230, 149, 0, 135],
          [230, 149, 0, 160],
          [217, 45, 75, 175],
        ],
      }),
    ];
  }, [showHeatmap, heatmapPoints]);

  const handleSelectPublic = useCallback(
    (report: PublicReportDoc, anchor: google.maps.marker.AdvancedMarkerElement) => {
      setSelectedExact(null);
      setSelectedSafe(null);
      setSelectedPublic({ report, anchor });
    },
    []
  );

  const handleSelectExact = useCallback(
    (report: ExactReportDoc, anchor: google.maps.marker.AdvancedMarkerElement) => {
      setSelectedPublic(null);
      setSelectedSafe(null);
      setSelectedExact({ report, anchor });
    },
    []
  );

  const handleSelectSafe = useCallback(
    (point: SafePointDoc, anchor: google.maps.marker.AdvancedMarkerElement) => {
      setSelectedPublic(null);
      setSelectedExact(null);
      setSelectedSafe({ point, anchor });
    },
    []
  );

  const handleWebglUnavailable = useCallback(() => {
    setWebglUnavailable(true);
  }, []);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-[#0B1526] ${heightClass}`}
    >
      <GoogleMap
        defaultCenter={GARUPA_CENTER}
        defaultZoom={13.2}
        minZoom={12.5}
        restriction={{ latLngBounds: GARUPA_BOUNDS, strictBounds: false }}
        mapId="DEMO_MAP_ID"
        colorScheme={darkMode ? 'DARK' : 'LIGHT'}
        clickableIcons={false}
        gestureHandling="greedy"
        fullscreenControl={false}
        streetViewControl={false}
        mapTypeControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="h-full w-full"
      >
        {showLegendControl && <CollapsibleLegendControl isDemoData={isDemoData} />}
        <RecenterGarupaControl />
        <DeckGlOverlay layers={deckLayers} onWebglUnavailable={handleWebglUnavailable} />

        <BarrioPolygonsLayer
          barrios={barrios}
          barrioCounts={barrioCounts}
          visible={showBarrios}
          onSelectBarrio={onSelectBarrio}
        />

        <ClusteredReportAndSafeMarkers
          publicReports={publicReports}
          exactReports={exactReports}
          safePoints={safePoints}
          accompanyPoint={accompanyPoint}
          showClusters={showClusters}
          showSafePoints={showSafePoints}
          isAuthorizedExact={isAuthorizedExact}
          onSelectPublicReport={handleSelectPublic}
          onSelectExactReport={handleSelectExact}
          onSelectSafePoint={handleSelectSafe}
        />

        <MapClickPicker
          active={pickLocationMode}
          pickedLocation={pickedLocation}
          onPickLocation={onPickLocation}
        />

        {selectedPublic && (
          <InfoWindow
            anchor={selectedPublic.anchor}
            onCloseClick={() => setSelectedPublic(null)}
          >
            <div className="max-w-[260px] p-1 text-[#0F1B33]">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                <span>{CATEGORY_LABELS[selectedPublic.report.category]}</span>
                <span>{selectedPublic.report.dateStr}</span>
              </div>
              <p className="mt-1 text-sm font-semibold">{selectedPublic.report.barrioName}</p>
              <p className="mt-1 text-xs text-slate-700">{selectedPublic.report.summary}</p>
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                <CheckCircle2 className="h-3.5 w-3.5 text-[#0F8F83]" />
                <span>Revisado · {CASE_STATUS_LABELS[selectedPublic.report.caseStatus]}</span>
              </div>
              {selectedPublic.report.photoApprovedUrl && (
                <div className="mt-2 overflow-hidden rounded-lg border border-slate-200">
                  <img
                    src={selectedPublic.report.photoApprovedUrl}
                    alt="Foto aprobada del lugar"
                    referrerPolicy="no-referrer"
                    className="h-28 w-full object-cover"
                  />
                  <p className="flex items-center gap-1 bg-slate-50 px-2 py-1 text-[11px] text-slate-600">
                    <Camera className="h-3 w-3" /> Foto del lugar · Ubicación aproximada
                  </p>
                </div>
              )}
              {selectedPublic.report.publicResponse && (
                <p className="mt-2 rounded-lg bg-teal-50 p-2 text-xs text-teal-900">
                  <strong>Respuesta:</strong> {selectedPublic.report.publicResponse}
                </p>
              )}
              {onSupportReport && (
                <button
                  type="button"
                  disabled={Boolean(supportedReportIds[selectedPublic.report.id])}
                  onClick={() => onSupportReport(selectedPublic.report.id)}
                  className="mt-2.5 inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#0F8F83] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0B786D] disabled:opacity-50"
                >
                  <ThumbsUp className="h-3.5 w-3.5" />
                  <span>
                    {supportedReportIds[selectedPublic.report.id] ? 'Ya apoyaste' : 'Apoyar reporte'} (
                    {selectedPublic.report.supportCount})
                  </span>
                </button>
              )}
            </div>
          </InfoWindow>
        )}

        {selectedExact && (
          <InfoWindow
            anchor={selectedExact.anchor}
            onCloseClick={() => setSelectedExact(null)}
          >
            <div className="max-w-[260px] p-1 text-[#0F1B33]">
              <p className="font-mono text-xs font-bold text-slate-500">
                {selectedExact.report.trackingCode} · Punto exacto autorizado
              </p>
              <p className="mt-1 text-sm font-bold">
                {CATEGORY_LABELS[selectedExact.report.category]} · {selectedExact.report.barrioName}
              </p>
              <p className="mt-1 text-xs text-slate-700">
                {selectedExact.report.dateStr} ({selectedExact.report.hour}:00h) · Estado:{' '}
                <strong>{CASE_STATUS_LABELS[selectedExact.report.caseStatus]}</strong>
              </p>
              <p className="mt-1 text-xs text-slate-700">
                {selectedExact.report.detail || 'Sin detalle textual.'}
              </p>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Sin identidad de quien reportó (anonimato protegido).
              </p>
            </div>
          </InfoWindow>
        )}

        {selectedSafe && (
          <InfoWindow
            anchor={selectedSafe.anchor}
            onCloseClick={() => setSelectedSafe(null)}
          >
            <div className="max-w-[250px] p-1 text-[#0F1B33]">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0F8F83]">
                <ShieldCheck className="h-4 w-4" />
                <span>Punto Seguro · {selectedSafe.point.category}</span>
              </div>
              <p className="mt-1 text-sm font-bold">{selectedSafe.point.name}</p>
              <p className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                <MapPin className="h-3.5 w-3.5 shrink-0" />
                {selectedSafe.point.address}
              </p>
              <p className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                {selectedSafe.point.hours}
              </p>
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {pickLocationMode && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-xl bg-[#0F1B33]/92 px-4 py-2 text-xs font-semibold text-white shadow-lg backdrop-blur">
          Tocá el mapa para marcar el punto exacto
        </div>
      )}

      {webglUnavailable && showHeatmap && (
        <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50/95 px-3 py-2 text-xs font-medium text-amber-950 shadow-sm">
          <AlertTriangle className="h-4 w-4 shrink-0 text-[#E69500]" />
          <span>Este dispositivo no soporta WebGL2; se muestran barrios y marcadores agrupados.</span>
        </div>
      )}
    </div>
  );
};
