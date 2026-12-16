import { X, Download, Film, Tv, CheckCircle2 } from 'lucide-react';
import { formatBytes, type QueueItem } from '@pi-plex/shared';

interface DownloadsPageProps {
  items: QueueItem[];
  onCancel: (item: QueueItem) => void;
  onGoToDiscover: () => void;
}

export function DownloadsPage({
  items,
  onCancel,
  onGoToDiscover,
}: DownloadsPageProps) {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-zinc-100">Active Downloads</h1>
        <p className="text-xs text-zinc-400">
          Updates automatically — finished titles appear in Jellyfin right away.
        </p>
      </div>

      {items.length === 0 ? (
        <div className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-12 text-center">
          <CheckCircle2 className="mx-auto mb-3 h-10 w-10 text-emerald-500/80" />
          <p className="text-sm font-medium text-zinc-200">
            All caught up — no active downloads
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Search for a movie or TV show to start downloading it to your Pi.
          </p>
          <button
            type="button"
            onClick={onGoToDiscover}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
          >
            <Download className="h-3.5 w-3.5" />
            Find Something to Watch
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const downloadedBytes = Math.max(
              0,
              item.sizeBytes - item.sizeLeftBytes
            );

            return (
              <div
                key={`${item.source}-${item.id}`}
                className="rounded-2xl border border-zinc-800/80 bg-zinc-900/70 p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                      {item.mediaType === 'movie' ? (
                        <Film className="h-4 w-4" />
                      ) : (
                        <Tv className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-zinc-100">
                        {item.title}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-400">
                        {item.subtitle && (
                          <span className="font-medium text-zinc-300">
                            {item.subtitle} ·
                          </span>
                        )}
                        <span>
                          {formatBytes(downloadedBytes)} /{' '}
                          {formatBytes(item.sizeBytes)}
                        </span>
                        {item.eta && <span>· ETA {item.eta}</span>}
                        <span className="capitalize text-amber-300">
                          · {item.status}
                        </span>
                      </div>
                      {item.statusMessage && (
                        <p className="mt-1 text-xs text-amber-300/90">
                          {item.statusMessage}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onCancel(item)}
                    aria-label={`Cancel ${item.title}`}
                    title="Cancel download"
                    className="rounded-xl border border-zinc-700 p-2 text-zinc-400 transition hover:border-red-500/50 hover:bg-red-500/15 hover:text-red-300"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-3 flex items-center gap-3">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full rounded-full bg-amber-400 transition-all duration-500"
                      style={{
                        width: `${Math.max(3, item.progressPercent)}%`,
                      }}
                    />
                  </div>
                  <span className="w-10 text-right text-xs font-semibold text-amber-300">
                    {item.progressPercent}%
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
