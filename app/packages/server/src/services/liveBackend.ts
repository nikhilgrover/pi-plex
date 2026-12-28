import type {
  BulkDeleteResult,
  CategorySort,
  DeleteResult,
  DiscoverBrowseResponse,
  DiscoverCategoryResponse,
  DiscoverShelf,
  DownloadRequest,
  DownloadState,
  MediaItem,
  MediaType,
  QueueItem,
  ReleaseRejectionSummary,
  SeasonInfo,
  ServiceHealth,
  StorageInfo,
  SystemStatus,
  TrendingResponse,
} from '@pi-plex/shared';
import type { AppConfig } from '../config.js';
import { fetchJson, HttpError } from '../clients/http.js';
import {
  RadarrClient,
  type RadarrImage,
  type RadarrMovie,
  type RadarrQueueRecord,
} from '../clients/radarr.js';
import {
  SonarrClient,
  type SonarrQueueRecord,
  type SonarrSeries,
} from '../clients/sonarr.js';
import { JellyfinClient } from '../clients/jellyfin.js';
import {
  DISCOVER_GENRES,
  TmdbClient,
  tmdbBackdropUrl,
  tmdbPosterUrl,
  type TmdbTrendingItem,
} from '../clients/tmdb.js';
import { getDiskStorageInfo } from './storageService.js';
import type { LibrarySort, MediaBackend } from './backend.js';
import {
  DownloadRejectedError,
  formatRejectionMessage,
  summarizeReleases,
} from './rejections.js';

function pickImage(
  images: RadarrImage[] | undefined,
  coverType: 'poster' | 'fanart'
): string | undefined {
  const img = images?.find((i) => i.coverType === coverType);
  return img?.remoteUrl ?? img?.url;
}

function calcProgress(size: number, sizeLeft: number): number {
  if (!size || size <= 0) return 0;
  const done = Math.max(0, size - sizeLeft);
  return Math.min(100, Math.round((done / size) * 100));
}

function sortLibrary(items: MediaItem[], sort: LibrarySort): MediaItem[] {
  const copy = [...items];
  if (sort === 'size_desc') {
    copy.sort((a, b) => b.sizeOnDiskBytes - a.sizeOnDiskBytes);
  } else if (sort === 'recent') {
    copy.sort((a, b) => {
      const ta = a.addedAt ? Date.parse(a.addedAt) : 0;
      const tb = b.addedAt ? Date.parse(b.addedAt) : 0;
      return tb - ta;
    });
  } else {
    copy.sort((a, b) => a.title.localeCompare(b.title));
  }
  return copy;
}

export class LiveMediaBackend implements MediaBackend {
  private readonly radarr: RadarrClient;
  private readonly sonarr: SonarrClient;
  private readonly jellyfin: JellyfinClient;
  private readonly tmdb: TmdbClient;
  private trendingCache?: {
    expiresAt: number;
    movies: TmdbTrendingItem[];
    tv: Array<{ item: TmdbTrendingItem; tvdbId: number }>;
  };
  private trendingInflight?: Promise<{
    movies: TmdbTrendingItem[];
    tv: Array<{ item: TmdbTrendingItem; tvdbId: number }>;
  }>;

  constructor(private readonly config: AppConfig) {
    this.radarr = new RadarrClient(config.RADARR_URL, config.RADARR_API_KEY);
    this.sonarr = new SonarrClient(config.SONARR_URL, config.SONARR_API_KEY);
    this.jellyfin = new JellyfinClient(
      config.JELLYFIN_URL,
      config.JELLYFIN_API_KEY,
      config.JELLYFIN_WEB_URL
    );
    this.tmdb = new TmdbClient(config.TMDB_API_KEY);
  }

  private mapRadarrMovie(
    movie: RadarrMovie,
    queueByMovieId: Map<number, RadarrQueueRecord>
  ): MediaItem {
    const queue = movie.id ? queueByMovieId.get(movie.id) : undefined;
    let state: DownloadState = 'available';
    let progressPercent: number | undefined;
    let eta: string | undefined;

    if (queue) {
      state = 'downloading';
      progressPercent = calcProgress(queue.size, queue.sizeleft);
      eta = queue.timeleft;
    } else if (movie.hasFile) {
      state = 'downloaded';
      progressPercent = 100;
    } else if (movie.id) {
      state = 'queued';
    }

    return {
      id: `movie:${movie.tmdbId}`,
      externalId: movie.tmdbId,
      libraryId: movie.id,
      type: 'movie',
      title: movie.title,
      year: movie.year,
      overview: movie.overview ?? '',
      posterUrl: pickImage(movie.images, 'poster'),
      backdropUrl: pickImage(movie.images, 'fanart'),
      runtimeMinutes: movie.runtime,
      rating: movie.ratings?.tmdb?.value ?? movie.ratings?.imdb?.value,
      genres: movie.genres ?? [],
      state,
      sizeOnDiskBytes: movie.sizeOnDisk ?? 0,
      addedAt: movie.added,
      progressPercent,
      eta,
      watchUrl:
        state === 'downloaded' ? this.jellyfin.watchUrl : undefined,
    };
  }

