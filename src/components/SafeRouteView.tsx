import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Map as GoogleMap, useMap, useMapsLibrary } from '@vis.gl/react-google-maps';
import { AlertCircle, Footprints, MapPin, Navigation, ShieldCheck } from 'lucide-react';
import type { HeatmapAggregateDoc, LatLngPoint, SafePointDoc } from '../types';
import { GARUPA_CENTER } from '../types';
import { haversineMeters } from '../utils/privacy';

interface EvaluatedRoute {
  index: number;
  distanceMeters: number;
  durationMillis: number;
  nearbyReports: number;
  nearbySafePoints: number;
  score: number;
  recommended: boolean;
  explanation: string;
}

const PRESET_ORIGINS: Array<{ label: string; coords: LatLngPoint }> = [
  { label: 'Mi ubicación actual (GPS)', coords: GARUPA_CENTER },
  { label: 'Terminal / Acceso Sur Garupá', coords: { lat: -27.486, lng: -55.8358 } },
  { label: 'Av. Santa Clara 450', coords: { lat: -27.4538, lng: -55.8415 } },
  { label: 'Colectora Villa Longa (RN 12)', coords: { lat: -27.4582, lng: -55.8532 } },
  { label: 'Av. Santa Helena 920', coords: { lat: -27.4662, lng: -55.8685 } },
];

const PRESET_DESTINATIONS: Array<{ label: string; coords: LatLngPoint }> = [
  { label: 'CAPS Santa Helena', coords: { lat: -27.4662, lng: -55.8685 } },
  { label: 'Posta RP 105 Santa Helena (24h)', coords: { lat: -27.4718, lng: -55.8732 } },
  { label: 'Estación de Servicio Villa Longa (24h)', coords: { lat: -27.4545, lng: -55.8635 } },
  { label: 'Kiosco 24h Plaza Santa Clara', coords: { lat: -27.4595, lng: -55.8338 } },
  { label: 'Estación de Servicio Ruta 12 Centro (24h)', coords: { lat: -27.4792, lng: -55.8262 } },
  { label: 'Farmacia Misiones Centro', coords: { lat: -27.4822, lng: -55.8318 } },
];

