import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { RoleId } from '../shared/types.ts';

const SESSION_COOKIE = 'webintent_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const secret = process.env.WEBINTENT_JWT_SECRET ?? randomBytes(32).toString('base64url');
const ROLE_IDS: RoleId[] = ['admin', 'finance_lead', 'ops_analyst', 'viewer'];

declare global {
  namespace Express {
    interface Request {
      actorRole?: RoleId;
    }
  }
}

interface SessionClaims {
  sub: string;
  role: RoleId;
  iat: number;
  exp: number;
}

function sign(value: string): string {
  return createHmac('sha256', secret).update(value).digest('base64url');
}

function encode(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function isRoleId(value: unknown): value is RoleId {
  return typeof value === 'string' && ROLE_IDS.includes(value as RoleId);
}

function getCookie(req: Request): string | undefined {
  const cookie = req.header('cookie');
  if (!cookie) return undefined;
  const pair = cookie.split(';').map((part) => part.trim()).find((part) =>
    part.startsWith(`${SESSION_COOKIE}=`)
  );
  return pair?.slice(SESSION_COOKIE.length + 1);
}

export function isDemoAuthEnabled(): boolean {
  return process.env.DEMO_AUTH_ENABLED === 'true' ||
    (process.env.DEMO_AUTH_ENABLED === undefined && process.env.NODE_ENV !== 'production');
}

export function verifyRolePassword(role: RoleId, password: string): boolean {
  const configuredPassword = process.env[`WEBINTENT_PASSWORD_${role.toUpperCase()}`];
  const expectedPassword =
    configuredPassword ?? (process.env.NODE_ENV === 'production' ? undefined : `demo-${role}`);
  if (!expectedPassword) return false;
  const expected = Buffer.from(expectedPassword);
  const provided = Buffer.from(password);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

export function createSessionToken(role: RoleId): string {
  const now = Math.floor(Date.now() / 1000);
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({
    sub: role,
    role,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  } satisfies SessionClaims);
  const content = `${header}.${payload}`;
  return `${content}.${sign(content)}`;
}

export function getSessionRole(req: Request): RoleId | undefined {
  const token = getCookie(req);
  if (!token) return undefined;
  const parts = token.split('.');
  if (parts.length !== 3) return undefined;

  const [headerPart, payloadPart, signature] = parts;
  const content = `${headerPart}.${payloadPart}`;
  const expected = Buffer.from(sign(content));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return undefined;

  try {
    const header: unknown = JSON.parse(Buffer.from(headerPart, 'base64url').toString('utf8'));
    const claims: unknown = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    if (
      typeof header !== 'object' ||
      header === null ||
      (header as Record<string, unknown>).alg !== 'HS256' ||
      typeof claims !== 'object' ||
      claims === null
    ) {
      return undefined;
    }
    const session = claims as Partial<SessionClaims>;
    if (
      !isRoleId(session.role) ||
      session.sub !== session.role ||
      typeof session.exp !== 'number' ||
      session.exp <= Math.floor(Date.now() / 1000)
    ) {
      return undefined;
    }
    return session.role;
  } catch {
    return undefined;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const role = getSessionRole(req);
  if (!role) {
    res.status(401).json({
      error: 'AUTHENTICATION_REQUIRED',
      message: 'Sign in to continue. The client-supplied role header is not accepted.',
    });
    return;
  }
  req.actorRole = role;
  next();
}

export function getAuthenticatedRole(req: Request): RoleId {
  if (!req.actorRole) throw new Error('Authenticated role is unavailable on this request.');
  return req.actorRole;
}

export function setSessionCookie(res: Response, role: RoleId): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${createSessionToken(role)}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${SESSION_TTL_SECONDS}${secure}`
  );
}

export function clearSessionCookie(res: Response): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/api; Max-Age=0${secure}`
  );
}
