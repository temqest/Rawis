import crypto from 'node:crypto';
import { cookies } from 'next/headers';

export const SESSION_COOKIE_NAME = 'rawi_session';
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

export interface OperatorSession {
  email: string;
  role: 'operator';
  exp: number;
}

function getSessionSecret(): string {
  if (process.env.RAWI_SESSION_SECRET && process.env.RAWI_SESSION_SECRET.length >= 16) {
    return process.env.RAWI_SESSION_SECRET;
  }
  if (process.env.NODE_ENV === 'production') {
    // Fallback derived from service key or fixed warning secret if not explicitly set
    return process.env.SUPABASE_SERVICE_ROLE_KEY || 'rawi-bicol-prod-fallback-secret-key';
  }
  return 'rawi-bicol-local-dev-session-secret';
}

export function getConfiguredCredentials(): { email: string; password: string; isDevDefault: boolean } {
  const envEmail = process.env.RAWI_OPERATOR_EMAIL?.trim();
  const envPassword = process.env.RAWI_OPERATOR_PASSWORD;
  if (envEmail && envPassword) {
    return { email: envEmail.toLowerCase(), password: envPassword, isDevDefault: false };
  }
  return {
    email: 'operator@rawi.local',
    password: 'bicol-dev-2026',
    isDevDefault: true,
  };
}

function timingSafeEqualString(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) {
    // Constant-time dummy comparison to avoid leaking length via early return
    crypto.timingSafeEqual(aBuf, aBuf);
    return false;
  }
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export function verifyOperatorCredentials(email: string, password: string): boolean {
  const configured = getConfiguredCredentials();
  const normalizedEmail = email.trim().toLowerCase();
  const emailMatch = timingSafeEqualString(normalizedEmail, configured.email);
  const passwordMatch = timingSafeEqualString(password, configured.password);
  return emailMatch && passwordMatch;
}

function signPayload(encodedPayload: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
}

export function createSessionToken(email: string): string {
  const payload: OperatorSession = {
    email: email.trim().toLowerCase(),
    role: 'operator',
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signPayload(encoded);
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): OperatorSession | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = signPayload(encoded);
  if (!timingSafeEqualString(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OperatorSession;
    if (!parsed || typeof parsed.email !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function getServerSession(): Promise<OperatorSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}