const WalkingRouteComputer: React.FC<{
  origin: LatLngPoint | null;
  destination: LatLngPoint | null;
  heatmapPoints: HeatmapAggregateDoc[];
  safePoints: SafePointDoc[];
  selectedIdx: number;
  onEvaluated: (routes: EvaluatedRoute[], err: string | null, loading: boolean) => void;
}> = ({ origin, destination, heatmapPoints, safePoints, selectedIdx, onEvaluated }) => {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const markerLib = useMapsLibrary('marker');
  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const safeMarkersRef = useRef<google.maps.marker.AdvancedMarkerElement[]>([]);
  const lastKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ReturnType<typeof google.maps.routes.Route.computeRoutes> } | null>(null);
  const rawRoutesRef = useRef<google.maps.routes.Route[]>([]);
  const evaluatedRef = useRef<EvaluatedRoute[]>([]);
  const onEvalRef = useRef(onEvaluated);
  onEvalRef.current = onEvaluated;

  const originKey = origin ? `${origin.lat},${origin.lng}` : '';
  const destKey = destination ? `${destination.lat},${destination.lng}` : '';

  const renderPolylines = (routes: google.maps.routes.Route[], evaluated: EvaluatedRoute[], activeIndex: number) => {
    if (!map) return;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];

    routes.forEach((route, idx) => {
      const isSelected = idx === activeIndex;
      const isRec = evaluated[idx]?.recommended;
      const created = route.createPolylines();
      created.forEach((p) => {
        p.setOptions({
          strokeColor: isSelected ? (isRec ? '#12B8A6' : '#0B1F3A') : '#94A3B8',
          strokeOpacity: isSelected ? 0.95 : 0.55,
          strokeWeight: isSelected ? 7 : 4,
          zIndex: isSelected ? 20 : 10,
        });
        p.setMap(map);
        polylinesRef.current.push(p);
      });
    });

    const targetViewport = routes[activeIndex]?.viewport ?? routes[0]?.viewport;
    if (targetViewport) {
      map.fitBounds(targetViewport);
    }
  };

  useEffect(() => {
    if (!map || !markerLib) return;
    safeMarkersRef.current.forEach((m) => (m.map = null));
    safeMarkersRef.current = safePoints.map((sp) => {
      const el = document.createElement('div');
      el.className =
        'flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-[#12B8A6] text-[#0B1F3A] text-[10px] font-bold shadow';
      el.textContent = 'PS';
      const m = new markerLib.AdvancedMarkerElement({
        map,
        position: { lat: sp.lat, lng: sp.lng },
        title: sp.name,
      });
      m.append(el);
      return m;
    });
    return () => {
      safeMarkersRef.current.forEach((m) => (m.map = null));
      safeMarkersRef.current = [];
    };
  }, [map, markerLib, safePoints]);

  useEffect(() => {
    if (rawRoutesRef.current.length > 0 && evaluatedRef.current.length > 0) {
      renderPolylines(rawRoutesRef.current, evaluatedRef.current, selectedIdx);
    }
  }, [selectedIdx]);

  useEffect(() => {
    if (!originKey || !destKey || !routesLib || !map) return;

    const requestKey = `${originKey}->${destKey}`;
    if (lastKeyRef.current === requestKey && rawRoutesRef.current.length > 0) {
      renderPolylines(rawRoutesRef.current, evaluatedRef.current, selectedIdx);
      return;
    }

    let cancelled = false;
    onEvalRef.current([], null, true);

    let activePromise: ReturnType<typeof google.maps.routes.Route.computeRoutes>;
    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: origin!,
        destination: destination!,
        travelMode: 'WALKING',
        computeAlternativeRoutes: true,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs', 'routeLabels'],
      };
      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastKeyRef.current = requestKey;

        if (!routes || routes.length === 0) {
          onEvalRef.current([], 'No se encontraron caminos peatonales para este tramo.', false);
          return;
        }

        const evals: EvaluatedRoute[] = routes.map((route, idx) => {
          const pathPts: LatLngPoint[] = (route.path ?? []).map((pt) => {
            const raw = pt as unknown as {
              lat: number | (() => number);
              lng: number | (() => number);
            };
            return {
              lat: typeof raw.lat === 'function' ? raw.lat.call(pt) : Number(raw.lat),
              lng: typeof raw.lng === 'function' ? raw.lng.call(pt) : Number(raw.lng),
            };
          });
          // Sample every 2nd vertex for fast distance checking
          const sampled = pathPts.filter((_, i) => i % 2 === 0 || i === pathPts.length - 1);

          let nearbyReports = 0;
          for (const hp of heatmapPoints) {
            const hpLoc = { lat: hp.approxLat, lng: hp.approxLng };
            if (sampled.some((p) => haversineMeters(p, hpLoc) <= 180)) {
              nearbyReports += (hp.verifiedCount || 0) + (hp.unverifiedCount || 0);
            }
          }

          let nearbySafePoints = 0;
          for (const sp of safePoints) {
            const spLoc = { lat: sp.lat, lng: sp.lng };
            if (sampled.some((p) => haversineMeters(p, spLoc) <= 220)) {
              nearbySafePoints += 1;
            }
          }

          // Lower penalty is better: reports hurt score, safe points improve it
          const score = nearbySafePoints * 4 - nearbyReports * 1.5;
          return {
            index: idx,
            distanceMeters: route.distanceMeters ?? 0,
            durationMillis: route.durationMillis ?? 0,
            nearbyReports,
            nearbySafePoints,
            score,
            recommended: false,
            explanation: '',
          };
        });

        let bestIdx = 0;
        let bestScore = -Infinity;
        evals.forEach((ev, idx) => {
          if (ev.score > bestScore) {
            bestScore = ev.score;
            bestIdx = idx;
          }
        });

        evals.forEach((ev, idx) => {
          ev.recommended = idx === bestIdx;
          if (ev.recommended) {
            ev.explanation = `Recomendada: pasa cerca de ${ev.nearbySafePoints} Punto(s) Seguro(s) y ${ev.nearbyReports} reporte(s) reciente(s) en un radio de 180 m.`;
          } else {
            ev.explanation = `Alternativa: registra ${ev.nearbyReports} reporte(s) cercano(s) y ${ev.nearbySafePoints} Punto(s) Seguro(s) en el recorrido.`;
          }
        });

        rawRoutesRef.current = routes;
        evaluatedRef.current = evals;
        renderPolylines(routes, evals, bestIdx);
        onEvalRef.current(evals, null, false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) inFlightRef.current = null;
        lastKeyRef.current = requestKey;
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429') || msg.includes('OVER_QUERY_LIMIT')) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        onEvalRef.current([], 'No se pudieron calcular las rutas ahora. Verificá tu conexión o probá otros puntos.', false);
      });

    return () => {
      cancelled = true;
    };
  }, [map, routesLib, originKey, destKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
};

