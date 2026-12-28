import { fetchJson } from './http.js';

export interface RadarrImage {
  coverType: string;
  remoteUrl?: string;
  url?: string;
}

export interface RadarrMovie {
  id?: number;
  tmdbId: number;
  title: string;
  year?: number;
  overview?: string;
  runtime?: number;
  genres?: string[];
  ratings?: { tmdb?: { value?: number }; imdb?: { value?: number } };
  images?: RadarrImage[];
  hasFile?: boolean;
  monitored?: boolean;
  sizeOnDisk?: number;
  added?: string;
  status?: string;
  qualityProfileId?: number;
  rootFolderPath?: string;
}

export interface RadarrQueueRecord {
  id: number;
  movieId: number;
  downloadId?: string;
  title: string;
  size: number;
  sizeleft: number;
  timeleft?: string;
  status: string;
  trackedDownloadStatus?: string;
  statusMessages?: Array<{ title?: string; messages?: string[] }>;
  errorMessage?: string;
}

export interface RadarrRootFolder {
  id: number;
  path: string;
  freeSpace?: number;
}

export interface RadarrQualityProfile {
  id: number;
  name: string;
}

export interface ArrRelease {
  guid?: string;
  title?: string;
  approved?: boolean;
  rejected?: boolean;
  rejections?: string[];
  seeders?: number;
  size?: number;
}

export class RadarrClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly apiKey: string
  ) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  get isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey);
  }

  private headers(): Record<string, string> {
    return {
      'X-Api-Key': this.apiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
  }

  async healthCheck(): Promise<{ ok: boolean; version?: string; error?: string }> {
    if (!this.isConfigured) {
      return { ok: false, error: 'RADARR_API_KEY not configured' };
    }
    try {
      const status = await fetchJson<{ version?: string }>(
        `${this.baseUrl}/api/v3/system/status`,
        { headers: this.headers(), timeoutMs: 4000 }
      );
      return { ok: true, version: status.version };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach Radarr',
      };
    }
  }

  async lookupMovies(term: string): Promise<RadarrMovie[]> {
    const q = encodeURIComponent(term);
    return fetchJson<RadarrMovie[]>(
      `${this.baseUrl}/api/v3/movie/lookup?term=${q}`,
      { headers: this.headers() }
    );
  }

  async lookupMovieByTmdbId(tmdbId: number): Promise<RadarrMovie> {
    return fetchJson<RadarrMovie>(
      `${this.baseUrl}/api/v3/movie/lookup/tmdb?tmdbId=${tmdbId}`,
      { headers: this.headers() }
    );
  }

  async getMovies(): Promise<RadarrMovie[]> {
    return fetchJson<RadarrMovie[]>(`${this.baseUrl}/api/v3/movie`, {
      headers: this.headers(),
    });
  }

  async getMovie(id: number): Promise<RadarrMovie> {
    return fetchJson<RadarrMovie>(`${this.baseUrl}/api/v3/movie/${id}`, {
      headers: this.headers(),
    });
  }

  async getRootFolders(): Promise<RadarrRootFolder[]> {
    return fetchJson<RadarrRootFolder[]>(`${this.baseUrl}/api/v3/rootfolder`, {
      headers: this.headers(),
    });
  }

  async getQualityProfiles(): Promise<RadarrQualityProfile[]> {
    return fetchJson<RadarrQualityProfile[]>(
      `${this.baseUrl}/api/v3/qualityprofile`,
      { headers: this.headers() }
    );
  }

  async addMovie(
    tmdbId: number,
    options: { searchForMovie?: boolean } = {}
  ): Promise<RadarrMovie> {
    const { searchForMovie = true } = options;
    const [movie, rootFolders, qualityProfiles] = await Promise.all([
      this.lookupMovieByTmdbId(tmdbId),
      this.getRootFolders(),
      this.getQualityProfiles(),
    ]);

    const rootFolder =
      rootFolders.find((r) => r.path.toLowerCase().includes('movie')) ??
      rootFolders[0];
    if (!rootFolder) {
      throw new Error(
        'No Radarr root folder configured. Run `make configure` or add /data/library/movies in Radarr.'
      );
    }

    // Prefer a 1080p profile for Raspberry Pi 4 Direct Play friendliness
    const qualityProfile =
      qualityProfiles.find((q) => q.name.toLowerCase().includes('1080')) ??
      qualityProfiles.find((q) => q.name.toLowerCase().includes('hd')) ??
      qualityProfiles[0];
    if (!qualityProfile) {
      throw new Error('No Radarr quality profile configured.');
    }

    return fetchJson<RadarrMovie>(`${this.baseUrl}/api/v3/movie`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        ...movie,
        qualityProfileId: qualityProfile.id,
        rootFolderPath: rootFolder.path,
        monitored: true,
        addOptions: {
          searchForMovie,
        },
      }),
    });
  }

  async getReleases(movieId: number): Promise<ArrRelease[]> {
    return fetchJson<ArrRelease[]>(
      `${this.baseUrl}/api/v3/release?movieId=${movieId}`,
      { headers: this.headers(), timeoutMs: 25_000 }
    );
  }

  async triggerMovieSearch(movieId: number): Promise<void> {
    await fetchJson<unknown>(`${this.baseUrl}/api/v3/command`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        name: 'MoviesSearch',
        movieIds: [movieId],
      }),
    });
  }

  async deleteMovie(id: number): Promise<void> {
    await fetchJson<unknown>(
      `${this.baseUrl}/api/v3/movie/${id}?deleteFiles=true&addImportExclusion=false`,
      {
        method: 'DELETE',
        headers: this.headers(),
      }
    );
  }

  async getQueue(): Promise<RadarrQueueRecord[]> {
    const res = await fetchJson<{ records: RadarrQueueRecord[] }>(
      `${this.baseUrl}/api/v3/queue?page=1&pageSize=50`,
      { headers: this.headers() }
    );
    return res.records ?? [];
  }

  async removeQueueItem(id: number): Promise<void> {
    await fetchJson<unknown>(
      `${this.baseUrl}/api/v3/queue/${id}?removeFromClient=true&blocklist=false`,
      {
        method: 'DELETE',
        headers: this.headers(),
      }
    );
  }
}
