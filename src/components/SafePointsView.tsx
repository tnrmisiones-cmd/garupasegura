import React, { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Clock,
  Compass,
  MapPin,
  Navigation,
  QrCode,
  ShieldCheck,
  Store,
  X,
} from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type { AppRole, CommerceRequestDoc, LatLngPoint, SafePointDoc } from '../types';
import { GARUPA_CENTER } from '../types';
import { haversineMeters } from '../utils/privacy';

export const SafePointsView: React.FC<{
  safePoints: SafePointDoc[];
  commerceRequests: CommerceRequestDoc[];
  userRole: AppRole;
  userUid: string | null;
  userEmail: string | null;
  onSignInGoogle: () => void;
  onNavigateRoute: (dest: LatLngPoint, label: string) => void;
}> = ({
  safePoints,
  commerceRequests,
  userRole,
  userUid,
  userEmail,
  onSignInGoogle,
  onNavigateRoute,
}) => {
  const [userPos, setUserPos] = useState<LatLngPoint>(GARUPA_CENTER);
  const [gpsFeedback, setGpsFeedback] = useState('');
  const [qrModalPoint, setQrModalPoint] = useState<SafePointDoc | null>(null);
  const [filter24h, setFilter24h] = useState(false);

  // Commerce adhesion form
  const [bizName, setBizName] = useState('');
  const [bizCategory, setBizCategory] = useState('Comercio adherido');
  const [bizAddress, setBizAddress] = useState('');
  const [bizHours, setBizHours] = useState('08:00 a 21:00');
  const [biz24h, setBiz24h] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState('');

  const findNearest = () => {
    if (!navigator.geolocation) {
      setGpsFeedback('GPS no disponible; calculando desde el centro de Garupá.');
      return;
    }
    setGpsFeedback('Buscando el Punto Seguro más cercano...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsFeedback('Ordenados desde tu ubicación actual.');
      },
      () => {
        setGpsFeedback('No pudimos leer tu GPS; ordenados desde el centro de Garupá.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const sortedPoints = useMemo(() => {
    return safePoints
      .filter((sp) => sp.active && (!filter24h || sp.isOpen24h))
      .map((sp) => ({
        ...sp,
        distanceM: Math.round(haversineMeters(userPos, { lat: sp.lat, lng: sp.lng })),
      }))
      .sort((a, b) => a.distanceM - b.distanceM);
  }, [safePoints, userPos, filter24h]);

  const nearestPoint = sortedPoints[0] ?? null;

  const submitCommerceRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid || !userEmail) return;
    if (bizName.trim().length < 2 || bizAddress.trim().length < 3) {
      setSubmitMsg('Completá el nombre del comercio y la dirección.');
      return;
    }
    setSubmitting(true);
    setSubmitMsg('');
    try {
      await addDoc(collection(db, 'commerce_requests'), {
        businessName: bizName.trim().slice(0, 120),
        category: bizCategory.trim().slice(0, 60),
        address: bizAddress.trim().slice(0, 180),
        lat: GARUPA_CENTER.lat + (Math.random() - 0.5) * 0.01,
        lng: GARUPA_CENTER.lng + (Math.random() - 0.5) * 0.01,
        hours: bizHours.trim().slice(0, 100),
        isOpen24h: biz24h,
        applicantUid: userUid,
        applicantEmail: userEmail,
        status: 'pendiente',
        reviewNote: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setBizName('');
      setBizAddress('');
      setSubmitMsg('Solicitud enviada. El Municipio o un moderador la revisará pronto.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'commerce_requests');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h2 className="text-2xl font-bold text-[#0B1F3A] dark:text-white">
            Puntos Seguros en Garupá
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            Comercios e instituciones adheridas donde podés pedir resguardo, cargar el celular o comunicarte con emergencias.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setFilter24h((v) => !v)}
            className={`min-h-[44px] rounded-xl px-4 py-2 text-sm font-semibold transition ${
              filter24h
                ? 'bg-[#0B1F3A] text-white dark:bg-[#12B8A6] dark:text-[#0B1F3A]'
                : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
            }`}
          >
            Solo 24 horas
          </button>
          <button
            type="button"
            onClick={findNearest}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#12B8A6] px-4 py-2 text-sm font-semibold text-[#0B1F3A] hover:bg-[#0fa393]"
          >
            <Compass className="h-4 w-4" />
            El más cercano
          </button>
        </div>
      </div>

      {gpsFeedback && (
        <p className="text-xs font-medium text-slate-600 dark:text-slate-300">{gpsFeedback}</p>
      )}

      {nearestPoint && (
        <div className="rounded-2xl border border-[#12B8A6]/40 bg-teal-50/70 p-5 dark:border-[#12B8A6]/30 dark:bg-teal-950/25">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="text-xs font-semibold text-[#0D9488] dark:text-[#12B8A6]">
                Punto Seguro más cercano · a {nearestPoint.distanceM} m
              </p>
              <h3 className="mt-1 text-lg font-bold text-[#0B1F3A] dark:text-white">
                {nearestPoint.name}
              </h3>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                {nearestPoint.address} · {nearestPoint.hours}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onNavigateRoute(
                    { lat: nearestPoint.lat, lng: nearestPoint.lng },
                    nearestPoint.name
                  )
                }
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#0B1F3A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#132f57] dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
              >
                <Navigation className="h-4 w-4" />
                Cómo llegar
              </button>
              <button
                type="button"
                onClick={() => setQrModalPoint(nearestPoint)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#0B1F3A] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <QrCode className="h-4 w-4" />
                Ver QR
              </button>
            </div>
          </div>
        </div>
      )}

      {sortedPoints.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          No hay Puntos Seguros cargados con ese filtro todavía.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {sortedPoints.map((sp) => (
            <article
              key={sp.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{sp.category}{sp.isFictitious ? ' · FICTICIO' : ''}</span>
                  <span className="font-mono tabular-nums">{sp.distanceM} m</span>
                </div>
                <h3 className="mt-1.5 text-base font-bold text-[#0B1F3A] dark:text-white">
                  {sp.name}
                </h3>
                <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                  <MapPin className="h-4 w-4 shrink-0 text-[#12B8A6]" />
                  <span>{sp.address}</span>
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                  <Clock className="h-4 w-4 shrink-0 text-slate-400" />
                  <span>{sp.hours}</span>
                </p>
              </div>

              <div className="mt-4 flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onNavigateRoute({ lat: sp.lat, lng: sp.lng }, sp.name)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0B1F3A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#132f57] dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <Navigation className="h-3.5 w-3.5" />
                  Cómo llegar
                </button>
                <button
                  type="button"
                  onClick={() => setQrModalPoint(sp)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-[#0B1F3A] hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  QR
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Commerce Adhesion Section */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-lg font-bold text-[#0B1F3A] dark:text-white">
              <Store className="h-5 w-5 text-[#12B8A6]" />
              Sumá tu comercio como Punto Seguro
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Comercios y locales de Garupá pueden solicitar su adhesión ingresando con Google.
            </p>
          </div>
          {!userEmail && (
            <button
              type="button"
              onClick={onSignInGoogle}
              className="min-h-[44px] rounded-xl bg-[#0B1F3A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#132f57] dark:bg-[#12B8A6] dark:text-[#0B1F3A] whitespace-nowrap shrink-0"
            >
              Ingresar con Google (Comercio)
            </button>
          )}
        </div>

        {userEmail && (
          <form onSubmit={submitCommerceRequest} className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Nombre del comercio o institución
              </label>
              <input
                type="text"
                required
                value={bizName}
                onChange={(e) => setBizName(e.target.value)}
                placeholder="Ej. Farmacia Garupá"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Rubro
              </label>
              <input
                type="text"
                required
                value={bizCategory}
                onChange={(e) => setBizCategory(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Dirección en Garupá
              </label>
              <input
                type="text"
                required
                value={bizAddress}
                onChange={(e) => setBizAddress(e.target.value)}
                placeholder="Ej. Av. Las Américas 540"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Horarios de atención
              </label>
              <input
                type="text"
                required
                value={bizHours}
                onChange={(e) => setBizHours(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-[#0B1F3A] dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div className="flex items-center gap-2 md:col-span-2">
              <input
                id="biz24h"
                type="checkbox"
                checked={biz24h}
                onChange={(e) => setBiz24h(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              <label htmlFor="biz24h" className="text-sm text-slate-700 dark:text-slate-300">
                Atiende las 24 horas
              </label>
            </div>
            <div className="md:col-span-2 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[48px] rounded-xl bg-[#12B8A6] px-6 py-2.5 text-sm font-semibold text-[#0B1F3A] hover:bg-[#0fa393] disabled:opacity-50"
              >
                {submitting ? 'Enviando...' : 'Enviar solicitud de adhesión'}
              </button>
              {submitMsg && (
                <span className="text-sm font-medium text-[#0D9488] dark:text-[#12B8A6]">
                  {submitMsg}
                </span>
              )}
            </div>
          </form>
        )}

        {commerceRequests.length > 0 && (userRole === 'comercio' || userRole === 'admin' || userRole === 'municipio') && (
          <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
            <h4 className="text-sm font-bold text-[#0B1F3A] dark:text-white">
              Estado de solicitudes ({commerceRequests.length})
            </h4>
            <div className="mt-2 space-y-2">
              {commerceRequests.slice(0, 6).map((req) => (
                <div
                  key={req.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs dark:bg-slate-800/70"
                >
                  <div>
                    <strong className="text-[#0B1F3A] dark:text-white">{req.businessName}</strong> ·{' '}
                    <span className="text-slate-600 dark:text-slate-300">{req.address}</span>
                  </div>
                  <span className="font-semibold capitalize text-[#0D9488] dark:text-[#12B8A6]">
                    {req.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {qrModalPoint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-[#0D9488] dark:text-[#12B8A6]">
                <ShieldCheck className="h-5 w-5" />
                <span className="text-xs font-bold uppercase tracking-wide">Punto Seguro</span>
              </div>
              <button
                type="button"
                onClick={() => setQrModalPoint(null)}
                aria-label="Cerrar código QR"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <h3 className="mt-2 text-lg font-bold text-[#0B1F3A] dark:text-white">
              {qrModalPoint.name}
            </h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {qrModalPoint.address} · {qrModalPoint.hours}
            </p>
            <div className="mt-4 inline-block rounded-2xl border border-slate-200 bg-white p-4">
              <QRCodeSVG
                value={`${window.location.origin}/?punto=${qrModalPoint.qrCodeId}`}
                size={180}
                bgColor="#FFFFFF"
                fgColor="#0B1F3A"
              />
            </div>
            <p className="mt-3 font-mono text-xs text-slate-500 dark:text-slate-400">
              Código: {qrModalPoint.qrCodeId}
            </p>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              Escaneá este QR en la vidriera del comercio para verificar su adhesión a Garupá Segura.
            </p>
            <button
              type="button"
              onClick={() => window.print()}
              className="mt-4 min-h-[44px] w-full rounded-xl bg-[#0B1F3A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#132f57] dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
            >
              Imprimir cartel QR
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
