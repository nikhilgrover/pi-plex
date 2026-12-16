import { Trash2, Loader2, HardDrive } from 'lucide-react';
import { formatBytes } from '@pi-plex/shared';

interface DeleteConfirmModalProps {
  title: string;
  description?: string;
  freedBytes: number;
  isBusy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteConfirmModal({
  title,
  description,
  freedBytes,
  isBusy = false,
  onCancel,
  onConfirm,
}: DeleteConfirmModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-modal-title"
    >
      <div className="w-full max-w-sm rounded-3xl border border-zinc-800 bg-zinc-900 p-6 shadow-2xl">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-red-500/15 text-red-400">
          <Trash2 className="h-5 w-5" />
        </div>

        <h2
          id="delete-modal-title"
          className="text-lg font-semibold text-zinc-100"
        >
          Remove {title}?
        </h2>

        <p className="mt-2 text-sm leading-relaxed text-zinc-400">
          {description ??
            'This permanently deletes the downloaded files from your external drive and removes it from Jellyfin.'}
        </p>

        {freedBytes > 0 && (
          <div className="mt-4 flex items-center gap-2.5 rounded-2xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-300">
            <HardDrive className="h-4 w-4 shrink-0" />
            <span>
              Will free <strong>{formatBytes(freedBytes)}</strong> on your Pi
            </span>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="rounded-xl border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirm}
            className="inline-flex items-center gap-2 rounded-xl bg-red-500 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-400 disabled:opacity-60"
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
            {isBusy ? 'Removing…' : 'Remove & Free Space'}
          </button>
        </div>
      </div>
    </div>
  );
}
