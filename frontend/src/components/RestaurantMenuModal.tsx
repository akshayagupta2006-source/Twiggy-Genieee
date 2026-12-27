import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Flame,
  Plus,
  ShieldAlert,
  Star,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { CuisineArtwork } from './CuisineArtwork';
import type { MenuDish, MenuResponse } from '../types/commerce';

interface RestaurantMenuModalProps {
  open: boolean;
  menu: MenuResponse | null;
  loading: boolean;
  error: string | null;
  safeOnly: boolean;
  addingDishId: string | null;
  cartError: string | null;
  differentRestaurantPrompt: {
    dishId: string;
    dishName: string;
  } | null;
  onToggleSafeOnly: (next: boolean) => void;
  onAddDish: (dishId: string, replaceCart?: boolean) => void;
  onDismissReplacePrompt: () => void;
  onClose: () => void;
}

function VegBadge({ dish }: { dish: MenuDish }) {
  const color =
    dish.vegType === 'veg'
      ? 'border-[#1E7B4E] text-[#1E7B4E]'
      : dish.vegType === 'egg'
        ? 'border-[#D9820B] text-[#D9820B]'
        : 'border-[#C83232] text-[#C83232]';

  const dot =
    dish.vegType === 'veg'
      ? 'bg-[#1E7B4E]'
      : dish.vegType === 'egg'
        ? 'bg-[#D9820B]'
        : 'bg-[#C83232]';

  return (
    <span
      className={`inline-flex h-4 w-4 items-center justify-center rounded-xs border ${color}`}
      title={dish.vegType}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
    </span>
  );
}

