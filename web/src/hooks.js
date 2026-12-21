import { useEffect, useRef, useState } from "react";
import { api } from "./api";

/** Run an async action with pending/error state. */
export function useAction(fn) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const run = async (...a) => {
    setPending(true); setError(null);
    try { return await fn(...a); }
    catch (e) { setError(e.message); }
    finally { setPending(false); }
  };
  return [run, pending, error];
}

/** Poll reader/card status every `ms` (paused while the tab is hidden). */
export function useStatus(ms = 1500) {
  const [state, setState] = useState({ readers: [], card: null, busy: false, offline: false, loaded: false });
  const inflight = useRef(false);
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (stop || inflight.current || document.hidden) return;
      inflight.current = true;
      try {
        const r = await api("status");
        if (!stop) setState((s) => r.busy ? { ...s, busy: true, progress: r.progress, offline: false, loaded: true, updatedAt: Date.now() }
          : { readers: r.readers, card: r.card, busy: false, offline: false, error: null, loaded: true, updatedAt: Date.now() });
      } catch (e) {
        if (!stop) setState((s) => e.offline ? { ...s, offline: true, error: null, loaded: true }
          : { ...s, offline: false, error: e.message, readers: [], card: null, loaded: true });
      } finally { inflight.current = false; }
    };
    tick();
    const t = setInterval(tick, ms);
    document.addEventListener("visibilitychange", tick);
    return () => { stop = true; clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [ms]);
  return state;
}

/** Boolean persisted in localStorage. */
export function usePersisted(key, initial) {
  const [v, setV] = useState(() => { try { return JSON.parse(localStorage.getItem(key)) ?? initial; } catch { return initial; } });
  const set = (x) => { setV(x); localStorage.setItem(key, JSON.stringify(x)); };
  return [v, set];
}
