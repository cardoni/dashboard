import React, { useEffect, useState } from "react";
import { AlertTriangle, Delete, Lock, ShieldAlert, X } from "lucide-react";

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "danger" | "warning" | "default";
  requirePin?: boolean;
  pinLength?: number;
  loading?: boolean;
  error?: string | null;
  onConfirm: (payload: { pin?: string; confirmed: boolean }) => void | Promise<void>;
  onCancel: () => void;
}

const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "warning",
  requirePin = false,
  pinLength = 4,
  loading = false,
  error = null,
  onConfirm,
  onCancel,
}) => {
  const [pin, setPin] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPin("");
      setLocalError(null);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) {
        onCancel();
      } else if (requirePin && /^[0-9]$/.test(e.key) && !loading) {
        setLocalError(null);
        setPin((prev) => (prev.length < pinLength ? prev + e.key : prev));
      } else if (requirePin && e.key === "Backspace" && !loading) {
        setPin((prev) => prev.slice(0, -1));
      } else if (e.key === "Enter" && !loading) {
        if (!requirePin || pin.length === pinLength) {
          void onConfirm({ pin: requirePin ? pin : undefined, confirmed: true });
        } else {
          setLocalError(`Enter your ${pinLength}-digit PIN to continue.`);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, loading, requirePin, pin, pinLength, onCancel, onConfirm]);

  if (!open) return null;

  const displayError = error || localError;

  const handleDigit = (digit: string) => {
    if (loading) return;
    setLocalError(null);
    setPin((prev) => (prev.length < pinLength ? prev + digit : prev));
  };

  const handleBackspace = () => {
    if (loading) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleSubmit = () => {
    if (requirePin && pin.length < pinLength) {
      setLocalError(`Enter your ${pinLength}-digit PIN to continue.`);
      return;
    }
    setLocalError(null);
    void onConfirm({
      pin: requirePin ? pin : undefined,
      confirmed: true,
    });
  };

  const iconTone =
    variant === "danger"
      ? "bg-rose-500/15 text-rose-500 dark:text-rose-400 border-rose-500/30"
      : variant === "warning"
        ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
        : "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30";

  const confirmBtnTone =
    variant === "danger"
      ? "bg-rose-600 hover:bg-rose-500 text-white shadow-sm shadow-rose-600/30"
      : variant === "warning"
        ? "bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold"
        : "bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm shadow-indigo-600/30";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/75 backdrop-blur-sm animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={() => {
        if (!loading) onCancel();
      }}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 shadow-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl border flex items-center justify-center flex-shrink-0 ${iconTone}`}
            >
              {requirePin ? (
                <Lock className="w-5 h-5" />
              ) : variant === "danger" ? (
                <ShieldAlert className="w-5 h-5" />
              ) : (
                <AlertTriangle className="w-5 h-5" />
              )}
            </div>
            <div>
              <h2
                id="confirm-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                {title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {requirePin && (
          <div className="mt-5">
            {/* PIN Dots */}
            <div
              className="flex items-center justify-center gap-3 mb-4"
              aria-label={`PIN entry, ${pin.length} of ${pinLength} digits entered`}
            >
              {Array.from({ length: pinLength }).map((_, idx) => {
                const filled = idx < pin.length;
                return (
                  <div
                    key={idx}
                    className={`w-11 h-12 rounded-xl border flex items-center justify-center transition-all ${
                      filled
                        ? "border-indigo-500 bg-indigo-500/15"
                        : "border-slate-300 dark:border-white/15 bg-slate-100/70 dark:bg-white/[0.04]"
                    }`}
                  >
                    <span
                      className={`w-3 h-3 rounded-full transition-transform ${
                        filled
                          ? "bg-indigo-500 dark:bg-indigo-400 scale-100"
                          : "bg-slate-300 dark:bg-slate-700 scale-75"
                      }`}
                    />
                  </div>
                );
              })}
            </div>

            {/* Numeric Keypad */}
            <div className="grid grid-cols-3 gap-2">
              {KEYPAD_DIGITS.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDigit(digit)}
                  className="h-11 rounded-xl text-base font-semibold tabular-nums bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.07] transition-colors active:scale-95"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                disabled={loading}
                onClick={() => setPin("")}
                className="h-11 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.04] dark:hover:bg-white/[0.09] text-slate-600 dark:text-slate-400 border border-slate-200/80 dark:border-white/[0.07] transition-colors"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDigit("0")}
                className="h-11 rounded-xl text-base font-semibold tabular-nums bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.07] transition-colors active:scale-95"
              >
                0
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleBackspace}
                aria-label="Backspace"
                className="h-11 rounded-xl flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.04] dark:hover:bg-white/[0.09] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.07] transition-colors"
              >
                <Delete className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {displayError && (
          <div
            role="alert"
            className="mt-4 px-3 py-2 rounded-xl text-xs font-medium bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300"
          >
            {displayError}
          </div>
        )}

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading || (requirePin && pin.length < pinLength)}
            onClick={handleSubmit}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-all disabled:opacity-45 disabled:cursor-not-allowed ${confirmBtnTone}`}
          >
            {loading ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
