import type { CategorySort, DiscoverGenre, MediaType } from '@pi-plex/shared';
import { fetchJson, HttpError } from './http.js';

export interface TmdbTrendingItem {
  id: number;
  title?: string;
  name?: string;
  overview?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  genre_ids?: number[];
}

export interface TmdbPagedResult {
  page: number;
  totalPages: number;
  results: TmdbTrendingItem[];
}

/** Curated cross-media genre mapping matching official TMDB movie & TV genre IDs */
export const DISCOVER_GENRES: DiscoverGenre[] = [
  { id: 'action', name: 'Action & Adventure', movieGenreId: 28, tvGenreId: 10759 },
  { id: 'comedy', name: 'Comedy', movieGenreId: 35, tvGenreId: 35 },
  { id: 'scifi', name: 'Sci-Fi & Fantasy', movieGenreId: 878, tvGenreId: 10765 },
  { id: 'drama', name: 'Drama', movieGenreId: 18, tvGenreId: 18 },
  { id: 'thriller', name: 'Thriller & Mystery', movieGenreId: 53, tvGenreId: 9648 },
  { id: 'crime', name: 'Crime', movieGenreId: 80, tvGenreId: 80 },
  { id: 'animation', name: 'Animation', movieGenreId: 16, tvGenreId: 16 },
  { id: 'horror', name: 'Horror', movieGenreId: 27 },
  { id: 'family', name: 'Family', movieGenreId: 10751, tvGenreId: 10751 },
  { id: 'documentary', name: 'Documentary', movieGenreId: 99, tvGenreId: 99 },
  { id: 'romance', name: 'Romance', movieGenreId: 10749 },
];

const LIST_CACHE_TTL_MS = 15 * 60 * 1000;

export class TmdbClient {
  private readonly tvdbIdCache = new Map<number, number>();
  private readonly listCache = new Map<
    string,
    { expiresAt: number; data: TmdbPagedResult }
  >();
  private readonly inflight = new Map<string, Promise<TmdbPagedResult>>();

  constructor(private readonly apiKey: string) {}

  get isConfigured(): boolean {
    return Boolean(this.apiKey.trim());
  }

  private async request<T>(path: string, retries = 1): Promise<T> {
    const trimmed = this.apiKey.trim();
    const isBearer = trimmed.length > 40;
    const separator = path.includes('?') ? '&' : '?';
    const url = isBearer
      ? `https://api.themoviedb.org/3${path}`
      : `https://api.themoviedb.org/3${path}${separator}api_key=${encodeURIComponent(trimmed)}`;

    let lastErr: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fetchJson<T>(url, {
          headers: {
            Accept: 'application/json',
            ...(isBearer ? { Authorization: `Bearer ${trimmed}` } : {}),
          },
          timeoutMs: 15_000,
        });
      } catch (err) {
        lastErr = err;
        const retryable =
          !(err instanceof HttpError) ||
          err.statusCode >= 500 ||
          err.statusCode === 429;
        if (attempt < retries && retryable) {
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  }

  private async cachedPagedRequest(path: string): Promise<TmdbPagedResult> {
    if (!this.isConfigured) {
      return { page: 1, totalPages: 1, results: [] };
    }

    const now = Date.now();
    const cached = this.listCache.get(path);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }

    const existing = this.inflight.get(path);
    if (existing) return existing;

    const promise = (async () => {
      const raw = await this.request<{
        page?: number;
        total_pages?: number;
        results?: TmdbTrendingItem[];
      }>(path);
      const result: TmdbPagedResult = {
        page: raw.page ?? 1,
        totalPages: Math.min(raw.total_pages ?? 1, 20),
        results: raw.results ?? [],
      };
      if (result.results.length > 0) {
        this.listCache.set(path, {
          expiresAt: Date.now() + LIST_CACHE_TTL_MS,
          data: result,
        });
      }
      return result;
    })().finally(() => {
      this.inflight.delete(path);
    });

    this.inflight.set(path, promise);
    return promise;
  }

  async getTrendingMovies(page = 1): Promise<TmdbTrendingItem[]> {
    const res = await this.cachedPagedRequest(
      `/trending/movie/week?language=en-US&page=${page}`
    );
    return res.results;
  }

  async getTrendingTv(page = 1): Promise<TmdbTrendingItem[]> {
    const res = await this.cachedPagedRequest(
      `/trending/tv/week?language=en-US&page=${page}`
    );
    return res.results;
  }

  async getCollection(
    mediaType: MediaType,
    collection: 'trending' | 'popular' | 'top_rated' | 'new_releases',
    page = 1
  ): Promise<TmdbPagedResult> {
    if (collection === 'trending') {
      return this.cachedPagedRequest(
        `/trending/${mediaType}/week?language=en-US&page=${page}`
      );
    }
    if (collection === 'popular') {
      return this.cachedPagedRequest(
        `/${mediaType}/popular?language=en-US&page=${page}`
      );
    }
    if (collection === 'top_rated') {
      return this.cachedPagedRequest(
        `/${mediaType}/top_rated?language=en-US&page=${page}`
      );
    }
    // new_releases: now_playing for movies, on_the_air for TV
    const endpoint =
      mediaType === 'movie' ? '/movie/now_playing' : '/tv/on_the_air';
    return this.cachedPagedRequest(`${endpoint}?language=en-US&page=${page}`);
  }

  async discoverByGenre(
    mediaType: MediaType,
    genreId: number,
    sort: CategorySort = 'popular',
    page = 1
  ): Promise<TmdbPagedResult> {
    const sortBy =
      sort === 'rating'
        ? 'vote_average.desc'
        : sort === 'newest'
          ? mediaType === 'movie'
            ? 'primary_release_date.desc'
            : 'first_air_date.desc'
          : 'popularity.desc';

    const minVotes = sort === 'rating' ? 250 : sort === 'newest' ? 20 : 50;
    const today = new Date().toISOString().slice(0, 10);
    const dateCap =
      sort === 'newest'
        ? mediaType === 'movie'
          ? `&primary_release_date.lte=${today}`
          : `&first_air_date.lte=${today}`
        : '';

    return this.cachedPagedRequest(
      `/discover/${mediaType}?language=en-US&include_adult=false&with_genres=${genreId}&sort_by=${sortBy}&vote_count.gte=${minVotes}${dateCap}&page=${page}`
    );
  }

  async getTvExternalTvdbId(tmdbId: number): Promise<number | undefined> {
    if (!this.isConfigured) return undefined;
    const cached = this.tvdbIdCache.get(tmdbId);
    if (cached !== undefined) return cached;
    try {
      const res = await this.request<{ tvdb_id?: number | null }>(
        `/tv/${tmdbId}/external_ids`
      );
      if (res.tvdb_id) {
        this.tvdbIdCache.set(tmdbId, res.tvdb_id);
        return res.tvdb_id;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }
}

export function tmdbPosterUrl(path?: string | null): string | undefined {
  return path ? `https://image.tmdb.org/t/p/w500${path}` : undefined;
}

export function tmdbBackdropUrl(path?: string | null): string | undefined {
  return path ? `https://image.tmdb.org/t/p/w780${path}` : undefined;
}