  private mapSonarrSeries(
    series: SonarrSeries,
    queueBySeriesId: Map<number, SonarrQueueRecord[]>
  ): MediaItem {
    const queues = series.id ? (queueBySeriesId.get(series.id) ?? []) : [];
    const episodeFiles = series.statistics?.episodeFileCount ?? 0;

    let state: DownloadState = 'available';
    let progressPercent: number | undefined;
    let eta: string | undefined;

    if (queues.length > 0) {
      state = 'downloading';
      const totalSize = queues.reduce((sum, q) => sum + (q.size || 0), 0);
      const totalLeft = queues.reduce((sum, q) => sum + (q.sizeleft || 0), 0);
      progressPercent = calcProgress(totalSize, totalLeft);
      eta = queues[0]?.timeleft;
    } else if (episodeFiles > 0) {
      state = 'downloaded';
      progressPercent = 100;
    } else if (series.id) {
      state = 'queued';
    }

    const seasons: SeasonInfo[] = (series.seasons ?? [])
      .filter((s) => s.seasonNumber > 0)
      .map((s) => ({
        seasonNumber: s.seasonNumber,
        episodeCount:
          s.statistics?.totalEpisodeCount ?? s.statistics?.episodeCount ?? 0,
        episodeFileCount: s.statistics?.episodeFileCount ?? 0,
        monitored: s.monitored,
        sizeOnDiskBytes: s.statistics?.sizeOnDisk ?? 0,
      }))
      .sort((a, b) => a.seasonNumber - b.seasonNumber);

    return {
      id: `tv:${series.tvdbId}`,
      externalId: series.tvdbId,
      libraryId: series.id,
      type: 'tv',
      title: series.title,
      year: series.year,
      overview: series.overview ?? '',
      posterUrl: pickImage(series.images, 'poster'),
      backdropUrl: pickImage(series.images, 'fanart'),
      runtimeMinutes: series.runtime,
      rating: series.ratings?.value,
      genres: series.genres ?? [],
      state,
      sizeOnDiskBytes: series.statistics?.sizeOnDisk ?? 0,
      addedAt: series.added,
      progressPercent,
      eta,
      watchUrl:
        state === 'downloaded' ? this.jellyfin.watchUrl : undefined,
      seasons,
    };
  }

  private async safeQueues(): Promise<{
    radarrMap: Map<number, RadarrQueueRecord>;
    sonarrMap: Map<number, SonarrQueueRecord[]>;
    radarrRecords: RadarrQueueRecord[];
    sonarrRecords: SonarrQueueRecord[];
  }> {
    const [radarrRecords, sonarrRecords] = await Promise.all([
      this.radarr.isConfigured
        ? this.radarr.getQueue().catch(() => [])
        : Promise.resolve([]),
      this.sonarr.isConfigured
        ? this.sonarr.getQueue().catch(() => [])
        : Promise.resolve([]),
    ]);

    const radarrMap = new Map<number, RadarrQueueRecord>();
    for (const r of radarrRecords) {
      radarrMap.set(r.movieId, r);
    }

    const sonarrMap = new Map<number, SonarrQueueRecord[]>();
    for (const s of sonarrRecords) {
      const list = sonarrMap.get(s.seriesId) ?? [];
      list.push(s);
      sonarrMap.set(s.seriesId, list);
    }

    return { radarrMap, sonarrMap, radarrRecords, sonarrRecords };
  }

  async search(query: string, type: MediaType | 'all'): Promise<MediaItem[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const includeMovies = type === 'all' || type === 'movie';
    const includeTv = type === 'all' || type === 'tv';

    const [{ radarrMap, sonarrMap }, moviesLookup, seriesLookup, existingMovies, existingSeries] =
      await Promise.all([
        this.safeQueues(),
        includeMovies && this.radarr.isConfigured
          ? this.radarr.lookupMovies(trimmed).catch(() => [])
          : Promise.resolve([]),
        includeTv && this.sonarr.isConfigured
          ? this.sonarr.lookupSeries(trimmed).catch(() => [])
          : Promise.resolve([]),
        includeMovies && this.radarr.isConfigured
          ? this.radarr.getMovies().catch(() => [])
          : Promise.resolve([]),
        includeTv && this.sonarr.isConfigured
          ? this.sonarr.getSeries().catch(() => [])
          : Promise.resolve([]),
      ]);

    const existingMovieByTmdb = new Map<number, RadarrMovie>();
    for (const m of existingMovies) existingMovieByTmdb.set(m.tmdbId, m);

    const existingSeriesByTvdb = new Map<number, SonarrSeries>();
    for (const s of existingSeries) existingSeriesByTvdb.set(s.tvdbId, s);

    const results: MediaItem[] = [];

    for (const m of moviesLookup.slice(0, 18)) {
      const merged = existingMovieByTmdb.get(m.tmdbId) ?? m;
      results.push(this.mapRadarrMovie(merged, radarrMap));
    }

    for (const s of seriesLookup.slice(0, 18)) {
      const merged = existingSeriesByTvdb.get(s.tvdbId) ?? s;
      results.push(this.mapSonarrSeries(merged, sonarrMap));
    }

    // Interleave nicely when searching 'all' by prioritizing exact title matches
    const lowerQ = trimmed.toLowerCase();
    results.sort((a, b) => {
      const aExact = a.title.toLowerCase().startsWith(lowerQ) ? 0 : 1;
      const bExact = b.title.toLowerCase().startsWith(lowerQ) ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      return (b.rating ?? 0) - (a.rating ?? 0);
    });

    return results;
  }

