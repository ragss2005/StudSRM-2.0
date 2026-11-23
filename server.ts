import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

import { ensureSeedData } from './src/server/seed.ts';
import authRoutes from './src/server/routes/auth.ts';
import studentRoutes from './src/server/routes/students.ts';
import academicRoutes from './src/server/routes/academic.ts';
import customFieldRoutes from './src/server/routes/customFields.ts';
import importRoutes from './src/server/routes/imports.ts';
import dashboardRoutes from './src/server/routes/dashboards.ts';
import attendanceRoutes from './src/server/routes/attendance.ts';
import academicsPhase3Routes from './src/server/routes/academics.ts';
import odRoutes from './src/server/routes/od.ts';
import studentServicesRoutes from './src/server/routes/studentServices.ts';
import smartQueryRoutes from './src/server/routes/smartQuery.ts';
import analyticsPhase5Routes from './src/server/routes/analyticsPhase5.ts';
import reportsPhase5Routes from './src/server/routes/reportsPhase5.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.set('trust proxy', 1);

  // Security headers compatible with embedded preview iframes
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Rate limiting on auth mutations
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please wait before trying again.' },
  });

  // Rate limiting on AI Smart Query execution
  const smartQueryLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: Math.max(20, Number(process.env.SMART_QUERY_RATE_LIMIT || 40)),
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many Smart Query requests. Please wait a moment and try again.' },
  });

  // Lazily ensure seed data on first API request (never a startup DB probe)
  app.use('/api/v1', async (req, res, next) => {
    if (req.path === '/health' || req.path === '/openapi.json') {
      next();
      return;
    }
    try {
      await ensureSeedData();
      next();
    } catch (err) {
      console.error('Database initialization error:', err);
      res.status(503).json({
        error: 'Database service is initializing. Please retry shortly.',
      });
    }
  });

  // Rate limiting on QR scan submissions (anti-abuse protection)
  const scanLimiter = rateLimit({
    windowMs: 5 * 60 * 1000,
    max: Math.max(15, Number(process.env.ATTENDANCE_SCAN_RATE_LIMIT || 30)),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMITED',
      error: 'Too many QR scan attempts in a short period. Please wait a moment and try again.',
    },
  });

  // Mount /api/v1 REST modules (Phases 1 + 2 + 3 + 4 + 5)
  app.use('/api/v1/auth/login', authLimiter);
  app.use('/api/v1/auth/forgot-password', authLimiter);
  app.use('/api/v1/auth/reset-password', authLimiter);
  app.use('/api/v1/auth/verify-email', authLimiter);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/students', studentRoutes);
  app.use('/api/v1/custom-fields', customFieldRoutes);
  app.use('/api/v1/imports', importRoutes);
  app.use('/api/v1/attendance/scan', scanLimiter);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/academics', academicsPhase3Routes);
  app.use('/api/v1/od', odRoutes);
  app.use('/api/v1/student-services', studentServicesRoutes);
  app.use('/api/v1/smart-query/execute', smartQueryLimiter);
  app.use('/api/v1/smart-query', smartQueryRoutes);
  app.use('/api/v1/analytics', analyticsPhase5Routes);
  app.use('/api/v1', reportsPhase5Routes);
  app.use('/api/v1', academicRoutes);
  app.use('/api/v1', dashboardRoutes);

  // API 404 handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global Express error handler — structured JSON without leaking stack traces
  app.use(
    (
      err: { status?: number; type?: string; code?: string; message?: string },
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (err?.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'Malformed JSON request body.' });
        return;
      }
      if (err?.type === 'entity.too.large' || err?.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({ error: 'Uploaded payload or file exceeds maximum allowed size.' });
        return;
      }
      if (req.path.startsWith('/api')) {
        const status =
          typeof err?.status === 'number' && err.status >= 400 && err.status < 600
            ? err.status
            : 500;
        console.error('Unhandled API error:', err?.message || err);
        res.status(status).json({
          error: status >= 500 ? 'Internal server error.' : err?.message || 'Request failed.',
        });
        return;
      }
      next(err);
    }
  );

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StudSRM 2.0 Unified Platform server (Phases 1-5) running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
