import type {
  BulkDeleteResult,
  CategorySort,
  DeleteResult,
  DiscoverBrowseResponse,
  DiscoverCategoryResponse,
  DiscoverShelf,
  DownloadRequest,
  MediaItem,
  MediaType,
  QueueItem,
  ReleaseRejectionSummary,
  SeasonInfo,
  StorageInfo,
  SystemStatus,
  TrendingResponse,
} from '@pi-plex/shared';
import type { AppConfig } from '../config.js';
import { HttpError } from '../clients/http.js';
import { DISCOVER_GENRES } from '../clients/tmdb.js';
import type { LibrarySort, MediaBackend } from './backend.js';

const GB = 1024 * 1024 * 1024;
const TB = 1024 * GB;

interface MockCatalogEntry {
  externalId: number;
  type: MediaType;
  title: string;
  year: number;
  overview: string;
  posterUrl: string;
  runtimeMinutes: number;
  rating: number;
  genres: string[];
  estimatedSizeBytes: number;
  seasons?: Array<{ seasonNumber: number; episodeCount: number; estimatedSizeBytes: number }>;
}

const INITIAL_CATALOG: MockCatalogEntry[] = [
  {
    externalId: 693134,
    type: 'movie',
    title: 'Dune: Part Two',
    year: 2024,
    overview:
      'Paul Atreides unites with the Fremen while on a warpath of revenge against the conspirators who destroyed his family.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
    runtimeMinutes: 166,
    rating: 8.3,
    genres: ['Sci-Fi', 'Adventure'],
    estimatedSizeBytes: 6.4 * GB,
  },
  {
    externalId: 872585,
    type: 'movie',
    title: 'Oppenheimer',
    year: 2023,
    overview:
      'The story of J. Robert Oppenheimer and his role in the development of the atomic bomb.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg',
    runtimeMinutes: 181,
    rating: 8.1,
    genres: ['Drama', 'History'],
    estimatedSizeBytes: 7.2 * GB,
  },
  {
    externalId: 157336,
    type: 'movie',
    title: 'Interstellar',
    year: 2014,
    overview:
      'A team of explorers travel through a wormhole in space in an attempt to ensure humanitys survival.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
    runtimeMinutes: 169,
    rating: 8.4,
    genres: ['Sci-Fi', 'Drama'],
    estimatedSizeBytes: 5.8 * GB,
  },
  {
    externalId: 569094,
    type: 'movie',
    title: 'Spider-Man: Across the Spider-Verse',
    year: 2023,
    overview:
      'Miles Morales catapults across the Multiverse where he encounters a team of Spider-People charged with protecting its very existence.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/8Vt6mWEReuy4Of61Lnj5Xj704m8.jpg',
    runtimeMinutes: 140,
    rating: 8.4,
    genres: ['Animation', 'Action'],
    estimatedSizeBytes: 4.9 * GB,
  },
  {
    externalId: 496243,
    type: 'movie',
    title: 'Parasite',
    year: 2019,
    overview:
      'Greed and class discrimination threaten the newly formed symbiotic relationship between the wealthy Park family and the destitute Kim clan.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg',
    runtimeMinutes: 132,
    rating: 8.5,
    genres: ['Thriller', 'Drama'],
    estimatedSizeBytes: 4.1 * GB,
  },
  {
    externalId: 1184918,
    type: 'movie',
    title: 'The Wild Robot',
    year: 2024,
    overview:
      'After a shipwreck, an intelligent robot called Roz is stranded on an uninhabited island and bonds with the native wildlife.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/wTnV3PCVW5O92JMrFvvrRcV39RU.jpg',
    runtimeMinutes: 102,
    rating: 8.4,
    genres: ['Animation', 'Family'],
    estimatedSizeBytes: 3.6 * GB,
  },
  {
    externalId: 371980,
    type: 'tv',
    title: 'Severance',
    year: 2022,
    overview:
      'Mark leads a team of office workers whose memories have been surgically divided between their work and personal lives.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg',
    runtimeMinutes: 50,
    rating: 8.7,
    genres: ['Sci-Fi', 'Thriller'],
    estimatedSizeBytes: 24.4 * GB,
    seasons: [
      { seasonNumber: 1, episodeCount: 9, estimatedSizeBytes: 11.8 * GB },
      { seasonNumber: 2, episodeCount: 10, estimatedSizeBytes: 12.6 * GB },
    ],
  },
  {
    externalId: 403294,
    type: 'tv',
    title: 'The Bear',
    year: 2022,
    overview:
      'A young chef from the fine dining world returns to Chicago to run his family sandwich shop.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/sHFlbKS3WLqMnp9t2ghADIJFnuQ.jpg',
    runtimeMinutes: 35,
    rating: 8.5,
    genres: ['Drama', 'Comedy'],
    estimatedSizeBytes: 22.0 * GB,
    seasons: [
      { seasonNumber: 1, episodeCount: 8, estimatedSizeBytes: 6.8 * GB },
      { seasonNumber: 2, episodeCount: 10, estimatedSizeBytes: 7.9 * GB },
      { seasonNumber: 3, episodeCount: 10, estimatedSizeBytes: 7.3 * GB },
    ],
  },
  {
    externalId: 392256,
    type: 'tv',
    title: 'The Last of Us',
    year: 2023,
    overview:
      'Twenty years after modern civilization has been destroyed, Joel is hired to smuggle Ellie out of an oppressive quarantine zone.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/uKvVjHNqB5VmOrdxqAt2F7J78ED.jpg',
    runtimeMinutes: 58,
    rating: 8.6,
    genres: ['Drama', 'Sci-Fi'],
    estimatedSizeBytes: 14.5 * GB,
    seasons: [
      { seasonNumber: 1, episodeCount: 9, estimatedSizeBytes: 14.5 * GB },
    ],
  },
  {
    externalId: 393204,
    type: 'tv',
    title: 'Shogun',
    year: 2024,
    overview:
      'In Japan in the year 1600, Lord Yoshii Toranaga fights for his life as his enemies on the Council of Regents unite against him.',
    posterUrl: 'https://image.tmdb.org/t/p/w500/7O4iVfOMQmdCSxhOg1WnzG1AgYT.jpg',
    runtimeMinutes: 60,
    rating: 8.7,
    genres: ['Drama', 'History'],
    estimatedSizeBytes: 16.2 * GB,
    seasons: [
      { seasonNumber: 1, episodeCount: 10, estimatedSizeBytes: 16.2 * GB },
    ],
  },
];