  private async loadTmdbTrending(): Promise<{
    movies: TmdbTrendingItem[];
    tv: Array<{ item: TmdbTrendingItem; tvdbId: number }>;
  }> {
    const now = Date.now();
    if (this.trendingCache && this.trendingCache.expiresAt > now) {
      return {
        movies: this.trendingCache.movies,
        tv: this.trendingCache.tv,
      };
    }

    if (this.trendingInflight) {
      return this.trendingInflight;
    }

    const fetchPromise = (async () => {
      const [rawMovies, rawTv] = await Promise.all([
        this.tmdb.getTrendingMovies().catch(() => []),
        this.tmdb.getTrendingTv().catch(() => []),
      ]);

      const movies = rawMovies.slice(0, 12);
      const tvSlice = rawTv.slice(0, 12);

      // Resolve TVDB IDs in small batches of 4 to avoid choking Pi Wi-Fi/DNS
      const resolvedTv: Array<{ item: TmdbTrendingItem; tvdbId: number }> = [];
      const batchSize = 4;
      for (let i = 0; i < tvSlice.length; i += batchSize) {
        const batch = tvSlice.slice(i, i + batchSize);
        const batchResults = await Promise.all(
          batch.map(async (item) => {
            const tvdbId = await this.tmdb.getTvExternalTvdbId(item.id);
            return tvdbId ? { item, tvdbId } : null;
          })
        );
        for (const r of batchResults) {
          if (r) resolvedTv.push(r);
        }
      }

      // Only cache complete results so a transient boot/DNS glitch isn't stuck in cache
      if (movies.length > 0 && resolvedTv.length >= Math.min(6, tvSlice.length)) {
        this.trendingCache = {
          expiresAt: Date.now() + 15 * 60 * 1000,
          movies,
          tv: resolvedTv,
        };
      }

      return { movies, tv: resolvedTv };
    })().finally(() => {
      this.trendingInflight = undefined;
    });

    this.trendingInflight = fetchPromise;
    return fetchPromise;
  }

  async getTrending(): Promise<TrendingResponse> {
    if (!this.tmdb.isConfigured) {
      return { enabled: false, movies: [], tv: [] };
    }

    const [
      { radarrMap, sonarrMap },
      { movies: trendingMovies, tv: trendingTv },
      existingMovies,
      existingSeries,
    ] = await Promise.all([
      this.safeQueues(),
      this.loadTmdbTrending(),
      this.radarr.isConfigured
        ? this.radarr.getMovies().catch(() => [])
        : Promise.resolve([]),
      this.sonarr.isConfigured
        ? this.sonarr.getSeries().catch(() => [])
        : Promise.resolve([]),
    ]);

    const movieByTmdb = new Map(existingMovies.map((m) => [m.tmdbId, m]));
    const seriesByTvdb = new Map(existingSeries.map((s) => [s.tvdbId, s]));
    const seriesByTitle = new Map(
      existingSeries.map((s) => [s.title.toLowerCase(), s])
    );

    const movies: MediaItem[] = trendingMovies.map((item) => {
      const existing = movieByTmdb.get(item.id);
      if (existing) {
        return this.mapRadarrMovie(existing, radarrMap);
      }
      const year = item.release_date
        ? Number.parseInt(item.release_date.slice(0, 4), 10)
        : undefined;
      return {
        id: `movie:${item.id}`,
        externalId: item.id,
        type: 'movie',
        title: item.title ?? 'Untitled',
        year: Number.isNaN(year) ? undefined : year,
        overview: item.overview ?? '',
        posterUrl: tmdbPosterUrl(item.poster_path),
        backdropUrl: tmdbBackdropUrl(item.backdrop_path),
        rating: item.vote_average
          ? Math.round(item.vote_average * 10) / 10
          : undefined,
        genres: [],
        state: 'available',
        sizeOnDiskBytes: 0,
      };
    });

    const tv: MediaItem[] = trendingTv.map(({ item, tvdbId }) => {
      const title = item.name ?? item.title ?? 'Untitled';
      const existing =
        seriesByTvdb.get(tvdbId) ?? seriesByTitle.get(title.toLowerCase());
      if (existing) {
        return this.mapSonarrSeries(existing, sonarrMap);
      }
      const year = item.first_air_date
        ? Number.parseInt(item.first_air_date.slice(0, 4), 10)
        : undefined;
      return {
        id: `tv:${tvdbId}`,
        externalId: tvdbId,
        type: 'tv',
        title,
        year: Number.isNaN(year) ? undefined : year,
        overview: item.overview ?? '',
        posterUrl: tmdbPosterUrl(item.poster_path),
        backdropUrl: tmdbBackdropUrl(item.backdrop_path),
        rating: item.vote_average
          ? Math.round(item.vote_average * 10) / 10
          : undefined,
        genres: [],
        state: 'available',
        sizeOnDiskBytes: 0,
      };
    });

    return {
      enabled: true,
      movies,
      tv,
    };
  }

