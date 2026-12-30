import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import dotenv from 'dotenv';
import pino from 'pino';

import powerbiRoutes from './routes/powerbi.routes';
import famaRoutes from './routes/fama.routes';

// Load environment variables
dotenv.config();

// Initialize logger
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport:
    process.env.NODE_ENV === 'development'
      ? { target: 'pino-pretty' }
      : undefined,
});

// Create Express app
const app = express();
const PORT = process.env.PORT || 3001;
const API_PREFIX = process.env.API_PREFIX || '/api/v1';

// On the server the API sits behind an HTTPS reverse proxy on the same machine
// (see deploy/). Trust only that local proxy, so req.ip is the real client.
// On Vercel the platform sets X-Forwarded-For itself, so it can be trusted.
app.set('trust proxy', process.env.VERCEL ? true : 'loopback');

// Middleware
app.use(helmet());
// CORS: in development allow any localhost/127.0.0.1 port (the Next.js dev
// server may fall back to 3001/3002/etc. when 3000 is taken). In production
// restrict strictly to the configured CORS_ORIGIN. Surrounding spaces and a
// trailing slash are removed, because a browser Origin never has them.
const corsOrigin = (process.env.CORS_ORIGIN || 'http://localhost:3000').trim().replace(/\/+$/, '');
if (corsOrigin === '*' || corsOrigin.includes(',')) {
  throw new Error('CORS_ORIGIN must be exactly one origin, e.g. https://example.vercel.app');
}
app.use(cors({
  origin: (origin, callback) => {
    // Allow non-browser clients (curl, server-to-server) with no origin.
    if (!origin) return callback(null, true);

    if (process.env.NODE_ENV !== 'production') {
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
        return callback(null, true);
      }
    }

    if (origin === corsOrigin) return callback(null, true);

    return callback(Object.assign(new Error(`Not allowed by CORS: ${origin}`), { statusCode: 403 }));
  },
  credentials: true,
}));
app.use(compression());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging middleware
app.use((req, _res, next) => {
  logger.info({
    method: req.method,
    url: req.url,
    ip: req.ip,
    userAgent: req.get('user-agent'),
  });
  next();
});

// Health check endpoint
app.get('/health', (_req, res) => {
  res.json({
    status: 'healthy',
    timestamp: new Date().toISOString(),
    service: 'price-monitoring-api',
    version: process.env.npm_package_version || '1.0.0',
  });
});

// API Routes
app.use(`${API_PREFIX}/powerbi`, powerbiRoutes);
app.use(`${API_PREFIX}/fama`, famaRoutes);

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({
    success: false,
    error: 'Route not found',
    message: `The route ${req.originalUrl} does not exist`,
  });
});

// Error handling middleware
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logger.error({
    error: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
  });

  const statusCode = err.statusCode || 500;
  const message = err.message || 'Internal server error';

  res.status(statusCode).json({
    success: false,
    error: message,
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
});

// Graceful shutdown
// Vercel runs the exported app itself; everywhere else it listens on a port.
if (!process.env.VERCEL) {
  const server = app.listen(PORT, () => {
    logger.info(`Server running on port ${PORT}`);
    logger.info(`API available at http://localhost:${PORT}${API_PREFIX}`);
    logger.info(`Health check at http://localhost:${PORT}/health`);
  });

  const gracefulShutdown = () => {
    logger.info('Received shutdown signal, closing server...');
    server.close(() => process.exit(0));
  };

  process.on('SIGTERM', gracefulShutdown);
  process.on('SIGINT', gracefulShutdown);
}

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'Unhandled Rejection');
});

// Handle uncaught exceptions. The service manager (systemd/PM2) restarts the process.
process.on('uncaughtException', (error) => {
  logger.error({ err: error }, 'Uncaught Exception');
  process.exit(1);
});

export default app;