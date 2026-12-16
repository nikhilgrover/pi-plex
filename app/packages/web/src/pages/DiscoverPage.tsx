import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, X, Sparkles, Film, Tv, Loader2 } from 'lucide-react';
import type { MediaItem, MediaType } from '@pi-plex/shared';
import { api } from '../api/client';
import { MediaCard } from '../components/MediaCard';

interface DiscoverPageProps {
  busyId: string | null;
  onDownload: (item: MediaItem) => void;
  onRemove: (item: MediaItem) => void;
  onManageSeasons: (item: MediaItem) => void;
}

export function DiscoverPage({
  busyId,
  onDownload,
  onRemove,
  onManageSeasons,
}: DiscoverPageProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<MediaType | 'all'>('all');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const searchQuery = useQuery({
    queryKey: ['search', debouncedQuery, typeFilter],
    queryFn: () => api.search(debouncedQuery, typeFilter),
    enabled: debouncedQuery.length >= 2,
  });

  const trendingQuery = useQuery({
    queryKey: ['trending'],
    queryFn: () => api.getTrending(),
    staleTime: (query) => {
      const data = query.state.data;
      if (data && data.enabled && data.movies.length > 0 && data.tv.length > 0) {
        return 5 * 60 * 1000;
      }
      return 0;
    },
  });

  const isSearching = debouncedQuery.length >= 2;

  return (
    <div className="space-y-8">
      {/* Search Bar & Filter Pills */}
      <section className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search movies & TV shows to download onto your Pi…"
            aria-label="Search movies and TV shows"
            className="w-full rounded-2xl border border-zinc-800 bg-zinc-900 py-3.5 pl-12 pr-11 text-sm text-zinc-100 placeholder-zinc-500 shadow-lg shadow-black/20 transition focus:border-amber-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'movie', label: 'Movies' },
              { id: 'tv', label: 'TV Shows' },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setTypeFilter(pill.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                typeFilter === pill.id
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'border border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </section>

      {/* Search Results */}
      {isSearching ? (
        <section>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-semibold text-zinc-100">
              Results for &ldquo;{debouncedQuery}&rdquo;
            </h2>
            {searchQuery.data && (
              <span className="text-xs text-zinc-500">
                {searchQuery.data.results.length} found
              </span>
            )}
          </div>

          {searchQuery.isLoading ? (
            <div className="flex items-center justify-center py-20 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
            </div>
          ) : searchQuery.data?.results.length === 0 ? (
            <div className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-12 text-center">
              <p className="text-sm font-medium text-zinc-300">
                No matches found for &ldquo;{debouncedQuery}&rdquo;
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Try checking the spelling or switching the Movies / TV filter.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {searchQuery.data?.results.map((item) => (
                <MediaCard
                  key={item.id}
                  item={item}
                  isBusy={busyId === item.id}
                  onDownload={onDownload}
                  onRemove={onRemove}
                  onManageSeasons={onManageSeasons}
                />
              ))}
            </div>
          )}
        </section>
      ) : (
        /* Trending Shelves */
        <div className="space-y-8">
          {trendingQuery.isLoading ? (
            <div className="flex items-center justify-center py-16 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
            </div>
          ) : trendingQuery.data?.enabled ? (
            <>
              {(typeFilter === 'all' || typeFilter === 'movie') &&
                trendingQuery.data.movies.length > 0 && (
                  <section>
                    <div className="mb-4 flex items-center gap-2">
                      <Film className="h-4 w-4 text-amber-400" />
                      <h2 className="text-base font-semibold text-zinc-100">
                        Trending Movies
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                      {trendingQuery.data.movies.map((item) => (
                        <MediaCard
                          key={item.id}
                          item={item}
                          isBusy={busyId === item.id}
                          onDownload={onDownload}
                          onRemove={onRemove}
                          onManageSeasons={onManageSeasons}
                        />
                      ))}
                    </div>
                  </section>
                )}

              {(typeFilter === 'all' || typeFilter === 'tv') &&
                trendingQuery.data.tv.length > 0 && (
                  <section>
                    <div className="mb-4 flex items-center gap-2">
                      <Tv className="h-4 w-4 text-sky-400" />
                      <h2 className="text-base font-semibold text-zinc-100">
                        Trending TV Shows
                      </h2>
                    </div>
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                      {trendingQuery.data.tv.map((item) => (
                        <MediaCard
                          key={item.id}
                          item={item}
                          isBusy={busyId === item.id}
                          onDownload={onDownload}
                          onRemove={onRemove}
                          onManageSeasons={onManageSeasons}
                        />
                      ))}
                    </div>
                  </section>
                )}
            </>
          ) : (
            <section className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-10 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-400">
                <Sparkles className="h-6 w-6" />
              </div>
              <h2 className="text-base font-semibold text-zinc-100">
                Search for anything to download to Jellyfin
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400">
                Type a movie or TV show above to download it straight to your
                Pi&apos;s external drive. Want automatic Trending rows here? Add
                a free <code className="text-zinc-200">TMDB_API_KEY</code> to{' '}
                <code className="text-zinc-200">.env</code>.
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
