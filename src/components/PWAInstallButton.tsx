import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showManualHint, setShowManualHint] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#12B8A6] px-4 py-2 text-sm font-semibold text-[#0B1F3A] shadow-sm transition hover:bg-[#0fa393] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#12B8A6] whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" aria-hidden="true" />
        <span>{compact ? 'Instalar' : 'Instalar app'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-[#0B1F3A] transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
        >
          <Smartphone className="h-4 w-4 text-[#12B8A6]" aria-hidden="true" />
          <span>Instalar en iPhone</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-lg font-bold text-[#0B1F3A] dark:text-white">
                  Instalá Garupá Segura en iOS
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Cerrar guía de instalación"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                <li>1. Tocá el botón <strong>Compartir</strong> en la barra inferior de Safari.</li>
                <li>2. Deslizá hacia abajo y elegí <strong>Agregar a inicio</strong>.</li>
                <li>3. Confirmá tocando <strong>Agregar</strong> arriba a la derecha.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 min-h-[48px] w-full rounded-xl bg-[#0B1F3A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132f57] dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowManualHint(true)}
        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-[#0B1F3A] transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4 text-[#12B8A6]" aria-hidden="true" />
        <span>{compact ? 'App PWA' : 'Instalar PWA'}</span>
      </button>

      {showManualHint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-bold text-[#0B1F3A] dark:text-white">
                Instalá Garupá Segura
              </h3>
              <button
                type="button"
                onClick={() => setShowManualHint(false)}
                aria-label="Cerrar"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              Abrí el menú del navegador (tres puntos arriba a la derecha) y elegí{' '}
              <strong>Instalar aplicación</strong> o <strong>Agregar a la pantalla principal</strong>{' '}
              para usarla sin navegador y con soporte offline.
            </p>
            <button
              type="button"
              onClick={() => setShowManualHint(false)}
              className="mt-5 min-h-[48px] w-full rounded-xl bg-[#0B1F3A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132f57] dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </>
  );
};
