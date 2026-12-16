import {
  X,
  CheckCircle2,
  XCircle,
  ExternalLink,
  HardDrive,
  FlaskConical,
} from 'lucide-react';
import { formatBytes, type SystemStatus } from '@pi-plex/shared';

interface StatusModalProps {
  status?: SystemStatus;
  onClose: () => void;
}

export function StatusModal({ status, onClose }: StatusModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="status-modal-title"
    >
      <div className="w-full max-w-lg rounded-3xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2
              id="status-modal-title"
              className="text-lg font-semibold text-zinc-100"
            >
              System Health & Setup
            </h2>
            <p className="text-xs text-zinc-400">
              Connection status for your Raspberry Pi 4 media stack
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close status dialog"
            className="rounded-full p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {status?.mockMode && (
          <div className="mb-4 flex items-center gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            <FlaskConical className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              Running in <strong>Mock Mode</strong> — simulated library,
              downloads, and 2 TB drive for local preview.
            </span>
          </div>
        )}

        {/* Drive Status */}
        {status && (
          <div className="mb-4 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-3.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <HardDrive className="h-4 w-4 text-zinc-400" />
                <div>
                  <p className="text-sm font-medium text-zinc-200">
                    External Drive ({status.storage.mountPath})
                  </p>
                  <p className="text-xs text-zinc-500">
                    {status.storage.isMounted
                      ? `${formatBytes(status.storage.freeBytes)} free of ${formatBytes(status.storage.totalBytes)}`
                      : 'Mount point not detected — run `make setup-drive` on your Pi'}
                  </p>
                </div>
              </div>
              {status.storage.isMounted ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              ) : (
                <XCircle className="h-5 w-5 text-red-400" />
              )}
            </div>
          </div>
        )}

        {/* Services List */}
        <div className="space-y-2">
          {status?.services.map((svc) => (
            <div
              key={svc.name}
              className="flex items-center justify-between rounded-2xl border border-zinc-800 bg-zinc-950/60 p-3.5"
            >
              <div className="flex items-center gap-3">
                {svc.connected ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="h-5 w-5 shrink-0 text-red-400" />
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-zinc-100">
                      {svc.label}
                    </span>
                    {svc.version && (
                      <span className="rounded-md bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                        v{svc.version}
                      </span>
                    )}
                  </div>
                  {svc.error && (
                    <p className="mt-0.5 text-xs text-amber-300/90">
                      {svc.error}
                    </p>
                  )}
                </div>
              </div>

              {svc.adminUrl && (
                <a
                  href={svc.adminUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
                >
                  Open
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
          ))}
        </div>

        {status && !status.tmdbEnabled && (
          <p className="mt-4 text-xs text-zinc-500">
            Tip: Add a free <code className="text-zinc-300">TMDB_API_KEY</code>{' '}
            to <code className="text-zinc-300">.env</code> to show Trending
            Movies & TV rows on the Discover tab.
          </p>
        )}
      </div>
    </div>
  );
}
