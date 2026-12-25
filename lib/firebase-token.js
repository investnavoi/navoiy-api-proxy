/* Firebase ID token tekshiruvi — xizmat kaliti kerak emas, Google'ning ochiq kalitlari yetarli.
   https://firebase.google.com/docs/auth/admin/verify-id-tokens#verify_id_tokens_using_a_third-party_jwt_library */
import { createPublicKey, verify } from 'node:crypto';

const PROJECT_ID = 'invest-nav-7bc47';
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const CLOCK_SKEW_SEC = 60;
const KEYS_TTL_MS = 60 * 60 * 1000;

let cache = { keys: [], loadedAt: 0 };

async function findKey(kid) {
  const isFresh = Date.now() - cache.loadedAt < KEYS_TTL_MS;
  const cached = isFresh && cache.keys.find((k) => k.kid === kid);
  if (cached) return cached;
  const response = await fetch(KEYS_URL, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Google kalitlari olinmadi (' + response.status + ')');
  cache = { keys: (await response.json()).keys || [], loadedAt: Date.now() };
  return cache.keys.find((k) => k.kid === kid) || null;
}

function decode(part) {
  try { return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) || {}; } catch (e) { return {}; }
}

/* To'g'ri token bo'lsa ichidagi ma'lumotni, aks holda null qaytaradi */
export async function readFirebaseToken(token, now = Date.now()) {
  const parts = typeof token === 'string' && token.length < 8192 ? token.split('.') : [];
  if (parts.length !== 3) return null;
  const header = decode(parts[0]);
  const claims = decode(parts[1]);
  const nowSec = now / 1000;
  const isExpected = header.alg === 'RS256' && typeof header.kid === 'string'
    && claims.aud === PROJECT_ID && claims.iss === 'https://securetoken.google.com/' + PROJECT_ID
    && typeof claims.sub === 'string' && claims.sub !== ''
    && claims.exp > nowSec && claims.iat <= nowSec + CLOCK_SKEW_SEC;
  if (!isExpected) return null;
  const jwk = await findKey(header.kid);
  if (!jwk) return null;
  const isSigned = verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]),
    createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(parts[2], 'base64url'));
  return isSigned ? claims : null;
}
