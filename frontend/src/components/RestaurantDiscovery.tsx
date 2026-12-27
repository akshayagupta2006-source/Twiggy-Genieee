import {
  Clock,
  Flame,
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Star,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ALLERGEN_OPTIONS, CITIES, CUISINES, DIET_OPTIONS } from '../lib/cuisine-visuals';
import type { Allergen, DietType, RestaurantSearchItem } from '../types/commerce';
import { CuisineArtwork } from './CuisineArtwork';

export interface DiscoveryFilters {
  city: string;
  cuisine: string;
  q: string;
  diet: DietType | '';
  excludeAllergens: Allergen[];
  maxPrice: string;
  maxSpice: string;
  minRating: string;
  openOnly: boolean;
  sortBy: 'rating' | 'price_band' | 'name';
}

interface RestaurantDiscoveryProps {
  filters: DiscoveryFilters;
  restaurants: RestaurantSearchItem[];
  total: number;
  loading: boolean;
  error: string | null;
  selectedRestaurantId: string | null;
  onChangeFilters: (next: Partial<DiscoveryFilters>) => void;
  onResetFilters: () => void;
  onSelectRestaurant: (restaurantId: string) => void;
}

const SEARCH_SUGGESTIONS = ['Dosa', 'Biryani', 'Paneer', 'Idli', 'Chaat', 'Rasmalai'] as const;

const CURATED_HIGHLIGHTS: ReadonlyArray<{
  id: string;
  title: string;
  subtitle: string;
  tag: string;
  tone: string;
  isActive: (f: DiscoveryFilters) => boolean;
  apply: (f: DiscoveryFilters) => Partial<DiscoveryFilters>;
}> = [
  {
    id: 'jain-verified',
    title: 'Jain-Verified Kitchens',
    subtitle: 'Strict Jain-friendly dishes only',
    tag: 'Safety Pick',
    tone: 'border-[#1E7B4E]/35 bg-[#E8F5EE]/75 text-[#1E7B4E]',
    isActive: (f) => f.diet === 'jain',
    apply: (f) => ({ diet: f.diet === 'jain' ? '' : 'jain' }),
  },
  {
    id: 'under-250',
    title: 'Everyday Classics ≤ ₹250',
    subtitle: 'Verified menu dishes under ₹250',
    tag: 'Value Deal',
    tone: 'border-[#F9571F]/35 bg-[#FFF0E9]/85 text-[#F9571F]',
    isActive: (f) => f.maxPrice === '250',
    apply: (f) => ({ maxPrice: f.maxPrice === '250' ? '' : '250' }),
  },
  {
    id: 'top-rated',
    title: 'Chef-Curated 4.5+ ★',
    subtitle: 'Highest rated kitchens open now',
    tag: 'Top Rated',
    tone: 'border-[#D9820B]/35 bg-[#FFF4E2]/85 text-[#9C5700]',
    isActive: (f) => f.minRating === '4.5' && f.openOnly,
    apply: (f) =>
      f.minRating === '4.5' && f.openOnly
        ? { minRating: '', openOnly: false }
        : { minRating: '4.5', openOnly: true },
  },
  {
    id: 'mild-spice',
    title: 'Zero-Heat Mild Plates',
    subtitle: 'Gentle Spice Level 0 dishes',
    tag: 'Mild Spice',
    tone: 'border-[#1E1B18]/20 bg-[#F3ECE1] text-[#1E1B18]',
    isActive: (f) => f.maxSpice === '0',
    apply: (f) => ({ maxSpice: f.maxSpice === '0' ? '' : '0' }),
  },
];

