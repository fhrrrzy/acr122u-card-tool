import { createContext, useCallback, useContext, useRef, useState } from "react";
import { Alert, AlertDialog, Button } from "@heroui/react";

export const ErrorBox = ({ error }) =>
  error ? (
    <Alert status="danger" className="mt-3">
      <Alert.Indicator />
      <Alert.Content><Alert.Title>Something went wrong</Alert.Title><Alert.Description>{error}</Alert.Description></Alert.Content>
    </Alert>
  ) : null;

export const Note = ({ title, children, status = "warning", className = "mt-3" }) => (
  <Alert status={status} className={className}>
    <Alert.Indicator />
    <Alert.Content><Alert.Title>{title}</Alert.Title>{children && <Alert.Description>{children}</Alert.Description>}</Alert.Content>
  </Alert>
);

/** Friendly empty state: say what is missing and what to do next. */
export const Empty = ({ title, children, action }) => (
  <div className="flex flex-col items-center gap-2 py-10 text-center">
    <p className="font-medium">{title}</p>
    <p className="text-muted text-sm max-w-md">{children}</p>
    {action}
  </div>
);

/**
 * Confirmation for anything destructive. Names exactly what will be affected.
 * The confirm button stays pending while the action runs; the dialog closes when it resolves.
 */
export function ConfirmDialog({ open, onOpenChange, title, children, confirmLabel, status = "danger", onConfirm, pending, confirmDisabled = false }) {
  return (
    <AlertDialog.Backdrop isOpen={open} onOpenChange={onOpenChange}>
      <AlertDialog.Container>
        <AlertDialog.Dialog className="sm:max-w-[460px]">
          <AlertDialog.Header>
            <AlertDialog.Icon status={status} />
            <AlertDialog.Heading>{title}</AlertDialog.Heading>
          </AlertDialog.Header>
          <AlertDialog.Body><div className="flex flex-col gap-2 text-sm">{children}</div></AlertDialog.Body>
          <AlertDialog.Footer>
            <Button slot="close" variant="tertiary" isDisabled={pending}>Cancel</Button>
            <Button variant={status === "danger" ? "danger" : "primary"} isPending={pending} isDisabled={confirmDisabled} onPress={onConfirm}>{confirmLabel}</Button>
          </AlertDialog.Footer>
        </AlertDialog.Dialog>
      </AlertDialog.Container>
    </AlertDialog.Backdrop>
  );
}

export const when = (ts) => (ts ? new Date(ts * 1000).toLocaleString() : "");
export const Step = ({ n, title, children, done }) => (
  <div className="flex items-baseline gap-2">
    <span className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done ? "bg-success text-success-foreground" : "bg-default"}`}>{done ? "✓" : n}</span>
    <span className="font-medium">{title}</span>{children}
  </div>
);

const ToastCtx = createContext(() => {});
export const useToast = () => useContext(ToastCtx);

/** Small status message in the corner, e.g. “Saved ‘Office door’”. Disappears by itself. */
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState(null);
  const timer = useRef();
  const notify = useCallback((text) => {
    setMsg(text); clearTimeout(timer.current); timer.current = setTimeout(() => setMsg(null), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={notify}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-50">
        {msg && <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-border bg-overlay px-4 py-3 text-sm shadow-lg">
          <span className="text-success" aria-hidden>✓</span>{msg}
          <button onClick={() => setMsg(null)} aria-label="Dismiss" className="ml-2 text-muted hover:text-foreground">×</button></div>}
      </div>
    </ToastCtx.Provider>
  );
}
