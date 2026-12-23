/**
 * STCD Backend v4.0.0 — Express + WebSocket + Vite Full-Stack Entry Point
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { SERVER_CONFIG } from './server/config.ts';
import { authRouter } from './server/routes/authRoutes.ts';
import { attachRealtimeHub } from './server/ws/realtimeHub.ts';

async function startServer(): Promise<void> {
  const app = express();
  const httpServer = http.createServer(app);
  const realtimeHub = attachRealtimeHub(httpServer);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // Safe baseline headers (avoid X-Frame-Options/SameSite=Lax breaks inside AI Studio preview iframe)
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  // Health endpoint (includes real WebSocket hub stats)
  app.get('/api/v1/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      app: SERVER_CONFIG.appName,
      version: SERVER_CONFIG.version,
      websocket: {
        path: '/ws',
        ...realtimeHub.getStats(),
      },
      timestamp: new Date().toISOString(),
    });
  });

  // STCD Google-Only Authentication & Account API
  app.use('/api/v1/auth', authRouter);

  // Explicit 404 JSON for unknown API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ code: 'NOT_FOUND', message: 'Endpoint API tidak ditemukan.' });
  });

  // Global error handler for malformed JSON / unexpected backend errors
  app.use((err: Error, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if ('type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ code: 'INVALID_JSON', message: 'Payload JSON tidak valid.' });
      return;
    }
    console.error('[STCD Server Error]:', err.message);
    res.status(500).json({ code: 'INTERNAL_ERROR', message: 'Terjadi kesalahan pada server.' });
  });

  if (!SERVER_CONFIG.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      const indexFile = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output tidak ditemukan.');
      }
    });
  }

  httpServer.listen(SERVER_CONFIG.port, '0.0.0.0', () => {
    console.info(
      `[STCD ${SERVER_CONFIG.version}] Server HTTP & WebSocket (/ws) berjalan di http://0.0.0.0:${SERVER_CONFIG.port}`
    );
  });
}

startServer().catch((err) => {
  console.error('[STCD Fatal]:', err);
  process.exit(1);
});
