import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { get, post, setCsrf, setToken, TOKEN_MODE } from './api.js';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, org: null });
  const refresh = useCallback(async () => {
    try { const r = await get('/auth/me'); setCsrf(r.data.csrfToken); setState({ loading: false, user: r.data.user, org: r.data.organization }); }
    catch { setToken(null); setCsrf(null); setState({ loading: false, user: null, org: null }); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => { const h = () => setState({ loading: false, user: null, org: null }); window.addEventListener('eiko:unauthorized', h); return () => window.removeEventListener('eiko:unauthorized', h); }, []);
  const login = async (email, password) => { const r = await post('/auth/login', { email, password, tokenAuth: TOKEN_MODE || undefined }); setToken(r.data.token); setCsrf(r.data.csrfToken); await refresh(); };
  const logout = async () => { try { await post('/auth/logout'); } finally { setToken(null); setCsrf(null); setState({ loading: false, user: null, org: null }); } };
  const can = (p) => !!state.user && (state.user.permissions.includes('*') || state.user.permissions.includes(p));
  const isClient = !!state.user?.org_id;
  return <Ctx.Provider value={{ ...state, login, logout, can, isClient, refresh }}>{children}</Ctx.Provider>;
}
