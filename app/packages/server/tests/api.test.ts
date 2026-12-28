import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { SonarrClient } from '../src/clients/sonarr.js';
import { LiveMediaBackend } from '../src/services/liveBackend.js';
import { DownloadRejectedError } from '../src/services/rejections.js';
import { getDiskStorageInfo } from '../src/services/storageService.js';

describe('pi-plex API (Mock Mode)', () => {
  let app: FastifyInstance;

  beforeEach(async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      MOCK_MODE: 'true',
      MEDIA_ROOT: '/mnt/media',
    });
    app = await createApp({ config, logger: false });
  });

  it('responds to /api/health', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });

  it('returns storage telemetry and system status', async () => {
    const storageRes = await app.inject({ method: 'GET', url: '/api/storage' });
    expect(storageRes.statusCode).toBe(200);
    const storage = storageRes.json();
    expect(storage.isMounted).toBe(true);
    expect(storage.totalBytes).toBeGreaterThan(0);
    expect(storage.moviesBytes).toBeGreaterThan(0);
    expect(storage.tvBytes).toBeGreaterThan(0);

    const statusRes = await app.inject({ method: 'GET', url: '/api/status' });
    expect(statusRes.statusCode).toBe(200);
    const status = statusRes.json();
    expect(status.mockMode).toBe(true);
    expect(status.services).toHaveLength(4);
  });

  it('searches discover catalog and filters by media type', async () => {
    const allRes = await app.inject({
      method: 'GET',
      url: '/api/discover/search?q=the&type=all',
    });
    expect(allRes.statusCode).toBe(200);
    const all = allRes.json().results;
    expect(all.length).toBeGreaterThan(0);

    const moviesOnlyRes = await app.inject({
      method: 'GET',
      url: '/api/discover/search?q=the&type=movie',
    });
    expect(moviesOnlyRes.statusCode).toBe(200);
    const moviesOnly = moviesOnlyRes.json().results;
    expect(moviesOnly.every((m: { type: string }) => m.type === 'movie')).toBe(
      true
    );
  });

  it('downloads a movie, tracks it in queue, and deletes it to reclaim storage', async () => {
    // 1. Download Oppenheimer (tmdbId 872585)
    const dlRes = await app.inject({
      method: 'POST',
      url: '/api/library/download',
      payload: { type: 'movie', externalId: 872585, title: 'Oppenheimer' },
    });
    expect(dlRes.statusCode).toBe(201);
    const added = dlRes.json().item;
    expect(added.title).toBe('Oppenheimer');
    expect(added.state).toBe('downloading');
    expect(added.libraryId).toBeGreaterThan(0);

    // 2. Verify it appears in active queue
    const queueRes = await app.inject({ method: 'GET', url: '/api/queue' });
    expect(queueRes.statusCode).toBe(200);
    const queueItems = queueRes.json().items;
    expect(
      queueItems.some((q: { title: string }) => q.title.includes('Oppenheimer'))
    ).toBe(true);

    // 3. Delete an existing downloaded movie (Dune: Part Two) and verify space freed
    const libRes = await app.inject({
      method: 'GET',
      url: '/api/library?type=movie&sort=size_desc',
    });
    const movies = libRes.json().items;
    const dune = movies.find((m: { title: string }) =>
      m.title.includes('Dune')
    );
    expect(dune).toBeDefined();

    const beforeStorage = (
      await app.inject({ method: 'GET', url: '/api/storage' })
    ).json();

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/library/movie/${dune.libraryId}`,
    });
    expect(delRes.statusCode).toBe(200);
    const delBody = delRes.json();
    expect(delBody.deleted).toBe(true);
    expect(delBody.freedBytes).toBeGreaterThan(0);
    expect(delBody.mediaServerRefreshed).toBe(true);
    expect(delBody.storage.usedBytes).toBeLessThan(beforeStorage.usedBytes);
  });

  it('supports selective TV season download and single-season deletion', async () => {
    // 1. Download Season 1 of Shogun (tvdbId 393204)
    const dlRes = await app.inject({
      method: 'POST',
      url: '/api/library/download',
      payload: { type: 'tv', externalId: 393204, seasons: [1] },
    });
    expect(dlRes.statusCode).toBe(201);
    expect(dlRes.json().item.type).toBe('tv');

    // 2. Delete only Season 1 of Severance (which has S1 and S2 downloaded)
    const libRes = await app.inject({
      method: 'GET',
      url: '/api/library?type=tv&sort=size_desc',
    });
    const severance = libRes
      .json()
      .items.find((s: { title: string }) => s.title === 'Severance');
    expect(severance).toBeDefined();
    const initialSize = severance.sizeOnDiskBytes;

    const delSeasonRes = await app.inject({
      method: 'DELETE',
      url: `/api/library/tv/${severance.libraryId}/seasons/1`,
    });
    expect(delSeasonRes.statusCode).toBe(200);
    const body = delSeasonRes.json();
    expect(body.deleted).toBe(true);
    expect(body.freedBytes).toBeGreaterThan(0);
    expect(body.freedBytes).toBeLessThan(initialSize);

    // Season 2 should still remain downloaded
    const updatedLibRes = await app.inject({
      method: 'GET',
      url: '/api/library?type=tv&sort=size_desc',
    });
    const updatedSeverance = updatedLibRes
      .json()
      .items.find((s: { title: string }) => s.title === 'Severance');
    expect(updatedSeverance.sizeOnDiskBytes).toBeGreaterThan(0);
    expect(updatedSeverance.sizeOnDiskBytes).toBeLessThan(initialSize);
  });

  it('supports bulk deletion to free storage across multiple items', async () => {
    const libRes = await app.inject({
      method: 'GET',
      url: '/api/library?type=all&sort=size_desc',
    });
    const downloaded = libRes
      .json()
      .items.filter((i: { state: string }) => i.state === 'downloaded');
    expect(downloaded.length).toBeGreaterThanOrEqual(2);

    const targets = downloaded.slice(0, 2).map((i: { type: string; libraryId: number }) => ({
      type: i.type,
      id: i.libraryId,
    }));

    const bulkRes = await app.inject({
      method: 'POST',
      url: '/api/library/bulk-delete',
      payload: { items: targets },
    });
    expect(bulkRes.statusCode).toBe(200);
    const result = bulkRes.json();
    expect(result.deletedCount).toBe(2);
    expect(result.failedCount).toBe(0);
    expect(result.freedBytes).toBeGreaterThan(0);
  });

  it('cancels an active queue item', async () => {
    const queueBefore = (
      await app.inject({ method: 'GET', url: '/api/queue' })
    ).json().items;
    expect(queueBefore.length).toBeGreaterThan(0);

    const first = queueBefore[0];
    const cancelRes = await app.inject({
      method: 'DELETE',
      url: `/api/queue/${first.source}/${first.id}`,
    });
    expect(cancelRes.statusCode).toBe(200);
    expect(cancelRes.json()).toEqual({ cancelled: true });
  });

  it('returns multi-shelf browse catalog, genre category pages, and TV details', async () => {
    const browseRes = await app.inject({
      method: 'GET',
      url: '/api/discover/browse?type=all',
    });
    expect(browseRes.statusCode).toBe(200);
    const browse = browseRes.json();
    expect(browse.enabled).toBe(true);
    expect(browse.genres.length).toBeGreaterThanOrEqual(8);
    expect(browse.shelves.length).toBeGreaterThanOrEqual(4);

    const catRes = await app.inject({
      method: 'GET',
      url: '/api/discover/category/scifi?type=movie&sort=rating&page=1',
    });
    expect(catRes.statusCode).toBe(200);
    const cat = catRes.json();
    expect(cat.enabled).toBe(true);
    expect(cat.mediaType).toBe('movie');
    expect(cat.items.length).toBeGreaterThan(0);

    const tvDetailsRes = await app.inject({
      method: 'GET',
      url: '/api/discover/tv/371980/details?title=Severance',
    });
    expect(tvDetailsRes.statusCode).toBe(200);
    const tvItem = tvDetailsRes.json().item;
    expect(tvItem.title).toBe('Severance');
    expect(tvItem.seasons.length).toBeGreaterThan(0);
  });

  it('rejects invalid download requests with 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/library/download',
      payload: { type: 'podcast', externalId: -5 },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe('Optional APP_PASSCODE protection', () => {
  it('blocks API calls until authenticated with the right passcode cookie', async () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      MOCK_MODE: 'true',
      APP_PASSCODE: 'secret-pin-42',
    });
    const app = await createApp({ config, logger: false });

    // Unauthenticated storage call -> 401
    const unauth = await app.inject({ method: 'GET', url: '/api/storage' });
    expect(unauth.statusCode).toBe(401);

    // Health check stays public
    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.statusCode).toBe(200);

    // Wrong passcode -> 401
    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'wrong' },
    });
    expect(badLogin.statusCode).toBe(401);

    // Correct passcode -> sets HttpOnly cookie
    const goodLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { passcode: 'secret-pin-42' },
    });
    expect(goodLogin.statusCode).toBe(200);
    const setCookie = goodLogin.headers['set-cookie'];
    expect(setCookie).toBeDefined();
    const cookieHeader = Array.isArray(setCookie)
      ? setCookie[0]!.split(';')[0]!
      : String(setCookie).split(';')[0]!;

    // Authenticated storage call -> 200
    const authed = await app.inject({
      method: 'GET',
      url: '/api/storage',
      headers: { cookie: cookieHeader },
    });
    expect(authed.statusCode).toBe(200);
  });
});

describe('storageService filesystem telemetry', () => {
  it('reads real statfs metrics for an existing directory and handles missing mounts', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'piplex-storage-'));
    try {
      const info = await getDiskStorageInfo(dir, 1024 * 1024, 2048 * 1024);
      expect(info.isMounted).toBe(true);
      expect(info.totalBytes).toBeGreaterThan(0);
      expect(info.moviesBytes).toBe(1024 * 1024);
      expect(info.tvBytes).toBe(2048 * 1024);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }

    const missing = await getDiskStorageInfo(
      '/nonexistent/pi-plex/mount-point',
      0,
      0
    );
    expect(missing.isMounted).toBe(false);
    expect(missing.totalBytes).toBe(0);
  });
});

describe('SonarrClient.addSeries selective season monitoring', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('omits addOptions.monitor when specific seasons are selected so Sonarr v4 honors per-season monitored flags', async () => {
    let postedBody: Record<string, unknown> | undefined;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/v3/series/lookup')) {
          return new Response(
            JSON.stringify([
              {
                tvdbId: 73244,
                title: 'Sample Show',
                seasons: [
                  { seasonNumber: 0, monitored: false },
                  { seasonNumber: 1, monitored: true },
                  { seasonNumber: 2, monitored: true },
                  { seasonNumber: 3, monitored: true },
                ],
              },
            ]),
            { status: 200 }
          );
        }
        if (url.includes('/api/v3/rootfolder')) {
          return new Response(
            JSON.stringify([{ id: 1, path: '/data/library/tv' }]),
            { status: 200 }
          );
        }
        if (url.includes('/api/v3/qualityprofile')) {
          return new Response(
            JSON.stringify([{ id: 4, name: 'HD-1080p' }]),
            { status: 200 }
          );
        }
        if (url.endsWith('/api/v3/series') && init?.method === 'POST') {
          postedBody = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ id: 9, ...postedBody }), {
            status: 201,
          });
        }
        return new Response('Not found', { status: 404 });
      })
    );

    const client = new SonarrClient('http://sonarr:8989', 'test-key');
    await client.addSeries(73244, [3]);

    expect(postedBody).toBeDefined();
    expect(postedBody?.monitored).toBe(true);
    expect(postedBody?.addOptions).toEqual({
      searchForMissingEpisodes: true,
      searchForCutoffUnmetEpisodes: false,
    });
    expect(postedBody?.seasons).toEqual([
      { seasonNumber: 0, monitored: false },
      { seasonNumber: 1, monitored: false },
      { seasonNumber: 2, monitored: false },
      { seasonNumber: 3, monitored: true },
    ]);
  });

  it('deduplicates multi-episode TV season packs in LiveMediaBackend.getQueue', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.includes(':8989/api/v3/queue')) {
          return new Response(
            JSON.stringify({
              records: [
                {
                  id: 101,
                  seriesId: 1,
                  downloadId: 'HASH-SEASON-3',
                  title: 'Sample.Show.S03.1080p',
                  size: 8_000_000_000,
                  sizeleft: 4_000_000_000,
                  timeleft: '00:20:00',
                  status: 'downloading',
                  errorMessage: 'qBittorrent is downloading metadata',
                },
                {
                  id: 102,
                  seriesId: 1,
                  downloadId: 'HASH-SEASON-3',
                  title: 'Sample.Show.S03.1080p',
                  size: 8_000_000_000,
                  sizeleft: 4_000_000_000,
                  timeleft: '00:20:00',
                  status: 'downloading',
                  errorMessage: 'qBittorrent is downloading metadata',
                },
                {
                  id: 103,
                  seriesId: 1,
                  downloadId: 'HASH-SEASON-3',
                  title: 'Sample.Show.S03.1080p',
                  size: 8_000_000_000,
                  sizeleft: 4_000_000_000,
                  timeleft: '00:20:00',
                  status: 'downloading',
                  errorMessage: 'qBittorrent is downloading metadata',
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ records: [] }), { status: 200 });
      })
    );

    const backend = new LiveMediaBackend(
      loadConfig({
        NODE_ENV: 'test',
        MOCK_MODE: 'false',
        RADARR_URL: 'http://radarr:7878',
        RADARR_API_KEY: 'r-key',
        SONARR_URL: 'http://sonarr:8989',
        SONARR_API_KEY: 's-key',
      })
    );

    const queue = await backend.getQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0]?.title).toBe('Sample.Show.S03.1080p');
    expect(queue[0]?.subtitle).toBe('3 episodes');
    expect(queue[0]?.progressPercent).toBe(50);
    expect(queue[0]?.statusMessage).toBe(
      'qBittorrent is downloading metadata'
    );
  });

  it('auto-cleans and surfaces grouped rejection reasons when Radarr rejects all releases', async () => {
    let deletedMovieId: number | null = null;
    let triggeredSearch = false;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.includes(':7878/api/v3/queue')) {
          return new Response(JSON.stringify({ records: [] }), { status: 200 });
        }
        if (url.endsWith(':7878/api/v3/movie') && method === 'GET') {
          return new Response(JSON.stringify([]), { status: 200 });
        }
        if (url.includes(':7878/api/v3/movie/lookup/tmdb')) {
          return new Response(
            JSON.stringify({ tmdbId: 999, title: 'Unreleased Movie' }),
            { status: 200 }
          );
        }
        if (url.includes(':7878/api/v3/rootfolder')) {
          return new Response(
            JSON.stringify([{ id: 1, path: '/data/library/movies' }]),
            { status: 200 }
          );
        }
        if (url.includes(':7878/api/v3/qualityprofile')) {
          return new Response(
            JSON.stringify([{ id: 4, name: 'HD-1080p' }]),
            { status: 200 }
          );
        }
        if (url.endsWith(':7878/api/v3/movie') && method === 'POST') {
          return new Response(
            JSON.stringify({ id: 55, tmdbId: 999, title: 'Unreleased Movie' }),
            { status: 201 }
          );
        }
        if (url.includes(':7878/api/v3/release?movieId=55')) {
          return new Response(
            JSON.stringify([
              {
                title: 'Release 1',
                approved: false,
                rejected: true,
                rejections: ['CAM is not wanted in profile'],
              },
              {
                title: 'Release 2',
                approved: false,
                rejected: true,
                rejections: [
                  'CAM is not wanted in profile',
                  'Not enough seeders: 1 < 5',
                ],
              },
            ]),
            { status: 200 }
          );
        }
        if (url.includes(':7878/api/v3/movie/55?') && method === 'DELETE') {
          deletedMovieId = 55;
          return new Response(null, { status: 200 });
        }
        if (url.includes(':7878/api/v3/command') && method === 'POST') {
          triggeredSearch = true;
          return new Response(JSON.stringify({ id: 1 }), { status: 201 });
        }
        return new Response(JSON.stringify([]), { status: 200 });
      })
    );

    const backend = new LiveMediaBackend(
      loadConfig({
        NODE_ENV: 'test',
        MOCK_MODE: 'false',
        RADARR_URL: 'http://radarr:7878',
        RADARR_API_KEY: 'r-key',
      })
    );

    let caught: unknown;
    try {
      await backend.requestDownload({ type: 'movie', externalId: 999 });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(DownloadRejectedError);
    const rejErr = caught as DownloadRejectedError;
    expect(rejErr.statusCode).toBe(422);
    expect(rejErr.rejection.cleanedUp).toBe(true);
    expect(rejErr.rejection.releaseCount).toBe(2);
    expect(rejErr.rejection.approvedCount).toBe(0);
    expect(rejErr.rejection.reasons[0]).toEqual({
      reason: 'CAM is not wanted in profile',
      count: 2,
    });
    expect(deletedMovieId).toBe(55);
    expect(triggeredSearch).toBe(false);
  });
});
