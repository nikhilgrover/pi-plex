import { useState, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Compass,
  Library,
  Download,
  Clapperboard,
  Activity,
  LogOut,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  formatBytes,
  type MediaItem,
  type QueueItem,
  type ReleaseRejectionSummary,
} from '@pi-plex/shared';
import { ApiError, api, type LibrarySort } from './api/client';
import { StorageBar } from './components/StorageBar';
import { SeasonPickerModal } from './components/SeasonPickerModal';
import { DeleteConfirmModal } from './components/DeleteConfirmModal';
import { RejectionModal } from './components/RejectionModal';
import { StatusModal } from './components/StatusModal';
import { PasscodeGate } from './components/PasscodeGate';
import { DiscoverPage } from './pages/DiscoverPage';
import { LibraryPage } from './pages/LibraryPage';
import { DownloadsPage } from './pages/DownloadsPage';

type Tab = 'discover' | 'library' | 'downloads';

interface ToastMessage {
  id: number;
  kind: 'success' | 'error';
  text: string;
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('discover');
  const [librarySort, setLibrarySort] = useState<LibrarySort>('size_desc');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seasonModalItem, setSeasonModalItem] = useState<MediaItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MediaItem | null>(null);
  const [rejectionState, setRejectionState] = useState<{
    summary: ReleaseRejectionSummary;
    queuedItem?: MediaItem;
  } | null>(null);
  const [rejectionBusy, setRejectionBusy] = useState(false);
  const [bulkDeleteTargets, setBulkDeleteTargets] = useState<MediaItem[] | null>(
    null
  );
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    const id = Date.now();
    setToast({ id, kind, text });
    setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 4000);
  }, []);

  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: () => api.getSession(),
    retry: false,
  });

  const isAuthed = sessionQuery.data?.authenticated ?? false;

  const storageQuery = useQuery({
    queryKey: ['storage'],
    queryFn: () => api.getStorage(),
    enabled: isAuthed,
    refetchInterval: 30_000,
  });

  const statusQuery = useQuery({
    queryKey: ['status'],
    queryFn: () => api.getStatus(),
    enabled: isAuthed,
    staleTime: 30_000,
  });

  const queueQuery = useQuery({
    queryKey: ['queue'],
    queryFn: () => api.getQueue(),
    enabled: isAuthed,
    refetchInterval: (query) => {
      const count = query.state.data?.items.length ?? 0;
      return count > 0 || tab === 'downloads' ? 3000 : 15_000;
    },
  });

  const invalidateMedia = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['library'] }),
      queryClient.invalidateQueries({ queryKey: ['search'] }),
      queryClient.invalidateQueries({ queryKey: ['trending'] }),
      queryClient.invalidateQueries({ queryKey: ['browse'] }),
      queryClient.invalidateQueries({ queryKey: ['category'] }),
      queryClient.invalidateQueries({ queryKey: ['queue'] }),
      queryClient.invalidateQueries({ queryKey: ['storage'] }),
    ]);
  }, [queryClient]);

  const handleDownloadClick = async (item: MediaItem) => {
    // For TV shows, resolve full season metadata lazily if sourced from a TMDB shelf
    if (item.type === 'tv') {
      if ((item.externalId === 0 || !item.seasons?.length) && item.tmdbId) {
        setBusyId(item.id);
        try {
          const { item: resolved } = await api.resolveTvDetails(
            item.tmdbId,
            item.title
          );
          setSeasonModalItem(resolved);
        } catch (err) {
          showToast(
            'error',
            err instanceof Error
              ? err.message
              : 'Could not load seasons for this TV show'
          );
        } finally {
          setBusyId(null);
        }
        return;
      }
      setSeasonModalItem(item);
      return;
    }

    setBusyId(item.id);
    try {
      await api.requestDownload({
        type: 'movie',
        externalId: item.externalId,
        title: item.title,
      });
      await invalidateMedia();
      showToast('success', `Started downloading "${item.title}" to your Pi`);
    } catch (err) {
      if (err instanceof ApiError && err.rejection) {
        await invalidateMedia();
        setRejectionState({ summary: err.rejection });
      } else {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Failed to start download'
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDownloadSeasons = async (item: MediaItem, seasons: number[]) => {
    setBusyId(item.id);
    try {
      await api.requestDownload({
        type: 'tv',
        externalId: item.externalId,
        title: item.title,
        seasons: seasons.length > 0 ? seasons : undefined,
      });
      setSeasonModalItem(null);
      await invalidateMedia();
      showToast(
        'success',
        `Queued "${item.title}" (${seasons.length > 0 ? `Season ${seasons.join(', ')}` : 'All Seasons'})`
      );
    } catch (err) {
      if (err instanceof ApiError && err.rejection) {
        setSeasonModalItem(null);
        await invalidateMedia();
        setRejectionState({ summary: err.rejection });
      } else {
        showToast(
          'error',
          err instanceof Error ? err.message : 'Failed to queue TV download'
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleInspectQueued = async (item: MediaItem) => {
    if (!item.libraryId) return;
    setBusyId(item.id);
    try {
      const { rejection } = await api.getItemRejections(
        item.type,
        item.libraryId
      );
      setRejectionState({ summary: rejection, queuedItem: item });
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to inspect releases'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleMonitorAnyway = async () => {
    if (!rejectionState) return;
    const { summary } = rejectionState;
    setRejectionBusy(true);
    try {
      await api.requestDownload({
        type: summary.mediaType,
        externalId: summary.externalId,
        title: summary.title,
        seasons: summary.seasons,
        monitorIfUnavailable: true,
      });
      setRejectionState(null);
      await invalidateMedia();
      showToast(
        'success',
        `Now monitoring "${summary.title}" for a future 1080p release`
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to enable monitoring'
      );
    } finally {
      setRejectionBusy(false);
    }
  };

  const handleRemoveFromRejectionModal = async () => {
    const queuedItem = rejectionState?.queuedItem;
    if (!queuedItem?.libraryId) return;
    setRejectionBusy(true);
    try {
      await api.deleteItem(queuedItem.type, queuedItem.libraryId);
      setRejectionState(null);
      await invalidateMedia();
      showToast('success', `Removed "${queuedItem.title}" from queue`);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to remove item'
      );
    } finally {
      setRejectionBusy(false);
    }
  };

  const handleDeleteSeason = async (item: MediaItem, seasonNumber: number) => {
    if (!item.libraryId) return;
    setBusyId(item.id);
    try {
      const res = await api.deleteSeason(item.libraryId, seasonNumber);
      setSeasonModalItem(null);
      await invalidateMedia();
      showToast(
        'success',
        `Removed Season ${seasonNumber} of "${item.title}" · Freed ${formatBytes(res.freedBytes)}`
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to delete season'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget?.libraryId) return;
    setDeleteBusy(true);
    try {
      const res = await api.deleteItem(deleteTarget.type, deleteTarget.libraryId);
      const removedTitle = deleteTarget.title;
      setDeleteTarget(null);
      await invalidateMedia();
      showToast(
        'success',
        `Removed "${removedTitle}" · Freed ${formatBytes(res.freedBytes)}${res.mediaServerRefreshed ? ' · Jellyfin refreshed' : ''}`
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Failed to remove item'
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleConfirmBulkDelete = async () => {
    if (!bulkDeleteTargets || bulkDeleteTargets.length === 0) return;
    setDeleteBusy(true);
    try {
      const payload = bulkDeleteTargets
        .filter((i): i is MediaItem & { libraryId: number } =>
          Boolean(i.libraryId)
        )
        .map((i) => ({ type: i.type, id: i.libraryId }));
      const res = await api.bulkDelete(payload);
      setBulkDeleteTargets(null);
      await invalidateMedia();
      showToast(
        'success',
        `Removed ${res.deletedCount} items · Freed ${formatBytes(res.freedBytes)}`
      );
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Bulk removal failed'
      );
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleCancelQueueItem = async (item: QueueItem) => {
    try {
      await api.cancelQueueItem(item.source, item.id);
      await invalidateMedia();
      showToast('success', `Cancelled "${item.title}"`);
    } catch (err) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Could not cancel download'
      );
    }
  };

  if (sessionQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-zinc-400">
        Loading pi-plex…
      </div>
    );
  }

  if (sessionQuery.data && !sessionQuery.data.authenticated) {
    return (
      <PasscodeGate
        onAuthenticated={() =>
          queryClient.invalidateQueries({ queryKey: ['session'] })
        }
      />
    );
  }

  const queueItems = queueQuery.data?.items ?? [];
  const allServicesHealthy =
    statusQuery.data?.storage.isMounted &&
    statusQuery.data.services.every((s) => s.connected);

  const navItems: Array<{
    id: Tab;
    label: string;
    icon: typeof Compass;
    badge?: number;
  }> = [
    { id: 'discover', label: 'Discover', icon: Compass },
    { id: 'library', label: 'On Pi', icon: Library },
    {
      id: 'downloads',
      label: 'Downloads',
      icon: Download,
      badge: queueItems.length,
    },
  ];

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
          {/* Brand + Desktop Nav */}
          <div className="flex items-center gap-6">
            <button
              type="button"
              onClick={() => setTab('discover')}
              className="flex items-center gap-2.5 text-left"
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-zinc-950 shadow-lg shadow-amber-500/20">
                <Clapperboard className="h-5 w-5" />
              </div>
              <div className="leading-tight">
                <span className="text-base font-bold tracking-tight text-zinc-100">
                  pi-plex
                </span>
                {statusQuery.data?.mockMode && (
                  <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                    Demo
                  </span>
                )}
              </div>
            </button>

            <nav className="hidden items-center gap-1 sm:flex">
              {navItems.map((nav) => {
                const Icon = nav.icon;
                const active = tab === nav.id;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => setTab(nav.id)}
                    className={`relative flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      active
                        ? 'bg-zinc-800 text-zinc-100'
                        : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {nav.label}
                    {nav.badge ? (
                      <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-zinc-950">
                        {nav.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right Controls: Storage Meter + System Health */}
          <div className="flex items-center gap-2">
            <StorageBar
              storage={storageQuery.data}
              onFreeUpSpace={() => {
                setLibrarySort('size_desc');
                setTab('library');
              }}
            />

            <button
              type="button"
              onClick={() => setStatusOpen(true)}
              aria-label="System health and status"
              title="System health & setup"
              className="relative rounded-full border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
            >
              <Activity className="h-4 w-4" />
              <span
                className={`absolute right-1.5 top-1.5 h-2 w-2 rounded-full ${
                  allServicesHealthy ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
            </button>

            {sessionQuery.data?.passcodeEnabled && (
              <button
                type="button"
                onClick={async () => {
                  await api.logout();
                  queryClient.invalidateQueries({ queryKey: ['session'] });
                }}
                aria-label="Lock pi-plex"
                title="Lock"
                className="rounded-full border border-zinc-800 bg-zinc-900 p-2 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-200"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 sm:pb-12">
        {tab === 'discover' && (
          <DiscoverPage
            busyId={busyId}
            onDownload={handleDownloadClick}
            onRemove={setDeleteTarget}
            onManageSeasons={setSeasonModalItem}
          />
        )}

        {tab === 'library' && (
          <LibraryPage
            sort={librarySort}
            busyId={busyId}
            onSortChange={setLibrarySort}
            onRemove={setDeleteTarget}
            onBulkRemove={setBulkDeleteTargets}
            onManageSeasons={setSeasonModalItem}
            onInspectQueued={handleInspectQueued}
            onGoToDiscover={() => setTab('discover')}
          />
        )}

        {tab === 'downloads' && (
          <DownloadsPage
            items={queueItems}
            onCancel={handleCancelQueueItem}
            onGoToDiscover={() => setTab('discover')}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-800/80 bg-zinc-950/95 backdrop-blur-md sm:hidden">
        <div className="grid grid-cols-3">
          {navItems.map((nav) => {
            const Icon = nav.icon;
            const active = tab === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => setTab(nav.id)}
                className={`relative flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium ${
                  active ? 'text-amber-400' : 'text-zinc-500'
                }`}
              >
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {nav.badge ? (
                    <span className="absolute -right-2 -top-1 rounded-full bg-amber-500 px-1.5 text-[9px] font-bold text-zinc-950">
                      {nav.badge}
                    </span>
                  ) : null}
                </div>
                {nav.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals */}
      {seasonModalItem && (
        <SeasonPickerModal
          item={seasonModalItem}
          isBusy={busyId === seasonModalItem.id}
          onClose={() => setSeasonModalItem(null)}
          onDownloadSeasons={handleDownloadSeasons}
          onDeleteSeason={handleDeleteSeason}
        />
      )}

      {deleteTarget && (
        <DeleteConfirmModal
          title={deleteTarget.title}
          freedBytes={deleteTarget.sizeOnDiskBytes}
          isBusy={deleteBusy}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={handleConfirmDelete}
        />
      )}

      {bulkDeleteTargets && (
        <DeleteConfirmModal
          title={`${bulkDeleteTargets.length} items`}
          description={`This permanently deletes ${bulkDeleteTargets.map((i) => i.title).join(', ')} from your external drive and removes them from Jellyfin.`}
          freedBytes={bulkDeleteTargets.reduce(
            (sum, i) => sum + i.sizeOnDiskBytes,
            0
          )}
          isBusy={deleteBusy}
          onCancel={() => setBulkDeleteTargets(null)}
          onConfirm={handleConfirmBulkDelete}
        />
      )}

      {rejectionState && (
        <RejectionModal
          rejection={rejectionState.summary}
          isBusy={rejectionBusy}
          onClose={() => setRejectionState(null)}
          onMonitorAnyway={
            rejectionState.summary.cleanedUp ? handleMonitorAnyway : undefined
          }
          onRemoveQueued={
            rejectionState.queuedItem ? handleRemoveFromRejectionModal : undefined
          }
        />
      )}

      {statusOpen && (
        <StatusModal
          status={statusQuery.data}
          onClose={() => setStatusOpen(false)}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-20 right-4 z-50 sm:bottom-6">
          <div
            role="status"
            className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs font-medium shadow-2xl ${
              toast.kind === 'success'
                ? 'border-emerald-500/30 bg-zinc-900 text-emerald-300'
                : 'border-red-500/30 bg-zinc-900 text-red-300'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
        </div>
      )}
    </div>
  );
}
