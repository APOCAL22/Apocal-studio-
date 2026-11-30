import crypto from 'node:crypto';
import type express from 'express';
import { defaultStorage, loadDb, saveDb, type StudioDatabase } from './storage.ts';

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const SESSION_COOKIE_NAME = 'apocal_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const revokedTokenIds = new Set<string>();

function getSessionSecret(): string {
  const envSecret = process.env.APOCAL_SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_SESSION_SECRET;
}

export function isEnvPasscodeConfigured(): boolean {
  const pass = process.env.APOCAL_ADMIN_PASSCODE?.trim();
  return Boolean(pass && pass.length > 0);
}

export function isAuthConfigured(db?: StudioDatabase): boolean {
  if (isEnvPasscodeConfigured()) return true;
  const targetDb = db ?? loadDb();
  return Boolean(targetDb.auth?.passcodeHash && targetDb.auth?.passcodeSalt);
}

function sha256Buffer(input: string): Buffer {
  return crypto.createHash('sha256').update(input, 'utf-8').digest();
}

export function verifyOwnerPasscode(passcode: string, db?: StudioDatabase): boolean {
  const candidate = passcode.trim();
  if (!candidate) return false;

  const envPass = process.env.APOCAL_ADMIN_PASSCODE?.trim();
  if (envPass) {
    return crypto.timingSafeEqual(sha256Buffer(candidate), sha256Buffer(envPass));
  }

  const targetDb = db ?? loadDb();
  const auth = targetDb.auth;
  if (!auth?.passcodeHash || !auth?.passcodeSalt) {
    return false;
  }

  const expected = Buffer.from(auth.passcodeHash, 'hex');
  const derived = crypto.scryptSync(candidate, auth.passcodeSalt, 64);
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

export async function claimInitialOwnerPasscode(passcode: string): Promise<void> {
  const clean = passcode.trim();
  if (clean.length < 6 || clean.length > 128) {
    throw new Error('Kode sandi pemilik harus terdiri dari 6 sampai 128 karakter.');
  }

  await defaultStorage.withLock(() => {
    const db = loadDb();
    if (isAuthConfigured(db)) {
      throw new Error('Kode sandi pemilik sudah dikonfigurasi dan tidak dapat diatur ulang secara publik.');
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(clean, salt, 64).toString('hex');
    db.auth = {
      passcodeHash: hash,
      passcodeSalt: salt,
      updatedAt: new Date().toISOString(),
    };
    saveDb(db);
  });
}

export interface SessionPayload {
  sid: string;
  iat: number;
  exp: number;
}

export function issueSessionToken(): { token: string; expiresAt: number } {
  const now = Date.now();
  const payload: SessionPayload = {
    sid: crypto.randomBytes(12).toString('hex'),
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return {
    token: `${encoded}.${sig}`,
    expiresAt: payload.exp,
  };
}

export function verifySessionToken(token: string | undefined): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as Partial<SessionPayload>;
    if (
      typeof parsed.sid !== 'string' ||
      typeof parsed.exp !== 'number' ||
      typeof parsed.iat !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) {
      return null;
    }
    if (revokedTokenIds.has(parsed.sid)) {
      return null;
    }
    return parsed as SessionPayload;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string | undefined): void {
  const payload = verifySessionToken(token);
  if (payload) {
    revokedTokenIds.add(payload.sid);
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractTokenFromRequest(req: express.Request): string | undefined {
  const authHeader = req.get('authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const cookies = parseCookies(req.get('cookie'));
  return cookies[SESSION_COOKIE_NAME];
}

export function isHttpsRequest(req: express.Request): boolean {
  if (req.secure) return true;
  const proto = req.get('x-forwarded-proto') || '';
  return proto.split(',')[0].trim().toLowerCase() === 'https';
}

export function setSessionCookie(req: express.Request, res: express.Response, token: string): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    'HttpOnly',
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: express.Request, res: express.Response): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    isHttps ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function requireAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  if (!isAuthConfigured()) {
    res.status(401).json({
      error: 'Autentikasi pemilik belum diaktifkan. Silakan atur kode sandi pemilik terlebih dahulu.',
      requiresSetup: true,
    });
    return;
  }

  const token = extractTokenFromRequest(req);
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({
      error: 'Sesi tidak valid atau telah berakhir. Silakan masuk dengan kode sandi pemilik.',
    });
    return;
  }
  next();
}

function normalizeHost(rawHost: string): string {
  return rawHost
    .trim()
    .toLowerCase()
    .replace(/^127\.0\.0\.1(:|$)/, 'localhost$1')
    .replace(/^\[::1\](:|$)/, 'localhost$1');
}

export function isSameOriginUrl(rawUrl: string, expectedHostHeader: string | undefined): boolean {
  if (!expectedHostHeader) return false;
  try {
    const parsed = new URL(rawUrl);
    const actual = normalizeHost(parsed.host);
    const expected = normalizeHost(expectedHostHeader.split(',')[0]);
    return actual === expected;
  } catch {
    return false;
  }
}

export function requireOriginAndCsrf(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }

  const expectedHost = req.get('x-forwarded-host') || req.get('host');
  const origin = req.get('origin');
  const referer = req.get('referer');

  if (origin && !isSameOriginUrl(origin, expectedHost)) {
    res.status(403).json({ error: 'Permintaan lintas-origin (Origin tidak cocok) ditolak.' });
    return;
  }

  if (!origin && referer && !isSameOriginUrl(referer, expectedHost)) {
    res.status(403).json({ error: 'Permintaan lintas-origin (Referer tidak cocok) ditolak.' });
    return;
  }

  const hasBearer = Boolean((req.get('authorization') || '').startsWith('Bearer '));
  const hasCsrfHeader = req.get('x-requested-with') === 'ApocalStudio';

  if (!hasBearer && !hasCsrfHeader) {
    res.status(403).json({ error: 'Verifikasi CSRF gagal: header X-Requested-With tidak ditemukan.' });
    return;
  }

  next();
}

export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();

  check(key: string, maxRequests: number, windowMs: number, now = Date.now()): {
    allowed: boolean;
    retryAfterSec: number;
    remaining: number;
  } {
    const cutoff = now - windowMs;
    const prev = this.hits.get(key) ?? [];
    const active = prev.filter((ts) => ts > cutoff);

    if (active.length >= maxRequests) {
      const oldest = active[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      this.hits.set(key, active);
      return { allowed: false, retryAfterSec, remaining: 0 };
    }

    active.push(now);
    this.hits.set(key, active);
    return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, maxRequests - active.length) };
  }
}

const globalRateLimiter = new SlidingWindowRateLimiter();

export function rateLimit(bucket: string, maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const ip = (req.ip || req.socket.remoteAddress || 'unknown').trim();
    const result = globalRateLimiter.check(`${bucket}:${ip}`, maxRequests, windowMs);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        error: `Terlalu banyak permintaan pada fitur ini. Coba lagi dalam ${result.retryAfterSec} detik.`,
      });
      return;
    }
    next();
  };
}
