import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, MapPin, MessageCircle, Radio, StopCircle } from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, ensureAnonymousSession, handleFirestoreError, OperationType } from '../firebase';
import type { AccompanySessionDoc, BarrioDoc, LatLngPoint, SafePointDoc } from '../types';
import { GARUPA_CENTER } from '../types';
import { generateRandomId } from '../utils/privacy';
import { getLocalAccompanySession, saveLocalAccompanySession } from '../utils/localDemoStore';
import { MainSafetyMap } from './map/MainSafetyMap';

export const AccompanyView: React.FC<{
  sharedSessionId: string | null;
  barrios: BarrioDoc[];
  safePoints: SafePointDoc[];
  onClearSharedSession: () => void;
  darkMode?: boolean;
}> = ({ sharedSessionId, barrios, safePoints, onClearSharedSession, darkMode = true }) => {
  const [durationMin, setDurationMin] = useState<15 | 30 | 60>(30);
  const [label, setLabel] = useState('Camino a casa');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null);
  const [currentPoint, setCurrentPoint] = useState<LatLngPoint | null>(null);
  const [copied, setCopied] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const watchIdRef = useRef<number | null>(null);

  // Viewer mode when opened via ?acompaname=ID
  const [viewedSession, setViewedSession] = useState<AccompanySessionDoc | null>(null);
  const [viewerError, setViewerError] = useState('');

  useEffect(() => {
    if (!sharedSessionId) {
      setViewedSession(null);
      return;
    }
    let active = true;
    const fetchSession = async () => {
      try {
        const local = getLocalAccompanySession(sharedSessionId);
        if (local) {
          setViewedSession(local);
          setViewerError('');
          return;
        }
        const snap = await getDoc(doc(db, 'accompany_sessions', sharedSessionId));
        if (!active) return;
        if (!snap.exists()) {
          setViewerError('Este enlace de Acompañame no existe o ya fue eliminado.');
          setViewedSession(null);
          return;
        }
        const data = snap.data() as Omit<AccompanySessionDoc, 'id'>;
        setViewedSession({ id: snap.id, ...data });
        setViewerError('');
      } catch (err) {
        if (active) setViewerError('No pudimos cargar la ubicación compartida.');
        try {
          handleFirestoreError(err, OperationType.GET, `accompany_sessions/${sharedSessionId}`);
        } catch {
          // handled above
        }
      }
    };
    void fetchSession();
    const timer = window.setInterval(() => {
      void fetchSession();
    }, 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [sharedSessionId]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const startSharing = async () => {
    setStatusMsg('');
    const authRes = await ensureAnonymousSession();
    const isLocalMode = !authRes.ok || !auth.currentUser;
    const uid = auth.currentUser?.uid ?? 'local_vecino';
    const sessionId = generateRandomId('ac');
    const exp = Date.now() + durationMin * 60 * 1000;

    const createWithCoords = async (loc: LatLngPoint) => {
      if (isLocalMode) {
        saveLocalAccompanySession({
          id: sessionId,
          creatorUid: uid,
          lat: loc.lat,
          lng: loc.lng,
          active: true,
          label: label.trim().slice(0, 80) || 'Camino en vivo',
          expiresAtMs: exp,
        });
        setCurrentPoint(loc);
        setActiveSessionId(sessionId);
        setExpiresAtMs(exp);
        setStatusMsg('Enlace activo en modo demostración local mientras mantengas la app abierta.');
        return;
      }

      try {
        await setDoc(doc(db, 'accompany_sessions', sessionId), {
          creatorUid: uid,
          lat: loc.lat,
          lng: loc.lng,
          active: true,
          label: label.trim().slice(0, 80) || 'Camino en vivo',
          expiresAtMs: exp,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setCurrentPoint(loc);
        setActiveSessionId(sessionId);
        setExpiresAtMs(exp);
        setStatusMsg('Enlace activo mientras mantengas la app abierta.');

        if (navigator.geolocation) {
          watchIdRef.current = navigator.geolocation.watchPosition(
            (pos) => {
              const nextLoc = {
                lat: Number(pos.coords.latitude.toFixed(6)),
                lng: Number(pos.coords.longitude.toFixed(6)),
              };
              setCurrentPoint(nextLoc);
              if (Date.now() < exp) {
                void updateDoc(doc(db, 'accompany_sessions', sessionId), {
                  lat: nextLoc.lat,
                  lng: nextLoc.lng,
                  active: true,
                  label: label.trim().slice(0, 80) || 'Camino en vivo',
                  expiresAtMs: exp,
                  updatedAt: serverTimestamp(),
                });
              }
            },
            () => {},
            { enableHighAccuracy: true, maximumAge: 5000 }
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `accompany_sessions/${sessionId}`);
      }
    };

    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          void createWithCoords({
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          });
        },
        () => {
          void createWithCoords(GARUPA_CENTER);
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    } else {
      await createWithCoords(GARUPA_CENTER);
    }
  };

  const stopSharing = async () => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (activeSessionId) {
      const local = getLocalAccompanySession(activeSessionId);
      if (local) {
        saveLocalAccompanySession({ ...local, active: false, expiresAtMs: Date.now() });
      } else {
        try {
          await updateDoc(doc(db, 'accompany_sessions', activeSessionId), {
            active: false,
            expiresAtMs: Date.now(),
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Ignore if already expired
        }
      }
    }
    setActiveSessionId(null);
    setExpiresAtMs(null);
    setStatusMsg('Compartido finalizado. El enlace ya no muestra tu ubicación.');
  };

  const shareUrl = activeSessionId ? `${window.location.origin}/?acompaname=${activeSessionId}` : '';

  if (sharedSessionId) {
    const expired =
      !viewedSession || !viewedSession.active || Date.now() > viewedSession.expiresAtMs;
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold text-[#0B1F3A] dark:text-white">
              Acompañame en vivo
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {viewedSession?.label || 'Seguimiento temporal'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClearSharedSession}
            className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-sm font-semibold text-[#0B1F3A] dark:border-slate-700 dark:text-white"
          >
            Volver a mi panel
          </button>
        </div>

        {viewerError && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
            {viewerError}
          </div>
        )}

        {viewedSession && (
          <>
            <div
              className={`rounded-2xl p-4 text-sm font-semibold ${
                expired
                  ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  : 'bg-teal-50 text-[#0D9488] dark:bg-teal-950/30 dark:text-[#12B8A6]'
              }`}
            >
              {expired
                ? 'Este enlace ya venció o fue cortado por quien lo compartía.'
                : `Ubicación activa · Vence a las ${new Date(viewedSession.expiresAtMs).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })} hs (se actualiza cada 10s).`}
            </div>

            {!expired && (
              <MainSafetyMap
                barrios={barrios}
                heatmapPoints={[]}
                publicReports={[]}
                exactReports={[]}
                safePoints={safePoints}
                userRole="visitante"
                showHeatmap={false}
                showClusters={false}
                showSafePoints={true}
                showBarrios={true}
                barrioCounts={{}}
                supportedReportIds={{}}
                accompanyPoint={{ lat: viewedSession.lat, lng: viewedSession.lng }}
                heightClass="h-[420px]"
                darkMode={darkMode}
              />
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-[#0B1F3A] dark:text-white">
          Acompañame
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
          Generá un enlace temporal para que alguien de confianza vea tu ubicación en Garupá mientras la app esté abierta. Vence solo y podés cortarlo en cualquier momento.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          {!activeSessionId ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Etiqueta del trayecto (sin datos personales)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Vencimiento automático
                </label>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {([15, 30, 60] as const).map((min) => (
                    <button
                      key={min}
                      type="button"
                      onClick={() => setDurationMin(min)}
                      className={`min-h-[48px] rounded-xl border text-sm font-bold ${
                        durationMin === min
                          ? 'border-[#12B8A6] bg-teal-50 text-[#0B1F3A] dark:bg-teal-950/40 dark:text-white'
                          : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {min} min
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void startSharing()}
                className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-2xl bg-[#12B8A6] px-5 text-base font-bold text-[#0B1F3A] hover:bg-[#0fa393]"
              >
                <Radio className="h-5 w-5" />
                Iniciar enlace temporal
              </button>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-teal-50 p-4 dark:bg-teal-950/30">
                <p className="text-xs font-bold uppercase text-[#0D9488] dark:text-[#12B8A6]">
                  Enlace temporal activo
                </p>
                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                  Vence automáticamente a las{' '}
                  {expiresAtMs
                    ? new Date(expiresAtMs).toLocaleTimeString('es-AR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''} hs.
                </p>
                <p className="mt-2 break-all rounded-lg bg-white p-2 font-mono text-xs text-[#0B1F3A] dark:bg-slate-900 dark:text-slate-200">
                  {shareUrl}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(shareUrl);
                    setCopied(true);
                  }}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0B1F3A] px-3 text-sm font-semibold text-white dark:bg-slate-800"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? 'Copiado' : 'Copiar link'}
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(`Seguí mi trayecto temporal en Garupá Segura: ${shareUrl}`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#12B8A6] px-3 text-sm font-bold text-[#0B1F3A]"
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp
                </a>
              </div>

              <button
                type="button"
                onClick={() => void stopSharing()}
                className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-2xl bg-[#E5484D] px-4 text-sm font-bold text-white"
              >
                <StopCircle className="h-5 w-5" />
                Cortar enlace ahora
              </button>
            </div>
          )}

          {statusMsg && (
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{statusMsg}</p>
          )}
        </div>

        <div className="lg:col-span-7">
          <MainSafetyMap
            barrios={barrios}
            heatmapPoints={[]}
            publicReports={[]}
            exactReports={[]}
            safePoints={safePoints}
            userRole="vecino"
            showHeatmap={false}
            showClusters={false}
            showSafePoints={true}
            showBarrios={true}
            barrioCounts={{}}
            supportedReportIds={{}}
            accompanyPoint={currentPoint}
            heightClass="h-[380px] lg:h-[420px]"
            darkMode={darkMode}
          />
          {currentPoint && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <MapPin className="h-3.5 w-3.5 text-[#12B8A6]" />
              Posición actual compartida: {currentPoint.lat.toFixed(4)}, {currentPoint.lng.toFixed(4)}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
