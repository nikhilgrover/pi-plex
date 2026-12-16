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
}

export class TmdbClient {
  private readonly tvdbIdCache = new Map<number, number>();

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

  async getTrendingMovies(): Promise<TmdbTrendingItem[]> {
    if (!this.isConfigured) return [];
    const data = await this.request<{ results?: TmdbTrendingItem[] }>(
      '/trending/movie/week?language=en-US'
    );
    return data.results ?? [];
  }

  async getTrendingTv(): Promise<TmdbTrendingItem[]> {
    if (!this.isConfigured) return [];
    const data = await this.request<{ results?: TmdbTrendingItem[] }>(
      '/trending/tv/week?language=en-US'
    );
    return data.results ?? [];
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