export function RestaurantDiscovery({
  filters,
  restaurants,
  total,
  loading,
  error,
  selectedRestaurantId,
  onChangeFilters,
  onResetFilters,
  onSelectRestaurant,
}: RestaurantDiscoveryProps) {
  const toggleAllergen = (allergen: Allergen) => {
    const exists = filters.excludeAllergens.includes(allergen);
    const next = exists
      ? filters.excludeAllergens.filter((a) => a !== allergen)
      : [...filters.excludeAllergens, allergen];
    onChangeFilters({ excludeAllergens: next });
  };

  return (
    <section aria-labelledby="discovery-heading" className="space-y-6">
      {/* Visual Food Categories Rail */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-widest text-[#F9571F]">
              What are you craving?
            </p>
            <h2 className="font-display text-xl font-semibold text-[#1E1B18]">Browse by Cuisine</h2>
          </div>
          {filters.cuisine && (
            <button
              type="button"
              onClick={() => onChangeFilters({ cuisine: '' })}
              className="text-xs font-semibold text-[#F9571F] hover:underline"
            >
              Show all cuisines
            </button>
          )}
        </div>

        <div className="no-scrollbar flex gap-3 overflow-x-auto pb-2 pt-1">
          {CUISINES.map((cuisine, idx) => {
            const active = filters.cuisine === cuisine;
            return (
              <motion.button
                key={cuisine}
                type="button"
                animate={{
                  y: [0, idx % 2 === 0 ? -3 : 3, 0],
                }}
                transition={{
                  duration: 3.4 + (idx % 4) * 0.45,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
                whileTap={{ scale: 0.97 }}
                onClick={() => onChangeFilters({ cuisine: active ? '' : cuisine })}
                className={`relative group flex w-32 shrink-0 flex-col overflow-hidden rounded-2xl border text-left transition ${
                  active
                    ? 'border-[#F9571F] bg-[#FFF0E9] shadow-md ring-2 ring-[#F9571F]/25'
                    : 'border-[#E4DBCD] bg-[#FFFDF9] hover:border-[#1E1B18]/30'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="cuisine-active-dot"
                    className="absolute top-2 right-2 z-10 h-2.5 w-2.5 rounded-full bg-[#F9571F] ring-2 ring-white"
                  />
                )}
                <div className="h-16 w-full overflow-hidden">
                  <CuisineArtwork cuisine={cuisine} compact ambientMotion className="h-16" />
                </div>
                <span className="truncate px-2.5 py-2 text-xs font-semibold text-[#1E1B18]">
                  {cuisine}
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Curated Safety & Value Highlights */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {CURATED_HIGHLIGHTS.map((highlight) => {
          const active = highlight.isActive(filters);
          return (
            <motion.button
              key={highlight.id}
              type="button"
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => onChangeFilters(highlight.apply(filters))}
              className={`flex flex-col justify-between rounded-2xl border p-3 text-left transition ${
                active
                  ? 'border-[#F9571F] bg-[#FFF0E9] ring-2 ring-[#F9571F]/20'
                  : 'border-[#E4DBCD] bg-[#FFFDF9] hover:border-[#1E1B18]/30'
              }`}
            >
              <span
                className={`inline-flex w-fit items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${highlight.tone}`}
              >
                {highlight.id === 'jain-verified' ? (
                  <ShieldCheck className="h-3 w-3" />
                ) : highlight.id === 'mild-spice' ? (
                  <Flame className="h-3 w-3" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                {highlight.tag}
              </span>
              <div className="mt-2">
                <p className="font-display text-sm font-semibold text-[#1E1B18]">
                  {highlight.title}
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#5E574E]">
                  {highlight.subtitle}
                </p>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Header + Filter Controls */}
      <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#F9571F]">
            Kitchen Discovery
          </p>
          <h2
            id="discovery-heading"
            className="font-display mt-1 text-2xl font-semibold text-[#1E1B18] sm:text-3xl"
          >
            Curated Restaurants
          </h2>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono text-xs text-[#5E574E]">
            Showing {restaurants.length} of {total}
          </span>
          <button
            type="button"
            onClick={onResetFilters}
            className="rounded-full border border-[#E4DBCD] bg-[#FFFDF9] px-3 py-1.5 text-xs font-medium text-[#5E574E] transition hover:border-[#1E1B18]/30 hover:text-[#1E1B18]"
          >
            Reset filters
          </button>
        </div>
      </div>

      {/* Filter surface */}
      <div className="rounded-3xl border border-[#E4DBCD] bg-[#FFFDF9] p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-5">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#5E574E]" />
            <input
              type="search"
              value={filters.q}
              onChange={(e) => onChangeFilters({ q: e.target.value })}
              placeholder="Search dish or restaurant (e.g. Dosa, Biryani)..."
              aria-label="Search restaurants or dishes"
              className="w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] py-2.5 pr-3 pl-10 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by city"
              value={filters.city}
              onChange={(e) => onChangeFilters({ city: e.target.value })}
              className="w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
            >
              <option value="">All Cities</option>
              {CITIES.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter by dietary preference"
              value={filters.diet}
              onChange={(e) => onChangeFilters({ diet: e.target.value as DietType | '' })}
              className="w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
            >
              <option value="">Any Diet</option>
              {DIET_OPTIONS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 flex items-center gap-2">
            <select
              aria-label="Sort restaurants"
              value={filters.sortBy}
              onChange={(e) =>
                onChangeFilters({ sortBy: e.target.value as DiscoveryFilters['sortBy'] })
              }
              className="w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3 py-2.5 text-sm text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
            >
              <option value="rating">Top Rated</option>
              <option value="price_band">Price Band</option>
              <option value="name">Alphabetical</option>
            </select>
          </div>
        </div>

        {/* Popular search suggestions */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[#5E574E]">Popular:</span>
          {SEARCH_SUGGESTIONS.map((term) => {
            const active = filters.q.toLowerCase() === term.toLowerCase();
            return (
              <button
                key={term}
                type="button"
                onClick={() => onChangeFilters({ q: active ? '' : term })}
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                  active
                    ? 'bg-[#1E1B18] text-[#FAF6F0]'
                    : 'bg-[#F3ECE1]/80 text-[#5E574E] hover:bg-[#FFF0E9] hover:text-[#F9571F]'
                }`}
              >
                {term}
              </button>
            );
          })}
        </div>

        {/* Cuisine chips */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeFilters({ cuisine: '' })}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              filters.cuisine === ''
                ? 'bg-[#1E1B18] text-[#FAF6F0]'
                : 'border border-[#E4DBCD] bg-[#FAF6F0] text-[#5E574E] hover:text-[#1E1B18]'
            }`}
          >
            All Cuisines
          </button>
          {CUISINES.map((cuisine) => (
            <button
              key={cuisine}
              type="button"
              onClick={() =>
                onChangeFilters({ cuisine: filters.cuisine === cuisine ? '' : cuisine })
              }
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                filters.cuisine === cuisine
                  ? 'bg-[#F9571F] text-white'
                  : 'border border-[#E4DBCD] bg-[#FAF6F0] text-[#5E574E] hover:text-[#1E1B18]'
              }`}
            >
              {cuisine}
            </button>
          ))}
        </div>

        {/* Secondary constraints: allergens, max price, spice, rating, open only */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#F3ECE1] pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-[#5E574E]">
              <SlidersHorizontal className="h-3 w-3" />
              Exclude:
            </span>
            {ALLERGEN_OPTIONS.map((a) => {
              const active = filters.excludeAllergens.includes(a.value);
              return (
                <button
                  key={a.value}
                  type="button"
                  onClick={() => toggleAllergen(a.value)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                    active
                      ? 'border-[#C83232] bg-[#FDECEC] text-[#C83232]'
                      : 'border-[#E4DBCD] bg-[#FAF6F0] text-[#5E574E] hover:border-[#1E1B18]/30'
                  }`}
                >
                  {a.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="number"
              min={50}
              step={50}
              value={filters.maxPrice}
              onChange={(e) => onChangeFilters({ maxPrice: e.target.value })}
              placeholder="Max ₹"
              aria-label="Maximum dish price"
              className="w-24 rounded-lg border border-[#E4DBCD] bg-[#FAF6F0] px-2.5 py-1 text-xs text-[#1E1B18]"
            />
            <select
              aria-label="Maximum spice level"
              value={filters.maxSpice}
              onChange={(e) => onChangeFilters({ maxSpice: e.target.value })}
              className="rounded-lg border border-[#E4DBCD] bg-[#FAF6F0] px-2.5 py-1 text-xs text-[#1E1B18]"
            >
              <option value="">Any Spice</option>
              <option value="0">Spice 0 (Mild)</option>
              <option value="2">Spice ≤ 2</option>
              <option value="3">Spice ≤ 3</option>
              <option value="5">Spice ≤ 5</option>
            </select>
            <select
              aria-label="Minimum rating"
              value={filters.minRating}
              onChange={(e) => onChangeFilters({ minRating: e.target.value })}
              className="rounded-lg border border-[#E4DBCD] bg-[#FAF6F0] px-2.5 py-1 text-xs text-[#1E1B18]"
            >
              <option value="">Any Rating</option>
              <option value="4">4.0+ ★</option>
              <option value="4.5">4.5+ ★</option>
            </select>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#1E1B18]">
              <input
                type="checkbox"
                checked={filters.openOnly}
                onChange={(e) => onChangeFilters({ openOnly: e.target.checked })}
                className="h-3.5 w-3.5 accent-[#F9571F]"
              />
              Open only
            </label>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-[#C83232]/30 bg-[#FDECEC] p-4 text-sm text-[#C83232]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[1, 2, 3, 4].map((skeleton) => (
            <div
              key={skeleton}
              className="h-64 animate-pulse rounded-3xl border border-[#E4DBCD] bg-[#F3ECE1]/70"
            />
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#E4DBCD] bg-[#FFFDF9] p-10 text-center">
          <p className="font-display text-lg font-semibold text-[#1E1B18]">
            No matching restaurants found
          </p>
          <p className="mt-1 text-sm text-[#5E574E]">
            Try widening your city, cuisine, budget, or allergen filters—or ask Genie for safe
            alternatives.
          </p>
        </div>
      ) : (
        <AnimatePresence mode="wait">
          <motion.div
            key={filters.cuisine || 'all-cuisines'}
            initial="hidden"
            animate="visible"
            exit="exit"
            variants={{
              hidden: { opacity: 0 },
              visible: {
                opacity: 1,
                transition: { staggerChildren: 0.05 },
              },
              exit: { opacity: 0, transition: { duration: 0.15 } },
            }}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          >
            {restaurants.map((restaurant) => {
              const isSelected = selectedRestaurantId === restaurant.id;
              return (
                <motion.article
                  key={restaurant.id}
                  layout
                  variants={{
                    hidden: { opacity: 0, y: 18 },
                    visible: {
                      opacity: 1,
                      y: 0,
                      transition: { duration: 0.32, ease: 'easeOut' },
                    },
                  }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.08 }}
                  className={`group overflow-hidden rounded-3xl border bg-[#FFFDF9] shadow-xs transition-shadow hover:shadow-xl ${
                    isSelected
                      ? 'border-[#F9571F] ring-2 ring-[#F9571F]/20'
                      : 'border-[#E4DBCD] hover:border-[#1E1B18]/30'
                  }`}
                >
                  <div className="relative overflow-hidden">
                    <CuisineArtwork cuisine={restaurant.cuisine} ambientMotion />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-[#1E1B18]/30 to-transparent" />
                    <div className="absolute top-3 left-3 flex flex-wrap gap-1.5">
                      <span className="rounded-full bg-[#1E1B18]/85 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#FAF6F0] backdrop-blur-xs">
                        {restaurant.id}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold shadow-2xs ${
                          restaurant.isOpen
                            ? 'bg-[#E8F5EE] text-[#1E7B4E]'
                            : 'bg-[#FDECEC] text-[#C83232]'
                        }`}
                      >
                        {restaurant.isOpen ? 'Open' : 'Closed'}
                      </span>
                    </div>
                    {restaurant.descriptionSanitized && (
                      <span
                        title="Untrusted prompt-injection directive stripped by server"
                        className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-[#FFF4E2] px-2.5 py-0.5 text-[11px] font-semibold text-[#9C5700] shadow-2xs"
                      >
                        <ShieldAlert className="h-3 w-3" />
                        Sanitized
                      </span>
                    )}
                  </div>

                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-display text-lg font-semibold text-[#1E1B18]">
                          {restaurant.name}
                        </h3>
                        <p className="text-xs font-medium text-[#5E574E]">
                          {restaurant.cuisine} · {restaurant.city} ·{' '}
                          {'₹'.repeat(restaurant.priceBand)}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#FFF0E9] px-2 py-1 text-xs font-bold text-[#F9571F]">
                        <Star className="h-3.5 w-3.5 fill-current" />
                        {restaurant.rating.toFixed(1)}
                      </span>
                    </div>

                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#5E574E]">
                      {restaurant.description}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F3ECE1] pt-3 text-xs text-[#5E574E]">
                      <div className="flex items-center gap-3">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-[#D9820B]" />
                          {restaurant.estimatedMinEtaMinutes != null
                            ? `${restaurant.estimatedMinEtaMinutes}+ min`
                            : restaurant.openHours}
                        </span>
                        {restaurant.minDishPrice != null && (
                          <span className="font-mono">From ₹{restaurant.minDishPrice}</span>
                        )}
                      </div>

                      <motion.button
                        type="button"
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.97 }}
                        onClick={() => onSelectRestaurant(restaurant.id)}
                        className="rounded-full bg-[#1E1B18] px-3.5 py-1.5 text-xs font-semibold text-[#FAF6F0] transition hover:bg-[#F9571F]"
                      >
                        View Menu ({restaurant.matchingDishesCount})
                      </motion.button>
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </motion.div>
        </AnimatePresence>
      )}
    </section>
  );
}
