import { useState, useEffect, useRef } from 'react';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import {
  Search,
  X,
  Sparkles,
  Film,
  Tv,
  Loader2,
  ChevronRight,
  ChevronLeft,
  ArrowLeft,
  Flame,
  Star,
  Clock,
  TrendingUp,
} from 'lucide-react';
import type {
  CategorySort,
  DiscoverGenre,
  DiscoverShelf,
  MediaItem,
  MediaType,
} from '@pi-plex/shared';
import { api } from '../api/client';
import { MediaCard } from '../components/MediaCard';

interface DiscoverPageProps {
  busyId: string | null;
  onDownload: (item: MediaItem) => void;
  onRemove: (item: MediaItem) => void;
  onManageSeasons: (item: MediaItem) => void;
}

const COLLECTION_CHIPS = [
  { id: 'trending', label: 'Trending', icon: Flame },
  { id: 'new_releases', label: 'New Releases', icon: Clock },
  { id: 'popular', label: 'Popular', icon: TrendingUp },
  { id: 'top_rated', label: 'Top Rated', icon: Star },
] as const;

const COLLECTION_IDS = new Set<string>(COLLECTION_CHIPS.map((c) => c.id));

function ShelfRow({
  shelf,
  busyId,
  onSeeAll,
  onDownload,
  onRemove,
  onManageSeasons,
}: {
  shelf: DiscoverShelf;
  busyId: string | null;
  onSeeAll: () => void;
  onDownload: (item: MediaItem) => void;
  onRemove: (item: MediaItem) => void;
  onManageSeasons: (item: MediaItem) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollBy = (direction: 'left' | 'right') => {
    const el = scrollRef.current;
    if (!el) return;
    const amount = Math.max(320, Math.round(el.clientWidth * 0.75));
    el.scrollBy({
      left: direction === 'left' ? -amount : amount,
      behavior: 'smooth',
    });
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {shelf.mediaType === 'movie' ? (
            <Film className="h-4 w-4 text-amber-400" />
          ) : (
            <Tv className="h-4 w-4 text-sky-400" />
          )}
          <h2 className="text-base font-semibold text-zinc-100">
            {shelf.title}
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() => scrollBy('left')}
              aria-label={`Scroll ${shelf.title} left`}
              className="rounded-full border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => scrollBy('right')}
              aria-label={`Scroll ${shelf.title} right`}
              className="rounded-full border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={onSeeAll}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-amber-400 transition hover:bg-amber-500/10 hover:text-amber-300"
          >
            See all
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2"
      >
        {shelf.items.map((item) => (
          <div
            key={item.id}
            className="w-40 shrink-0 snap-start sm:w-44 md:w-48"
          >
            <MediaCard
              item={item}
              isBusy={busyId === item.id}
              onDownload={onDownload}
              onRemove={onRemove}
              onManageSeasons={onManageSeasons}
            />
          </div>
        ))}
      </div>
    </section>
  );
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
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [categoryMediaType, setCategoryMediaType] =
    useState<MediaType>('movie');
  const [categorySort, setCategorySort] = useState<CategorySort>('popular');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);

  const isSearching = debouncedQuery.length >= 2;

  const searchQuery = useQuery({
    queryKey: ['search', debouncedQuery, typeFilter],
    queryFn: () => api.search(debouncedQuery, typeFilter),
    enabled: isSearching,
  });

  const browseQuery = useQuery({
    queryKey: ['browse', typeFilter],
    queryFn: () => api.getBrowse(typeFilter),
    staleTime: (q) => {
      const data = q.state.data;
      if (data && data.enabled && data.shelves.length > 0) {
        return 5 * 60 * 1000;
      }
      return 0;
    },
  });

  const categoryQuery = useInfiniteQuery({
    queryKey: ['category', selectedCategory, categoryMediaType, categorySort],
    queryFn: ({ pageParam = 1 }) =>
      api.getCategory(
        selectedCategory!,
        categoryMediaType,
        categorySort,
        pageParam
      ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.page < lastPage.totalPages ? lastPage.page + 1 : undefined,
    enabled: Boolean(selectedCategory) && !isSearching,
    staleTime: 5 * 60 * 1000,
  });

  const genres: DiscoverGenre[] = browseQuery.data?.genres ?? [];
  const activeGenre = genres.find((g) => g.id === selectedCategory);
  const isGenreSelected = Boolean(activeGenre);

  const openCategory = (categoryId: string, preferredType?: MediaType) => {
    setQuery('');
    setDebouncedQuery('');
    const genre = genres.find((g) => g.id === categoryId);
    let nextType: MediaType =
      preferredType ?? (typeFilter === 'tv' ? 'tv' : 'movie');
    if (genre) {
      if (nextType === 'tv' && !genre.tvGenreId) nextType = 'movie';
      if (nextType === 'movie' && !genre.movieGenreId) nextType = 'tv';
    }
    setCategoryMediaType(nextType);
    setCategorySort('popular');
    setSelectedCategory(categoryId);
  };

  const visibleGenres = genres.filter((g) => {
    if (typeFilter === 'movie') return Boolean(g.movieGenreId);
    if (typeFilter === 'tv') return Boolean(g.tvGenreId);
    return true;
  });

  const categoryItems =
    categoryQuery.data?.pages.flatMap((p) => p.items) ?? [];
  const categoryTitle =
    categoryQuery.data?.pages[0]?.title ??
    activeGenre?.name ??
    COLLECTION_CHIPS.find((c) => c.id === selectedCategory)?.label ??
    '';

  const supportsBothTypes =
    COLLECTION_IDS.has(selectedCategory ?? '') ||
    Boolean(activeGenre?.movieGenreId && activeGenre?.tvGenreId);

  return (
    <div className="space-y-6">
      {/* Compact Search + Media Type Filter */}
      <section className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any movie or TV show…"
              aria-label="Search movies and TV shows"
              className="w-full rounded-2xl border border-zinc-800 bg-zinc-900 py-2.5 pl-10 pr-10 text-sm text-zinc-100 placeholder-zinc-500 transition focus:border-amber-500 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5">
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
                onClick={() => {
                  setTypeFilter(pill.id);
                  if (selectedCategory && pill.id !== 'all') {
                    const g = genres.find((x) => x.id === selectedCategory);
                    if (
                      !g ||
                      (pill.id === 'movie' && g.movieGenreId) ||
                      (pill.id === 'tv' && g.tvGenreId)
                    ) {
                      setCategoryMediaType(pill.id);
                    }
                  }
                }}
                className={`rounded-full px-3.5 py-2 text-xs font-medium transition ${
                  typeFilter === pill.id
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'border border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {/* Category & Genre Quick-Discovery Chip Bar */}
        {!isSearching && browseQuery.data?.enabled && (
          <div
            className="flex items-center gap-2 overflow-x-auto pb-1"
            role="navigation"
            aria-label="Browse categories and genres"
          >
            <button
              type="button"
              onClick={() => setSelectedCategory(null)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                selectedCategory === null
                  ? 'bg-amber-500 text-zinc-950'
                  : 'border border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
              }`}
            >
              Browse All
            </button>

            {COLLECTION_CHIPS.map((chip) => {
              const Icon = chip.icon;
              const active = selectedCategory === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => openCategory(chip.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'border border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {chip.label}
                </button>
              );
            })}

            <span className="mx-0.5 h-4 w-px shrink-0 bg-zinc-800" />

            {visibleGenres.map((genre) => {
              const active = selectedCategory === genre.id;
              return (
                <button
                  key={genre.id}
                  type="button"
                  onClick={() => openCategory(genre.id)}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                    active
                      ? 'bg-amber-500 text-zinc-950 font-semibold'
                      : 'border border-zinc-800 bg-zinc-900/60 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                  }`}
                >
                  {genre.name}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* View 1: Search Results */}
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
      ) : selectedCategory ? (
        /* View 2: Selected Category / Genre Grid with Sort & Pagination */
        <section className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-zinc-100"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Browse
              </button>
              <h2 className="text-lg font-bold text-zinc-100">
                {categoryTitle}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {supportsBothTypes && (
                <div className="inline-flex rounded-full border border-zinc-800 bg-zinc-900 p-0.5">
                  {(['movie', 'tv'] as const).map((mt) => (
                    <button
                      key={mt}
                      type="button"
                      onClick={() => setCategoryMediaType(mt)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        categoryMediaType === mt
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {mt === 'movie' ? 'Movies' : 'TV Shows'}
                    </button>
                  ))}
                </div>
              )}

              {isGenreSelected && (
                <select
                  value={categorySort}
                  onChange={(e) =>
                    setCategorySort(e.target.value as CategorySort)
                  }
                  aria-label="Sort category"
                  className="rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 focus:border-amber-500 focus:outline-none"
                >
                  <option value="popular">Most Popular</option>
                  <option value="rating">Highest Rated</option>
                  <option value="newest">Newest</option>
                </select>
              )}
            </div>
          </div>

          {categoryQuery.isLoading ? (
            <div className="flex items-center justify-center py-20 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
            </div>
          ) : categoryItems.length === 0 ? (
            <div className="rounded-3xl border border-zinc-800/80 bg-zinc-900/40 p-12 text-center">
              <p className="text-sm font-medium text-zinc-300">
                No titles found in this category.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {categoryItems.map((item) => (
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

              {categoryQuery.hasNextPage && (
                <div className="flex justify-center pt-4">
                  <button
                    type="button"
                    disabled={categoryQuery.isFetchingNextPage}
                    onClick={() => categoryQuery.fetchNextPage()}
                    className="inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900 px-6 py-2.5 text-xs font-semibold text-zinc-200 transition hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-60"
                  >
                    {categoryQuery.isFetchingNextPage && (
                      <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                    )}
                    {categoryQuery.isFetchingNextPage
                      ? 'Loading more…'
                      : 'Load More Titles'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      ) : (
        /* View 3: Curated Multi-Shelf Browse Home */
        <div className="space-y-8">
          {browseQuery.isLoading ? (
            <div className="flex items-center justify-center py-16 text-zinc-400">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
            </div>
          ) : browseQuery.data?.enabled ? (
            browseQuery.data.shelves.map((shelf) => (
              <ShelfRow
                key={shelf.id}
                shelf={shelf}
                busyId={busyId}
                onSeeAll={() => openCategory(shelf.categoryId, shelf.mediaType)}
                onDownload={onDownload}
                onRemove={onRemove}
                onManageSeasons={onManageSeasons}
              />
            ))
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
                Pi&apos;s external drive. Want curated shelves &amp; genre
                browsing? Add a free{' '}
                <code className="text-zinc-200">TMDB_API_KEY</code> to{' '}
                <code className="text-zinc-200">.env</code>.
              </p>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
