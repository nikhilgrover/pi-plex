import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { LoginRequestSchema } from '@pi-plex/shared';
import type { AppConfig } from '../config.js';

const COOKIE_NAME = 'piplex_session';

function signToken(passcode: string): string {
  return createHmac('sha256', passcode)
    .update('pi-plex-session-v1')
    .digest('hex');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  config: AppConfig
): Promise<void> {
  const passcode = config.APP_PASSCODE.trim();
  const enabled = passcode.length > 0;
  const expectedToken = enabled ? signToken(passcode) : '';

  app.get('/api/auth/session', async (request) => {
    if (!enabled) {
      return { passcodeEnabled: false, authenticated: true };
    }
    const cookie = request.cookies[COOKIE_NAME];
    const authenticated = Boolean(cookie && safeEqual(cookie, expectedToken));
    return { passcodeEnabled: true, authenticated };
  });

  app.post('/api/auth/login', async (request, reply) => {
    if (!enabled) {
      return { authenticated: true };
    }
    const parsed = LoginRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Passcode is required.' });
    }
    if (!safeEqual(parsed.data.passcode, passcode)) {
      return reply.status(401).send({ error: 'Incorrect passcode.' });
    }
    reply.setCookie(COOKIE_NAME, expectedToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 30, // 30 days
    });
    return { authenticated: true };
  });

  app.post('/api/auth/logout', async (_request, reply) => {
    reply.clearCookie(COOKIE_NAME, { path: '/' });
    return { authenticated: false };
  });

  if (enabled) {
    app.addHook('onRequest', async (request, reply) => {
      const url = request.url;
      if (!url.startsWith('/api/')) return;
      if (
        url === '/api/health' ||
        url.startsWith('/api/auth/session') ||
        url.startsWith('/api/auth/login') ||
        url.startsWith('/api/auth/logout')
      ) {
        return;
      }

      const cookie = request.cookies[COOKIE_NAME];
      if (!cookie || !safeEqual(cookie, expectedToken)) {
        return reply
          .status(401)
          .send({ error: 'Passcode required to access pi-plex.' });
      }
    });
  }
}
