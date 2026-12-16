import type {
  BulkDeleteResult,
  DeleteResult,
  DownloadRequest,
  MediaItem,
  MediaType,
  QueueItem,
  StorageInfo,
  SystemStatus,
  TrendingResponse,
} from '@pi-plex/shared';

export type LibrarySort = 'size_desc' | 'recent' | 'title';

export interface MediaBackend {
  search(query: string, type: MediaType | 'all'): Promise<MediaItem[]>;
  getTrending(): Promise<TrendingResponse>;
  getLibrary(type: MediaType | 'all', sort: LibrarySort): Promise<MediaItem[]>;
  requestDownload(request: DownloadRequest): Promise<MediaItem>;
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
