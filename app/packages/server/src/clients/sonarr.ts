import { fetchJson } from './http.js';
import type { ArrRelease } from './radarr.js';

export interface SonarrImage {
  coverType: string;
  remoteUrl?: string;
  url?: string;
}

export interface SonarrSeason {
  seasonNumber: number;
  monitored: boolean;
  statistics?: {
    episodeFileCount?: number;
    episodeCount?: number;
    totalEpisodeCount?: number;
    sizeOnDisk?: number;
  };
}

export interface SonarrSeries {
  id?: number;
  tvdbId: number;
  title: string;
  year?: number;
  overview?: string;
  runtime?: number;
  genres?: string[];
  ratings?: { value?: number };
  images?: SonarrImage[];
  monitored?: boolean;
  added?: string;
  seasons?: SonarrSeason[];
  statistics?: {
    seasonCount?: number;
    episodeFileCount?: number;
    episodeCount?: number;
    totalEpisodeCount?: number;
    sizeOnDisk?: number;
  };
  qualityProfileId?: number;
  rootFolderPath?: string;
}

export interface SonarrQueueRecord {
  id: number;
  seriesId: number;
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

export interface SonarrEpisodeFile {
  id: number;
  seriesId: number;
  seasonNumber: number;
  size: number;
}

export interface SonarrEpisode {
  id: number;
  seriesId: number;
  seasonNumber: number;
  episodeNumber: number;
  monitored: boolean;
}

export interface SonarrRootFolder {
  id: number;
  path: string;
}

export interface SonarrQualityProfile {
  id: number;
  name: string;
}

export class SonarrClient {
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
      return { ok: false, error: 'SONARR_API_KEY not configured' };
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
        error: err instanceof Error ? err.message : 'Unable to reach Sonarr',
      };
    }
  }

  async lookupSeries(term: string): Promise<SonarrSeries[]> {
    const q = encodeURIComponent(term);
    return fetchJson<SonarrSeries[]>(
      `${this.baseUrl}/api/v3/series/lookup?term=${q}`,
      { headers: this.headers() }
    );
  }

  async lookupSeriesByTvdbId(tvdbId: number): Promise<SonarrSeries> {
    const list = await fetchJson<SonarrSeries[]>(
      `${this.baseUrl}/api/v3/series/lookup?term=tvdb:${tvdbId}`,
      { headers: this.headers() }
    );
    const match = list.find((s) => s.tvdbId === tvdbId) ?? list[0];
    if (!match) {
      throw new Error(`TV show with TVDB ID ${tvdbId} not found.`);
    }
    return match;
  }

  async getSeries(): Promise<SonarrSeries[]> {
    return fetchJson<SonarrSeries[]>(`${this.baseUrl}/api/v3/series`, {
      headers: this.headers(),
    });
  }

  async getSeriesById(id: number): Promise<SonarrSeries> {
    return fetchJson<SonarrSeries>(`${this.baseUrl}/api/v3/series/${id}`, {
      headers: this.headers(),
    });
  }

  async getRootFolders(): Promise<SonarrRootFolder[]> {
    return fetchJson<SonarrRootFolder[]>(`${this.baseUrl}/api/v3/rootfolder`, {
      headers: this.headers(),
    });
  }

  async getQualityProfiles(): Promise<SonarrQualityProfile[]> {
    return fetchJson<SonarrQualityProfile[]>(
      `${this.baseUrl}/api/v3/qualityprofile`,
      { headers: this.headers() }
    );
  }

  async addSeries(
    tvdbId: number,
    selectedSeasons?: number[],
    options: { searchForMissingEpisodes?: boolean } = {}
  ): Promise<SonarrSeries> {
    const { searchForMissingEpisodes = true } = options;
    const [series, rootFolders, qualityProfiles] = await Promise.all([
      this.lookupSeriesByTvdbId(tvdbId),
      this.getRootFolders(),
      this.getQualityProfiles(),
    ]);

    const rootFolder =
      rootFolders.find((r) => r.path.toLowerCase().includes('tv')) ??
      rootFolders[0];
    if (!rootFolder) {
      throw new Error(
        'No Sonarr root folder configured. Run `make configure` or add /data/library/tv in Sonarr.'
      );
    }

    const qualityProfile =
      qualityProfiles.find((q) => q.name.toLowerCase().includes('1080')) ??
      qualityProfiles.find((q) => q.name.toLowerCase().includes('hd')) ??
      qualityProfiles[0];
    if (!qualityProfile) {
      throw new Error('No Sonarr quality profile configured.');
    }

    const selectedSet =
      selectedSeasons && selectedSeasons.length > 0
        ? new Set(selectedSeasons)
        : null;

    const seasons = (series.seasons ?? []).map((s) => ({
      ...s,
      monitored: selectedSet ? selectedSet.has(s.seasonNumber) : s.seasonNumber > 0,
    }));

    return fetchJson<SonarrSeries>(`${this.baseUrl}/api/v3/series`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({
        ...series,
        seasons,
        qualityProfileId: qualityProfile.id,
        rootFolderPath: rootFolder.path,
        monitored: true,
        seasonFolder: true,
        addOptions: {
          // Omit `monitor` when selecting specific seasons so Sonarr v4
          // honors per-season `monitored` flags instead of overriding to `none`.
          ...(selectedSet ? {} : { monitor: 'all' }),
          searchForMissingEpisodes,
          searchForCutoffUnmetEpisodes: false,
        },
      }),
    });
  }

  async waitForEpisodes(seriesId: number, timeoutMs = 6000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const eps = await this.getEpisodes(seriesId);
        if (eps.length > 0) return;
      } catch {
        // retry until deadline
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }

  async getReleases(
    seriesId: number,
    seasonNumber?: number
  ): Promise<ArrRelease[]> {
    const seasonParam =
      seasonNumber !== undefined ? `&seasonNumber=${seasonNumber}` : '';
    return fetchJson<ArrRelease[]>(
      `${this.baseUrl}/api/v3/release?seriesId=${seriesId}${seasonParam}`,
      { headers: this.headers(), timeoutMs: 25_000 }
    );
  }

  async triggerSeasonSearches(
    seriesId: number,
    seasonNumbers: number[]
  ): Promise<void> {
    if (seasonNumbers.length === 0) {
      await fetchJson<unknown>(`${this.baseUrl}/api/v3/command`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({ name: 'SeriesSearch', seriesId }),
      });
      return;
    }
    for (const seasonNumber of seasonNumbers) {
      await fetchJson<unknown>(`${this.baseUrl}/api/v3/command`, {
        method: 'POST',
        headers: this.headers(),
        body: JSON.stringify({
          name: 'SeasonSearch',
          seriesId,
          seasonNumber,
        }),
      });
    }
  }

  async unmonitorSeasons(
    seriesId: number,
    seasonNumbers: number[]
  ): Promise<void> {
    const dropSet = new Set(seasonNumbers);
    const [series, episodes] = await Promise.all([
      this.getSeriesById(seriesId),
      this.getEpisodes(seriesId),
    ]);
    const epIds = episodes
      .filter((e) => dropSet.has(e.seasonNumber))
      .map((e) => e.id);
    if (epIds.length > 0) {
      await this.setEpisodesMonitored(epIds, false);
    }
    const updatedSeasons = (series.seasons ?? []).map((s) =>
      dropSet.has(s.seasonNumber) ? { ...s, monitored: false } : s
    );
    await fetchJson<SonarrSeries>(`${this.baseUrl}/api/v3/series/${seriesId}`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({ ...series, seasons: updatedSeasons }),
    });
  }

  async monitorAndSearchSeasons(
    seriesId: number,
    seasonNumbers: number[],
    options: { search?: boolean } = {}
  ): Promise<SonarrSeries> {
    const { search = true } = options;
    const existing = await this.getSeriesById(seriesId);
    const addSet = new Set(seasonNumbers);

    const updatedSeasons = (existing.seasons ?? []).map((s) => ({
      ...s,
      monitored: s.monitored || addSet.has(s.seasonNumber),
    }));

    const updated = await fetchJson<SonarrSeries>(
      `${this.baseUrl}/api/v3/series/${seriesId}`,
      {
        method: 'PUT',
        headers: this.headers(),
        body: JSON.stringify({
          ...existing,
          monitored: true,
          seasons: updatedSeasons,
        }),
      }
    );

    // Ensure individual episodes in those seasons are monitored
    const episodes = await this.getEpisodes(seriesId);
    const targetEpisodeIds = episodes
      .filter((e) => addSet.has(e.seasonNumber))
      .map((e) => e.id);

    if (targetEpisodeIds.length > 0) {
      await this.setEpisodesMonitored(targetEpisodeIds, true);
    }

    if (search) {
      await this.triggerSeasonSearches(seriesId, seasonNumbers);
    }

    return updated;
  }

  async deleteSeries(id: number): Promise<void> {
    await fetchJson<unknown>(
      `${this.baseUrl}/api/v3/series/${id}?deleteFiles=true&addImportListExclusion=false`,
      {
        method: 'DELETE',
        headers: this.headers(),
      }
    );
  }

  async getEpisodeFiles(seriesId: number): Promise<SonarrEpisodeFile[]> {
    return fetchJson<SonarrEpisodeFile[]>(
      `${this.baseUrl}/api/v3/episodefile?seriesId=${seriesId}`,
      { headers: this.headers() }
    );
  }

  async deleteEpisodeFile(episodeFileId: number): Promise<void> {
    await fetchJson<unknown>(
      `${this.baseUrl}/api/v3/episodefile/${episodeFileId}`,
      {
        method: 'DELETE',
        headers: this.headers(),
      }
    );
  }

  async getEpisodes(seriesId: number): Promise<SonarrEpisode[]> {
    return fetchJson<SonarrEpisode[]>(
      `${this.baseUrl}/api/v3/episode?seriesId=${seriesId}`,
      { headers: this.headers() }
    );
  }

  async setEpisodesMonitored(
    episodeIds: number[],
    monitored: boolean
  ): Promise<void> {
    await fetchJson<unknown>(`${this.baseUrl}/api/v3/episode/monitor`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({ episodeIds, monitored }),
    });
  }

  async deleteSeasonFiles(
    seriesId: number,
    seasonNumber: number
  ): Promise<number> {
    const [series, files, episodes] = await Promise.all([
      this.getSeriesById(seriesId),
      this.getEpisodeFiles(seriesId),
      this.getEpisodes(seriesId),
    ]);

    const seasonFiles = files.filter((f) => f.seasonNumber === seasonNumber);
    let freedBytes = 0;

    for (const file of seasonFiles) {
      await this.deleteEpisodeFile(file.id);
      freedBytes += file.size ?? 0;
    }

    // Unmonitor episodes and the season so Sonarr does not re-download them
    const seasonEpisodeIds = episodes
      .filter((e) => e.seasonNumber === seasonNumber)
      .map((e) => e.id);
    if (seasonEpisodeIds.length > 0) {
      await this.setEpisodesMonitored(seasonEpisodeIds, false);
    }

    const updatedSeasons = (series.seasons ?? []).map((s) =>
      s.seasonNumber === seasonNumber ? { ...s, monitored: false } : s
    );

    await fetchJson<SonarrSeries>(`${this.baseUrl}/api/v3/series/${seriesId}`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({
        ...series,
        seasons: updatedSeasons,
      }),
    });

    return freedBytes;
  }

  async getQueue(): Promise<SonarrQueueRecord[]> {
    const res = await fetchJson<{ records: SonarrQueueRecord[] }>(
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