interface MockQueueEntry {
  id: number;
  source: 'radarr' | 'sonarr';
  mediaType: MediaType;
  libraryId: number;
  externalId: number;
  title: string;
  sizeBytes: number;
  progressPercent: number;
  targetSeasons?: number[];
}

export class MockMediaBackend implements MediaBackend {
  private readonly totalDiskBytes = 1.82 * TB;
  private readonly baseOtherBytes = 18 * GB;
  private nextLibraryId = 100;
  private nextQueueId = 500;
  private library = new Map<string, MediaItem>();
  private queue: MockQueueEntry[] = [];

  constructor(private readonly config: AppConfig) {
    this.seedInitialState();
  }

  private seedInitialState(): void {
    // Seed 2 downloaded movies, 1 downloaded TV show, and 1 active download
    this.seedDownloaded(INITIAL_CATALOG[0]!, '2026-12-08T20:15:00Z'); // Dune: Part Two
    this.seedDownloaded(INITIAL_CATALOG[2]!, '2026-12-05T14:30:00Z'); // Interstellar
    this.seedDownloaded(INITIAL_CATALOG[6]!, '2026-12-10T18:00:00Z'); // Severance (S1 & S2)

    // Seed an active download in progress for The Bear S1
    const bear = INITIAL_CATALOG[7]!;
    const libraryId = this.nextLibraryId++;
    const key = `tv:${bear.externalId}`;
    const seasons: SeasonInfo[] = (bear.seasons ?? []).map((s) => ({
      seasonNumber: s.seasonNumber,
      episodeCount: s.episodeCount,
      episodeFileCount: 0,
      monitored: s.seasonNumber === 1,
      sizeOnDiskBytes: 0,
    }));

    this.library.set(key, {
      id: key,
      externalId: bear.externalId,
      libraryId,
      type: 'tv',
      title: bear.title,
      year: bear.year,
      overview: bear.overview,
      posterUrl: bear.posterUrl,
      runtimeMinutes: bear.runtimeMinutes,
      rating: bear.rating,
      genres: bear.genres,
      state: 'downloading',
      sizeOnDiskBytes: 0,
      addedAt: '2026-12-11T23:45:00Z',
      progressPercent: 46,
      eta: '00:04:12',
      seasons,
    });

    this.queue.push({
      id: this.nextQueueId++,
      source: 'sonarr',
      mediaType: 'tv',
      libraryId,
      externalId: bear.externalId,
      title: 'The Bear — Season 1 (1080p WEB-DL)',
      sizeBytes: 6.8 * GB,
      progressPercent: 46,
      targetSeasons: [1],
    });
  }

