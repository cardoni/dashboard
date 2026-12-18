import { useEffect, useRef, useState } from "react";
import { Delete, LockKeyhole } from "lucide-react";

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

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  requirePin = false,
  pinLength,
  loading,
  error,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const sending = useRef(false);
  const [pin, setPin] = useState("");
  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    setPin("");
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    return () => dialog.close?.();
  }, [open]);
  if (!open) return null;

  const max = pinLength ?? 12;
  const valid = !requirePin || pin.length >= (pinLength ?? 4);
  return (
    <dialog
      ref={ref}
      aria-labelledby="action-title"
      className="approval"
      onCancel={(event) => {
        event.preventDefault();
        if (!loading) onCancel();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!valid || sending.current || loading) return;
          sending.current = true;
          setPin("");
          try {
            await onConfirm({ pin: requirePin ? pin : undefined, confirmed: true });
          } finally {
            sending.current = false;
          }
        }}
      >
        <LockKeyhole color="var(--accent)" />
        <h2 id="action-title">{title}</h2>
        <p>{description}</p>
        {requirePin && (
          <>
            {import.meta.env.MODE === "showcase" && (
              <p>
                Use the demo PIN <strong>1234</strong>. Keep your own PIN private.
              </p>
            )}
            <input
              autoFocus
              aria-label="Security PIN"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              placeholder="PIN"
              value={pin}
              maxLength={max}
              disabled={loading}
              onChange={(e) => setPin(e.target.value.replace(/[^0-9]/g, ""))}
            />
            <div className="pinpad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "Clear", "0", "Backspace"].map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={loading}
                  aria-label={d}
                  onClick={() =>
                    setPin((prev) =>
                      d === "Clear" ? "" : d === "Backspace" ? prev.slice(0, -1) : (prev + d).slice(0, max),
                    )
                  }
                >
                  {d === "Backspace" ? <Delete size={18} /> : d}
                </button>
              ))}
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={loading} onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="submit" disabled={!valid || loading}>
            {loading ? "Working…" : confirmLabel}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
