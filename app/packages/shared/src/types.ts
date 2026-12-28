import { z } from 'zod';

export const MediaTypeSchema = z.enum(['movie', 'tv']);
export type MediaType = z.infer<typeof MediaTypeSchema>;

export const DownloadStateSchema = z.enum([
  'available',
  'queued',
  'downloading',
  'downloaded',
]);
export type DownloadState = z.infer<typeof DownloadStateSchema>;

export interface SeasonInfo {
  seasonNumber: number;
  episodeCount: number;
  episodeFileCount: number;
  monitored: boolean;
  sizeOnDiskBytes: number;
}

export interface MediaItem {
  /** Stable key combining type + externalId (or tmdbId for unresolved TV items) */
  id: string;
  /** TMDB ID for movies; TVDB ID for TV shows (0 when lazily resolved on demand) */
  externalId: number;
  /** TMDB ID when sourced from TMDB discovery shelves */
  tmdbId?: number;
  /** Radarr movie ID or Sonarr series ID when tracked in library */
  libraryId?: number;
  type: MediaType;
  title: string;
  year?: number;
  overview: string;
  posterUrl?: string;
  backdropUrl?: string;
  runtimeMinutes?: number;
  rating?: number;
  genres: string[];
  state: DownloadState;
  sizeOnDiskBytes: number;
  addedAt?: string;
  progressPercent?: number;
  eta?: string;
  watchUrl?: string;
  seasons?: SeasonInfo[];
}

export interface QueueItem {
  id: number;
  source: 'radarr' | 'sonarr';
  mediaType: MediaType;
  libraryId: number;
  title: string;
  subtitle?: string;
  progressPercent: number;
  sizeBytes: number;
  sizeLeftBytes: number;
  eta?: string;
  status: string;
  statusMessage?: string;
}

export interface StorageInfo {
  mountPath: string;
  isMounted: boolean;
  totalBytes: number;
  usedBytes: number;
  freeBytes: number;
  usedPercent: number;
  moviesBytes: number;
  tvBytes: number;
  otherBytes: number;
}

export interface ServiceHealth {
  name: 'jellyfin' | 'radarr' | 'sonarr' | 'prowlarr';
  label: string;
  configured: boolean;
  connected: boolean;
  version?: string;
  adminUrl?: string;
  error?: string;
}

export interface SystemStatus {
  mockMode: boolean;
  passcodeEnabled: boolean;
  tmdbEnabled: boolean;
  jellyfinWebUrl: string;
  storage: StorageInfo;
  services: ServiceHealth[];
}

export interface TrendingResponse {
  enabled: boolean;
  movies: MediaItem[];
  tv: MediaItem[];
}

export interface DiscoverGenre {
  id: string;
  name: string;
  movieGenreId?: number;
  tvGenreId?: number;
}

export interface DiscoverShelf {
  id: string;
  categoryId: string;
  title: string;
  mediaType: MediaType;
  items: MediaItem[];
}

export interface DiscoverBrowseResponse {
  enabled: boolean;
  genres: DiscoverGenre[];
  shelves: DiscoverShelf[];
}

export type CategorySort = 'popular' | 'rating' | 'newest';

export interface DiscoverCategoryResponse {
  enabled: boolean;
  categoryId: string;
  title: string;
  mediaType: MediaType;
  page: number;
  totalPages: number;
  items: MediaItem[];
}

export const DownloadRequestSchema = z.object({
  type: MediaTypeSchema,
  externalId: z.number().int().positive(),
  title: z.string().min(1).optional(),
  seasons: z.array(z.number().int().min(0)).optional(),
  /** If true, keep tracking in Radarr/Sonarr even when no approved release exists yet */
  monitorIfUnavailable: z.boolean().optional(),
});
export type DownloadRequest = z.infer<typeof DownloadRequestSchema>;

export interface RejectionReasonCount {
  reason: string;
  count: number;
}

export interface ReleaseRejectionSummary {
  title: string;
  mediaType: MediaType;
  externalId: number;
  seasons?: number[];
  releaseCount: number;
  approvedCount: number;
  reasons: RejectionReasonCount[];
  /** True when the backend auto-cleaned the item so nothing remains stuck in queued */
  cleanedUp: boolean;
}

export const BulkDeleteRequestSchema = z.object({
  items: z
    .array(
      z.object({
        type: MediaTypeSchema,
        id: z.number().int().positive(),
      })
    )
    .min(1)
    .max(50),
});
export type BulkDeleteRequest = z.infer<typeof BulkDeleteRequestSchema>;

export const LoginRequestSchema = z.object({
  passcode: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export interface DeleteResult {
  deleted: boolean;
  freedBytes: number;
  mediaServerRefreshed: boolean;
  storage: StorageInfo;
}

export interface BulkDeleteResult {
  deletedCount: number;
  failedCount: number;
  freedBytes: number;
  mediaServerRefreshed: boolean;
  storage: StorageInfo;
}
