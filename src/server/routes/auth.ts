import { Router, type Response } from 'express';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import {
  refreshTokens,
  users,
  verificationTokens,
} from '../../db/schema.ts';
import { adminAuth } from '../../lib/firebase-admin.ts';
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  signAccessToken,
  verifyPassword,
} from '../crypto.ts';
import {
  getClientIp,
  loadUserAuthContext,
  requireAuth,
  type AuthRequest,
} from '../middleware.ts';
import { createNotification, writeAuditLog } from '../audit.ts';
import { validatePasswordStrength } from '../../utils/rbac.ts';

const router = Router();

const REFRESH_COOKIE_NAME = 'studsrm_rt';
const REFRESH_TTL_DAYS = Number(process.env.JWT_REFRESH_EXPIRES_DAYS || 7);

function hasValidCsrfHeader(req: { headers: Record<string, unknown> }): boolean {
  const xrw = String(req.headers['x-requested-with'] || '').trim();
  return xrw === 'StudSRM';
}

function setRefreshCookie(res: Response, rawToken: string): void {
  const isProd = process.env.NODE_ENV === 'production';
  const maxAgeMs = REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000;
  // Support embedded HTTPS preview iframes seamlessly with Secure + SameSite=None; Partitioned when on HTTPS/prod, or Lax on plain localhost HTTP
  const parts = [
    `${REFRESH_COOKIE_NAME}=${rawToken}`,
    `Max-Age=${Math.floor(maxAgeMs / 1000)}`,
    'Path=/api/v1/auth',
    'HttpOnly',
    isProd ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearRefreshCookie(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';
  const parts = [
    `${REFRESH_COOKIE_NAME}=`,
    'Max-Age=0',
    'Path=/api/v1/auth',
    'HttpOnly',
    isProd ? 'SameSite=None; Secure; Partitioned' : 'SameSite=Lax',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

async function issueSessionTokens(userId: string, res: Response) {
  const ctx = await loadUserAuthContext(userId);
  if (!ctx) throw new Error('User context not found');

  const accessToken = signAccessToken({
    sub: ctx.userId,
    email: ctx.email,
    roles: ctx.roles,
  });

  const rawRefresh = generateOpaqueToken(32);
  const refreshHash = sha256Hex(rawRefresh);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

  await db.insert(refreshTokens).values({
    userId: ctx.userId,
    tokenHash: refreshHash,
    expiresAt,
  });

  setRefreshCookie(res, rawRefresh);
  return { accessToken, user: ctx };
}

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid institutional email address.'),
  password: z.string().min(1, 'Password is required.'),
});

router.post('/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid credentials payload.' });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const [userRow] = await db.select().from(users).where(eq(users.email, email));
    if (!userRow) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (userRow.lockedUntil && userRow.lockedUntil.getTime() > Date.now()) {
      const minsLeft = Math.ceil((userRow.lockedUntil.getTime() - Date.now()) / 60000);
      res.status(423).json({
        error: `Account temporarily locked due to repeated failed attempts. Try again in ${minsLeft} minute(s).`,
      });
      return;
    }

    if (userRow.accountStatus === 'PENDING_VERIFICATION' || !userRow.emailVerified) {
      res.status(403).json({
        error: 'Account email is not yet verified. Complete email verification and set your password first.',
        code: 'PENDING_VERIFICATION',
      });
      return;
    }

    if (userRow.accountStatus !== 'ACTIVE') {
      res.status(403).json({
        error: `Account is currently ${userRow.accountStatus.replace(/_/g, ' ')}. Contact the CSE department administrator.`,
      });
      return;
    }

    const valid = verifyPassword(parsed.data.password, userRow.passwordHash);
    if (!valid) {
      const attempts = userRow.failedLoginAttempts + 1;
      const shouldLock = attempts >= 5;
      await db
        .update(users)
        .set({
          failedLoginAttempts: attempts,
          lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, userRow.id));

      await writeAuditLog({
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        actorRole: 'UNAUTHENTICATED',
        action: shouldLock ? 'ACCOUNT_LOCKED_FAILED_LOGINS' : 'LOGIN_FAILED',
        entityType: 'USER',
        entityId: userRow.id,
        newValues: { failedLoginAttempts: attempts },
        ipAddress: getClientIp(req),
      });

      res.status(401).json({
        error: shouldLock
          ? 'Too many failed attempts. Account locked for 15 minutes.'
          : 'Invalid email or password.',
      });
      return;
    }

    await db
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    const session = await issueSessionTokens(userRow.id, res);

    await writeAuditLog({
      actorUserId: session.user.userId,
      actorEmail: session.user.email,
      actorRole: session.user.primaryRole,
      action: 'USER_LOGIN',
      entityType: 'USER',
      entityId: session.user.userId,
      ipAddress: getClientIp(req),
    });

    res.json(session);
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Authentication service unavailable.' });
  }
});