  private mapTmdbDiscoverMovie(
    item: TmdbTrendingItem,
    movieByTmdb: Map<number, RadarrMovie>,
    radarrMap: Map<number, RadarrQueueRecord>
  ): MediaItem {
    const existing = movieByTmdb.get(item.id);
    if (existing) {
      return this.mapRadarrMovie(existing, radarrMap);
    }
    const year = item.release_date
      ? Number.parseInt(item.release_date.slice(0, 4), 10)
      : undefined;
    return {
      id: `movie:${item.id}`,
      externalId: item.id,
      tmdbId: item.id,
      type: 'movie',
      title: item.title ?? 'Untitled',
      year: Number.isNaN(year) ? undefined : year,
      overview: item.overview ?? '',
      posterUrl: tmdbPosterUrl(item.poster_path),
      backdropUrl: tmdbBackdropUrl(item.backdrop_path),
      rating: item.vote_average
        ? Math.round(item.vote_average * 10) / 10
        : undefined,
      genres: [],
      state: 'available',
      sizeOnDiskBytes: 0,
    };
  }

  private mapTmdbDiscoverTv(
    item: TmdbTrendingItem,
    seriesByTitle: Map<string, SonarrSeries>,
    sonarrMap: Map<number, SonarrQueueRecord[]>
  ): MediaItem {
    const title = item.name ?? item.title ?? 'Untitled';
    const existing = seriesByTitle.get(title.toLowerCase());
    if (existing) {
      return { ...this.mapSonarrSeries(existing, sonarrMap), tmdbId: item.id };
    }
    const year = item.first_air_date
      ? Number.parseInt(item.first_air_date.slice(0, 4), 10)
      : undefined;
    return {
      id: `tv:tmdb:${item.id}`,
      externalId: 0,
      tmdbId: item.id,
      type: 'tv',
      title,
      year: Number.isNaN(year) ? undefined : year,
      overview: item.overview ?? '',
      posterUrl: tmdbPosterUrl(item.poster_path),
      backdropUrl: tmdbBackdropUrl(item.backdrop_path),
      rating: item.vote_average
        ? Math.round(item.vote_average * 10) / 10
        : undefined,
      genres: [],
      state: 'available',
      sizeOnDiskBytes: 0,
    };
  }

  async getBrowse(type: MediaType | 'all'): Promise<DiscoverBrowseResponse> {
    if (!this.tmdb.isConfigured) {
      return { enabled: false, genres: DISCOVER_GENRES, shelves: [] };
    }

    const includeMovies = type === 'all' || type === 'movie';
    const includeTv = type === 'all' || type === 'tv';

    const [
      { radarrMap, sonarrMap },
      existingMovies,
      existingSeries,
      trendingMovies,
      trendingTv,
      newMovies,
      popularTv,
      topMovies,
      topTv,
    ] = await Promise.all([
      this.safeQueues(),
      includeMovies && this.radarr.isConfigured
        ? this.radarr.getMovies().catch(() => [])
        : Promise.resolve([]),
      includeTv && this.sonarr.isConfigured
        ? this.sonarr.getSeries().catch(() => [])
        : Promise.resolve([]),
      includeMovies
        ? this.tmdb.getCollection('movie', 'trending').catch(() => ({ page: 1, totalPages: 1, results: [] }))
        : Promise.resolve({ page: 1, totalPages: 1, results: [] }),
      includeTv
        ? this.tmdb.getCollection('tv', 'trending').catch(() => ({ page: 1, totalPages: 1, results: [] }))
        : Promise.resolve({ page: 1, totalPages: 1, results: [] }),
      includeMovies
        ? this.tmdb.getCollection('movie', 'new_releases').catch(() => ({ page: 1, totalPages: 1, results: [] }))
        : Promise.resolve({ page: 1, totalPages: 1, results: [] }),
      includeTv
        ? this.tmdb.getCollection('tv', 'popular').catch(() => ({ page: 1, totalPages: 1, results: [] }))
        : Promise.resolve({ page: 1, totalPages: 1, results: [] }),
      includeMovies
        ? this.tmdb.getCollection('movie', 'top_rated').catch(() => ({ page: 1, totalPages: 1, results: [] }))
        : Promise.resolve({ page: 1, totalPages: 1, results: [] }),
      includeTv
        ? this.tmdb.getCollection('tv', 'top_rated').catch(() => ({ page: 1, totalPages: 1, results: [] }))
        : Promise.resolve({ page: 1, totalPages: 1, results: [] }),
    ]);

    const movieByTmdb = new Map(existingMovies.map((m) => [m.tmdbId, m]));
    const seriesByTitle = new Map(
      existingSeries.map((s) => [s.title.toLowerCase(), s])
    );

    const shelves: DiscoverShelf[] = [];

    const addMovieShelf = (
      id: string,
      categoryId: string,
      title: string,
      items: TmdbTrendingItem[]
    ) => {
      if (!includeMovies || items.length === 0) return;
      shelves.push({
        id,
        categoryId,
        title,
        mediaType: 'movie',
        items: items
          .slice(0, 14)
          .map((i) => this.mapTmdbDiscoverMovie(i, movieByTmdb, radarrMap)),
      });
    };

    const addTvShelf = (
      id: string,
      categoryId: string,
      title: string,
      items: TmdbTrendingItem[]
    ) => {
      if (!includeTv || items.length === 0) return;
      shelves.push({
        id,
        categoryId,
        title,
        mediaType: 'tv',
        items: items
          .slice(0, 14)
          .map((i) => this.mapTmdbDiscoverTv(i, seriesByTitle, sonarrMap)),
      });
    };

    addMovieShelf('trending-movies', 'trending', 'Trending Movies', trendingMovies.results);
    addTvShelf('trending-tv', 'trending', 'Trending TV Shows', trendingTv.results);
    addMovieShelf('new-movies', 'new_releases', 'New & In Theaters', newMovies.results);
    addTvShelf('popular-tv', 'popular', 'Popular TV Shows', popularTv.results);
    addMovieShelf('top-movies', 'top_rated', 'Top Rated Movies', topMovies.results);
    addTvShelf('top-tv', 'top_rated', 'Top Rated TV Shows', topTv.results);

    return {
      enabled: true,
      genres: DISCOVER_GENRES,
      shelves,
    };
  }

