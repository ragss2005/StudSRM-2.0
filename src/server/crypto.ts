import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import type { RoleName } from '../utils/rbac.ts';

const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const configured = process.env.JWT_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  return EPHEMERAL_DEV_SECRET;
}

export interface AccessTokenPayload {
  sub: string;
  email: string;
  roles: RoleName[];
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function generateOpaqueToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function signAccessToken(payload: AccessTokenPayload): string {
  const expiresIn = (process.env.JWT_ACCESS_EXPIRES_IN || '15m') as jwt.SignOptions['expiresIn'];
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: 'HS256',
    expiresIn,
    issuer: 'studsrm-api',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret(), {
      algorithms: ['HS256'],
      issuer: 'studsrm-api',
    }) as jwt.JwtPayload;
    if (!decoded || typeof decoded.sub !== 'string' || typeof decoded.email !== 'string') {
      return null;
    }
    return {
      sub: decoded.sub,
      email: decoded.email,
      roles: Array.isArray(decoded.roles) ? (decoded.roles as RoleName[]) : [],
    };
  } catch {
    return null;
  }
}
