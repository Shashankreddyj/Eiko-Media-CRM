// Browser-mode configuration (replaces server/config.js)
const loc = globalThis.location;
const base = loc ? `${loc.origin}${loc.pathname}`.replace(/\/$/, '').replace(/\/index\.html$/, '') : 'http://localhost';
const sha = (s) => {
  const K = new Uint32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
  const d = new TextEncoder().encode(s); const l = d.length; const n = ((l + 9 + 63) >> 6) << 6; const m = new Uint8Array(n); m.set(d); m[l] = 0x80;
  new DataView(m.buffer).setUint32(n - 4, l * 8, false); new DataView(m.buffer).setUint32(n - 8, Math.floor((l * 8) / 4294967296), false);
  const H = new Uint32Array([0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19]); const w = new Uint32Array(64);
  const r = (x, k) => (x >>> k) | (x << (32 - k));
  for (let o = 0; o < n; o += 64) {
    const v = new DataView(m.buffer, o, 64); for (let i = 0; i < 16; i++) w[i] = v.getUint32(i * 4, false);
    for (let i = 16; i < 64; i++) { const s0 = r(w[i-15], 7) ^ r(w[i-15], 18) ^ (w[i-15] >>> 3), s1 = r(w[i-2], 17) ^ r(w[i-2], 19) ^ (w[i-2] >>> 10); w[i] = (w[i-16] + s0 + w[i-7] + s1) | 0; }
    let [a, b, c, dd, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) { const S1 = r(e, 6) ^ r(e, 11) ^ r(e, 25), ch = (e & f) ^ (~e & g), t1 = (h + S1 + ch + K[i] + w[i]) | 0, S0 = r(a, 2) ^ r(a, 13) ^ r(a, 22), mj = (a & b) ^ (a & c) ^ (b & c), t2 = (S0 + mj) | 0; h = g; g = f; f = e; e = (dd + t1) | 0; dd = c; c = b; b = a; a = (t1 + t2) | 0; }
    H[0] += a; H[1] += b; H[2] += c; H[3] += dd; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map((x) => x.toString(16).padStart(8, '0')).join('');
};
export const sha256 = sha;
export const randomToken = (bytes = 32) => { const a = crypto.getRandomValues(new Uint8Array(bytes)); let s = ''; for (const x of a) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
export const config = {
  env: 'browser', isProd: false, isTest: false, port: 0, appUrl: base, frontendUrl: base, corsOrigins: [], uploadDir: '/uploads', maxUploadMb: 10,
  bcryptRounds: 10, sessionIdleMinutes: 24 * 60, sessionMaxHours: 24 * 30, cookieSecure: false, rateLimit: { loginMax: 1000, apiMax: 100000, disabled: true },
  bootstrap: { email: '', password: '', name: 'Admin' }, smtp: {}, logLevel: 'error',
  // Lead module: provider keys live only in this browser's localStorage (entered by the user in Lead Intelligence -> Scoring & providers).
  leads: {
    get jinaKey() { return readKeys().jina || ''; }, get anthropicKey() { return readKeys().anthropic || ''; }, braveKey: '', hunterKey: '',
    anthropicModel: 'claude-sonnet-5-5', monthlyCallBudget: 2000, costCents: {}, fetchTimeoutMs: 14000, maxPageBytes: 1500000, concurrency: 4, maxLeadsPerSearch: 50,
    userAgent: 'EikoMediaResearchBot/1.0', allowPrivateNetworks: false,
  },
};
export const KEYS_STORE = 'eiko_leads_keys';
function readKeys() { try { return JSON.parse(localStorage.getItem(KEYS_STORE) || '{}'); } catch { return {}; } }