  async getCategory(
    categoryId: string,
    mediaType: MediaType,
    sort: CategorySort,
    page: number
  ): Promise<DiscoverCategoryResponse> {
    if (!this.tmdb.isConfigured) {
      return {
        enabled: false,
        categoryId,
        title: categoryId,
        mediaType,
        page: 1,
        totalPages: 1,
        items: [],
      };
    }

    const collectionTitles: Record<string, string> = {
      trending: mediaType === 'movie' ? 'Trending Movies' : 'Trending TV Shows',
      new_releases: mediaType === 'movie' ? 'New & In Theaters' : 'Currently Airing TV',
      popular: mediaType === 'movie' ? 'Popular Movies' : 'Popular TV Shows',
      top_rated: mediaType === 'movie' ? 'Top Rated Movies' : 'Top Rated TV Shows',
    };

    const genre = DISCOVER_GENRES.find((g) => g.id === categoryId);
    let title = collectionTitles[categoryId] ?? genre?.name ?? categoryId;

    const [{ radarrMap, sonarrMap }, existingMovies, existingSeries, paged] =
      await Promise.all([
        this.safeQueues(),
        mediaType === 'movie' && this.radarr.isConfigured
          ? this.radarr.getMovies().catch(() => [])
          : Promise.resolve([]),
        mediaType === 'tv' && this.sonarr.isConfigured
          ? this.sonarr.getSeries().catch(() => [])
          : Promise.resolve([]),
        categoryId in collectionTitles
          ? this.tmdb
              .getCollection(
                mediaType,
                categoryId as 'trending' | 'popular' | 'top_rated' | 'new_releases',
                page
              )
              .catch(() => ({ page, totalPages: 1, results: [] }))
          : (() => {
              const genreId =
                mediaType === 'movie' ? genre?.movieGenreId : genre?.tvGenreId;
              if (!genreId) {
                return Promise.resolve({ page: 1, totalPages: 1, results: [] });
              }
              title = `${genre!.name} ${mediaType === 'movie' ? 'Movies' : 'TV Shows'}`;
              return this.tmdb
                .discoverByGenre(mediaType, genreId, sort, page)
                .catch(() => ({ page, totalPages: 1, results: [] }));
            })(),
      ]);

    const movieByTmdb = new Map(existingMovies.map((m) => [m.tmdbId, m]));
    const seriesByTitle = new Map(
      existingSeries.map((s) => [s.title.toLowerCase(), s])
    );

    const items =
      mediaType === 'movie'
        ? paged.results.map((i) =>
            this.mapTmdbDiscoverMovie(i, movieByTmdb, radarrMap)
          )
        : paged.results.map((i) =>
            this.mapTmdbDiscoverTv(i, seriesByTitle, sonarrMap)
          );

    return {
      enabled: true,
      categoryId,
      title,
      mediaType,
      page: paged.page,
      totalPages: paged.totalPages,
      items,
    };
  }

  async resolveTvDetails(tmdbId: number, title?: string): Promise<MediaItem> {
    if (!this.sonarr.isConfigured) {
      throw new HttpError(503, 'Sonarr is not configured.');
    }

    const [{ sonarrMap }, existingSeries, tvdbId] = await Promise.all([
      this.safeQueues(),
      this.sonarr.getSeries().catch(() => []),
      this.tmdb.getTvExternalTvdbId(tmdbId),
    ]);

    if (tvdbId) {
      const existing = existingSeries.find((s) => s.tvdbId === tvdbId);
      if (existing) {
        return { ...this.mapSonarrSeries(existing, sonarrMap), tmdbId };
      }
      const lookedUp = await this.sonarr.lookupSeriesByTvdbId(tvdbId);
      return { ...this.mapSonarrSeries(lookedUp, sonarrMap), tmdbId };
    }

    if (title) {
      const results = await this.sonarr.lookupSeries(title);
      const match =
        results.find((s) => s.title.toLowerCase() === title.toLowerCase()) ??
        results[0];
      if (match) {
        const existing = existingSeries.find((s) => s.tvdbId === match.tvdbId);
        return {
          ...this.mapSonarrSeries(existing ?? match, sonarrMap),
          tmdbId,
        };
      }
    }

    throw new HttpError(
      404,
      `Could not match TV show (TMDB ${tmdbId}) in Sonarr.`
    );
  }

