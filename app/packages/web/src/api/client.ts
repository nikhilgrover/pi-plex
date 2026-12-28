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

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly rejection?: ReleaseRejectionSummary
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
    ...init,
  });

  const text = await res.text();
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : undefined;
  } catch {
    data = undefined;
  }

  if (!res.ok) {
    const message =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    const rejection =
      typeof data === 'object' && data !== null && 'rejection' in data
        ? ((data as { rejection: ReleaseRejectionSummary }).rejection ?? undefined)
        : undefined;
    throw new ApiError(res.status, message, rejection);
  }

  return data as T;
}

export const api = {
  getSession(): Promise<{ passcodeEnabled: boolean; authenticated: boolean }> {
    return apiFetch('/api/auth/session');
  },

  login(passcode: string): Promise<{ authenticated: boolean }> {
    return apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
  },

  logout(): Promise<{ authenticated: boolean }> {
    return apiFetch('/api/auth/logout', { method: 'POST' });
  },

  getStorage(): Promise<StorageInfo> {
    return apiFetch('/api/storage');
  },

  getStatus(): Promise<SystemStatus> {
    return apiFetch('/api/status');
  },

  getTrending(): Promise<TrendingResponse> {
    return apiFetch('/api/discover/trending');
  },

  getBrowse(type: MediaType | 'all'): Promise<DiscoverBrowseResponse> {
    const params = new URLSearchParams({ type });
    return apiFetch(`/api/discover/browse?${params.toString()}`);
  },

  getCategory(
    categoryId: string,
    type: MediaType,
    sort: CategorySort,
    page = 1
  ): Promise<DiscoverCategoryResponse> {
    const params = new URLSearchParams({
      type,
      sort,
      page: String(page),
    });
    return apiFetch(
      `/api/discover/category/${encodeURIComponent(categoryId)}?${params.toString()}`
    );
  },

  resolveTvDetails(tmdbId: number, title?: string): Promise<{ item: MediaItem }> {
    const params = new URLSearchParams();
    if (title) params.set('title', title);
    const qs = params.toString();
    return apiFetch(`/api/discover/tv/${tmdbId}/details${qs ? `?${qs}` : ''}`);
  },

  search(query: string, type: MediaType | 'all'): Promise<{ results: MediaItem[] }> {
    const params = new URLSearchParams({ q: query, type });
    return apiFetch(`/api/discover/search?${params.toString()}`);
  },

  getLibrary(
    type: MediaType | 'all',
    sort: LibrarySort
  ): Promise<{ items: MediaItem[] }> {
    const params = new URLSearchParams({ type, sort });
    return apiFetch(`/api/library?${params.toString()}`);
  },

  requestDownload(payload: DownloadRequest): Promise<{ item: MediaItem }> {
    return apiFetch('/api/library/download', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getItemRejections(
    type: MediaType,
    libraryId: number
  ): Promise<{ rejection: ReleaseRejectionSummary }> {
    return apiFetch(`/api/library/${type}/${libraryId}/rejections`);
  },

  deleteItem(type: MediaType, libraryId: number): Promise<DeleteResult> {
    return apiFetch(`/api/library/${type}/${libraryId}`, {
      method: 'DELETE',
    });
  },

  deleteSeason(seriesId: number, seasonNumber: number): Promise<DeleteResult> {
    return apiFetch(`/api/library/tv/${seriesId}/seasons/${seasonNumber}`, {
      method: 'DELETE',
    });
  },

  bulkDelete(
    items: Array<{ type: MediaType; id: number }>
  ): Promise<BulkDeleteResult> {
    return apiFetch('/api/library/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  getQueue(): Promise<{ items: QueueItem[] }> {
    return apiFetch('/api/queue');
  },

  cancelQueueItem(
    source: 'radarr' | 'sonarr',
    id: number
  ): Promise<{ cancelled: boolean }> {
    return apiFetch(`/api/queue/${source}/${id}`, { method: 'DELETE' });
  },
};