// Exchange Firebase Google Sign-In ID token for StudSRM session
router.post('/firebase', async (req, res) => {
  try {
    const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
    if (!idToken) {
      res.status(400).json({ error: 'Firebase ID token is required.' });
      return;
    }

    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = decoded.email?.toLowerCase();
    if (!email) {
      res.status(401).json({ error: 'Google account has no verified email address.' });
      return;
    }

    const [userRow] = await db.select().from(users).where(eq(users.email, email));
    if (!userRow) {
      res.status(403).json({
        error: `No provisioned StudSRM account found for ${email}. Contact your CSE Mentor or Admin to provision your institutional identity.`,
      });
      return;
    }

    if (userRow.accountStatus === 'SUSPENDED' || userRow.accountStatus === 'DEACTIVATED') {
      res.status(403).json({
        error: `Account is currently ${userRow.accountStatus}. Contact the CSE administrator.`,
      });
      return;
    }

    // Link Firebase UID and activate if email was verified via Google OAuth
    await db
      .update(users)
      .set({
        firebaseUid: decoded.uid,
        emailVerified: decoded.email_verified ? true : userRow.emailVerified,
        accountStatus:
          userRow.accountStatus === 'PENDING_VERIFICATION' && decoded.email_verified
            ? 'ACTIVE'
            : userRow.accountStatus,
        lastLoginAt: new Date(),
        failedLoginAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    const session = await issueSessionTokens(userRow.id, res);

    await writeAuditLog({
      actorUserId: session.user.userId,
      actorEmail: session.user.email,
      actorRole: session.user.primaryRole,
      action: 'USER_GOOGLE_SSO_LOGIN',
      entityType: 'USER',
      entityId: session.user.userId,
      ipAddress: getClientIp(req),
    });

    res.json(session);
  } catch (error) {
    console.error('Firebase SSO login error:', error);
    res.status(401).json({ error: 'Unable to verify Google Sign-In credentials.' });
  }
});

router.post('/refresh', async (req, res) => {
  try {
    if (!hasValidCsrfHeader(req)) {
      res.status(403).json({ error: 'Invalid request origin or missing CSRF header.' });
      return;
    }

    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!rawCookie || typeof rawCookie !== 'string') {
      res.status(401).json({ error: 'Refresh session not found.' });
      return;
    }

    const tokenHash = sha256Hex(rawCookie);
    const [existing] = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash));

    if (!existing || existing.revokedAt || existing.expiresAt.getTime() <= Date.now()) {
      // Refresh token reuse detection: if a previously rotated/revoked token is replayed, revoke all active tokens for that user
      if (existing && existing.revokedAt) {
        await db
          .update(refreshTokens)
          .set({ revokedAt: new Date() })
          .where(and(eq(refreshTokens.userId, existing.userId), isNull(refreshTokens.revokedAt)));

        await writeAuditLog({
          actorUserId: existing.userId,
          actorEmail: 'session-security',
          actorRole: 'SYSTEM',
          action: 'REFRESH_TOKEN_REUSE_DETECTED',
          entityType: 'REFRESH_TOKEN',
          entityId: existing.id,
          newValues: { familyRevoked: true },
          ipAddress: getClientIp(req),
        });
      }
      clearRefreshCookie(res);
      res.status(401).json({ error: 'Refresh session expired or revoked.' });
      return;
    }

    const ctx = await loadUserAuthContext(existing.userId);
    if (!ctx || ctx.accountStatus !== 'ACTIVE') {
      clearRefreshCookie(res);
      res.status(403).json({ error: 'Account is not active.' });
      return;
    }

    const nextRaw = generateOpaqueToken(32);
    const nextHash = sha256Hex(nextRaw);
    const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);

    await db.transaction(async (tx) => {
      await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date(), replacedByTokenHash: nextHash })
        .where(eq(refreshTokens.id, existing.id));

      await tx.insert(refreshTokens).values({
        userId: ctx.userId,
        tokenHash: nextHash,
        expiresAt,
      });
    });

    setRefreshCookie(res, nextRaw);
    const accessToken = signAccessToken({
      sub: ctx.userId,
      email: ctx.email,
      roles: ctx.roles,
    });

    res.json({ accessToken, user: ctx });
  } catch (error) {
    console.error('Refresh error:', error);
    res.status(500).json({ error: 'Could not refresh session.' });
  }
});

