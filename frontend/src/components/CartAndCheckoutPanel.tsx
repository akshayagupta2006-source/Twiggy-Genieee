import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Minus,
  Plus,
  ShieldAlert,
  ShoppingBag,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { CartView, OrderPreview, SafeUser } from '../types/commerce';

interface CartAndCheckoutPanelProps {
  isAuthenticated: boolean;
  user: SafeUser | null;
  cart: CartView | null;
  preview: OrderPreview | null;
  loading: boolean;
  busyAction: string | null;
  error: string | null;
  isAgentStreaming: boolean;
  onUpdateQty: (itemId: string, quantity: number) => void;
  onRemoveItem: (itemId: string) => void;
  onClearCart: () => void;
  onNaturalLanguageEdit: (instruction: string) => void;
  onCreatePreview: (deliveryAddress?: string) => void;
  onConfirmPreview: (confirmationId: string, highValueConfirm: boolean) => void;
  onPlaceOrder: (confirmationId: string) => void;
  onDismissPreview: () => void;
  onOpenAuth: () => void;
}

export function CartAndCheckoutPanel({
  isAuthenticated,
  user,
  cart,
  preview,
  loading,
  busyAction,
  error,
  isAgentStreaming,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onNaturalLanguageEdit,
  onCreatePreview,
  onConfirmPreview,
  onPlaceOrder,
  onDismissPreview,
  onOpenAuth,
}: CartAndCheckoutPanelProps) {
  const [nlEdit, setNlEdit] = useState('');
  const [deliveryAddressDraft, setDeliveryAddressDraft] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const deliveryAddress = deliveryAddressDraft ?? user?.profile?.defaultAddress ?? '';

  useEffect(() => {
    if (!preview) {
      return;
    }
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [preview]);

  const handleNlSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = nlEdit.trim();
    if (!trimmed || isAgentStreaming) {
      return;
    }
    setNlEdit('');
    onNaturalLanguageEdit(trimmed);
  };

  const budget = user?.profile?.budget ?? null;
  const totalAmount = cart?.pricing.totalAmount ?? 0;
  const budgetPct =
    budget && budget > 0 ? Math.min(100, Math.round((totalAmount / budget) * 100)) : 0;

  const secondsLeft = preview
    ? Math.max(0, Math.floor((new Date(preview.expiresAt).getTime() - nowMs) / 1000))
    : 0;

  return (
    <section
      aria-labelledby="cart-heading"
      className="flex flex-col gap-4 rounded-3xl border border-[#E4DBCD] bg-[#FFFDF9] p-4 shadow-sm sm:p-5"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#F3ECE1] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#FFF0E9] text-[#F9571F]">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div>
            <h2 id="cart-heading" className="font-display text-lg font-semibold text-[#1E1B18]">
              Live Cart &amp; Checkout
            </h2>
            <p className="text-xs text-[#5E574E]">Server-priced · Single-kitchen transactions</p>
          </div>
        </div>
        {cart && cart.items.length > 0 && (
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={onClearCart}
            className="text-xs font-semibold text-[#C83232] hover:underline disabled:opacity-50"
          >
            Clear Cart
          </button>
        )}
      </div>

      {!isAuthenticated ? (
        <div className="rounded-2xl border border-dashed border-[#E4DBCD] bg-[#FAF6F0] p-6 text-center">
          <p className="text-sm text-[#5E574E]">
            Sign in to add dishes, edit your cart in natural language, and preview verified totals.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="mt-3 rounded-full bg-[#1E1B18] px-4 py-2 text-xs font-semibold text-[#FAF6F0]"
          >
            Sign In
          </button>
        </div>
      ) : loading && !cart ? (
        <div className="h-32 animate-pulse rounded-2xl bg-[#F3ECE1]" />
      ) : (
        <>
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-[#C83232]/30 bg-[#FDECEC] px-3 py-2 text-xs font-medium text-[#C83232]"
            >
              {error}
            </div>
          )}

          {/* Natural-language cart edit box */}
          <form onSubmit={handleNlSubmit} className="space-y-1.5">
            <label
              htmlFor="nl-cart-edit"
              className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#5E574E]"
            >
              <Sparkles className="h-3 w-3 text-[#F9571F]" />
              Natural-Language Cart Edit
            </label>
            <div className="flex gap-2">
              <input
                id="nl-cart-edit"
                type="text"
                value={nlEdit}
                onChange={(e) => setNlEdit(e.target.value)}
                disabled={isAgentStreaming}
                placeholder='e.g. "Make dosa quantity 2" or "remove upma"'
                className="flex-1 rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3 py-2 text-xs text-[#1E1B18] focus:border-[#F9571F] focus:outline-none"
              />
              <button
                type="submit"
                disabled={isAgentStreaming || !nlEdit.trim()}
                className="rounded-xl bg-[#1E1B18] px-3 py-2 text-xs font-semibold text-[#FAF6F0] hover:bg-[#F9571F] disabled:opacity-50"
              >
                {isAgentStreaming ? 'Editing…' : 'Apply'}
              </button>
            </div>
          </form>

          {!cart || cart.items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E4DBCD] bg-[#FAF6F0] p-6 text-center text-xs text-[#5E574E]">
              Your cart is empty. Pick dishes from any open kitchen or ask Genie to curate a meal.
            </div>
          ) : (
            <div className="space-y-3">
              {cart.restaurant && (
                <div className="flex items-center justify-between rounded-xl bg-[#F3ECE1]/80 px-3 py-2">
                  <div>
                    <p className="text-xs font-semibold text-[#1E1B18]">{cart.restaurant.name}</p>
                    <p className="text-[11px] text-[#5E574E]">
                      {cart.restaurant.cuisine} · {cart.restaurant.city}
                    </p>
                  </div>
                  {cart.eta && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FFFDF9] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#1E1B18]">
                      <Clock className="h-3 w-3 text-[#F9571F]" />
                      {cart.eta.etaMinutes} min
                    </span>
                  )}
                </div>
              )}

              <ul className="space-y-2">
                <AnimatePresence initial={false}>
                  {cart.items.map((item) => (
                    <motion.li
                      key={item.id}
                      layout
                      initial={{ opacity: 0, y: 8, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, x: -16, scale: 0.96 }}
                      transition={{ duration: 0.2 }}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-[#E4DBCD] bg-[#FAF6F0] p-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#1E1B18]">{item.name}</p>
                        <p className="font-mono text-[11px] text-[#5E574E]">
                          {item.dishId} · ₹{item.unitPrice} × {item.quantity} = ₹{item.lineTotal}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.9 }}
                          disabled={busyAction !== null}
                          onClick={() => onUpdateQty(item.id, item.quantity - 1)}
                          aria-label={`Decrease ${item.name} quantity`}
                          className="rounded-lg border border-[#E4DBCD] bg-[#FFFDF9] p-1 text-[#1E1B18] hover:border-[#F9571F]"
                        >
                          <Minus className="h-3 w-3" />
                        </motion.button>
                        <motion.span
                          key={item.quantity}
                          initial={{ scale: 1.2 }}
                          animate={{ scale: 1 }}
                          className="w-6 text-center font-mono text-xs font-semibold"
                        >
                          {item.quantity}
                        </motion.span>
                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.9 }}
                          disabled={busyAction !== null}
                          onClick={() => onUpdateQty(item.id, item.quantity + 1)}
                          aria-label={`Increase ${item.name} quantity`}
                          className="rounded-lg border border-[#E4DBCD] bg-[#FFFDF9] p-1 text-[#1E1B18] hover:border-[#F9571F]"
                        >
                          <Plus className="h-3 w-3" />
                        </motion.button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => onRemoveItem(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="ml-1 rounded-lg p-1 text-[#5E574E] hover:bg-[#FDECEC] hover:text-[#C83232]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>

              {/* Budget bar */}
              {budget != null && (
                <div className="space-y-1 rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] p-3">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-[#5E574E]">Profile Budget Meter</span>
                    <span
                      className={`font-mono font-semibold ${
                        cart.pricing.budgetExceeded ? 'text-[#C83232]' : 'text-[#1E7B4E]'
                      }`}
                    >
                      ₹{totalAmount} / ₹{budget}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#E4DBCD]">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${budgetPct}%` }}
                      transition={{ duration: 0.35, ease: 'easeOut' }}
                      className={`h-full ${
                        cart.pricing.budgetExceeded ? 'bg-[#C83232]' : 'bg-[#1E7B4E]'
                      }`}
                    />
                  </div>
                </div>
              )}

              {cart.policyWarnings.length > 0 && (
                <div className="space-y-1 rounded-xl border border-[#D9820B]/40 bg-[#FFF4E2] p-2.5 text-xs text-[#9C5700]">
                  {cart.policyWarnings.map((warn, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{warn}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5 border-t border-[#F3ECE1] pt-3">
                <div className="flex justify-between text-xs text-[#5E574E]">
                  <span>Subtotal · Delivery · Tax</span>
                  <span className="font-mono">
                    ₹{cart.pricing.subtotal} + ₹{cart.pricing.deliveryFee} + ₹
                    {cart.pricing.taxAmount}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs text-[#5E574E]">Server Total</p>
                    <p className="font-mono text-xl font-bold text-[#1E1B18]">
                      ₹{cart.pricing.totalAmount}
                    </p>
                  </div>
                  {cart.eta && (
                    <div className="text-right text-[11px] text-[#5E574E]">
                      <div>
                        Prep {cart.eta.prepMinutes}m + Travel {cart.eta.travelMinutes}m
                      </div>
                      <div>{cart.eta.distanceKm} km away</div>
                    </div>
                  )}
                </div>
              </div>

              {!preview && (
                <div className="space-y-2 pt-1">
                  <label
                    htmlFor="checkout-address"
                    className="block text-[11px] font-semibold uppercase tracking-wide text-[#5E574E]"
                  >
                    Delivery Address
                  </label>
                  <input
                    id="checkout-address"
                    type="text"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddressDraft(e.target.value)}
                    placeholder="Enter delivery address..."
                    className="w-full rounded-xl border border-[#E4DBCD] bg-[#FAF6F0] px-3 py-2 text-xs text-[#1E1B18]"
                  />
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => onCreatePreview(deliveryAddress.trim() || undefined)}
                    className="w-full rounded-xl bg-[#F9571F] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#DC420E] disabled:opacity-50"
                  >
                    {busyAction === 'preview' ? 'Generating Preview…' : 'Preview Order'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Explicit Preview & Confirmation Card */}
          {preview && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="space-y-3 rounded-2xl border-2 border-[#F9571F] bg-[#FFF8F2] p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#F9571F] px-2.5 py-0.5 text-[10px] font-semibold text-white">
                    Order Preview · {preview.status}
                  </span>
                  <p className="mt-1 font-mono text-[11px] text-[#5E574E]">
                    ID: {preview.confirmationId}
                  </p>
                </div>
                <span className="font-mono text-xs font-semibold text-[#9C5700]">
                  {secondsLeft > 0 ? `Expires in ${secondsLeft}s` : 'Expired'}
                </span>
              </div>

              <div className="space-y-1 text-xs text-[#1E1B18]">
                <p>
                  <strong>Kitchen:</strong> {preview.restaurant.name} ({preview.restaurant.city})
                </p>
                <p>
                  <strong>Deliver to:</strong> {preview.deliveryAddress}
                </p>
                <p>
                  <strong>Total:</strong>{' '}
                  <span className="font-mono font-bold">₹{preview.pricing.totalAmount}</span> · ETA{' '}
                  {preview.eta.etaMinutes} min
                </p>
              </div>

              {preview.requiresHighValueConfirm && (
                <div className="flex items-start gap-2 rounded-xl border border-[#C83232]/30 bg-[#FDECEC] p-2.5 text-xs text-[#C83232]">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    High-value order (&gt; ₹2,000): requires a second explicit confirmation before
                    placing.
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-2">
                {preview.status === 'PENDING' && (
                  <button
                    type="button"
                    disabled={busyAction !== null || secondsLeft === 0}
                    onClick={() => onConfirmPreview(preview.confirmationId, false)}
                    className="w-full rounded-xl bg-[#1E1B18] px-4 py-2.5 text-xs font-semibold text-[#FAF6F0] hover:bg-[#332E29] disabled:opacity-50"
                  >
                    {busyAction === 'confirm' ? 'Confirming…' : 'Step 1: Confirm Order Summary'}
                  </button>
                )}

                {preview.status === 'CONFIRMED' && preview.requiresHighValueConfirm && (
                  <button
                    type="button"
                    disabled={busyAction !== null || secondsLeft === 0}
                    onClick={() => onConfirmPreview(preview.confirmationId, true)}
                    className="w-full rounded-xl bg-[#D9820B] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#B86D07] disabled:opacity-50"
                  >
                    {busyAction === 'confirm'
                      ? 'Confirming…'
                      : 'Step 2: Confirm High-Value Order (> ₹2,000)'}
                  </button>
                )}

                {(preview.readyToPlace ||
                  (preview.status === 'CONFIRMED' && !preview.requiresHighValueConfirm) ||
                  preview.status === 'HIGH_VALUE_CONFIRMED') && (
                  <button
                    type="button"
                    disabled={busyAction !== null || secondsLeft === 0}
                    onClick={() => onPlaceOrder(preview.confirmationId)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#1E7B4E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#17613D] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {busyAction === 'place' ? 'Placing Order…' : 'Place Verified Order'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onDismissPreview}
                  className="text-center text-xs font-medium text-[#5E574E] hover:text-[#1E1B18]"
                >
                  Dismiss preview
                </button>
              </div>
            </motion.div>
          )}
        </>
      )}
    </section>
  );
}