  async getLibrary(
    type: MediaType | 'all',
    sort: LibrarySort
  ): Promise<MediaItem[]> {
    const includeMovies = type === 'all' || type === 'movie';
    const includeTv = type === 'all' || type === 'tv';

    const [{ radarrMap, sonarrMap }, movies, series] = await Promise.all([
      this.safeQueues(),
      includeMovies && this.radarr.isConfigured
        ? this.radarr.getMovies().catch(() => [])
        : Promise.resolve([]),
      includeTv && this.sonarr.isConfigured
        ? this.sonarr.getSeries().catch(() => [])
        : Promise.resolve([]),
    ]);

    const items: MediaItem[] = [
      ...movies.map((m) => this.mapRadarrMovie(m, radarrMap)),
      ...series.map((s) => this.mapSonarrSeries(s, sonarrMap)),
    ];

    return sortLibrary(items, sort);
  }

  async requestDownload(request: DownloadRequest): Promise<MediaItem> {
    const { radarrMap, sonarrMap } = await this.safeQueues();

    if (request.type === 'movie') {
      if (!this.radarr.isConfigured) {
        throw new HttpError(
          503,
          'Radarr is not configured. Run `make configure` to populate RADARR_API_KEY.'
        );
      }
      const existing = (await this.radarr.getMovies()).find(
        (m) => m.tmdbId === request.externalId
      );
      if (existing?.id) {
        if (existing.hasFile) {
          return this.mapRadarrMovie(existing, radarrMap);
        }
        // Re-check releases on an already-queued movie
        const releases = await this.radarr.getReleases(existing.id);
        const summary = summarizeReleases(releases, {
          title: existing.title,
          mediaType: 'movie',
          externalId: existing.tmdbId,
          cleanedUp: false,
        });
        if (summary.approvedCount > 0) {
          await this.radarr.triggerMovieSearch(existing.id);
          return this.mapRadarrMovie(existing, radarrMap);
        }
        if (!request.monitorIfUnavailable) {
          throw new DownloadRejectedError(
            formatRejectionMessage(summary),
            summary
          );
        }
        return this.mapRadarrMovie(existing, radarrMap);
      }

      // Add without auto-searching first so we can verify releases & auto-clean if all rejected
      const added = await this.radarr.addMovie(request.externalId, {
        searchForMovie: false,
      });
      if (!added.id) {
        return this.mapRadarrMovie(added, radarrMap);
      }

      if (request.monitorIfUnavailable) {
        await this.radarr.triggerMovieSearch(added.id).catch(() => {});
        return this.mapRadarrMovie(added, radarrMap);
      }

      const releases = await this.radarr.getReleases(added.id);
      const summary = summarizeReleases(releases, {
        title: added.title,
        mediaType: 'movie',
        externalId: added.tmdbId,
        cleanedUp: true,
      });

      if (summary.approvedCount === 0) {
        await this.radarr.deleteMovie(added.id).catch(() => {});
        throw new DownloadRejectedError(
          formatRejectionMessage(summary),
          summary
        );
      }

      await this.radarr.triggerMovieSearch(added.id);
      return this.mapRadarrMovie(added, radarrMap);
    }

    if (!this.sonarr.isConfigured) {
      throw new HttpError(
        503,
        'Sonarr is not configured. Run `make configure` to populate SONARR_API_KEY.'
      );
    }

    const existing = (await this.sonarr.getSeries()).find(
      (s) => s.tvdbId === request.externalId
    );
    if (existing?.id) {
      const targetSeasons =
        request.seasons && request.seasons.length > 0 ? request.seasons : [];

      if (request.monitorIfUnavailable) {
        const updated =
          targetSeasons.length > 0
            ? await this.sonarr.monitorAndSearchSeasons(
                existing.id,
                targetSeasons
              )
            : existing;
        return this.mapSonarrSeries(updated, sonarrMap);
      }

      if (targetSeasons.length > 0) {
        await this.sonarr.monitorAndSearchSeasons(existing.id, targetSeasons, {
          search: false,
        });
        const releases = await this.sonarr.getReleases(
          existing.id,
          targetSeasons[0]
        );
        const summary = summarizeReleases(releases, {
          title: existing.title,
          mediaType: 'tv',
          externalId: existing.tvdbId,
          seasons: targetSeasons,
          cleanedUp: true,
        });

        if (summary.approvedCount === 0) {
          await this.sonarr
            .unmonitorSeasons(existing.id, targetSeasons)
            .catch(() => {});
          throw new DownloadRejectedError(
            formatRejectionMessage(summary),
            summary
          );
        }

        await this.sonarr.triggerSeasonSearches(existing.id, targetSeasons);
        const refreshed = await this.sonarr.getSeriesById(existing.id);
        return this.mapSonarrSeries(refreshed, sonarrMap);
      }

      return this.mapSonarrSeries(existing, sonarrMap);
    }

    const added = await this.sonarr.addSeries(
      request.externalId,
      request.seasons,
      { searchForMissingEpisodes: Boolean(request.monitorIfUnavailable) }
    );
    if (!added.id || request.monitorIfUnavailable) {
      return this.mapSonarrSeries(added, sonarrMap);
    }

    await this.sonarr.waitForEpisodes(added.id);
    const targetSeasons =
      request.seasons && request.seasons.length > 0
        ? request.seasons
        : (added.seasons ?? [])
            .filter((s) => s.seasonNumber > 0)
            .map((s) => s.seasonNumber);

    const checkSeason = targetSeasons[0];
    const releases = await this.sonarr.getReleases(added.id, checkSeason);
    const summary = summarizeReleases(releases, {
      title: added.title,
      mediaType: 'tv',
      externalId: added.tvdbId,
      seasons: request.seasons,
      cleanedUp: true,
    });

    if (summary.approvedCount === 0) {
      await this.sonarr.deleteSeries(added.id).catch(() => {});
      throw new DownloadRejectedError(
        formatRejectionMessage(summary),
        summary
      );
    }

    await this.sonarr.triggerSeasonSearches(added.id, targetSeasons);
    return this.mapSonarrSeries(added, sonarrMap);
  }

