import { useState, useRef, useEffect } from 'react';
import { HardDrive, AlertTriangle, Trash2, ChevronDown } from 'lucide-react';
import { formatBytes, type StorageInfo } from '@pi-plex/shared';

interface StorageBarProps {
  storage?: StorageInfo;
  onFreeUpSpace: () => void;
}

export function StorageBar({ storage, onFreeUpSpace }: StorageBarProps) {
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }
  }, [open]);

  if (!storage) {
    return (
      <div className="h-9 w-44 animate-pulse rounded-full bg-zinc-800/80" />
    );
  }

  if (!storage.isMounted) {
    return (
      <div
        className="flex items-center gap-2 rounded-full border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300"
        title={`Mount point ${storage.mountPath} is not available`}
      >
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span>Drive not mounted</span>
      </div>
    );
  }

  const percent = Math.min(100, Math.max(0, storage.usedPercent));
  const barColor =
    percent >= 90
      ? 'bg-red-500'
      : percent >= 75
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  return (
    <div className="relative" ref={popoverRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="External drive storage usage"
        className="flex items-center gap-2.5 rounded-full border border-zinc-800 bg-zinc-900/90 px-3 py-1.5 text-left transition hover:border-zinc-700 hover:bg-zinc-900"
      >
        <HardDrive className="h-4 w-4 shrink-0 text-zinc-400" />
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-1.5 text-xs leading-none">
            <span className="font-medium text-zinc-200">
              {formatBytes(storage.freeBytes)} free
            </span>
            <span className="hidden text-zinc-500 sm:inline">
              · {formatBytes(storage.usedBytes)} / {formatBytes(storage.totalBytes)}
            </span>
          </div>
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-zinc-800 sm:w-36">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{ width: `${Math.max(2, percent)}%` }}
            />
          </div>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="absolute right-0 z-50 mt-2 w-72 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 shadow-2xl shadow-black/60">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold text-zinc-100">
                External Storage
              </p>
              <p className="text-xs text-zinc-500">{storage.mountPath}</p>
            </div>
            <span className="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs font-medium text-zinc-300">
              {percent.toFixed(1)}% used
            </span>
          </div>

          <div className="mb-4 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className={`h-full rounded-full ${barColor}`}
              style={{ width: `${Math.max(2, percent)}%` }}
            />
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between text-zinc-300">
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                Movies
              </span>
              <span className="font-medium">{formatBytes(storage.moviesBytes)}</span>
            </div>
            <div className="flex items-center justify-between text-zinc-300">
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                TV Shows
              </span>
              <span className="font-medium">{formatBytes(storage.tvBytes)}</span>
            </div>
            <div className="flex items-center justify-between text-zinc-400">
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-zinc-500" />
                Downloads & System
              </span>
              <span>{formatBytes(storage.otherBytes)}</span>
            </div>
            <div className="border-t border-zinc-800 pt-2 flex items-center justify-between font-medium text-emerald-400">
              <span>Available Space</span>
              <span>{formatBytes(storage.freeBytes)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onFreeUpSpace();
            }}
            className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-100 transition hover:bg-zinc-700"
          >
            <Trash2 className="h-3.5 w-3.5 text-amber-400" />
            Free Up Space (Sort by Largest)
          </button>
        </div>
      )}
    </div>
  );
}