router.post('/logout', async (req, res) => {
  try {
    if (!hasValidCsrfHeader(req)) {
      res.status(403).json({ error: 'Invalid request origin or missing CSRF header.' });
      return;
    }
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    if (rawCookie && typeof rawCookie === 'string') {
      const tokenHash = sha256Hex(rawCookie);
      await db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(eq(refreshTokens.tokenHash, tokenHash));
    }
    clearRefreshCookie(res);
    res.json({ message: 'Signed out cleanly.' });
  } catch (error) {
    console.error('Logout error:', error);
    clearRefreshCookie(res);
    res.status(500).json({ error: 'Failed to revoke session cleanly.' });
  }
});

const verifyEmailSchema = z.object({
  token: z.string().min(8, 'Verification token is required.'),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});

router.post('/verify-email', async (req, res) => {
  try {
    const parsed = verifyEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid verification request.' });
      return;
    }

    const strength = validatePasswordStrength(parsed.data.password);
    if (!strength.valid) {
      res.status(400).json({ error: strength.errors.join(' ') });
      return;
    }

    const tokenHash = sha256Hex(parsed.data.token.trim());
    const [tok] = await db
      .select()
      .from(verificationTokens)
      .where(
        and(
          eq(verificationTokens.tokenHash, tokenHash),
          eq(verificationTokens.tokenType, 'EMAIL_VERIFICATION'),
          isNull(verificationTokens.usedAt),
          gt(verificationTokens.expiresAt, new Date())
        )
      );

    if (!tok) {
      res.status(400).json({ error: 'Verification token is invalid or has expired.' });
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const [updatedUser] = await db.transaction(async (tx) => {
      await tx
        .update(verificationTokens)
        .set({ usedAt: new Date(), devPlainToken: null })
        .where(eq(verificationTokens.id, tok.id));

      return tx
        .update(users)
        .set({
          passwordHash,
          emailVerified: true,
          accountStatus: 'ACTIVE',
          failedLoginAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, tok.userId))
        .returning();
    });

    await writeAuditLog({
      actorUserId: updatedUser.id,
      actorEmail: updatedUser.email,
      actorRole: 'STUDENT',
      action: 'EMAIL_VERIFIED_AND_ACTIVATED',
      entityType: 'USER',
      entityId: updatedUser.id,
      newValues: { emailVerified: true, accountStatus: 'ACTIVE' },
      ipAddress: getClientIp(req),
    });

    await createNotification({
      userId: updatedUser.id,
      title: 'Welcome to StudSRM',
      message: 'Your institutional email is verified and your CSE student account is now active.',
      category: 'SECURITY',
    });

    res.json({
      message: 'Email verified and account activated. You may now sign in.',
      email: updatedUser.email,
    });
  } catch (error) {
    console.error('Verify email error:', error);
    res.status(500).json({ error: 'Email verification failed.' });
  }
});

const forgotSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
});

