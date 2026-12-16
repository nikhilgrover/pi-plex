import { useState } from 'react';
import { X, Download, Trash2, Check, Loader2 } from 'lucide-react';
import { formatBytes, type MediaItem } from '@pi-plex/shared';

interface SeasonPickerModalProps {
  item: MediaItem;
  isBusy?: boolean;
  onClose: () => void;
  onDownloadSeasons: (item: MediaItem, seasons: number[]) => void;
  onDeleteSeason?: (item: MediaItem, seasonNumber: number) => void;
}

export function SeasonPickerModal({
  item,
  isBusy = false,
  onClose,
  onDownloadSeasons,
  onDeleteSeason,
}: SeasonPickerModalProps) {
  const seasons = item.seasons ?? [];
  const availableSeasons = seasons.filter((s) => s.episodeFileCount === 0);

  const [selected, setSelected] = useState<number[]>(() =>
    availableSeasons.length > 0
      ? [availableSeasons[0]!.seasonNumber]
      : seasons.map((s) => s.seasonNumber)
  );

  const toggleSeason = (num: number) => {
    setSelected((prev) =>
      prev.includes(num) ? prev.filter((n) => n !== num) : [...prev, num]
    );
  };

  const selectAllAvailable = () => {
    setSelected(availableSeasons.map((s) => s.seasonNumber));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="season-modal-title"
    >
      <div className="w-full max-w-md rounded-t-3xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl sm:rounded-3xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2
              id="season-modal-title"
              className="text-lg font-semibold text-zinc-100"
            >
              {item.title}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Choose which seasons to download or remove from your external drive.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-full p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {availableSeasons.length > 1 && (
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={selectAllAvailable}
              className="text-xs font-medium text-amber-400 hover:text-amber-300"
            >
              Select all ({availableSeasons.length})
            </button>
          </div>
        )}

        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {seasons.length === 0 ? (
            <p className="rounded-xl bg-zinc-800/60 p-4 text-center text-xs text-zinc-400">
              Season list will be fetched automatically when downloading all seasons.
            </p>
          ) : (
            seasons.map((season) => {
              const isDownloaded = season.episodeFileCount > 0;
              const isChecked = selected.includes(season.seasonNumber);

              return (
                <div
                  key={season.seasonNumber}
                  className={`flex items-center justify-between rounded-xl border p-3 transition ${
                    isDownloaded
                      ? 'border-emerald-500/30 bg-emerald-500/5'
                      : isChecked
                        ? 'border-amber-500/50 bg-amber-500/10'
                        : 'border-zinc-800 bg-zinc-950/60'
                  }`}
                >
                  <label className="flex flex-1 cursor-pointer items-center gap-3">
                    {!isDownloaded ? (
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSeason(season.seasonNumber)}
                        className="h-4 w-4 rounded border-zinc-600 bg-zinc-800 accent-amber-500"
                      />
                    ) : (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-400">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    )}
                    <div>
                      <p className="text-sm font-medium text-zinc-100">
                        Season {season.seasonNumber}
                      </p>
                      <p className="text-xs text-zinc-400">
                        {isDownloaded
                          ? `${season.episodeFileCount}/${season.episodeCount || season.episodeFileCount} episodes · ${formatBytes(season.sizeOnDiskBytes)}`
                          : season.episodeCount > 0
                            ? `${season.episodeCount} episodes`
                            : 'Available to download'}
                      </p>
                    </div>
                  </label>

                  {isDownloaded && onDeleteSeason && item.libraryId && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onDeleteSeason(item, season.seasonNumber)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Free {formatBytes(season.sizeOnDiskBytes)}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
          >
            Cancel
          </button>
          {(availableSeasons.length > 0 || seasons.length === 0) && (
            <button
              type="button"
              disabled={isBusy || (seasons.length > 0 && selected.length === 0)}
              onClick={() => onDownloadSeasons(item, selected)}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {seasons.length === 0
                ? 'Download All Seasons'
                : `Download ${selected.length} ${selected.length === 1 ? 'Season' : 'Seasons'}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