export function RestaurantMenuModal({
  open,
  menu,
  loading,
  error,
  safeOnly,
  addingDishId,
  cartError,
  differentRestaurantPrompt,
  onToggleSafeOnly,
  onAddDish,
  onDismissReplacePrompt,
  onClose,
}: RestaurantMenuModalProps) {
  const [dishSearch, setDishSearch] = useState('');

  const filteredDishes =
    menu?.dishes.filter((d) =>
      dishSearch.trim() ? d.name.toLowerCase().includes(dishSearch.trim().toLowerCase()) : true,
    ) ?? [];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E1B18]/45 p-3 backdrop-blur-sm sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="dialog"
          aria-modal="true"
          aria-label={menu ? `${menu.restaurant.name} Menu` : 'Restaurant Menu'}
        >
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.22 }}
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#E4DBCD] bg-[#FFFDF9] shadow-2xl"
          >
            {loading && !menu ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-[#5E574E]">Loading restaurant menu...</p>
              </div>
            ) : error ? (
              <div className="p-6">
                <div className="flex justify-between">
                  <p className="text-sm font-semibold text-[#C83232]">{error}</p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-full border border-[#E4DBCD] p-1.5"
                    aria-label="Close menu"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : (
              menu && (
                <>
                  <div className="relative shrink-0">
                    <CuisineArtwork cuisine={menu.restaurant.cuisine} compact />
                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Close menu"
                      className="absolute top-3 right-3 rounded-full bg-[#FFFDF9]/90 p-2 text-[#1E1B18] shadow-sm transition hover:bg-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                    <div className="border-b border-[#E4DBCD] bg-[#FFFDF9] px-5 py-4 sm:px-6">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-[#1E1B18] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#FAF6F0]">
                              {menu.restaurant.id}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                menu.restaurant.isOpen
                                  ? 'bg-[#E8F5EE] text-[#1E7B4E]'
                                  : 'bg-[#FDECEC] text-[#C83232]'
                              }`}
                            >
                              {menu.restaurant.isOpen ? 'Open for Orders' : 'Closed'}
                            </span>
                            {menu.restaurant.descriptionSanitized && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF4E2] px-2.5 py-0.5 text-xs font-semibold text-[#9C5700]">
                                <ShieldAlert className="h-3 w-3" />
                                Injection Stripped
                              </span>
                            )}
                          </div>
                          <h2 className="font-display mt-2 text-2xl font-semibold text-[#1E1B18]">
                            {menu.restaurant.name}
                          </h2>
                          <p className="text-xs text-[#5E574E]">
                            {menu.restaurant.cuisine} · {menu.restaurant.city} · ★{' '}
                            {menu.restaurant.rating.toFixed(1)} · Hours {menu.restaurant.openHours}
                            {menu.restaurant.estimatedTravelMinutes != null &&
                              ` · ~${menu.restaurant.estimatedTravelMinutes} min travel`}
                          </p>
                          <p className="mt-1.5 text-xs text-[#5E574E]">
                            {menu.restaurant.description}
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <input
                          type="search"
                          value={dishSearch}
                          onChange={(e) => setDishSearch(e.target.value)}
                          placeholder="Filter dishes in menu..."
                          aria-label="Filter menu dishes"
                          className="w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3.5 py-2 text-xs text-[#1E1B18] sm:w-64"
                        />

                        <div className="flex items-center gap-3">
                          <span className="font-mono text-[11px] text-[#5E574E]">
                            Safety: {menu.meta.appliedSafetyRules.diet}
                            {menu.meta.appliedSafetyRules.allergens.length > 0 &&
                              ` · no ${menu.meta.appliedSafetyRules.allergens.join(', ')}`}
                          </span>
                          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#1E1B18]">
                            <input
                              type="checkbox"
                              checked={safeOnly}
                              onChange={(e) => onToggleSafeOnly(e.target.checked)}
                              className="h-3.5 w-3.5 accent-[#1E7B4E]"
                            />
                            Safe dishes only
                          </label>
                        </div>
                      </div>

                      {!menu.restaurant.isOpen && (
                        <div className="mt-3 flex items-center gap-2 rounded-xl border border-[#C83232]/30 bg-[#FDECEC] px-3 py-2 text-xs font-medium text-[#C83232]">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          This restaurant is closed and cannot accept orders.
                        </div>
                      )}

                      {cartError && (
                        <div
                          role="alert"
                          className="mt-3 rounded-xl border border-[#C83232]/30 bg-[#FDECEC] px-3 py-2 text-xs font-medium text-[#C83232]"
                        >
                          {cartError}
                        </div>
                      )}

                      {differentRestaurantPrompt && (
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D9820B]/40 bg-[#FFF4E2] px-3.5 py-2.5 text-xs text-[#1E1B18]">
                          <span>
                            Your active cart belongs to another restaurant. Replace cart with{' '}
                            <strong>{differentRestaurantPrompt.dishName}</strong>?
                          </span>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => onAddDish(differentRestaurantPrompt.dishId, true)}
                              className="rounded-lg bg-[#F9571F] px-3 py-1 font-semibold text-white"
                            >
                              Replace Cart
                            </button>
                            <button
                              type="button"
                              onClick={onDismissReplacePrompt}
                              className="rounded-lg border border-[#E4DBCD] bg-white px-3 py-1 font-medium text-[#5E574E]"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex-1 space-y-2.5 overflow-y-auto bg-[#FAF6F0] p-4 sm:p-6">
                    {filteredDishes.length === 0 ? (
                      <p className="py-8 text-center text-sm text-[#5E574E]">
                        No dishes match the current menu filters.
                      </p>
                    ) : (
                      filteredDishes.map((dish) => {
                        const blockedByClosed = !menu.restaurant.isOpen;
                        const blockedBySafety = !dish.safety.compatible;
                        const disabled =
                          blockedByClosed || blockedBySafety || addingDishId === dish.id;

                        return (
                          <div
                            key={dish.id}
                            className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 sm:flex-row sm:items-center ${
                              dish.safety.compatible
                                ? 'border-[#E4DBCD] bg-[#FFFDF9]'
                                : 'border-[#E4DBCD] bg-[#F3ECE1]/65 opacity-80'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <VegBadge dish={dish} />
                                <h3 className="font-display text-base font-semibold text-[#1E1B18]">
                                  {dish.name}
                                </h3>
                                <span className="rounded-md bg-[#F3ECE1] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#5E574E]">
                                  {dish.id}
                                </span>
                                {dish.jainFriendly && (
                                  <span className="rounded-full bg-[#E8F5EE] px-2 py-0.5 text-[10px] font-semibold text-[#1E7B4E]">
                                    Jain
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center gap-3 text-xs text-[#5E574E]">
                                <span className="font-mono font-semibold text-[#1E1B18]">
                                  ₹{dish.price}
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3 w-3" />
                                  {dish.prepMinutes}m
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Flame className="h-3 w-3 text-[#F9571F]" />
                                  Spice {dish.spiceLevel}/5
                                </span>
                                <span className="inline-flex items-center gap-1">
                                  <Star className="h-3 w-3 text-[#D9820B]" />
                                  {dish.rating.toFixed(1)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                {dish.allergens.length > 0 ? (
                                  dish.allergens.map((allergen) => (
                                    <span
                                      key={allergen}
                                      className="rounded-full border border-[#E4DBCD] bg-[#FAF6F0] px-2 py-0.5 text-[10px] font-medium text-[#5E574E]"
                                    >
                                      {allergen}
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-[11px] text-[#1E7B4E]">
                                    No listed allergens
                                  </span>
                                )}

                                {dish.safety.compatible ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E7B4E]">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Safe for profile
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C83232]">
                                    <AlertTriangle className="h-3 w-3" />
                                    {dish.safety.reason ?? 'Blocked by dietary safety'}
                                  </span>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => onAddDish(dish.id, false)}
                              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#F9571F] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#DC420E] disabled:cursor-not-allowed disabled:bg-[#E4DBCD] disabled:text-[#5E574E]"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {addingDishId === dish.id
                                ? 'Adding...'
                                : blockedByClosed
                                  ? 'Closed'
                                  : blockedBySafety
                                    ? 'Restricted'
                                    : 'Add'}
                            </button>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
