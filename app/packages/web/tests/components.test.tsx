import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MediaItem, StorageInfo } from '@pi-plex/shared';
import { StorageBar } from '../src/components/StorageBar';
import { MediaCard } from '../src/components/MediaCard';
import { SeasonPickerModal } from '../src/components/SeasonPickerModal';
import { DeleteConfirmModal } from '../src/components/DeleteConfirmModal';
import { RejectionModal } from '../src/components/RejectionModal';

const GB = 1024 * 1024 * 1024;

describe('StorageBar', () => {
  it('renders available space and opens breakdown popover with Free Up Space action', async () => {
    const user = userEvent.setup();
    const onFreeUpSpace = vi.fn();
    const storage: StorageInfo = {
      mountPath: '/mnt/media',
      isMounted: true,
      totalBytes: 2000 * GB,
      usedBytes: 500 * GB,
      freeBytes: 1500 * GB,
      usedPercent: 25,
      moviesBytes: 200 * GB,
      tvBytes: 280 * GB,
      otherBytes: 20 * GB,
    };

    render(<StorageBar storage={storage} onFreeUpSpace={onFreeUpSpace} />);
    expect(screen.getByText(/1\.5 TB free/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /external drive storage usage/i })
    );
    expect(screen.getByText(/25\.0% used/i)).toBeInTheDocument();
    expect(screen.getByText(/200\.0 GB/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /free up space/i })
    );
    expect(onFreeUpSpace).toHaveBeenCalledTimes(1);
  });

  it('shows warning pill when drive is not mounted', () => {
    const storage: StorageInfo = {
      mountPath: '/mnt/media',
      isMounted: false,
      totalBytes: 0,
      usedBytes: 0,
      freeBytes: 0,
      usedPercent: 0,
      moviesBytes: 0,
      tvBytes: 0,
      otherBytes: 0,
    };

    render(<StorageBar storage={storage} onFreeUpSpace={vi.fn()} />);
    expect(screen.getByText(/drive not mounted/i)).toBeInTheDocument();
  });
});

describe('MediaCard', () => {
  const baseMovie: MediaItem = {
    id: 'movie:693134',
    externalId: 693134,
    type: 'movie',
    title: 'Dune: Part Two',
    year: 2024,
    overview: 'Paul Atreides unites with the Fremen.',
    runtimeMinutes: 166,
    rating: 8.3,
    genres: ['Sci-Fi'],
    state: 'available',
    sizeOnDiskBytes: 0,
  };

  it('renders Download to Pi button when available and triggers callback', async () => {
    const user = userEvent.setup();
    const onDownload = vi.fn();
    render(<MediaCard item={baseMovie} onDownload={onDownload} />);

    const btn = screen.getByRole('button', { name: /download to pi/i });
    await user.click(btn);
    expect(onDownload).toHaveBeenCalledWith(baseMovie);
  });

  it('renders Watch in Jellyfin and Remove buttons when downloaded', async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    const downloadedMovie: MediaItem = {
      ...baseMovie,
      libraryId: 101,
      state: 'downloaded',
      sizeOnDiskBytes: 6.4 * GB,
      watchUrl: 'http://raspberrypi.local:8096',
    };

    render(
      <MediaCard
        item={downloadedMovie}
        onDownload={vi.fn()}
        onRemove={onRemove}
      />
    );

    expect(
      screen.getByRole('link', { name: /watch in jellyfin/i })
    ).toHaveAttribute('href', 'http://raspberrypi.local:8096');
    expect(screen.getByText('6.4 GB')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /remove dune: part two/i })
    );
    expect(onRemove).toHaveBeenCalledWith(downloadedMovie);
  });
});

describe('SeasonPickerModal', () => {
  it('lets users download unselected seasons and delete downloaded seasons', async () => {
    const user = userEvent.setup();
    const onDownloadSeasons = vi.fn();
    const onDeleteSeason = vi.fn();

    const show: MediaItem = {
      id: 'tv:371980',
      externalId: 371980,
      libraryId: 200,
      type: 'tv',
      title: 'Severance',
      year: 2022,
      overview: 'Divided memories.',
      genres: ['Sci-Fi'],
      state: 'downloaded',
      sizeOnDiskBytes: 11.8 * GB,
      seasons: [
        {
          seasonNumber: 1,
          episodeCount: 9,
          episodeFileCount: 9,
          monitored: true,
          sizeOnDiskBytes: 11.8 * GB,
        },
        {
          seasonNumber: 2,
          episodeCount: 10,
          episodeFileCount: 0,
          monitored: false,
          sizeOnDiskBytes: 0,
        },
      ],
    };

    render(
      <SeasonPickerModal
        item={show}
        onClose={vi.fn()}
        onDownloadSeasons={onDownloadSeasons}
        onDeleteSeason={onDeleteSeason}
      />
    );

    // Season 2 should be pre-selected as the first undownloaded season
    await user.click(
      screen.getByRole('button', { name: /download 1 season/i })
    );
    expect(onDownloadSeasons).toHaveBeenCalledWith(show, [2]);

    // Clicking Free button on Season 1 calls onDeleteSeason
    await user.click(screen.getByRole('button', { name: /free 11\.8 gb/i }));
    expect(onDeleteSeason).toHaveBeenCalledWith(show, 1);
  });
});

describe('DeleteConfirmModal', () => {
  it('displays exact storage freed and confirms removal', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();

    render(
      <DeleteConfirmModal
        title="Dune: Part Two"
        freedBytes={6.4 * GB}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />
    );

    expect(screen.getByText(/6\.4 GB/i)).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: /remove & free space/i })
    );
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('RejectionModal', () => {
  it('displays grouped rejection reasons, auto-cleanup badge, and monitor option', async () => {
    const user = userEvent.setup();
    const onMonitor = vi.fn();

    render(
      <RejectionModal
        rejection={{
          title: 'Avengers: Doomsday',
          mediaType: 'movie',
          externalId: 1003596,
          releaseCount: 7,
          approvedCount: 0,
          reasons: [
            { reason: 'CAM is not wanted in profile', count: 5 },
            { reason: 'Not enough seeders: 1 < 5', count: 2 },
          ],
          cleanedUp: true,
        }}
        onClose={vi.fn()}
        onMonitorAnyway={onMonitor}
      />
    );

    expect(
      screen.getByText(/CAM is not wanted in profile/i)
    ).toBeInTheDocument();
    expect(screen.getByText('5×')).toBeInTheDocument();
    expect(screen.getByText(/auto-cleaned/i)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /monitor for future release/i })
    );
    expect(onMonitor).toHaveBeenCalledTimes(1);
  });
});
