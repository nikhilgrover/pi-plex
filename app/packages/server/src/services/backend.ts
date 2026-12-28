import type {
  BulkDeleteResult,
  CategorySort,
  DeleteResult,
  DiscoverBrowseResponse,
  DiscoverCategoryResponse,
  DownloadRequest,
  MediaItem,
  MediaType,
  QueueItem,
  ReleaseRejectionSummary,
  StorageInfo,
  SystemStatus,
  TrendingResponse,
} from '@pi-plex/shared';

export type LibrarySort = 'size_desc' | 'recent' | 'title';

export interface MediaBackend {
  search(query: string, type: MediaType | 'all'): Promise<MediaItem[]>;
  getTrending(): Promise<TrendingResponse>;
  getBrowse(type: MediaType | 'all'): Promise<DiscoverBrowseResponse>;
  getCategory(
    categoryId: string,
    mediaType: MediaType,
    sort: CategorySort,
    page: number
  ): Promise<DiscoverCategoryResponse>;
  resolveTvDetails(tmdbId: number, title?: string): Promise<MediaItem>;
  getLibrary(type: MediaType | 'all', sort: LibrarySort): Promise<MediaItem[]>;
  requestDownload(request: DownloadRequest): Promise<MediaItem>;
  getItemRejections(
    type: MediaType,
    libraryId: number
  ): Promise<ReleaseRejectionSummary>;
  deleteItem(type: MediaType, libraryId: number): Promise<DeleteResult>;
  deleteSeason(seriesId: number, seasonNumber: number): Promise<DeleteResult>;
  bulkDelete(
    items: Array<{ type: MediaType; id: number }>
  ): Promise<BulkDeleteResult>;
  getQueue(): Promise<QueueItem[]>;
  cancelQueueItem(source: 'radarr' | 'sonarr', queueId: number): Promise<void>;
  getStorage(): Promise<StorageInfo>;
  getStatus(): Promise<SystemStatus>;
}