export const SafeRouteView: React.FC<{
  heatmapPoints: HeatmapAggregateDoc[];
  safePoints: SafePointDoc[];
  initialDestination?: LatLngPoint | null;
  initialDestinationLabel?: string;
  darkMode?: boolean;
}> = ({ heatmapPoints, safePoints, initialDestination, initialDestinationLabel, darkMode = true }) => {
  const [origin, setOrigin] = useState<LatLngPoint>(GARUPA_CENTER);
  const [destination, setDestination] = useState<LatLngPoint>(
    initialDestination ?? PRESET_DESTINATIONS[0].coords
  );
  const [originLabel, setOriginLabel] = useState('Plaza Central Garupá');
  const [destLabel, setDestLabel] = useState(
    initialDestinationLabel || PRESET_DESTINATIONS[0].label
  );
  const [evaluatedRoutes, setEvaluatedRoutes] = useState<EvaluatedRoute[]>([]);
  const [selectedRouteIdx, setSelectedRouteIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>('');

  useEffect(() => {
    if (initialDestination) {
      setDestination(initialDestination);
      setDestLabel(initialDestinationLabel || 'Punto Seguro elegido');
    }
  }, [initialDestination, initialDestinationLabel]);

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Tu navegador no permite geolocalización.');
      return;
    }
    setGpsStatus('Buscando ubicación...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setOriginLabel('Mi ubicación actual (GPS)');
        setGpsStatus('Ubicación GPS lista');
      },
      () => {
        setGpsStatus('No pudimos acceder al GPS. Elegí un punto cercano.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const recommended = useMemo(
    () => evaluatedRoutes.find((r) => r.recommended) ?? evaluatedRoutes[0],
    [evaluatedRoutes]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Ruta Segura a pie
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Comparamos caminos peatonales priorizando menos reportes recientes y mayor cercanía a Puntos Seguros.
          </p>
        </div>
        <button
          type="button"
          onClick={useMyLocation}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#0B1F3A] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
        >
          <Navigation className="h-4 w-4 text-[#12B8A6]" />
          Usar mi ubicación
        </button>
      </div>

      {gpsStatus && (
        <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{gpsStatus}</p>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Punto de partida ({originLabel})
            </label>
            <select
              value={originLabel}
              onChange={(e) => {
                const found = PRESET_ORIGINS.find((p) => p.label === e.target.value);
                if (found) {
                  setOriginLabel(found.label);
                  setOrigin(found.coords);
                }
              }}
              className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {PRESET_ORIGINS.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label}
                </option>
              ))}
            </select>

            <label className="mt-4 block text-xs font-semibold text-slate-600 dark:text-slate-300">
              Destino ({destLabel})
            </label>
            <select
              value={destLabel}
              onChange={(e) => {
                const found = PRESET_DESTINATIONS.find((p) => p.label === e.target.value);
                if (found) {
                  setDestLabel(found.label);
                  setDestination(found.coords);
                }
              }}
              className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {initialDestination && !PRESET_DESTINATIONS.some((d) => d.label === destLabel) && (
                <option value={destLabel}>{destLabel}</option>
              )}
              {PRESET_DESTINATIONS.map((p) => (
                <option key={p.label} value={p.label}>
                  {p.label}
                </option>
              ))}
            </select>

            <div className="mt-4 flex flex-wrap gap-2">
              {safePoints.slice(0, 3).map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => {
                    setDestination({ lat: sp.lat, lng: sp.lng });
                    setDestLabel(sp.name);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-[#12B8A6] dark:border-slate-700 dark:text-slate-200"
                >
                  <MapPin className="h-3.5 w-3.5 text-[#12B8A6]" />
                  <span className="truncate max-w-[180px]">{sp.name}</span>
                </button>
              ))}
            </div>
          </div>

          {loading && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
              Calculando rutas peatonales y verificando Puntos Seguros...
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertCircle className="h-5 w-5 shrink-0 text-[#F5A524]" />
              <span>{error}</span>
            </div>
          )}

          {evaluatedRoutes.length > 0 && (
            <div className="space-y-3">
              {evaluatedRoutes.map((r) => (
                <button
                  key={r.index}
                  type="button"
                  onClick={() => setSelectedRouteIdx(r.index)}
                  className={`w-full rounded-2xl border p-4 text-left transition ${
                    selectedRouteIdx === r.index
                      ? 'border-[#12B8A6] bg-teal-50/70 dark:border-[#12B8A6] dark:bg-teal-950/30'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-[#0B1F3A] dark:text-white">
                      <Footprints className="h-4 w-4 text-[#12B8A6]" />
                      {r.recommended ? 'Opción recomendada' : `Opción alternativa ${r.index + 1}`}
                    </span>
                    <span className="font-mono text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                      {(r.distanceMeters / 1000).toFixed(2)} km · {Math.max(1, Math.round(r.durationMillis / 60000))} min
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">
                    {r.explanation}
                  </p>
                </button>
              ))}
            </div>
          )}

          {recommended && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
              <div className="flex items-center gap-2 font-semibold text-[#0B1F3A] dark:text-slate-200">
                <ShieldCheck className="h-4 w-4 text-[#12B8A6]" />
                <span>Aviso importante</span>
              </div>
              <p className="mt-1">
                La Ruta Segura se calcula con reportes comunitarios recientes y comercios adheridos, pero{' '}
                <strong>no garantiza seguridad</strong>. Ante cualquier emergencia llamá al 911.
              </p>
            </div>
          )}
        </div>

        <div className="lg:col-span-7">
          <div className="h-[440px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-900 lg:h-[560px]">
            <GoogleMap
              defaultCenter={GARUPA_CENTER}
              defaultZoom={14.5}
              mapId="DEMO_MAP_ID"
              colorScheme={darkMode ? 'DARK' : 'LIGHT'}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="h-full w-full"
            >
              <WalkingRouteComputer
                origin={origin}
                destination={destination}
                heatmapPoints={heatmapPoints}
                safePoints={safePoints}
                selectedIdx={selectedRouteIdx}
                onEvaluated={(rts, err, ld) => {
                  setEvaluatedRoutes(rts);
                  setError(err);
                  setLoading(ld);
                  const recIdx = rts.findIndex((x) => x.recommended);
                  if (recIdx >= 0) setSelectedRouteIdx(recIdx);
                }}
              />
            </GoogleMap>
          </div>
        </div>
      </div>
    </div>
  );
};
