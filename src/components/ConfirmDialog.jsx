import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

const ConfirmContext = createContext(() => {});

// confirm({ title, message, confirmLabel, onConfirm }) — onConfirm may be async.
// The dialog stays open while it runs and shows the error if it fails.
export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null);
  const confirm = useCallback((options) => setRequest({ ...options, key: Date.now() }), []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && <ConfirmDialog key={request.key} {...request} onClose={() => setRequest(null)} />}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmContext);
}

function ConfirmDialog({ title, message, confirmLabel = "Delete", onConfirm, onClose }) {
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Capture phase, so Escape / arrows don't also reach the modal underneath
  useEffect(() => {
    function onKey(e) {
      if (!["Escape", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.stopPropagation();
      if (e.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onClose]);

  async function run() {
    setError("");
    if (!navigator.onLine) return setError("You're offline. Reconnect, then try again.");
    setBusy(true);
    try {
      await onConfirm();
      onClose();
    } catch (e) {
      console.error(e);
      setError(e.message || "Something went wrong. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 p-4">
      <div role="alertdialog" aria-modal="true" aria-label={title} className="w-full max-w-sm rounded-2xl border border-border bg-surface p-5 text-ink shadow-2xl">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: "rgba(242,84,91,0.15)" }}>
            <AlertTriangle className="h-4 w-4" style={{ color: "var(--color-coral)" }} />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold">{title}</h2>
            <p className="mt-1 break-words text-sm text-ink-muted">{message}</p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={agreed}
          disabled={busy}
          onClick={() => setAgreed((a) => !a)}
          className="mt-4 flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-surface-2 px-3.5 py-3 text-left text-sm"
        >
          <span>I understand this can't be undone</span>
          <span className="relative h-6 w-11 shrink-0 rounded-full transition-colors" style={{ backgroundColor: agreed ? "var(--color-coral)" : "var(--color-ink-faint)" }}>
            <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform" style={{ transform: agreed ? "translateX(20px)" : "none" }} />
          </span>
        </button>

        {error && <p className="mt-3 text-xs" style={{ color: "var(--color-coral)" }}>{error}</p>}

        <div className="mt-4 flex gap-2">
          <button type="button" autoFocus onClick={onClose} disabled={busy} className="flex-1 rounded-lg border border-border py-2.5 text-sm font-semibold text-ink-muted disabled:opacity-50">
            Cancel
          </button>
          <button
            type="button"
            onClick={run}
            disabled={!agreed || busy}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            style={{ backgroundColor: "var(--color-coral)" }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {busy ? "Deleting…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
