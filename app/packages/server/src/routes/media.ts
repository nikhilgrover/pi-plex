import type { FastifyInstance } from 'fastify';
import {
  BulkDeleteRequestSchema,
  DownloadRequestSchema,
  MediaTypeSchema,
} from '@pi-plex/shared';
import { z } from 'zod';
import { HttpError } from '../clients/http.js';
import type { LibrarySort, MediaBackend } from '../services/backend.js';

const SearchQuerySchema = z.object({
  q: z.string().default(''),
  type: z.enum(['all', 'movie', 'tv']).default('all'),
});

const LibraryQuerySchema = z.object({
  type: z.enum(['all', 'movie', 'tv']).default('all'),
  sort: z.enum(['size_desc', 'recent', 'title']).default('size_desc'),
});

const DeleteParamsSchema = z.object({
  type: MediaTypeSchema,
  id: z.coerce.number().int().positive(),
});

const DeleteSeasonParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  seasonNumber: z.coerce.number().int().min(0),
});

const DeleteQueueParamsSchema = z.object({
  source: z.enum(['radarr', 'sonarr']),
  id: z.coerce.number().int().positive(),
});

export async function registerMediaRoutes(
  app: FastifyInstance,
  backend: MediaBackend
): Promise<void> {
  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/discover/search', async (request) => {
    const query = SearchQuerySchema.parse(request.query);
    const results = await backend.search(query.q, query.type);
    return { results };
  });

  app.get('/api/discover/trending', async () => {
    return backend.getTrending();
  });

  app.get('/api/library', async (request) => {
    const query = LibraryQuerySchema.parse(request.query);
    const items = await backend.getLibrary(query.type, query.sort as LibrarySort);
    return { items };
  });

  app.post('/api/library/download', async (request, reply) => {
    const body = DownloadRequestSchema.parse(request.body);
    const item = await backend.requestDownload(body);
    return reply.status(201).send({ item });
  });

  app.delete('/api/library/:type/:id', async (request) => {
    const params = DeleteParamsSchema.parse(request.params);
    return backend.deleteItem(params.type, params.id);
  });

  app.delete('/api/library/tv/:id/seasons/:seasonNumber', async (request) => {
    const params = DeleteSeasonParamsSchema.parse(request.params);
    return backend.deleteSeason(params.id, params.seasonNumber);
  });

  app.post('/api/library/bulk-delete', async (request) => {
    const body = BulkDeleteRequestSchema.parse(request.body);
    return backend.bulkDelete(body.items);
  });

  app.get('/api/queue', async () => {
    const items = await backend.getQueue();
    return { items };
  });

  app.delete('/api/queue/:source/:id', async (request) => {
    const params = DeleteQueueParamsSchema.parse(request.params);
    await backend.cancelQueueItem(params.source, params.id);
    return { cancelled: true };
  });

  app.get('/api/storage', async () => {
    return backend.getStorage();
  });

  app.get('/api/status', async () => {
    return backend.getStatus();
  });

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof z.ZodError) {
      return reply.status(400).send({
        error: 'Invalid request parameters',
        details: err.flatten(),
      });
    }
    if (err instanceof HttpError) {
      return reply.status(err.statusCode).send({
        error: err.message,
      });
    }
    app.log.error(err);
    return reply.status(500).send({
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  });
}
