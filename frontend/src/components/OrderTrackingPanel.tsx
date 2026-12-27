import { Check, Package, RefreshCw, XCircle } from 'lucide-react';
import { motion } from 'motion/react';
import type { OrderView } from '../types/commerce';

interface OrderTrackingPanelProps {
  isAuthenticated: boolean;
  orders: OrderView[];
  loading: boolean;
  cancellingOrderId: string | null;
  autoRefresh: boolean;
  error: string | null;
  onRefresh: () => void;
  onToggleAutoRefresh: (next: boolean) => void;
  onCancelOrder: (orderId: string) => void;
}

const STAGE_LABELS: Readonly<Record<string, string>> = {
  PLACED: 'Placed',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'On the way',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};

export function OrderTrackingPanel({
  isAuthenticated,
  orders,
  loading,
  cancellingOrderId,
  autoRefresh,
  error,
  onRefresh,
  onToggleAutoRefresh,
  onCancelOrder,
}: OrderTrackingPanelProps) {
  return (
    <section
      aria-labelledby="orders-heading"
      className="space-y-4 rounded-3xl border border-[#E4DBCD] bg-[#FFFDF9] p-4 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F3ECE1] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E8F5EE] text-[#1E7B4E]">
            <Package className="h-4 w-4" />
          </div>
          <div>
            <h2 id="orders-heading" className="font-display text-xl font-semibold text-[#1E1B18]">
              Order Tracking Timeline
            </h2>
            <p className="text-xs text-[#5E574E]">
              Live PostgreSQL status stages &amp; BullMQ progression
            </p>
          </div>
        </div>

        {isAuthenticated && (
          <div className="flex items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#5E574E]">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => onToggleAutoRefresh(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#1E7B4E]"
              />
              Live poll (8s)
            </label>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E4DBCD] bg-[#FAF6F0] px-3 py-1.5 text-xs font-semibold text-[#1E1B18] hover:border-[#1E1B18]/40"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#C83232]/30 bg-[#FDECEC] px-3.5 py-2.5 text-xs font-medium text-[#C83232]"
        >
          {error}
        </div>
      )}

      {!isAuthenticated ? (
        <p className="rounded-2xl border border-dashed border-[#E4DBCD] bg-[#FAF6F0] p-6 text-center text-xs text-[#5E574E]">
          Sign in to track active orders and manage cancellations.
        </p>
      ) : orders.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-[#E4DBCD] bg-[#FAF6F0] p-6 text-center text-xs text-[#5E574E]">
          No orders placed yet. Confirm a preview from your cart or Genie chat to start tracking.
        </p>
      ) : (
        <div className="space-y-4">
          {orders.map((order) => (
            <motion.article
              key={order.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-[#E4DBCD] bg-[#FAF6F0] p-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-display text-base font-semibold text-[#1E1B18]">
                      {order.restaurant.name}
                    </h3>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                        order.status === 'CANCELLED'
                          ? 'bg-[#FDECEC] text-[#C83232]'
                          : order.status === 'DELIVERED'
                            ? 'bg-[#E8F5EE] text-[#1E7B4E]'
                            : 'bg-[#FFF0E9] text-[#F9571F]'
                      }`}
                    >
                      {order.status}
                    </span>
                    {order.highValueConfirmed && (
                      <span className="rounded-full bg-[#FFF4E2] px-2 py-0.5 text-[10px] font-semibold text-[#9C5700]">
                        2x High-Value Verified
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-[#5E574E]">
                    Order {order.id} · ₹{order.totalAmount} · ETA {order.etaMinutes}m ·{' '}
                    {order.deliveryAddress}
                  </p>
                </div>

                {order.cancellable && (
                  <button
                    type="button"
                    disabled={cancellingOrderId === order.id}
                    onClick={() => onCancelOrder(order.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-[#C83232]/40 bg-[#FDECEC] px-3 py-1 text-xs font-semibold text-[#C83232] hover:bg-[#C83232] hover:text-white disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {cancellingOrderId === order.id ? 'Cancelling…' : 'Cancel Order'}
                  </button>
                )}
              </div>

              {/* Timeline */}
              {(() => {
                const completedCount = order.trackingSteps.filter((s) => s.completed).length;
                const progressPct =
                  order.status === 'CANCELLED'
                    ? 100
                    : Math.round((completedCount / Math.max(order.trackingSteps.length, 1)) * 100);
                return (
                  <div className="mt-4 space-y-2.5">
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E4DBCD]">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${progressPct}%` }}
                        transition={{ duration: 0.45, ease: 'easeOut' }}
                        className={`h-full rounded-full ${
                          order.status === 'CANCELLED' ? 'bg-[#C83232]' : 'bg-[#1E7B4E]'
                        }`}
                      />
                    </div>
                    <ol
                      aria-label={`Tracking steps for order ${order.id}`}
                      className="grid grid-cols-2 gap-2 sm:grid-cols-5"
                    >
                      {order.trackingSteps.map((step) => (
                        <motion.li
                          key={step.step}
                          initial={{ opacity: 0.7, scale: 0.98 }}
                          animate={{ opacity: 1, scale: 1 }}
                          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-xs ${
                            step.step === 'CANCELLED'
                              ? 'border-[#C83232]/40 bg-[#FDECEC] text-[#C83232]'
                              : step.current
                                ? 'border-[#F9571F] bg-[#FFF0E9] font-semibold text-[#1E1B18] shadow-2xs'
                                : step.completed
                                  ? 'border-[#1E7B4E]/35 bg-[#E8F5EE] text-[#1E7B4E]'
                                  : 'border-[#E4DBCD] bg-[#FFFDF9] text-[#5E574E]'
                          }`}
                        >
                          <span
                            className={`relative flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${
                              step.step === 'CANCELLED'
                                ? 'bg-[#C83232] text-white'
                                : step.completed
                                  ? 'bg-[#1E7B4E] text-white'
                                  : 'border border-[#E4DBCD] bg-white'
                            }`}
                          >
                            {step.current && step.step !== 'CANCELLED' && (
                              <motion.span
                                aria-hidden="true"
                                animate={{ scale: [1, 1.7], opacity: [0.6, 0] }}
                                transition={{ duration: 1.4, repeat: Infinity }}
                                className="absolute inset-0 rounded-full bg-[#F9571F]"
                              />
                            )}
                            {step.completed && step.step !== 'CANCELLED' && (
                              <Check className="relative z-10 h-2.5 w-2.5" />
                            )}
                          </span>
                          <span className="truncate">{STAGE_LABELS[step.step] ?? step.step}</span>
                        </motion.li>
                      ))}
                    </ol>
                  </div>
                );
              })()}

              <div className="mt-3 flex flex-wrap gap-2 border-t border-[#E4DBCD] pt-2.5 text-xs text-[#5E574E]">
                {order.items.map((item) => (
                  <span
                    key={item.id}
                    className="rounded-lg border border-[#E4DBCD] bg-[#FFFDF9] px-2 py-0.5 font-mono text-[11px]"
                  >
                    {item.quantity}× {item.dishName} (₹{item.lineTotal})
                  </span>
                ))}
              </div>
            </motion.article>
          ))}
        </div>
      )}
    </section>
  );
}