  private seedDownloaded(entry: MockCatalogEntry, addedAt: string): void {
    const libraryId = this.nextLibraryId++;
    const key = `${entry.type}:${entry.externalId}`;
    const seasons: SeasonInfo[] | undefined = entry.seasons?.map((s) => ({
      seasonNumber: s.seasonNumber,
      episodeCount: s.episodeCount,
      episodeFileCount: s.episodeCount,
      monitored: true,
      sizeOnDiskBytes: s.estimatedSizeBytes,
    }));

    this.library.set(key, {
      id: key,
      externalId: entry.externalId,
      libraryId,
      type: entry.type,
      title: entry.title,
      year: entry.year,
      overview: entry.overview,
      posterUrl: entry.posterUrl,
      runtimeMinutes: entry.runtimeMinutes,
      rating: entry.rating,
      genres: entry.genres,
      state: 'downloaded',
      sizeOnDiskBytes: entry.estimatedSizeBytes,
      addedAt,
      progressPercent: 100,
      watchUrl: this.config.JELLYFIN_WEB_URL || 'auto',
      seasons,
    });
  }

  private catalogToMediaItem(entry: MockCatalogEntry): MediaItem {
    const key = `${entry.type}:${entry.externalId}`;
    const tracked = this.library.get(key);
    if (tracked) return structuredClone(tracked);

    return {
      id: key,
      externalId: entry.externalId,
      type: entry.type,
      title: entry.title,
      year: entry.year,
      overview: entry.overview,
      posterUrl: entry.posterUrl,
      runtimeMinutes: entry.runtimeMinutes,
      rating: entry.rating,
      genres: entry.genres,
      state: 'available',
      sizeOnDiskBytes: 0,
      seasons: entry.seasons?.map((s) => ({
        seasonNumber: s.seasonNumber,
        episodeCount: s.episodeCount,
        episodeFileCount: 0,
        monitored: false,
        sizeOnDiskBytes: 0,
      })),
    };
  }

  /** Gently advances mock downloads on queue polls so local UX feels alive */
  private tickDownloads(): void {
    const completedIds = new Set<number>();
    for (const q of this.queue) {
      q.progressPercent = Math.min(100, q.progressPercent + 7);
      const key = `${q.mediaType}:${q.externalId}`;
      const item = this.library.get(key);
      if (!item) continue;

      if (q.progressPercent >= 100) {
        completedIds.add(q.id);
        item.state = 'downloaded';
        item.progressPercent = 100;
        item.eta = undefined;
        item.watchUrl = this.config.JELLYFIN_WEB_URL || 'auto';

        if (item.type === 'movie') {
          item.sizeOnDiskBytes = q.sizeBytes;
        } else if (item.seasons) {
          const catalogEntry = INITIAL_CATALOG.find(
            (c) => c.type === 'tv' && c.externalId === item.externalId
          );
          const targets = new Set(
            q.targetSeasons ?? item.seasons.map((s) => s.seasonNumber)
          );
          item.seasons = item.seasons.map((s) => {
            if (!targets.has(s.seasonNumber)) return s;
            const catSeason = catalogEntry?.seasons?.find(
              (cs) => cs.seasonNumber === s.seasonNumber
            );
            return {
              ...s,
              monitored: true,
              episodeFileCount: s.episodeCount,
              sizeOnDiskBytes: catSeason?.estimatedSizeBytes ?? 6 * GB,
            };
          });
          item.sizeOnDiskBytes = item.seasons.reduce(
            (sum, s) => sum + s.sizeOnDiskBytes,
            0
          );
        }
      } else {
        item.progressPercent = q.progressPercent;
        const minsLeft = Math.max(1, Math.round((100 - q.progressPercent) / 12));
        item.eta = `00:0${minsLeft}:15`;
      }
    }

    if (completedIds.size > 0) {
      this.queue = this.queue.filter((q) => !completedIds.has(q.id));
    }
  }

