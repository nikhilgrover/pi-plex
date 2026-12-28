import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Trash2,
  Play,
  Film,
  Tv,
  CheckSquare,
  Square,
  Loader2,
  Layers,
  HardDrive,
  AlertCircle,
} from 'lucide-react';
import { formatBytes, type MediaItem, type MediaType } from '@pi-plex/shared';
import { api, type LibrarySort } from '../api/client';
import { resolveWatchUrl } from '../utils/watchUrl';

interface LibraryPageProps {
  sort: LibrarySort;
  busyId: string | null;
  onSortChange: (sort: LibrarySort) => void;
  onRemove: (item: MediaItem) => void;
  onBulkRemove: (items: MediaItem[]) => void;
  onManageSeasons: (item: MediaItem) => void;
  onInspectQueued: (item: MediaItem) => void;
  onGoToDiscover: () => void;
}

export function LibraryPage({
  sort,
  busyId,
  onSortChange,
  onRemove,
  onBulkRemove,
  onManageSeasons,
  onInspectQueued,
  onGoToDiscover,
}: LibraryPageProps) {
  const [typeFilter, setTypeFilter] = useState<MediaType | 'all'>('all');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const libraryQuery = useQuery({
    queryKey: ['library', typeFilter, sort],
    queryFn: () => api.getLibrary(typeFilter, sort),
  });

  const items = libraryQuery.data?.items ?? [];
  const totalSize = items.reduce((sum, i) => sum + i.sizeOnDiskBytes, 0);

  const selectedItems = items.filter((i) => selectedIds.has(i.id) && i.libraryId);
  const selectedBytes = selectedItems.reduce(
    (sum, i) => sum + i.sizeOnDiskBytes,
    0
  );

  const toggleSelection = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds(new Set());
  };

  return (
    <div className="space-y-6 pb-20">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-zinc-100">On Your Pi</h1>
          <p className="text-xs text-zinc-400">
            {items.length} {items.length === 1 ? 'title' : 'titles'} ·{' '}
            {formatBytes(totalSize)} stored
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Filter Pills */}
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'movie', label: 'Movies' },
              { id: 'tv', label: 'TV' },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setTypeFilter(pill.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
                typeFilter === pill.id
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {pill.label}
            </button>
          ))}

          {/* Sort Select */}
          <select
            value={sort}
            onChange={(e) => onSortChange(e.target.value as LibrarySort)}
            aria-label="Sort library"
            className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 focus:border-amber-500 focus:outline-none"
          >
            <option value="size_desc">Largest First</option>
            <option value="recent">Recently Added</option>
            <option value="title">A – Z</option>
          </select>

          {/* Bulk Free-Up Toggle */}
          {items.length > 0 && (
            <button
              type="button"
              onClick={() =>
                selectMode ? exitSelectMode() : setSelectMode(true)
              }
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                selectMode
                  ? 'bg-amber-500 text-zinc-950'
                  : 'border border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-zinc-700'
              }`}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              {selectMode ? 'Done' : 'Free Up Space'}
            </button>
          )}
        </div>
      </div>

      {/* Content List */}
      {libraryQuery.isLoading ? (
        <div className="flex items-center justify-center py-20 text-zinc-400">
          <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-12 text-center">
          <HardDrive className="mx-auto mb-3 h-10 w-10 text-zinc-600" />
          <p className="text-sm font-medium text-zinc-200">
            No downloaded media yet
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Search for a movie or TV show in Discover to download it onto your
            external drive.
          </p>
          <button
            type="button"
            onClick={onGoToDiscover}
            className="mt-4 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
          >
            Browse Discover
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const isSelected = selectedIds.has(item.id);
            const downloadedSeasons =
              item.seasons?.filter((s) => s.episodeFileCount > 0).length ?? 0;

            return (
              <div
                key={item.id}
                onClick={selectMode ? () => toggleSelection(item.id) : undefined}
                className={`flex items-center gap-3.5 rounded-2xl border p-3 transition ${
                  selectMode ? 'cursor-pointer' : ''
                } ${
                  isSelected
                    ? 'border-amber-500/60 bg-amber-500/10'
                    : 'border-zinc-800/80 bg-zinc-900/60 hover:border-zinc-700'
                }`}
              >
                {selectMode && (
                  <button
                    type="button"
                    aria-label={`Select ${item.title}`}
                    className="shrink-0 text-amber-400"
                  >
                    {isSelected ? (
                      <CheckSquare className="h-5 w-5" />
                    ) : (
                      <Square className="h-5 w-5 text-zinc-500" />
                    )}
                  </button>
                )}

                {/* Thumbnail */}
                <div className="h-20 w-14 shrink-0 overflow-hidden rounded-xl bg-zinc-800">
                  {item.posterUrl ? (
                    <img
                      src={item.posterUrl}
                      alt={item.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-zinc-500">
                      {item.type === 'movie' ? (
                        <Film className="h-5 w-5" />
                      ) : (
                        <Tv className="h-5 w-5" />
                      )}
                    </div>
                  )}
                </div>

                {/* Details */}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-zinc-100">
                      {item.title}
                    </h3>
                    {item.year && (
                      <span className="text-xs text-zinc-500">{item.year}</span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 rounded-md bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
                      {item.type === 'movie' ? 'Movie' : 'TV Show'}
                    </span>

                    {item.state === 'downloading' ? (
                      <span className="text-amber-400">
                        Downloading {item.progressPercent ?? 0}%
                      </span>
                    ) : item.state === 'queued' ? (
                      <span className="text-amber-300">Queued</span>
                    ) : (
                      <span className="font-semibold text-emerald-400">
                        {formatBytes(item.sizeOnDiskBytes)}
                      </span>
                    )}

                    {item.type === 'tv' && downloadedSeasons > 0 && (
                      <span className="text-zinc-400">
                        · {downloadedSeasons}{' '}
                        {downloadedSeasons === 1 ? 'season' : 'seasons'} on disk
                      </span>
                    )}
                  </div>
                </div>

                {/* Row Actions */}
                {!selectMode && (
                  <div className="flex shrink-0 items-center gap-2">
                    {item.state === 'queued' && item.libraryId && (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => onInspectQueued(item)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-60"
                      >
                        {busyId === item.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <AlertCircle className="h-3.5 w-3.5" />
                        )}
                        <span>Why queued?</span>
                      </button>
                    )}

                    {item.state === 'downloaded' &&
                      resolveWatchUrl(item.watchUrl) && (
                        <a
                          href={resolveWatchUrl(item.watchUrl)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-xl bg-zinc-100 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          <span className="hidden sm:inline">Watch</span>
                        </a>
                      )}

                    {item.type === 'tv' &&
                      item.seasons &&
                      item.seasons.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onManageSeasons(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700"
                        >
                          <Layers className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Seasons</span>
                        </button>
                      )}

                    {item.libraryId && (
                      <button
                        type="button"
                        onClick={() => onRemove(item)}
                        aria-label={`Remove ${item.title}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/90 bg-zinc-800/70 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-red-500/50 hover:bg-red-500/15 hover:text-red-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="hidden md:inline">Remove</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Sticky Bulk Free-Up Bar */}
      {selectMode && selectedItems.length > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-40 mx-auto max-w-2xl px-4 sm:bottom-6">
          <div className="flex items-center justify-between gap-4 rounded-2xl border border-zinc-700 bg-zinc-900/95 px-4 py-3 shadow-2xl shadow-black/70 backdrop-blur-md">
            <div>
              <p className="text-sm font-semibold text-zinc-100">
                {selectedItems.length}{' '}
                {selectedItems.length === 1 ? 'item' : 'items'} selected
              </p>
              <p className="text-xs text-emerald-400">
                Will free {formatBytes(selectedBytes)}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={exitSelectMode}
                className="rounded-xl border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onBulkRemove(selectedItems);
                  exitSelectMode();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove & Free {formatBytes(selectedBytes)}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