router.post('/forgot-password', async (req, res) => {
  try {
    const parsed = forgotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const [userRow] = await db.select().from(users).where(eq(users.email, email));

    if (userRow) {
      const plain = generateOpaqueToken(16);
      await db.insert(verificationTokens).values({
        userId: userRow.id,
        tokenType: 'PASSWORD_RESET',
        tokenHash: sha256Hex(plain),
        devPlainToken: null,
        expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
      });

      await writeAuditLog({
        actorUserId: userRow.id,
        actorEmail: userRow.email,
        actorRole: 'USER',
        action: 'PASSWORD_RESET_REQUESTED',
        entityType: 'USER',
        entityId: userRow.id,
        ipAddress: getClientIp(req),
      });
    }

    res.json({
      message: 'If an account matches that email, a password recovery token has been issued.',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({ error: 'Unable to process password recovery request.' });
  }
});

const resetSchema = z.object({
  token: z.string().min(8, 'Reset token is required.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
});

router.post('/reset-password', async (req, res) => {
  try {
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const strength = validatePasswordStrength(parsed.data.newPassword);
    if (!strength.valid) {
      res.status(400).json({ error: strength.errors.join(' ') });
      return;
    }

    const tokenHash = sha256Hex(parsed.data.token.trim());
    const [tok] = await db
      .select()
      .from(verificationTokens)
      .where(
        and(
          eq(verificationTokens.tokenHash, tokenHash),
          eq(verificationTokens.tokenType, 'PASSWORD_RESET'),
          isNull(verificationTokens.usedAt),
          gt(verificationTokens.expiresAt, new Date())
        )
      );

    if (!tok) {
      res.status(400).json({ error: 'Password reset token is invalid or expired.' });
      return;
    }

    const newHash = hashPassword(parsed.data.newPassword);
    await db.transaction(async (tx) => {
      await tx
        .update(verificationTokens)
        .set({ usedAt: new Date(), devPlainToken: null })
        .where(eq(verificationTokens.id, tok.id));

      await tx
        .update(users)
        .set({
          passwordHash: newHash,
          failedLoginAttempts: 0,
          lockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, tok.userId));

      await tx
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.userId, tok.userId), isNull(refreshTokens.revokedAt)));
    });

    res.json({ message: 'Password updated successfully. All prior sessions have been revoked.' });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Password reset failed.' });
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
});

router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message });
      return;
    }

    const strength = validatePasswordStrength(parsed.data.newPassword);
    if (!strength.valid) {
      res.status(400).json({ error: strength.errors.join(' ') });
      return;
    }

    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.id, req.authUser!.userId));

    if (!userRow || !verifyPassword(parsed.data.currentPassword, userRow.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(parsed.data.newPassword),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    await writeAuditLog({
      actorUserId: req.authUser!.userId,
      actorEmail: req.authUser!.email,
      actorRole: req.authUser!.primaryRole,
      action: 'PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: userRow.id,
      ipAddress: getClientIp(req),
    });

    res.json({ message: 'Password changed successfully.' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Failed to change password.' });
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  res.json({ user: req.authUser });
});

// Explicit opt-in development-only mailbox inspector when SMTP is unconfigured
router.get('/dev-pending-verifications', async (_req, res) => {
  if (process.env.NODE_ENV === 'production' || process.env.ENABLE_DEV_MAILBOX !== 'true') {
    res.status(404).json({ error: 'Not available in this environment.' });
    return;
  }
  try {
    const rows = await db
      .select({
        email: users.email,
        accountStatus: users.accountStatus,
        token: verificationTokens.devPlainToken,
        expiresAt: verificationTokens.expiresAt,
      })
      .from(verificationTokens)
      .innerJoin(users, eq(verificationTokens.userId, users.id))
      .where(
        and(
          eq(verificationTokens.tokenType, 'EMAIL_VERIFICATION'),
          isNull(verificationTokens.usedAt),
          gt(verificationTokens.expiresAt, new Date())
        )
      );

    res.json({
      items: rows.filter((r) => Boolean(r.token)),
    });
  } catch (error) {
    console.error('Dev verification list error:', error);
    res.status(500).json({ error: 'Could not load pending verifications.' });
  }
});

export default router;
