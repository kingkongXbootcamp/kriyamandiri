import { createHmac, timingSafeEqual } from 'crypto';
import { cookies } from 'next/headers';

export const ADMIN_SESSION_COOKIE_NAME = 'kriyamandiri_admin_session';
const ADMIN_SESSION_TTL_MS = 8 * 60 * 60 * 1000; // Berlaku 8 jam

function getConfiguredAdminPassword(): string | null {
  const raw = process.env.ADMIN_PASSWORD;
  if (!raw || raw.trim().length === 0) {
    return null;
  }
  return raw.trim();
}

function digestSecret(value: string): Buffer {
  return createHmac('sha256', 'kriyamandiri-admin-password-salt').update(value).digest();
}

export function verifyAdminPasswordMatch(inputPassword: string): {
  valid: boolean;
  misconfigured?: boolean;
} {
  const expectedPassword = getConfiguredAdminPassword();
  if (!expectedPassword) {
    return { valid: false, misconfigured: true };
  }

  const cleanInput = String(inputPassword || '').trim();
  if (!cleanInput) {
    return { valid: false };
  }

  const inputDigest = digestSecret(cleanInput);
  const expectedDigest = digestSecret(expectedPassword);

  const isMatch = timingSafeEqual(inputDigest, expectedDigest);
  return { valid: isMatch };
}

function signSessionToken(userId: string, expiresAtMs: number, adminPassword: string): string {
  const signature = createHmac('sha256', adminPassword).update(`${userId}:${expiresAtMs}`).digest('hex');
  return `${expiresAtMs}.${signature}`;
}

export async function createAdminSessionCookie(userId: string): Promise<void> {
  const adminPassword = getConfiguredAdminPassword();
  if (!adminPassword) {
    throw new Error('ADMIN_PASSWORD belum diatur pada environment variable (.env.local / Vercel).');
  }

  const expiresAtMs = Date.now() + ADMIN_SESSION_TTL_MS;
  const token = signSessionToken(userId, expiresAtMs, adminPassword);
  const cookieStore = await cookies();

  cookieStore.set(ADMIN_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/admin',
    maxAge: Math.floor(ADMIN_SESSION_TTL_MS / 1000),
  });
}

export async function clearAdminSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ADMIN_SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/admin',
    maxAge: 0,
  });
}

export async function isAdminSessionUnlocked(userId: string): Promise<boolean> {
  const adminPassword = getConfiguredAdminPassword();
  if (!adminPassword) {
    return false;
  }

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  if (!rawToken) {
    return false;
  }

  const parts = rawToken.split('.');
  if (parts.length !== 2) {
    return false;
  }

  const [expiresAtStr, providedSignature] = parts;
  const expiresAtMs = Number(expiresAtStr);

  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    return false;
  }

  const expectedToken = signSessionToken(userId, expiresAtMs, adminPassword);
  const expectedSignature = expectedToken.split('.')[1] || '';

  const providedBuf = Buffer.from(providedSignature, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(providedBuf, expectedBuf);
}
