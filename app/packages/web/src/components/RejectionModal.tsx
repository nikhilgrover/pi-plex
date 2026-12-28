import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Loader2,
  Trash2,
  X,
} from 'lucide-react';
import type { ReleaseRejectionSummary } from '@pi-plex/shared';

interface RejectionModalProps {
  rejection: ReleaseRejectionSummary;
  isBusy?: boolean;
  onClose: () => void;
  onMonitorAnyway?: () => void;
  onRemoveQueued?: () => void;
}

export function RejectionModal({
  rejection,
  isBusy = false,
  onClose,
  onMonitorAnyway,
  onRemoveQueued,
}: RejectionModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rejection-modal-title"
    >
      <div className="w-full max-w-md rounded-3xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="rejection-modal-title"
                className="text-base font-semibold text-zinc-100"
              >
                {rejection.cleanedUp
                  ? `No Matching Release for "${rejection.title}"`
                  : `Why "${rejection.title}" Is Queued`}
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                {rejection.releaseCount === 0
                  ? 'No results were returned from your active indexers.'
                  : `Checked ${rejection.releaseCount} ${rejection.releaseCount === 1 ? 'release' : 'releases'} — ${rejection.approvedCount} approved.`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-full p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Rejection Reasons List */}
        {rejection.reasons.length > 0 && (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Rejection Reasons
            </p>
            <ul className="space-y-1.5 text-xs text-zinc-200">
              {rejection.reasons.map((entry) => (
                <li
                  key={entry.reason}
                  className="flex items-start justify-between gap-3"
                >
                  <span className="leading-snug text-zinc-300">
                    {entry.reason}
                  </span>
                  {rejection.releaseCount > 0 && (
                    <span className="shrink-0 rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                      {entry.count}×
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Auto-cleanup reassurance */}
        {rejection.cleanedUp && (
          <div className="mt-3.5 flex items-center gap-2 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Auto-cleaned — nothing was left stuck in your queue.
            </span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {rejection.cleanedUp && onMonitorAnyway && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onMonitorAnyway}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:bg-zinc-700 disabled:opacity-50"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
              Monitor for Future Release
            </button>
          )}

          {!rejection.cleanedUp && onRemoveQueued && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onRemoveQueued}
              className="inline-flex items-center gap-1.5 rounded-xl bg-red-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-red-400 disabled:opacity-50"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              Remove from Queue
            </button>
          )}

          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="rounded-xl bg-zinc-100 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
