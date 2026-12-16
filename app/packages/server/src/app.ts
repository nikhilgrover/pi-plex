import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import { loadConfig, type AppConfig } from './config.js';
import type { MediaBackend } from './services/backend.js';
import { LiveMediaBackend } from './services/liveBackend.js';
import { MockMediaBackend } from './services/mockBackend.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerMediaRoutes } from './routes/media.js';

export interface CreateAppOptions {
  config?: AppConfig;
  backend?: MediaBackend;
  logger?: boolean;
}

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function createApp(
  options: CreateAppOptions = {}
): Promise<FastifyInstance> {
  const config = options.config ?? loadConfig();
  const backend =
    options.backend ??
    (config.MOCK_MODE
      ? new MockMediaBackend(config)
      : new LiveMediaBackend(config));

  const app = Fastify({
    logger: options.logger ?? config.NODE_ENV !== 'test',
  });

  await app.register(cookie);
  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await registerAuthRoutes(app, config);
  await registerMediaRoutes(app, backend);

  // Serve built React SPA when present (production Docker container & local build smoke test)
  const webDistDir = resolve(__dirname, '../../web/dist');
  if (existsSync(webDistDir)) {
    await app.register(fastifyStatic, {
      root: webDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.status(404).send({ error: 'API route not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