  async search(query: string, type: MediaType | 'all'): Promise<MediaItem[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    return INITIAL_CATALOG.filter((entry) => {
      if (type !== 'all' && entry.type !== type) return false;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.overview.toLowerCase().includes(q) ||
        entry.genres.some((g) => g.toLowerCase().includes(q))
      );
    }).map((entry) => this.catalogToMediaItem(entry));
  }

  async getTrending(): Promise<TrendingResponse> {
    const movies = INITIAL_CATALOG.filter((c) => c.type === 'movie').map((c) =>
      this.catalogToMediaItem(c)
    );
    const tv = INITIAL_CATALOG.filter((c) => c.type === 'tv').map((c) =>
      this.catalogToMediaItem(c)
    );
    return { enabled: true, movies, tv };
  }

  async getBrowse(type: MediaType | 'all'): Promise<DiscoverBrowseResponse> {
    const movies = INITIAL_CATALOG.filter((c) => c.type === 'movie').map((c) =>
      this.catalogToMediaItem(c)
    );
    const tv = INITIAL_CATALOG.filter((c) => c.type === 'tv').map((c) =>
      this.catalogToMediaItem(c)
    );

    const shelves: DiscoverShelf[] = [];
    if (type === 'all' || type === 'movie') {
      shelves.push(
        {
          id: 'trending-movies',
          categoryId: 'trending',
          title: 'Trending Movies',
          mediaType: 'movie',
          items: movies,
        },
        {
          id: 'top-movies',
          categoryId: 'top_rated',
          title: 'Top Rated Movies',
          mediaType: 'movie',
          items: [...movies].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)),
        }
      );
    }
    if (type === 'all' || type === 'tv') {
      shelves.push(
        {
          id: 'trending-tv',
          categoryId: 'trending',
          title: 'Trending TV Shows',
          mediaType: 'tv',
          items: tv,
        },
        {
          id: 'top-tv',
          categoryId: 'top_rated',
          title: 'Top Rated TV Shows',
          mediaType: 'tv',
          items: [...tv].sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)),
        }
      );
    }

    return { enabled: true, genres: DISCOVER_GENRES, shelves };
  }

  async getCategory(
    categoryId: string,
    mediaType: MediaType,
    sort: CategorySort,
    page: number
  ): Promise<DiscoverCategoryResponse> {
    const genre = DISCOVER_GENRES.find((g) => g.id === categoryId);
    let items = INITIAL_CATALOG.filter((c) => c.type === mediaType).map((c) =>
      this.catalogToMediaItem(c)
    );

    if (genre) {
      const keyword = genre.name.toLowerCase().split(' ')[0]!;
      const filtered = items.filter((i) =>
        i.genres.some((g) => g.toLowerCase().includes(keyword))
      );
      if (filtered.length > 0) items = filtered;
    }

    if (sort === 'rating') {
      items.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    } else if (sort === 'newest') {
      items.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    }

    const title = genre
      ? `${genre.name} ${mediaType === 'movie' ? 'Movies' : 'TV Shows'}`
      : `${categoryId.replace('_', ' ')} ${mediaType === 'movie' ? 'Movies' : 'TV Shows'}`;

    return {
      enabled: true,
      categoryId,
      title,
      mediaType,
      page,
      totalPages: 1,
      items,
    };
  }

  async resolveTvDetails(tmdbId: number, title?: string): Promise<MediaItem> {
    const match =
      INITIAL_CATALOG.find((c) => c.type === 'tv' && c.externalId === tmdbId) ??
      (title
        ? INITIAL_CATALOG.find(
            (c) =>
              c.type === 'tv' && c.title.toLowerCase() === title.toLowerCase()
          )
        : undefined);
    if (!match) {
      throw new HttpError(404, `Mock TV show ${tmdbId} not found`);
    }
    return this.catalogToMediaItem(match);
  }

  async getLibrary(
    type: MediaType | 'all',
    sort: LibrarySort
  ): Promise<MediaItem[]> {
    let items = Array.from(this.library.values()).map((i) =>
      structuredClone(i)
    );
    if (type !== 'all') {
      items = items.filter((i) => i.type === type);
    }

    if (sort === 'size_desc') {
      items.sort((a, b) => b.sizeOnDiskBytes - a.sizeOnDiskBytes);
    } else if (sort === 'recent') {
      items.sort((a, b) => {
        const ta = a.addedAt ? Date.parse(a.addedAt) : 0;
        const tb = b.addedAt ? Date.parse(b.addedAt) : 0;
        return tb - ta;
      });
    } else {
      items.sort((a, b) => a.title.localeCompare(b.title));
    }

    return items;
  }

  async requestDownload(request: DownloadRequest): Promise<MediaItem> {
    const entry = INITIAL_CATALOG.find(
      (c) => c.type === request.type && c.externalId === request.externalId
    );
    if (!entry) {
      throw new HttpError(
        404,
        `Mock catalog item ${request.type}:${request.externalId} not found`
      );
    }

    const key = `${entry.type}:${entry.externalId}`;
    const existing = this.library.get(key);
    const libraryId = existing?.libraryId ?? this.nextLibraryId++;

    const targetSeasons =
      entry.type === 'tv'
        ? request.seasons && request.seasons.length > 0
          ? request.seasons
          : (entry.seasons ?? []).map((s) => s.seasonNumber)
        : undefined;

    const downloadSizeBytes =
      entry.type === 'movie'
        ? entry.estimatedSizeBytes
        : (entry.seasons ?? [])
            .filter((s) => targetSeasons?.includes(s.seasonNumber))
            .reduce((sum, s) => sum + s.estimatedSizeBytes, 0) ||
          entry.estimatedSizeBytes;

    const item: MediaItem = existing
      ? {
          ...existing,
          state: 'downloading',
          progressPercent: 12,
          eta: '00:06:30',
        }
      : {
          id: key,
          externalId: entry.externalId,
          libraryId,
          type: entry.type,
          title: entry.title,
          year: entry.year,
          overview: entry.overview,
          posterUrl: entry.posterUrl,
          runtimeMinutes: entry.runtimeMinutes,
          rating: entry.rating,
          genres: entry.genres,
          state: 'downloading',
          sizeOnDiskBytes: 0,
          addedAt: new Date().toISOString(),
          progressPercent: 12,
          eta: '00:06:30',
          seasons: entry.seasons?.map((s) => ({
            seasonNumber: s.seasonNumber,
            episodeCount: s.episodeCount,
            episodeFileCount: 0,
            monitored: targetSeasons?.includes(s.seasonNumber) ?? true,
            sizeOnDiskBytes: 0,
          })),
        };

    this.library.set(key, item);

    const seasonSuffix =
      targetSeasons && entry.type === 'tv'
        ? ` — Season ${targetSeasons.join(', ')}`
        : '';

    this.queue.push({
      id: this.nextQueueId++,
      source: entry.type === 'movie' ? 'radarr' : 'sonarr',
      mediaType: entry.type,
      libraryId,
      externalId: entry.externalId,
      title: `${entry.title}${seasonSuffix} (1080p WEB-DL)`,
      sizeBytes: downloadSizeBytes,
      progressPercent: 12,
      targetSeasons,
    });

    return structuredClone(item);
  }

  async getItemRejections(
    type: MediaType,
    libraryId: number
  ): Promise<ReleaseRejectionSummary> {
    const item = Array.from(this.library.values()).find(
      (i) => i.type === type && i.libraryId === libraryId
    );
    if (!item) {
      throw new HttpError(404, `Item ${type}/${libraryId} not found`);
    }
    return {
      title: item.title,
      mediaType: item.type,
      externalId: item.externalId,
      releaseCount: 4,
      approvedCount: 0,
      reasons: [
        { reason: 'CAM is not wanted in profile', count: 3 },
        { reason: 'Not enough seeders: 1 < 5', count: 1 },
      ],
      cleanedUp: false,
    };
  }

  async deleteItem(type: MediaType, libraryId: number): Promise<DeleteResult> {
    let targetKey: string | undefined;
    let freedBytes = 0;

    for (const [key, item] of this.library.entries()) {
      if (item.type === type && item.libraryId === libraryId) {
        targetKey = key;
        freedBytes = item.sizeOnDiskBytes;
        break;
      }
    }

    if (!targetKey) {
      throw new HttpError(404, `Item ${type}/${libraryId} not found in library`);
    }

    this.library.delete(targetKey);
    this.queue = this.queue.filter(
      (q) => !(q.mediaType === type && q.libraryId === libraryId)
    );

    return {
      deleted: true,
      freedBytes,
      mediaServerRefreshed: true,
      storage: await this.getStorage(),
    };
  }

  async deleteSeason(
    seriesId: number,
    seasonNumber: number
  ): Promise<DeleteResult> {
    const item = Array.from(this.library.values()).find(
      (i) => i.type === 'tv' && i.libraryId === seriesId
    );
    if (!item || !item.seasons) {
      throw new HttpError(404, `TV show ${seriesId} not found`);
    }

    const season = item.seasons.find((s) => s.seasonNumber === seasonNumber);
    if (!season) {
      throw new HttpError(404, `Season ${seasonNumber} not found`);
    }

    const freedBytes = season.sizeOnDiskBytes;
    season.episodeFileCount = 0;
    season.sizeOnDiskBytes = 0;
    season.monitored = false;

    item.sizeOnDiskBytes = item.seasons.reduce(
      (sum, s) => sum + s.sizeOnDiskBytes,
      0
    );
    if (item.sizeOnDiskBytes === 0) {
      item.state = 'queued';
      item.watchUrl = undefined;
    }

    return {
      deleted: true,
      freedBytes,
      mediaServerRefreshed: true,
      storage: await this.getStorage(),
    };
  }

  async bulkDelete(
    items: Array<{ type: MediaType; id: number }>
  ): Promise<BulkDeleteResult> {
    let deletedCount = 0;
    let failedCount = 0;
    let freedBytes = 0;

    for (const target of items) {
      try {
        const res = await this.deleteItem(target.type, target.id);
        deletedCount++;
        freedBytes += res.freedBytes;
      } catch {
        failedCount++;
      }
    }

    return {
      deletedCount,
      failedCount,
      freedBytes,
      mediaServerRefreshed: deletedCount > 0,
      storage: await this.getStorage(),
    };
  }

  async getQueue(): Promise<QueueItem[]> {
    this.tickDownloads();
    return this.queue.map((q) => {
      const sizeLeftBytes = Math.round(
        q.sizeBytes * ((100 - q.progressPercent) / 100)
      );
      return {
        id: q.id,
        source: q.source,
        mediaType: q.mediaType,
        libraryId: q.libraryId,
        title: q.title,
        progressPercent: q.progressPercent,
        sizeBytes: q.sizeBytes,
        sizeLeftBytes,
        eta: `00:0${Math.max(1, Math.round((100 - q.progressPercent) / 15))}:20`,
        status: 'downloading',
      };
    });
  }

  async cancelQueueItem(
    source: 'radarr' | 'sonarr',
    queueId: number
  ): Promise<void> {
    const idx = this.queue.findIndex(
      (q) => q.source === source && q.id === queueId
    );
    if (idx === -1) {
      throw new HttpError(404, `Queue item ${queueId} not found`);
    }
    const [removed] = this.queue.splice(idx, 1);
    if (removed) {
      const key = `${removed.mediaType}:${removed.externalId}`;
      const item = this.library.get(key);
      if (item && item.sizeOnDiskBytes === 0) {
        this.library.delete(key);
      } else if (item) {
        item.state = 'downloaded';
        item.eta = undefined;
      }
    }
  }

  async getStorage(): Promise<StorageInfo> {
    let moviesBytes = 0;
    let tvBytes = 0;
    for (const item of this.library.values()) {
      if (item.type === 'movie') moviesBytes += item.sizeOnDiskBytes;
      else tvBytes += item.sizeOnDiskBytes;
    }

    const usedBytes = this.baseOtherBytes + moviesBytes + tvBytes;
    const freeBytes = Math.max(0, this.totalDiskBytes - usedBytes);
    const usedPercent =
      Math.round((usedBytes / this.totalDiskBytes) * 1000) / 10;

    return {
      mountPath: this.config.MEDIA_ROOT,
      isMounted: true,
      totalBytes: this.totalDiskBytes,
      usedBytes,
      freeBytes,
      usedPercent,
      moviesBytes,
      tvBytes,
      otherBytes: this.baseOtherBytes,
    };
  }

  async getStatus(): Promise<SystemStatus> {
    return {
      mockMode: true,
      passcodeEnabled: Boolean(this.config.APP_PASSCODE),
      tmdbEnabled: true,
      jellyfinWebUrl: this.config.JELLYFIN_WEB_URL || 'auto',
      storage: await this.getStorage(),
      services: [
        {
          name: 'jellyfin',
          label: 'Jellyfin Media Server',
          configured: true,
          connected: true,
          version: '10.10.6 (Mock)',
          adminUrl: 'http://raspberrypi.local:8096',
        },
        {
          name: 'radarr',
          label: 'Radarr (Movies)',
          configured: true,
          connected: true,
          version: '5.18.0 (Mock)',
          adminUrl: 'http://raspberrypi.local:7878',
        },
        {
          name: 'sonarr',
          label: 'Sonarr (TV Shows)',
          configured: true,
          connected: true,
          version: '4.0.12 (Mock)',
          adminUrl: 'http://raspberrypi.local:8989',
        },
        {
          name: 'prowlarr',
          label: 'Prowlarr',
          configured: true,
          connected: true,
          version: '1.31.0 (Mock)',
          adminUrl: 'http://raspberrypi.local:9696',
        },
      ],
    };
  }
}
