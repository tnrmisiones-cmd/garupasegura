import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Flashlight,
  MessageCircle,
  Navigation,
  PhoneCall,
  Plus,
  ShieldAlert,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, ensureAnonymousSession, handleFirestoreError, OperationType } from '../firebase';
import type { BarrioDoc, LatLngPoint, SafePointDoc, TrustedContact } from '../types';
import { GARUPA_CENTER } from '../types';
import { findBarrioForPoint, generateRandomId, haversineMeters } from '../utils/privacy';
import { cancelLocalPanicAlert, saveLocalPanicAlert } from '../utils/localDemoStore';

const CONTACTS_KEY = 'garupa_trusted_contacts_v1';

export const SafetyButtonModal: React.FC<{
  open: boolean;
  onClose: () => void;
  safePoints: SafePointDoc[];
  barrios: BarrioDoc[];
  onNavigateSafePoint: (dest: LatLngPoint, label: string) => void;
}> = ({ open, onClose, safePoints, barrios, onNavigateSafePoint }) => {
  const [contacts, setContacts] = useState<TrustedContact[]>(() => {
    try {
      const saved = localStorage.getItem(CONTACTS_KEY);
      return saved ? (JSON.parse(saved) as TrustedContact[]) : [];
    } catch {
      return [];
    }
  });
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [userPos, setUserPos] = useState<LatLngPoint | null>(null);
  const [locError, setLocError] = useState('');

  // Siren audio
  const [sirenOn, setSirenOn] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sirenTimerRef = useRef<number | null>(null);

  // Flashlight / torch
  const [torchOn, setTorchOn] = useState(false);
  const [screenLightFallback, setScreenLightFallback] = useState(false);
  const torchStreamRef = useRef<MediaStream | null>(null);

  // Hold 3 seconds panic alert
  const [holdProgress, setHoldProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const holdTimerRef = useRef<number | null>(null);
  const [alertSentId, setAlertSentId] = useState<string | null>(null);
  const [alertToken, setAlertToken] = useState<string | null>(null);
  const [alertStatusMsg, setAlertStatusMsg] = useState('');
  const [sendingAlert, setSendingAlert] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(CONTACTS_KEY, JSON.stringify(contacts));
    } catch {
      // Ignore storage quota errors
    }
  }, [contacts]);

  useEffect(() => {
    if (!open) return;
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setUserPos({
            lat: Number(pos.coords.latitude.toFixed(6)),
            lng: Number(pos.coords.longitude.toFixed(6)),
          });
          setLocError('');
        },
        () => {
          setLocError('No pudimos obtener GPS exacto; se usará la zona centro de Garupá si enviás alerta.');
        },
        { enableHighAccuracy: true, timeout: 7000 }
      );
    }
  }, [open]);

  // Cleanup audio and torch on close/unmount
  useEffect(() => {
    if (!open) {
      stopSiren();
      stopTorch();
    }
  }, [open]);

  useEffect(() => {
    return () => {
      stopSiren();
      stopTorch();
      if (holdTimerRef.current) window.clearInterval(holdTimerRef.current);
    };
  }, []);

  const stopSiren = () => {
    if (sirenTimerRef.current) {
      window.clearInterval(sirenTimerRef.current);
      sirenTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setSirenOn(false);
  };

  const toggleSiren = () => {
    if (sirenOn) {
      stopSiren();
      return;
    }
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      gain.gain.value = 0.25;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();

      let high = true;
      sirenTimerRef.current = window.setInterval(() => {
        high = !high;
        osc.frequency.setValueAtTime(high ? 920 : 640, ctx.currentTime);
      }, 320);
      audioCtxRef.current = ctx;
      setSirenOn(true);
    } catch {
      setAlertStatusMsg('Tu dispositivo bloqueó el audio automático.');
    }
  };

  const stopTorch = () => {
    if (torchStreamRef.current) {
      torchStreamRef.current.getTracks().forEach((t) => t.stop());
      torchStreamRef.current = null;
    }
    setTorchOn(false);
    setScreenLightFallback(false);
  };

  const toggleTorch = async () => {
    if (torchOn || screenLightFallback) {
      stopTorch();
      return;
    }
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        const track = stream.getVideoTracks()[0];
        const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
        if (caps.torch) {
          await track.applyConstraints({
            advanced: [{ torch: true } as unknown as MediaTrackConstraintSet],
          });
          torchStreamRef.current = stream;
          setTorchOn(true);
          return;
        }
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      // Fallback to bright screen light below
    }
    setScreenLightFallback(true);
  };

  const nearestSafePoint = useMemo(() => {
    const refPoint = userPos ?? GARUPA_CENTER;
    const active = safePoints.filter((sp) => sp.active);
    if (active.length === 0) return null;
    return active
      .map((sp) => ({
        ...sp,
        dist: Math.round(haversineMeters(refPoint, { lat: sp.lat, lng: sp.lng })),
      }))
      .sort((a, b) => a.dist - b.dist)[0];
  }, [safePoints, userPos]);

  const sendWhatsAppToContact = (c: TrustedContact) => {
    const loc = userPos ?? GARUPA_CENTER;
    const mapsUrl = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`;
    const msg = encodeURIComponent(
      `Hola ${c.name}, necesito ayuda o que estés atento/a. Esta es mi ubicación actual en Garupá: ${mapsUrl}`
    );
    const cleanPhone = c.phone.replace(/\D/g, '');
    const href = `https://wa.me/${cleanPhone}?text=${msg}`;
    window.open(href, '_blank', 'noopener,noreferrer');
  };

  const addContact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newPhone.trim() || contacts.length >= 3) return;
    setContacts((prev) => [
      ...prev,
      { id: generateRandomId('c'), name: newName.trim().slice(0, 40), phone: newPhone.trim().slice(0, 25) },
    ]);
    setNewName('');
    setNewPhone('');
  };

  const triggerPanicAlert = async () => {
    setIsHolding(false);
    setHoldProgress(0);
    setSendingAlert(true);
    setAlertStatusMsg('');
    try {
      const loc = userPos ?? GARUPA_CENTER;
      const barrio = findBarrioForPoint(loc, barrios);
      const token = generateRandomId('cancel');
      const authRes = await ensureAnonymousSession();
      if (!authRes.ok) {
        const localId = generateRandomId('panic_loc');
        saveLocalPanicAlert({
          id: localId,
          approxLat: Number((loc.lat + 0.0007).toFixed(5)),
          approxLng: Number((loc.lng - 0.0007).toFixed(5)),
          exactLat: loc.lat,
          exactLng: loc.lng,
          barrioId: barrio?.id ?? 'garupa_general',
          barrioName: barrio?.name ?? 'Garupá (zona general)',
          status: 'activa',
          cancelTokenHash: token,
          isFictitious: false,
        });
        setAlertSentId(localId);
        setAlertToken(token);
        setAlertStatusMsg('Alerta anónima registrada en modo local (sin tu nombre). En emergencias reales llamá al 911.');
        if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
        setSendingAlert(false);
        return;
      }
      const docRef = await addDoc(collection(db, 'panic_alerts'), {
        approxLat: Number((loc.lat + 0.0007).toFixed(5)),
        approxLng: Number((loc.lng - 0.0007).toFixed(5)),
        exactLat: loc.lat,
        exactLng: loc.lng,
        barrioId: barrio?.id ?? 'garupa_general',
        barrioName: barrio?.name ?? 'Garupá (zona general)',
        status: 'activa',
        cancelTokenHash: token,
        isFictitious: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAlertSentId(docRef.id);
      setAlertToken(token);
      setAlertStatusMsg('Alerta anónima recibida en el panel de seguridad (sin tu nombre).');
      if (navigator.vibrate) navigator.vibrate([180, 80, 180]);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'panic_alerts');
    } finally {
      setSendingAlert(false);
    }
  };

  const startHold = () => {
    if (sendingAlert || alertSentId) return;
    setIsHolding(true);
    const start = Date.now();
    holdTimerRef.current = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, (elapsed / 3000) * 100);
      setHoldProgress(pct);
      if (elapsed >= 3000) {
        if (holdTimerRef.current) {
          window.clearInterval(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        void triggerPanicAlert();
      }
    }, 50);
  };

  const cancelHold = () => {
    if (holdTimerRef.current) {
      window.clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setIsHolding(false);
    setHoldProgress(0);
  };

  const cancelSentAlert = async () => {
    if (!alertSentId || !alertToken) return;
    if (alertSentId.startsWith('panic_loc_')) {
      cancelLocalPanicAlert(alertSentId);
      setAlertSentId(null);
      setAlertToken(null);
      setAlertStatusMsg('Alerta cancelada correctamente.');
      return;
    }
    try {
      await updateDoc(doc(db, 'panic_alerts', alertSentId), {
        status: 'cancelada',
        updatedAt: serverTimestamp(),
      });
      setAlertSentId(null);
      setAlertToken(null);
      setAlertStatusMsg('Alerta cancelada correctamente.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `panic_alerts/${alertSentId}`);
    }
  };

  if (!open) return null;

  return (
    <>
      {screenLightFallback && (
        <div
          onClick={stopTorch}
          className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-white p-6 text-center text-[#0B1F3A]"
        >
          <Flashlight className="h-12 w-12 text-[#F5A524]" />
          <p className="mt-4 text-xl font-bold">Luz de pantalla máxima activa</p>
          <p className="mt-2 text-sm text-slate-600">Tocá en cualquier parte para apagarla.</p>
        </div>
      )}

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Botón de Seguridad"
        className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      >
        <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:rounded-3xl">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[#E5484D]">
              <ShieldAlert className="h-7 w-7 shrink-0" />
              <div>
                <h2 className="text-xl font-extrabold text-[#0B1F3A] dark:text-white">
                  Botón de Seguridad
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Asistencia rápida y alerta anónima · No pide género ni datos personales
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de seguridad"
              className="min-h-[44px] min-w-[44px] rounded-xl p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-6 w-6" />
            </button>
          </div>

          <div className="mt-4 rounded-xl bg-red-50 p-3 text-xs font-medium text-red-900 dark:bg-red-950/40 dark:text-red-200">
            Aviso: Esta aplicación <strong>no reemplaza llamar al 911</strong> ni constituye una denuncia formal. Nadie monitorea la plataforma las 24 h salvo convenio activo.
          </div>

          {locError && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{locError}</p>
          )}

          {/* Direct Emergency Calls */}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <a
              href="tel:911"
              className="flex min-h-[60px] items-center justify-center gap-2.5 rounded-2xl bg-[#E5484D] px-4 py-3 text-base font-bold text-white shadow-sm hover:bg-[#cf393e]"
            >
              <PhoneCall className="h-5 w-5" />
              <span>Llamar 911</span>
            </a>
            <a
              href="tel:144"
              className="flex min-h-[60px] items-center justify-center gap-2.5 rounded-2xl bg-[#0B1F3A] px-4 py-3 text-base font-bold text-white shadow-sm hover:bg-[#132f57] dark:bg-slate-800 dark:hover:bg-slate-700"
            >
              <PhoneCall className="h-5 w-5 text-[#12B8A6]" />
              <span>Línea 144</span>
            </a>
          </div>

          {/* Hold 3s Anonymous Alert */}
          <div className="mt-5 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
            <p className="text-sm font-bold text-[#0B1F3A] dark:text-white">
              Alerta anónima al panel de seguridad
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Mantené apretado 3 segundos para enviar únicamente tu ubicación y hora actual, sin nombre.
            </p>

            {!alertSentId ? (
              <button
                type="button"
                onPointerDown={startHold}
                onPointerUp={cancelHold}
                onPointerLeave={cancelHold}
                onPointerCancel={cancelHold}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') startHold();
                }}
                onKeyUp={cancelHold}
                disabled={sendingAlert}
                className="relative mt-3 flex min-h-[64px] w-full select-none items-center justify-center overflow-hidden rounded-2xl bg-[#E5484D] px-4 py-3 text-base font-extrabold text-white shadow-md transition active:scale-[0.99] disabled:opacity-60"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-black/25 transition-none"
                  style={{ width: `${holdProgress}%` }}
                />
                <span className="relative z-10 flex items-center gap-2">
                  <AlertOctagon className="h-5 w-5" />
                  {sendingAlert
                    ? 'Enviando alerta...'
                    : isHolding
                      ? `Soltá para cancelar (${Math.ceil(((100 - holdProgress) / 100) * 3)}s)`
                      : 'Mantener 3 segundos para alertar'}
                </span>
              </button>
            ) : (
              <div className="mt-3 space-y-2 rounded-xl bg-teal-50 p-3.5 dark:bg-teal-950/30">
                <p className="flex items-center gap-2 text-sm font-bold text-[#0D9488] dark:text-[#12B8A6]">
                  <CheckCircle2 className="h-5 w-5 shrink-0" />
                  <span>{alertStatusMsg}</span>
                </p>
                <button
                  type="button"
                  onClick={() => void cancelSentAlert()}
                  className="min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#0B1F3A] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  Cancelar alerta enviada
                </button>
              </div>
            )}

            {alertStatusMsg && !alertSentId && (
              <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                {alertStatusMsg}
              </p>
            )}
          </div>

          {/* Siren & Flashlight */}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={toggleSiren}
              className={`flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold transition ${
                sirenOn
                  ? 'border-[#E5484D] bg-red-50 text-[#E5484D] dark:bg-red-950/40'
                  : 'border-slate-300 bg-white text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white'
              }`}
            >
              {sirenOn ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              <span>{sirenOn ? 'Apagar alarma' : 'Alarma sonora'}</span>
            </button>
            <button
              type="button"
              onClick={() => void toggleTorch()}
              className={`flex min-h-[52px] items-center justify-center gap-2 rounded-2xl border px-3 py-2 text-sm font-semibold transition ${
                torchOn
                  ? 'border-[#F5A524] bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                  : 'border-slate-300 bg-white text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white'
              }`}
            >
              <Flashlight className="h-5 w-5" />
              <span>{torchOn ? 'Apagar linterna' : 'Linterna'}</span>
            </button>
          </div>

          {/* Nearest Safe Point */}
          {nearestSafePoint && (
            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#0D9488] dark:text-[#12B8A6]">
                  Punto Seguro más cercano ({nearestSafePoint.dist} m)
                </p>
                <p className="truncate text-sm font-bold text-[#0B1F3A] dark:text-white">
                  {nearestSafePoint.name}
                </p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {nearestSafePoint.address} · {nearestSafePoint.hours}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onNavigateSafePoint(
                    { lat: nearestSafePoint.lat, lng: nearestSafePoint.lng },
                    nearestSafePoint.name
                  );
                  onClose();
                }}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl bg-[#12B8A6] px-3.5 py-2 text-xs font-bold text-[#0B1F3A]"
              >
                <Navigation className="h-4 w-4" />
                Ir
              </button>
            </div>
          )}

          {/* WhatsApp Trusted Contacts (stored locally ONLY on device) */}
          <div className="mt-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-800">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
                Contactos de confianza (solo en tu dispositivo)
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Estos números nunca se envían al servidor ni a la base de datos.
            </p>

            {contacts.length > 0 && (
              <div className="mt-3 space-y-2">
                {contacts.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 dark:bg-slate-800/70"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#0B1F3A] dark:text-white">
                        {c.name}
                      </p>
                      <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
                        {c.phone}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => sendWhatsAppToContact(c)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#12B8A6] px-3 py-1.5 text-xs font-bold text-[#0B1F3A]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => setContacts((prev) => prev.filter((x) => x.id !== c.id))}
                        aria-label={`Quitar a ${c.name}`}
                        className="min-h-[40px] min-w-[40px] rounded-xl p-2 text-slate-400 hover:text-[#E5484D]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {contacts.length < 3 && (
              <form onSubmit={addContact} className="mt-3 flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nombre (ej. Mamá)"
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <input
                  type="tel"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="549376..."
                  className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-xl bg-[#0B1F3A] px-3.5 text-xs font-semibold text-white dark:bg-slate-700"
                >
                  <Plus className="h-4 w-4" />
                  Guardar
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