  async getItemRejections(
    type: MediaType,
    libraryId: number
  ): Promise<ReleaseRejectionSummary> {
    if (type === 'movie') {
      const movie = await this.radarr.getMovie(libraryId);
      const releases = await this.radarr.getReleases(libraryId);
      return summarizeReleases(releases, {
        title: movie.title,
        mediaType: 'movie',
        externalId: movie.tmdbId,
        cleanedUp: false,
      });
    }

    const series = await this.sonarr.getSeriesById(libraryId);
    const monitoredSeason = (series.seasons ?? []).find(
      (s) => s.seasonNumber > 0 && s.monitored
    )?.seasonNumber;
    const releases = await this.sonarr.getReleases(libraryId, monitoredSeason);
    return summarizeReleases(releases, {
      title: series.title,
      mediaType: 'tv',
      externalId: series.tvdbId,
      seasons: monitoredSeason !== undefined ? [monitoredSeason] : undefined,
      cleanedUp: false,
    });
  }

  async deleteItem(type: MediaType, libraryId: number): Promise<DeleteResult> {
    let freedBytes = 0;

    if (type === 'movie') {
      const movie = await this.radarr.getMovie(libraryId);
      freedBytes = movie.sizeOnDisk ?? 0;
      await this.radarr.deleteMovie(libraryId);
    } else {
      const series = await this.sonarr.getSeriesById(libraryId);
      freedBytes = series.statistics?.sizeOnDisk ?? 0;
      await this.sonarr.deleteSeries(libraryId);
    }

    const mediaServerRefreshed = await this.jellyfin.refreshLibrary();
    const storage = await this.getStorage();

    return {
      deleted: true,
      freedBytes,
      mediaServerRefreshed,
      storage,
    };
  }

  async deleteSeason(
    seriesId: number,
    seasonNumber: number
  ): Promise<DeleteResult> {
    const freedBytes = await this.sonarr.deleteSeasonFiles(
      seriesId,
      seasonNumber
    );
    const mediaServerRefreshed = await this.jellyfin.refreshLibrary();
    const storage = await this.getStorage();

    return {
      deleted: true,
      freedBytes,
      mediaServerRefreshed,
      storage,
    };
  }

  async bulkDelete(
    items: Array<{ type: MediaType; id: number }>
  ): Promise<BulkDeleteResult> {
    let deletedCount = 0;
    let failedCount = 0;
    let freedBytes = 0;
    const touchedTypes = new Set<MediaType>();

    for (const item of items) {
      try {
        if (item.type === 'movie') {
          const movie = await this.radarr.getMovie(item.id);
          freedBytes += movie.sizeOnDisk ?? 0;
          await this.radarr.deleteMovie(item.id);
        } else {
          const series = await this.sonarr.getSeriesById(item.id);
          freedBytes += series.statistics?.sizeOnDisk ?? 0;
          await this.sonarr.deleteSeries(item.id);
        }
        deletedCount++;
        touchedTypes.add(item.type);
      } catch {
        failedCount++;
      }
    }

    const mediaServerRefreshed =
      touchedTypes.size > 0 ? await this.jellyfin.refreshLibrary() : false;

    const storage = await this.getStorage();

    return {
      deletedCount,
      failedCount,
      freedBytes,
      mediaServerRefreshed,
      storage,
    };
  }

  async getQueue(): Promise<QueueItem[]> {
    const { radarrRecords, sonarrRecords } = await this.safeQueues();

    // Deduplicate Radarr/Sonarr records sharing the same downloadId (e.g. TV season packs)
    const groupedSonarr = new Map<
      string,
      { record: SonarrQueueRecord; count: number }
    >();
    for (const s of sonarrRecords) {
      const key = s.downloadId || `${s.seriesId}:${s.title}`;
      const existing = groupedSonarr.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        groupedSonarr.set(key, { record: s, count: 1 });
      }
    }

    const groupedRadarr = new Map<string, RadarrQueueRecord>();
    for (const r of radarrRecords) {
      const key = r.downloadId || `${r.movieId}:${r.title}`;
      if (!groupedRadarr.has(key)) {
        groupedRadarr.set(key, r);
      }
    }

