'use client';

import React from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import { ToastMessage } from '@/types/lidar';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2">
      {toasts.map((toast) => {
        const iconMap = {
          success: <CheckCircle2 className="h-5 w-5 text-emerald-400" />,
          error: <AlertCircle className="h-5 w-5 text-rose-400" />,
          warning: <AlertTriangle className="h-5 w-5 text-amber-400" />,
          info: <Info className="h-5 w-5 text-cyan-400" />,
        };
        const borderMap = {
          success: 'border-emerald-500/40',
          error: 'border-rose-500/40',
          warning: 'border-amber-500/40',
          info: 'border-cyan-500/40',
        };

        return (
          <div
            key={toast.id}
            className={`flex items-start gap-3 rounded-xl border ${borderMap[toast.type]} bg-slate-900/95 p-3.5 text-slate-100 shadow-2xl backdrop-blur`}
          >
            <div className="mt-0.5 shrink-0">{iconMap[toast.type]}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{toast.title}</p>
              <p className="mt-0.5 text-xs text-slate-300 break-words">{toast.message}</p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              aria-label="Dismiss notification"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
