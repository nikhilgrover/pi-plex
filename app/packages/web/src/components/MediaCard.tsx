import {
  Download,
  Check,
  Play,
  Trash2,
  Loader2,
  Film,
  Tv,
  Star,
  Clock,
} from 'lucide-react';
import { formatBytes, formatRuntime, type MediaItem } from '@pi-plex/shared';
import { resolveWatchUrl } from '../utils/watchUrl';

interface MediaCardProps {
  item: MediaItem;
  isBusy?: boolean;
  onDownload: (item: MediaItem) => void;
  onRemove?: (item: MediaItem) => void;
  onManageSeasons?: (item: MediaItem) => void;
}

export function MediaCard({
  item,
  isBusy = false,
  onDownload,
  onRemove,
  onManageSeasons,
}: MediaCardProps) {
  const runtimeLabel = formatRuntime(item.runtimeMinutes);
  const seasonCount = item.seasons?.length ?? 0;
  const resolvedWatchUrl = resolveWatchUrl(item.watchUrl);

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-800/80 bg-zinc-900/60 transition hover:border-zinc-700 hover:bg-zinc-900">
      {/* Poster Container */}
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-800">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            loading="lazy"
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-zinc-500">
            {item.type === 'movie' ? (
              <Film className="h-10 w-10" />
            ) : (
              <Tv className="h-10 w-10" />
            )}
            <span className="text-xs font-medium">{item.title}</span>
          </div>
        )}

        {/* Top Badges */}
        <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-medium text-zinc-200 backdrop-blur-sm">
            {item.type === 'movie' ? (
              <Film className="h-3 w-3 text-amber-400" />
            ) : (
              <Tv className="h-3 w-3 text-sky-400" />
            )}
            {item.type === 'movie' ? 'Movie' : 'TV'}
          </span>

          {item.rating ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-medium text-amber-300 backdrop-blur-sm">
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
              {item.rating.toFixed(1)}
            </span>
          ) : null}
        </div>

        {/* Downloaded / Size Badge at bottom of poster */}
        {item.state === 'downloaded' && item.sizeOnDiskBytes > 0 && (
          <div className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-emerald-500/90 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-950 shadow">
            <Check className="h-3 w-3 stroke-[3]" />
            {formatBytes(item.sizeOnDiskBytes)}
          </div>
        )}

        {/* Active Download Progress Overlay */}
        {item.state === 'downloading' && (
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent p-3 pt-8">
            <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-amber-300">
              <span>Downloading…</span>
              <span>{item.progressPercent ?? 0}%</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-700">
              <div
                className="h-full rounded-full bg-amber-400 transition-all duration-500"
                style={{ width: `${Math.max(5, item.progressPercent ?? 0)}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Metadata & Primary Action */}
      <div className="flex flex-1 flex-col justify-between gap-3 p-3.5">
        <div>
          <h3 className="line-clamp-1 text-sm font-semibold text-zinc-100">
            {item.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
            {item.year && <span>{item.year}</span>}
            {item.type === 'movie' && runtimeLabel && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {runtimeLabel}
              </span>
            )}
            {item.type === 'tv' && seasonCount > 0 && (
              <span>
                {seasonCount} {seasonCount === 1 ? 'Season' : 'Seasons'}
              </span>
            )}
          </div>
          {item.overview && (
            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-400">
              {item.overview}
            </p>
          )}
        </div>

        {/* YouTube-Premium-Style Action Area */}
        <div className="pt-1">
          {item.state === 'available' && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onDownload(item)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 active:scale-[0.99] disabled:opacity-60"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {isBusy ? 'Starting…' : 'Download to Pi'}
            </button>
          )}

          {item.state === 'queued' && (
            <div className="flex items-center gap-2">
              <div className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-medium text-amber-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Searching…
              </div>
              {onRemove && item.libraryId && (
                <button
                  type="button"
                  onClick={() => onRemove(item)}
                  aria-label={`Remove ${item.title}`}
                  className="rounded-xl border border-zinc-700 p-2 text-zinc-400 transition hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          )}

          {item.state === 'downloading' && (
            <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-300">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {item.progressPercent ?? 0}%
              </span>
              {item.eta && <span className="text-[11px] text-amber-200/80">ETA {item.eta}</span>}
            </div>
          )}

          {item.state === 'downloaded' && (
            <div className="flex items-center gap-2">
              {resolvedWatchUrl && (
                <a
                  href={resolvedWatchUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-zinc-100 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Watch in Jellyfin
                </a>
              )}

              {item.type === 'tv' && onManageSeasons && item.seasons && item.seasons.length > 1 && (
                <button
                  type="button"
                  onClick={() => onManageSeasons(item)}
                  title="Manage seasons"
                  className="rounded-xl border border-zinc-700 bg-zinc-800/80 px-2.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700"
                >
                  Seasons
                </button>
              )}

              {onRemove && item.libraryId && (
                <button
                  type="button"
                  onClick={() => onRemove(item)}
                  aria-label={`Remove ${item.title}`}
                  title={`Remove (${formatBytes(item.sizeOnDiskBytes)})`}
                  className="rounded-xl border border-zinc-700/90 bg-zinc-800/70 p-2 text-zinc-300 transition hover:border-red-500/50 hover:bg-red-500/15 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
