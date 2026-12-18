import React, { useEffect, useRef, useState } from 'react';
import { Map as GoogleMap, useMap } from '@vis.gl/react-google-maps';
import { Plus, Trash2, Upload, Undo2 } from 'lucide-react';
import { doc, serverTimestamp, setDoc, deleteDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { BarrioDoc, LatLngPoint } from '../types';
import { GARUPA_CENTER } from '../types';
import { generateRandomId } from '../utils/privacy';

const InteractivePolygonCanvas: React.FC<{
  barrios: BarrioDoc[];
  draftPoints: LatLngPoint[];
  onAddPoint: (pt: LatLngPoint) => void;
}> = ({ barrios, draftPoints, onAddPoint }) => {
  const map = useMap();
  const existingPolysRef = useRef<google.maps.Polygon[]>([]);
  const draftPolyRef = useRef<google.maps.Polygon | null>(null);
  const onAddRef = useRef(onAddPoint);
  onAddRef.current = onAddPoint;

  useEffect(() => {
    if (!map) return;
    const clickListener = map.addListener('click', (e: google.maps.MapMouseEvent) => {
      if (!e.latLng) return;
      onAddRef.current({
        lat: Number(e.latLng.lat().toFixed(6)),
        lng: Number(e.latLng.lng().toFixed(6)),
      });
    });
    return () => google.maps.event.removeListener(clickListener);
  }, [map]);

  useEffect(() => {
    existingPolysRef.current.forEach((p) => p.setMap(null));
    existingPolysRef.current = [];
    if (!map) return;

    existingPolysRef.current = barrios.map(
      (b) =>
        new google.maps.Polygon({
          paths: b.coordinates,
          strokeColor: '#0B1F3A',
          strokeOpacity: 0.65,
          strokeWeight: 1.5,
          fillColor: '#0B1F3A',
          fillOpacity: 0.1,
          clickable: false,
          map,
        })
    );

    return () => {
      existingPolysRef.current.forEach((p) => p.setMap(null));
    };
  }, [map, barrios]);

  useEffect(() => {
    if (draftPolyRef.current) {
      draftPolyRef.current.setMap(null);
      draftPolyRef.current = null;
    }
    if (!map || draftPoints.length === 0) return;

    draftPolyRef.current = new google.maps.Polygon({
      paths: draftPoints,
      strokeColor: '#12B8A6',
      strokeOpacity: 0.95,
      strokeWeight: 3,
      fillColor: '#12B8A6',
      fillOpacity: 0.28,
      clickable: false,
      map,
    });

    return () => {
      draftPolyRef.current?.setMap(null);
    };
  }, [map, draftPoints]);

  return null;
};

export const BarrioPolygonEditor: React.FC<{
  barrios: BarrioDoc[];
  actorUid: string;
  onWriteAudit: (action: string, targetCollection: string, targetId: string, details: string) => Promise<void>;
  darkMode?: boolean;
}> = ({ barrios, onWriteAudit, darkMode = true }) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [draftPoints, setDraftPoints] = useState<LatLngPoint[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const loadForEdit = (b: BarrioDoc) => {
    setEditingId(b.id);
    setName(b.name);
    setCode(b.code);
    setDraftPoints(b.coordinates);
    setStatusMsg(`Editando polígono de "${b.name}".`);
  };

  const resetEditor = () => {
    setEditingId(null);
    setName('');
    setCode('');
    setDraftPoints([]);
    setStatusMsg('');
  };

  const saveBarrio = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanCode = code
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_');

    if (cleanName.length < 2 || cleanCode.length < 2) {
      setStatusMsg('Ingresá un nombre y un código válido (solo letras, números o guiones).');
      return;
    }
    if (draftPoints.length < 3) {
      setStatusMsg('Marcá al menos 3 vértices en el mapa para cerrar el polígono.');
      return;
    }

    setSaving(true);
    setStatusMsg('');
    try {
      const targetId = editingId ?? `barrio_${cleanCode}_${generateRandomId('b').slice(-4)}`;
      const existing = barrios.find((b) => b.id === targetId);
      await setDoc(doc(db, 'barrios', targetId), {
        name: cleanName.slice(0, 100),
        code: cleanCode.slice(0, 32),
        coordinates: draftPoints.slice(0, 500),
        isFictitious: existing ? existing.isFictitious : false,
        createdAt: existing?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await onWriteAudit(
        editingId ? 'update_barrio' : 'create_barrio',
        'barrios',
        targetId,
        `Barrio "${cleanName}" (${draftPoints.length} vértices).`
      );
      setStatusMsg(`Barrio "${cleanName}" guardado correctamente.`);
      resetEditor();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'barrios');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBarrio = async (b: BarrioDoc) => {
    try {
      await deleteDoc(doc(db, 'barrios', b.id));
      await onWriteAudit('delete_barrio', 'barrios', b.id, `Eliminado barrio "${b.name}".`);
      setStatusMsg(`Barrio "${b.name}" eliminado.`);
      if (editingId === b.id) resetEditor();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `barrios/${b.id}`);
    }
  };

  const handleGeoJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text) as {
        type?: string;
        features?: Array<{
          properties?: { name?: string; nombre?: string; code?: string };
          geometry?: { type?: string; coordinates?: unknown };
        }>;
      };

      const features = Array.isArray(json.features) ? json.features : [];
      if (features.length === 0) {
        setStatusMsg('El archivo GeoJSON no contiene features válidas.');
        return;
      }

      let imported = 0;
      for (const f of features.slice(0, 20)) {
        const geom = f.geometry;
        if (!geom) continue;
        let ring: number[][] = [];
        if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
          ring = (geom.coordinates[0] as number[][]) || [];
        } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
          ring = ((geom.coordinates[0] as number[][][])?.[0] as number[][]) || [];
        }
        const pts: LatLngPoint[] = ring
          .filter((pair) => Array.isArray(pair) && pair.length >= 2)
          .map((pair) => ({ lat: Number(pair[1]), lng: Number(pair[0]) }))
          .slice(0, 500);

        if (pts.length < 3) continue;
        const fName = String(f.properties?.name || f.properties?.nombre || `Barrio GeoJSON ${imported + 1}`).slice(0, 100);
        const fCode = String(
          f.properties?.code || fName.toLowerCase().replace(/[^a-z0-9]+/g, '_')
        )
          .replace(/^_+|_+$/g, '')
          .slice(0, 30) || `geo_${imported + 1}`;
        const id = `barrio_${fCode}_${generateRandomId('g').slice(-4)}`;

        await setDoc(doc(db, 'barrios', id), {
          name: fName,
          code: fCode,
          coordinates: pts,
          isFictitious: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        imported++;
      }
      await onWriteAudit('import_geojson', 'barrios', 'geojson', `Importados ${imported} barrios desde GeoJSON.`);
      setStatusMsg(`Se importaron ${imported} polígono(s) desde GeoJSON.`);
    } catch {
      setStatusMsg('Error leyendo el archivo GeoJSON. Verificá que sea Polygon o MultiPolygon válido.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
        <strong>Criterio oficial de límites:</strong> No inventar límites ni nombres oficiales de barrios de Garupá. Cargá únicamente polígonos verificados por cartografía municipal o importá un GeoJSON oficial.
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-5">
          <form
            onSubmit={saveBarrio}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h4 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
              {editingId ? 'Editar polígono de barrio' : 'Dibujar nuevo barrio'}
            </h4>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Nombre oficial del barrio
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!editingId) {
                    setCode(e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, ''));
                  }
                }}
                placeholder="Ej. Barrio Ñu Porá"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Código interno
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="nupora"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-xs text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
              <span>Vértices marcados: <strong className="font-mono">{draftPoints.length}</strong></span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={draftPoints.length === 0}
                  onClick={() => setDraftPoints((p) => p.slice(0, -1))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"
                >
                  <Undo2 className="h-3.5 w-3.5" /> Deshacer punto
                </button>
                <button
                  type="button"
                  onClick={resetEditor}
                  className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold dark:border-slate-700"
                >
                  Limpiar
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#12B8A6] px-4 text-sm font-bold text-[#0B1F3A] hover:bg-[#0fa393] disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              <span>{saving ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Guardar barrio'}</span>
            </button>

            <label className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 text-xs font-semibold text-[#0B1F3A] hover:border-[#12B8A6] dark:border-slate-700 dark:text-slate-200">
              <Upload className="h-4 w-4 text-[#12B8A6]" />
              <span>Importar GeoJSON oficial (.geojson / .json)</span>
              <input
                type="file"
                accept=".json,.geojson,application/geo+json,application/json"
                onChange={(e) => void handleGeoJsonImport(e)}
                className="hidden"
              />
            </label>

            {statusMsg && (
              <p className="text-xs font-semibold text-[#0D9488] dark:text-[#12B8A6]">
                {statusMsg}
              </p>
            )}
          </form>

          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Barrios cargados ({barrios.length})
            </h4>
            <div className="mt-2.5 max-h-56 space-y-2 overflow-y-auto">
              {barrios.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs dark:bg-slate-800/70"
                >
                  <button
                    type="button"
                    onClick={() => loadForEdit(b)}
                    className="min-w-0 flex-1 text-left font-semibold text-[#0B1F3A] hover:underline dark:text-white"
                  >
                    {b.name} ({b.coordinates.length} pts)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteBarrio(b)}
                    aria-label={`Eliminar ${b.name}`}
                    className="rounded-lg p-1.5 text-slate-400 hover:text-[#E5484D]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="lg:col-span-7">
          <div className="relative h-[430px] overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
            <GoogleMap
              defaultCenter={GARUPA_CENTER}
              defaultZoom={14}
              mapId="DEMO_MAP_ID"
              colorScheme={darkMode ? 'DARK' : 'LIGHT'}
              gestureHandling="greedy"
              streetViewControl={false}
              mapTypeControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="h-full w-full"
            >
              <InteractivePolygonCanvas
                barrios={barrios}
                draftPoints={draftPoints}
                onAddPoint={(pt) => setDraftPoints((prev) => [...prev, pt])}
              />
            </GoogleMap>
            <div className="pointer-events-none absolute top-3 left-3 rounded-xl bg-[#0B1F3A]/90 px-3 py-2 text-xs font-semibold text-white">
              Hacé clic en el mapa para agregar vértices del polígono
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