    const items: QueueItem[] = [
      ...Array.from(groupedRadarr.values()).map(
        (r): QueueItem => ({
          id: r.id,
          source: 'radarr',
          mediaType: 'movie',
          libraryId: r.movieId,
          title: r.title,
          progressPercent: calcProgress(r.size, r.sizeleft),
          sizeBytes: r.size ?? 0,
          sizeLeftBytes: r.sizeleft ?? 0,
          eta: r.timeleft,
          status: r.status,
          statusMessage:
            r.statusMessages?.[0]?.messages?.[0] || r.errorMessage || undefined,
        })
      ),
      ...Array.from(groupedSonarr.values()).map(
        ({ record: s, count }): QueueItem => ({
          id: s.id,
          source: 'sonarr',
          mediaType: 'tv',
          libraryId: s.seriesId,
          title: s.title,
          subtitle: count > 1 ? `${count} episodes` : undefined,
          progressPercent: calcProgress(s.size, s.sizeleft),
          sizeBytes: s.size ?? 0,
          sizeLeftBytes: s.sizeleft ?? 0,
          eta: s.timeleft,
          status: s.status,
          statusMessage:
            s.statusMessages?.[0]?.messages?.[0] || s.errorMessage || undefined,
        })
      ),
    ];

    return items;
  }

  async cancelQueueItem(
    source: 'radarr' | 'sonarr',
    queueId: number
  ): Promise<void> {
    if (source === 'radarr') {
      await this.radarr.removeQueueItem(queueId);
    } else {
      await this.sonarr.removeQueueItem(queueId);
    }
  }

  async getStorage(): Promise<StorageInfo> {
    const [movies, series] = await Promise.all([
      this.radarr.isConfigured
        ? this.radarr.getMovies().catch(() => [])
        : Promise.resolve([]),
      this.sonarr.isConfigured
        ? this.sonarr.getSeries().catch(() => [])
        : Promise.resolve([]),
    ]);

    const moviesBytes = movies.reduce(
      (sum, m) => sum + (m.sizeOnDisk ?? 0),
      0
    );
    const tvBytes = series.reduce(
      (sum, s) => sum + (s.statistics?.sizeOnDisk ?? 0),
      0
    );

    return getDiskStorageInfo(this.config.MEDIA_ROOT, moviesBytes, tvBytes);
  }

  private async checkProwlarr(): Promise<ServiceHealth> {
    const configured = Boolean(
      this.config.PROWLARR_URL && this.config.PROWLARR_API_KEY
    );
    if (!configured) {
      return {
        name: 'prowlarr',
        label: 'Prowlarr',
        configured: false,
        connected: false,
        adminUrl: 'http://raspberrypi.local:9696',
        error: 'PROWLARR_API_KEY not configured',
      };
    }
    try {
      const status = await fetchJson<{ version?: string }>(
        `${this.config.PROWLARR_URL.replace(/\/$/, '')}/api/v1/system/status`,
        {
          headers: { 'X-Api-Key': this.config.PROWLARR_API_KEY },
          timeoutMs: 4000,
        }
      );
      return {
        name: 'prowlarr',
        label: 'Prowlarr',
        configured: true,
        connected: true,
        version: status.version,
        adminUrl: 'http://raspberrypi.local:9696',
      };
    } catch (err) {
      return {
        name: 'prowlarr',
        label: 'Prowlarr',
        configured: true,
        connected: false,
        adminUrl: 'http://raspberrypi.local:9696',
        error: err instanceof Error ? err.message : 'Unable to reach Prowlarr',
      };
    }
  }

  async getStatus(): Promise<SystemStatus> {
    const [storage, jellyfinHealth, radarrHealth, sonarrHealth, prowlarrHealth] =
      await Promise.all([
        this.getStorage(),
        this.jellyfin.healthCheck(),
        this.radarr.healthCheck(),
        this.sonarr.healthCheck(),
        this.checkProwlarr(),
      ]);

    const services: ServiceHealth[] = [
      {
        name: 'jellyfin',
        label: 'Jellyfin Media Server',
        configured: this.jellyfin.isConfigured,
        connected: jellyfinHealth.ok,
        version: jellyfinHealth.version,
        adminUrl: 'http://raspberrypi.local:8096',
        error: jellyfinHealth.error,
      },
      {
        name: 'radarr',
        label: 'Radarr (Movies)',
        configured: this.radarr.isConfigured,
        connected: radarrHealth.ok,
        version: radarrHealth.version,
        adminUrl: 'http://raspberrypi.local:7878',
        error: radarrHealth.error,
      },
      {
        name: 'sonarr',
        label: 'Sonarr (TV Shows)',
        configured: this.sonarr.isConfigured,
        connected: sonarrHealth.ok,
        version: sonarrHealth.version,
        adminUrl: 'http://raspberrypi.local:8989',
        error: sonarrHealth.error,
      },
      prowlarrHealth,
    ];

    return {
      mockMode: false,
      passcodeEnabled: Boolean(this.config.APP_PASSCODE),
      tmdbEnabled: this.tmdb.isConfigured,
      jellyfinWebUrl: this.jellyfin.watchUrl,
      storage,
      services,
    };
  }
}
