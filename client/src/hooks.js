import { useCallback, useEffect, useRef, useState } from 'react';

/** Data loader with loading / error state and reload. */
export function useFetch(fn, deps = []) {
  const [state, set] = useState({ data: null, meta: null, loading: true, error: null });
  const seq = useRef(0);
  const load = useCallback(async () => {
    const id = ++seq.current;
    set((s) => ({ ...s, loading: true, error: null }));
    try { const r = await fn(); if (id === seq.current) set({ data: r?.data ?? r, meta: r?.meta ?? null, loading: false, error: null }); }
    catch (e) { if (id === seq.current) set((s) => ({ ...s, loading: false, error: e })); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load };
}
export function useDebounced(v, ms = 300) {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}
export function useTitle(t) { useEffect(() => { document.title = `${t} · Eiko Media CRM`; }, [t]); }
