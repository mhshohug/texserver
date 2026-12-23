import React from "react";
import { AlertTriangle, BookOpen, Loader2, X } from "lucide-react";

interface ConfirmActionModalProps {
  isOpen: boolean;
  isProcessing: boolean;
  variant: "danger" | "primary";
  title: string;
  description: string;
  details: Array<{ label: string; value: string }>;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  isOpen,
  isProcessing,
  variant,
  title,
  description,
  details,
  confirmLabel,
  onCancel,
  onConfirm,
}) => {
  if (!isOpen) return null;

  const isDanger = variant === "danger";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/50 backdrop-blur-xs"
    >
      <div className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-xl w-full sm:max-w-md overflow-hidden shadow-xl">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {isDanger ? (
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0" aria-hidden="true" />
            ) : (
              <BookOpen className="w-5 h-5 text-teal-700 shrink-0" aria-hidden="true" />
            )}
            <h2
              id="confirm-action-title"
              className="text-base font-bold text-slate-900 font-display"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={isProcessing}
            aria-label="বন্ধ করুন"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer disabled:opacity-40 -mr-2"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm text-slate-700">
          <p className="leading-relaxed">{description}</p>

          {details.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-1.5 text-xs">
              {details.map((d) => (
                <div key={d.label} className="flex justify-between gap-3">
                  <span className="text-slate-500">{d.label}</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {d.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={isProcessing}
            className="min-h-[44px] px-4 py-2.5 text-sm sm:text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl sm:rounded-lg transition-colors cursor-pointer disabled:opacity-50"
          >
            বাতিল করুন
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isProcessing}
            className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm sm:text-xs font-semibold text-white rounded-xl sm:rounded-lg transition-colors cursor-pointer disabled:opacity-60 ${
              isDanger
                ? "bg-red-600 hover:bg-red-700"
                : "bg-teal-700 hover:bg-teal-800"
            }`}
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>অপেক্ষা করুন...</span>
              </>
            ) : (
              <span>{confirmLabel}</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
