import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Ocurrió un error inesperado.' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F7F9FC] p-6 dark:bg-[#071324]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3 text-[#E5484D]">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h2 className="text-lg font-bold text-[#0B1F3A] dark:text-white">
                Algo salió mal
              </h2>
            </div>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
              No pudimos completar esta operación. Si el problema persiste, recargá la aplicación.
            </p>
            <p className="mt-2 rounded-lg bg-slate-100 p-2.5 font-mono text-xs text-slate-600 break-words dark:bg-slate-800 dark:text-slate-400">
              {this.state.message.slice(0, 220)}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#0B1F3A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#132f57] dark:bg-[#12B8A6] dark:text-[#0B1F3A]"
            >
              <RotateCcw className="h-4 w-4" />
              Recargar Garupá Segura
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
