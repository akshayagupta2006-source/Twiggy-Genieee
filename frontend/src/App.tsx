import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  LogOut,
  MapPin,
  Menu,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AuthModal } from './components/AuthModal';
import { CartAndCheckoutPanel } from './components/CartAndCheckoutPanel';
import type { GenieMood } from './components/GenieMascot';
import { GenieChatPanel, type LiveToolActivity } from './components/GenieChatPanel';
import { LandingHero } from './components/LandingHero';
import { OrderTrackingPanel } from './components/OrderTrackingPanel';
import { RestaurantDiscovery, type DiscoveryFilters } from './components/RestaurantDiscovery';
import { RestaurantMenuModal } from './components/RestaurantMenuModal';
import { ApiError, commerceApi } from './lib/api';
import type {
  AgentTraceView,
  AuthResponse,
  CartView,
  ConversationMessageView,
  ConversationSummary,
  MenuResponse,
  OrderPreview,
  OrderView,
  RestaurantSearchItem,
  SafeUser,
} from './types/commerce';

const TOKEN_STORAGE_KEY = 'twiggy_genie_jwt';

const INITIAL_FILTERS: DiscoveryFilters = {
  city: '',
  cuisine: '',
  q: '',
  diet: '',
  excludeAllergens: [],
  maxPrice: '',
  maxSpice: '',
  minRating: '',
  openOnly: false,
  sortBy: 'rating',
};

type MobileSection = 'discover' | 'genie' | 'cart' | 'orders';

export default function App() {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<SafeUser | null>(null);
  const [authModal, setAuthModal] = useState<{
    open: boolean;
    tab: 'login' | 'register' | 'profile';
  }>({ open: false, tab: 'login' });

  const [mobileSection, setMobileSection] = useState<MobileSection>('discover');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string } | null>(null);
  const workspaceRef = useRef<HTMLDivElement | null>(null);
  const genieRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 18);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const showToast = useCallback((message: string) => {
    const id = Date.now();
    setToast({ id, message });
    window.setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3200);
  }, []);

  // Discovery state
  const [filters, setFilters] = useState<DiscoveryFilters>(INITIAL_FILTERS);
  const [restaurants, setRestaurants] = useState<RestaurantSearchItem[]>([]);
  const [restaurantTotal, setRestaurantTotal] = useState(0);
  const [restaurantsLoading, setRestaurantsLoading] = useState(false);
  const [restaurantsError, setRestaurantsError] = useState<string | null>(null);

  // Menu modal state
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuData, setMenuData] = useState<MenuResponse | null>(null);
  const [menuLoading, setMenuLoading] = useState(false);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [menuSafeOnly, setMenuSafeOnly] = useState(false);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [menuCartError, setMenuCartError] = useState<string | null>(null);
  const [differentRestaurantPrompt, setDifferentRestaurantPrompt] = useState<{
    dishId: string;
    dishName: string;
  } | null>(null);

  // Cart & checkout state
  const [cart, setCart] = useState<CartView | null>(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [cartBusyAction, setCartBusyAction] = useState<string | null>(null);
  const [cartError, setCartError] = useState<string | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);

  // Orders state
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [cancellingOrderId, setCancellingOrderId] = useState<string | null>(null);
  const [autoRefreshOrders, setAutoRefreshOrders] = useState(false);

  // Genie SSE + conversations + traces
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessageView[]>([]);
  const [traces, setTraces] = useState<AgentTraceView[]>([]);
  const [streamingReply, setStreamingReply] = useState('');
  const [liveToolSteps, setLiveToolSteps] = useState<LiveToolActivity[]>([]);
  const [genieMood, setGenieMood] = useState<GenieMood>('idle');
  const [isStreaming, setIsStreaming] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);

  const persistToken = useCallback((nextToken: string | null) => {
    setToken(nextToken);
    try {
      if (nextToken) {
        window.localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
      } else {
        window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, []);

  const loadAuthenticatedState = useCallback(
    async (activeToken: string) => {
      setCartLoading(true);
      setOrdersLoading(true);
      try {
        const [meRes, cartRes, ordersRes, convsRes, tracesRes] = await Promise.all([
          commerceApi.getMe(activeToken),
          commerceApi.getCart(activeToken),
          commerceApi.listOrders(activeToken),
          commerceApi.listConversations(activeToken),
          commerceApi.listTraces(activeToken),
        ]);
        setUser(meRes.user);
        setCart(cartRes.cart);
        setOrders(ordersRes.orders);
        setConversations(convsRes.conversations);
        setTraces(tracesRes.traces);
        if (meRes.user.profile?.city) {
          setFilters((prev) =>
            prev.city ? prev : { ...prev, city: meRes.user.profile?.city ?? '' },
          );
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          persistToken(null);
          setUser(null);
        }
      } finally {
        setCartLoading(false);
        setOrdersLoading(false);
      }
    },
    [persistToken],
  );

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadAuthenticatedState(token);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, loadAuthenticatedState]);

  // Discovery query
  useEffect(() => {
    let cancelled = false;

    const runDiscovery = async () => {
      await Promise.resolve();
      if (cancelled) {
        return;
      }
      setRestaurantsLoading(true);
      setRestaurantsError(null);

      try {
        const res = await commerceApi.searchRestaurants(
          {
            city: filters.city || undefined,
            cuisine: filters.cuisine || undefined,
            q: filters.q.trim() || undefined,
            diet: filters.diet || undefined,
            excludeAllergens: filters.excludeAllergens,
            maxPrice: filters.maxPrice ? Number(filters.maxPrice) : undefined,
            maxSpice: filters.maxSpice !== '' ? Number(filters.maxSpice) : undefined,
            minRating: filters.minRating ? Number(filters.minRating) : undefined,
            isOpen: filters.openOnly ? true : undefined,
            sortBy: filters.sortBy,
            limit: 24,
          },
          token,
        );
        if (!cancelled) {
          setRestaurants(res.restaurants);
          setRestaurantTotal(res.pagination.total);
        }
      } catch (err) {
        if (!cancelled) {
          setRestaurantsError(
            err instanceof ApiError ? err.message : 'Unable to load restaurants from backend API.',
          );
        }
      } finally {
        if (!cancelled) {
          setRestaurantsLoading(false);
        }
      }
    };

    void runDiscovery();

    return () => {
      cancelled = true;
    };
  }, [filters, token]);

  const loadMenu = useCallback(
    async (restaurantId: string, safeOnly: boolean) => {
      setMenuLoading(true);
      setMenuError(null);
      setMenuCartError(null);
      setDifferentRestaurantPrompt(null);
      try {
        const res = await commerceApi.getMenu(
          restaurantId,
          {
            safeOnly,
            useProfile: Boolean(token),
            diet: !token && filters.diet ? filters.diet : undefined,
            excludeAllergens:
              !token && filters.excludeAllergens.length > 0 ? filters.excludeAllergens : undefined,
          },
          token,
        );
        setMenuData(res);
      } catch (err) {
        setMenuError(err instanceof ApiError ? err.message : 'Failed to load restaurant menu');
      } finally {
        setMenuLoading(false);
      }
    },
    [token, filters.diet, filters.excludeAllergens],
  );

  const handleSelectRestaurant = (restaurantId: string) => {
    setSelectedRestaurantId(restaurantId);
    setMenuOpen(true);
    void loadMenu(restaurantId, menuSafeOnly);
  };

  const handleToggleMenuSafeOnly = (next: boolean) => {
    setMenuSafeOnly(next);
    if (selectedRestaurantId) {
      void loadMenu(selectedRestaurantId, next);
    }
  };

  const handleAddDishFromMenu = async (dishId: string, replaceCart = false) => {
    if (!token) {
      setAuthModal({ open: true, tab: 'login' });
      return;
    }
    setAddingDishId(dishId);
    setMenuCartError(null);
    setCartError(null);
    try {
      const res = await commerceApi.addToCart(token, {
        dishId,
        quantity: 1,
        replaceCart,
      });
      setCart(res.cart);
      setPreview(null);
      setDifferentRestaurantPrompt(null);
      const addedDish = menuData?.dishes.find((d) => d.id === dishId)?.name ?? dishId;
      showToast(`Added ${addedDish} to cart`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DIFFERENT_RESTAURANT') {
        const dishName = menuData?.dishes.find((d) => d.id === dishId)?.name ?? dishId;
        setDifferentRestaurantPrompt({ dishId, dishName });
      } else {
        setMenuCartError(err instanceof ApiError ? err.message : 'Could not add dish to cart');
      }
    } finally {
      setAddingDishId(null);
    }
  };

  const handleUpdateCartQty = async (itemId: string, quantity: number) => {
    if (!token) return;
    setCartBusyAction('qty');
    setCartError(null);
    try {
      const res = await commerceApi.updateCartItem(token, itemId, { quantity });
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Unable to update quantity');
    } finally {
      setCartBusyAction(null);
    }
  };

  const handleRemoveCartItem = async (itemId: string) => {
    if (!token) return;
    setCartBusyAction('remove');
    setCartError(null);
    try {
      const res = await commerceApi.removeCartItem(token, itemId);
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Unable to remove item');
    } finally {
      setCartBusyAction(null);
    }
  };

  const handleClearCart = async () => {
    if (!token) return;
    setCartBusyAction('clear');
    setCartError(null);
    try {
      const res = await commerceApi.clearCart(token);
      setCart(res.cart);
      setPreview(null);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Unable to clear cart');
    } finally {
      setCartBusyAction(null);
    }
  };

  const handleCreatePreview = async (deliveryAddress?: string) => {
    if (!token) return;
    setCartBusyAction('preview');
    setCartError(null);
    try {
      const res = await commerceApi.previewOrder(token, {
        ...(deliveryAddress ? { deliveryAddress } : {}),
      });
      setPreview(res.preview);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Unable to preview order');
    } finally {
      setCartBusyAction(null);
    }
  };

  const handleConfirmPreview = async (confirmationId: string, highValueConfirm: boolean) => {
    if (!token) return;
    setCartBusyAction('confirm');
    setCartError(null);
    try {
      const res = await commerceApi.confirmPreview(token, confirmationId, highValueConfirm);
      setPreview((prev) =>
        prev
          ? {
              ...prev,
              status: res.confirmation.status,
              readyToPlace: res.confirmation.readyToPlace,
            }
          : prev,
      );
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Unable to confirm preview');
    } finally {
      setCartBusyAction(null);
    }
  };

  const handlePlaceOrder = async (confirmationId: string) => {
    if (!token) return;
    setCartBusyAction('place');
    setCartError(null);
    try {
      const res = await commerceApi.placeOrder(token, { confirmationId });
      setPreview(null);
      setGenieMood('celebrate');
      const [cartRes, ordersRes] = await Promise.all([
        commerceApi.getCart(token),
        commerceApi.listOrders(token),
      ]);
      setCart(cartRes.cart);
      setOrders(ordersRes.orders.length > 0 ? ordersRes.orders : [res.order]);
      setMobileSection('orders');
      setCartDrawerOpen(false);
      showToast(`Order ${res.order.id} placed!`);
    } catch (err) {
      setCartError(err instanceof ApiError ? err.message : 'Unable to place order');
    } finally {
      setCartBusyAction(null);
    }
  };

  const refreshOrders = useCallback(async () => {
    if (!token) return;
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const res = await commerceApi.listOrders(token);
      setOrders(res.orders);
    } catch (err) {
      setOrdersError(err instanceof ApiError ? err.message : 'Failed to load orders');
    } finally {
      setOrdersLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!autoRefreshOrders || !token) {
      return;
    }
    const interval = window.setInterval(() => {
      void refreshOrders();
    }, 8000);
    return () => window.clearInterval(interval);
  }, [autoRefreshOrders, token, refreshOrders]);

  const handleCancelOrder = async (orderId: string) => {
    if (!token) return;
    setCancellingOrderId(orderId);
    setOrdersError(null);
    try {
      const res = await commerceApi.cancelOrder(token, orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
    } catch (err) {
      setOrdersError(err instanceof ApiError ? err.message : 'Unable to cancel order');
    } finally {
      setCancellingOrderId(null);
    }
  };

  const loadConversationDetails = useCallback(
    async (conversationId: string) => {
      if (!token) return;
      try {
        const res = await commerceApi.getConversation(token, conversationId);
        setActiveConversationId(conversationId);
        setMessages(res.conversation.messages);
        setTraces(res.traces);
      } catch (err) {
        setChatError(err instanceof ApiError ? err.message : 'Unable to load conversation');
      }
    },
    [token],
  );

  const handleDeleteConversation = async (conversationId: string) => {
    if (!token) return;
    try {
      await commerceApi.deleteConversation(token, conversationId);
      setConversations((prev) => prev.filter((c) => c.id !== conversationId));
      if (activeConversationId === conversationId) {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      setChatError(err instanceof ApiError ? err.message : 'Unable to delete conversation');
    }
  };

  const handleSendAgentMessage = async (messageText: string) => {
    if (!token) {
      setAuthModal({ open: true, tab: 'login' });
      return;
    }

    const optimisticUserMsg: ConversationMessageView = {
      id: `local-user-${Date.now()}`,
      conversationId: activeConversationId ?? 'pending',
      turnIndex: messages.length + 1,
      role: 'USER',
      content: messageText,
      toolCalls: null,
      metadata: null,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticUserMsg]);
    setStreamingReply('');
    setLiveToolSteps([]);
    setChatError(null);
    setIsStreaming(true);
    setGenieMood('thinking');

    const controller = new AbortController();
    streamAbortRef.current = controller;

    let resolvedConvId = activeConversationId;

    try {
      await commerceApi.streamAgentChat({
        token,
        message: messageText,
        ...(activeConversationId ? { conversationId: activeConversationId } : {}),
        signal: controller.signal,
        onEvent: (event) => {
          if (event.type === 'session') {
            resolvedConvId = event.conversationId;
            setActiveConversationId(event.conversationId);
          } else if (event.type === 'delta') {
            setStreamingReply((prev) => prev + event.text);
          } else if (event.type === 'tool_call') {
            setGenieMood('tool');
            setLiveToolSteps((prev) => [
              ...prev,
              {
                id: `${event.name}-${prev.length}-${Date.now()}`,
                name: event.name,
                status: 'running',
                args: event.args,
              },
            ]);
          } else if (event.type === 'guard_block') {
            setGenieMood('guard');
          } else if (event.type === 'tool_result') {
            if (event.isError) {
              setGenieMood('guard');
            }
            setLiveToolSteps((prev) => {
              const next = [...prev];
              for (let i = next.length - 1; i >= 0; i--) {
                if (next[i]?.name === event.name && next[i]?.status === 'running') {
                  next[i] = {
                    ...next[i]!,
                    status: event.isError ? 'blocked' : 'allowed',
                    policyDecision: event.policyDecision,
                    latencyMs: event.latencyMs,
                    summary: event.summary,
                  };
                  break;
                }
              }
              return next;
            });
          } else if (event.type === 'done') {
            resolvedConvId = event.result.conversationId;
            setActiveConversationId(event.result.conversationId);
            setCart(event.result.cart);
            if (event.result.preview) {
              setPreview(event.result.preview);
            }
            if (event.result.order) {
              setPreview(null);
              setGenieMood('celebrate');
              void refreshOrders();
            } else if (
              event.result.blockedActions.length > 0 ||
              event.result.safetyWarnings.length > 0
            ) {
              setGenieMood('guard');
            } else {
              setGenieMood('idle');
            }

            const assistantMsg: ConversationMessageView = {
              id: `local-assistant-${Date.now()}`,
              conversationId: event.result.conversationId,
              turnIndex: event.result.turnIndex,
              role: 'ASSISTANT',
              content: event.result.reply,
              toolCalls: event.result.toolCalls,
              metadata:
                event.result.safetyWarnings.length > 0
                  ? { safetyWarnings: event.result.safetyWarnings }
                  : null,
              createdAt: new Date().toISOString(),
            };
            setMessages((prev) => [...prev, assistantMsg]);
            setStreamingReply('');
          } else if (event.type === 'error') {
            setChatError(event.message);
            setGenieMood('guard');
          }
        },
      });

      // Refresh persisted conversation list + traces after stream ends
      const [convsRes, detailRes] = await Promise.all([
        commerceApi.listConversations(token),
        resolvedConvId
          ? commerceApi.getConversation(token, resolvedConvId).then((detail) => ({
              kind: 'detail' as const,
              detail,
            }))
          : commerceApi.listTraces(token).then((list) => ({
              kind: 'traces' as const,
              list,
            })),
      ]);
      setConversations(convsRes.conversations);
      if (detailRes.kind === 'detail') {
        setMessages(detailRes.detail.conversation.messages);
        setTraces(detailRes.detail.traces);
      } else {
        setTraces(detailRes.list.traces);
      }
    } catch (err) {
      if ((err as { name?: string }).name !== 'AbortError') {
        setChatError(err instanceof ApiError ? err.message : 'Streaming connection failed');
        setGenieMood('guard');
      }
    } finally {
      setIsStreaming(false);
      streamAbortRef.current = null;
    }
  };

  const handleAuthSuccess = (auth: AuthResponse) => {
    persistToken(auth.token);
    setUser(auth.user);
    if (auth.user.profile?.city) {
      setFilters((prev) => ({ ...prev, city: auth.user.profile?.city ?? '' }));
    }
  };

  const handleLogout = () => {
    persistToken(null);
    setUser(null);
    setCart(null);
    setPreview(null);
    setOrders([]);
    setConversations([]);
    setActiveConversationId(null);
    setMessages([]);
    setTraces([]);
  };

  const cartItemCount = cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#FAF6F0] text-[#1E1B18]">
        {/* Editorial Navigation */}
        <header
          className={`glass-surface sticky top-0 z-40 border-b transition-all duration-300 ${
            scrolled ? 'border-[#E4DBCD] shadow-md shadow-[#1E1B18]/6' : 'border-[#E4DBCD]/70'
          }`}
        >
          <div
            className={`mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 transition-all duration-300 ${
              scrolled ? 'py-2.5' : 'py-3.5'
            }`}
          >
            <div className="flex items-center gap-3">
              <motion.div
                whileHover={{ rotate: 8, scale: 1.05 }}
                className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#F9571F] text-white shadow-sm"
              >
                <Sparkles className="h-5 w-5" />
              </motion.div>
              <div>
                <span className="font-display text-xl font-semibold tracking-tight text-[#1E1B18]">
                  Twiggy Genie
                </span>
                <p className="hidden text-[11px] font-medium text-[#5E574E] sm:block">
                  Editorial Food Commerce &amp; MCP Concierge
                </p>
              </div>
            </div>

            {/* Desktop anchor links */}
            <nav aria-label="Primary navigation" className="hidden items-center gap-1 lg:flex">
              <button
                type="button"
                onClick={() => workspaceRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className="group relative rounded-full px-3 py-1.5 text-xs font-semibold text-[#5E574E] transition hover:text-[#1E1B18]"
              >
                Kitchens
                <span className="absolute right-3 bottom-0.5 left-3 h-0.5 origin-left scale-x-0 rounded-full bg-[#F9571F] transition-transform duration-200 group-hover:scale-x-100" />
              </button>
              <button
                type="button"
                onClick={() => genieRef.current?.scrollIntoView({ behavior: 'smooth' })}
                className="group relative rounded-full px-3 py-1.5 text-xs font-semibold text-[#5E574E] transition hover:text-[#1E1B18]"
              >
                Genie AI
                <span className="absolute right-3 bottom-0.5 left-3 h-0.5 origin-left scale-x-0 rounded-full bg-[#F9571F] transition-transform duration-200 group-hover:scale-x-100" />
              </button>
              <button
                type="button"
                onClick={() =>
                  document.getElementById('orders-heading')?.scrollIntoView({ behavior: 'smooth' })
                }
                className="group relative rounded-full px-3 py-1.5 text-xs font-semibold text-[#5E574E] transition hover:text-[#1E1B18]"
              >
                Orders ({orders.length})
                <span className="absolute right-3 bottom-0.5 left-3 h-0.5 origin-left scale-x-0 rounded-full bg-[#F9571F] transition-transform duration-200 group-hover:scale-x-100" />
              </button>
            </nav>

            <div className="flex flex-wrap items-center gap-2">
              {user?.profile && (
                <>
                  <button
                    type="button"
                    onClick={() => setAuthModal({ open: true, tab: 'profile' })}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#E4DBCD] bg-[#FFFDF9] px-3 py-1.5 text-xs font-semibold text-[#1E1B18] hover:border-[#F9571F]"
                  >
                    <MapPin className="h-3.5 w-3.5 text-[#F9571F]" />
                    {user.profile.city}
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthModal({ open: true, tab: 'profile' })}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#1E7B4E]/30 bg-[#E8F5EE] px-3 py-1.5 text-xs font-semibold text-[#1E7B4E]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span className="uppercase">{user.profile.diet}</span>
                    {user.profile.allergens.length > 0 && (
                      <span>· No {user.profile.allergens.join(', ')}</span>
                    )}
                  </button>
                  {user.profile.budget != null && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#E4DBCD] bg-[#FFFDF9] px-3 py-1.5 font-mono text-xs font-semibold text-[#1E1B18]">
                      <Wallet className="h-3.5 w-3.5 text-[#D9820B]" />₹{user.profile.budget}
                    </span>
                  )}
                </>
              )}

              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  setCartDrawerOpen(true);
                }}
                aria-label={`Open cart drawer (${cartItemCount} items)`}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#E4DBCD] bg-[#FFFDF9] px-3 py-1.5 text-xs font-semibold text-[#1E1B18] transition hover:border-[#F9571F]"
              >
                <ShoppingBag className="h-3.5 w-3.5 text-[#F9571F]" />
                Cart ({cartItemCount})
              </motion.button>

              {user ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setAuthModal({ open: true, tab: 'profile' })}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#1E1B18] px-3.5 py-1.5 text-xs font-semibold text-[#FAF6F0]"
                  >
                    <User className="h-3.5 w-3.5" />
                    {user.name.split(' ')[0]}
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    aria-label="Sign out"
                    className="rounded-full border border-[#E4DBCD] bg-[#FFFDF9] p-1.5 text-[#5E574E] hover:text-[#C83232]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModal({ open: true, tab: 'login' })}
                  className="rounded-full bg-[#F9571F] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#DC420E]"
                >
                  Sign In
                </button>
              )}

              <button
                type="button"
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                className="inline-flex rounded-full border border-[#E4DBCD] bg-[#FFFDF9] p-1.5 text-[#1E1B18] lg:hidden"
              >
                {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {mobileMenuOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.22 }}
                className="overflow-hidden border-t border-[#E4DBCD] bg-[#FFFDF9] lg:hidden"
              >
                <div className="flex flex-col gap-2 px-4 py-3 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileSection('discover');
                      setMobileMenuOpen(false);
                      workspaceRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="rounded-xl bg-[#FAF6F0] px-3 py-2 text-left text-[#1E1B18]"
                  >
                    Explore 120 Kitchens
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileSection('genie');
                      setMobileMenuOpen(false);
                      genieRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="rounded-xl bg-[#FAF6F0] px-3 py-2 text-left text-[#1E1B18]"
                  >
                    Genie AI Concierge &amp; MCP Traces
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setAuthModal({ open: true, tab: user ? 'profile' : 'register' });
                    }}
                    className="rounded-xl bg-[#FFF0E9] px-3 py-2 text-left text-[#F9571F]"
                  >
                    {user ? 'Edit Dietary & Budget Profile' : 'Create Diet Profile'}
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Mobile section switcher */}
          <nav
            aria-label="Workspace sections"
            className="mx-auto flex max-w-7xl gap-1 overflow-x-auto border-t border-[#F3ECE1] px-4 py-2 lg:hidden"
          >
            {(
              [
                ['discover', 'Discover'],
                ['genie', 'Genie & Traces'],
                ['cart', `Cart (${cartItemCount})`],
                ['orders', `Orders (${orders.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMobileSection(key)}
                className={`shrink-0 rounded-full px-3.5 py-1 text-xs font-semibold ${
                  mobileSection === key
                    ? 'bg-[#1E1B18] text-[#FAF6F0]'
                    : 'bg-[#F3ECE1] text-[#5E574E]'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </header>

        <main>
          <LandingHero
            isAuthenticated={Boolean(user)}
            onExploreKitchens={() => {
              setMobileSection('discover');
              workspaceRef.current?.scrollIntoView({ behavior: 'smooth' });
            }}
            onOpenGenie={() => {
              setMobileSection('genie');
              genieRef.current?.scrollIntoView({ behavior: 'smooth' });
            }}
            onOpenAuth={(tab) => setAuthModal({ open: true, tab })}
            onSelectCuisine={(cuisine) =>
              setFilters((prev) => ({
                ...prev,
                cuisine: prev.cuisine === cuisine ? '' : cuisine,
              }))
            }
          />

          <div
            ref={workspaceRef}
            className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-8 sm:px-6 lg:grid-cols-12 lg:px-8"
          >
            {/* Left primary column: Discovery + Order Tracking */}
            <div className="space-y-8 lg:col-span-7">
              <div className={mobileSection === 'discover' ? 'block' : 'hidden lg:block'}>
                <RestaurantDiscovery
                  filters={filters}
                  restaurants={restaurants}
                  total={restaurantTotal}
                  loading={restaurantsLoading}
                  error={restaurantsError}
                  selectedRestaurantId={selectedRestaurantId}
                  onChangeFilters={(partial) => setFilters((prev) => ({ ...prev, ...partial }))}
                  onResetFilters={() => setFilters(INITIAL_FILTERS)}
                  onSelectRestaurant={handleSelectRestaurant}
                />
              </div>

              <div className={mobileSection === 'orders' ? 'block' : 'hidden lg:block'}>
                <OrderTrackingPanel
                  isAuthenticated={Boolean(token && user)}
                  orders={orders}
                  loading={ordersLoading}
                  cancellingOrderId={cancellingOrderId}
                  autoRefresh={autoRefreshOrders}
                  error={ordersError}
                  onRefresh={() => void refreshOrders()}
                  onToggleAutoRefresh={setAutoRefreshOrders}
                  onCancelOrder={(orderId) => void handleCancelOrder(orderId)}
                />
              </div>
            </div>

            {/* Right concierge + cart column */}
            <aside ref={genieRef} className="space-y-6 lg:col-span-5">
              <div className={mobileSection === 'genie' ? 'block' : 'hidden lg:block'}>
                <GenieChatPanel
                  isAuthenticated={Boolean(token && user)}
                  conversations={conversations}
                  activeConversationId={activeConversationId}
                  messages={messages}
                  traces={traces}
                  streamingReply={streamingReply}
                  liveToolSteps={liveToolSteps}
                  mood={genieMood}
                  isStreaming={isStreaming}
                  error={chatError}
                  onSendMessage={(msg) => void handleSendAgentMessage(msg)}
                  onStopStreaming={() => streamAbortRef.current?.abort()}
                  onSelectConversation={(id) => void loadConversationDetails(id)}
                  onNewConversation={() => {
                    setActiveConversationId(null);
                    setMessages([]);
                    setChatError(null);
                  }}
                  onDeleteConversation={(id) => void handleDeleteConversation(id)}
                  onOpenAuth={() => setAuthModal({ open: true, tab: 'login' })}
                />
              </div>

              <div className={mobileSection === 'cart' ? 'block' : 'hidden lg:block'}>
                <CartAndCheckoutPanel
                  key={user?.id ?? 'anon'}
                  isAuthenticated={Boolean(token && user)}
                  user={user}
                  cart={cart}
                  preview={preview}
                  loading={cartLoading}
                  busyAction={cartBusyAction}
                  error={cartError}
                  isAgentStreaming={isStreaming}
                  onUpdateQty={(id, qty) => void handleUpdateCartQty(id, qty)}
                  onRemoveItem={(id) => void handleRemoveCartItem(id)}
                  onClearCart={() => void handleClearCart()}
                  onNaturalLanguageEdit={(text) => {
                    setMobileSection('genie');
                    void handleSendAgentMessage(text);
                  }}
                  onCreatePreview={(addr) => void handleCreatePreview(addr)}
                  onConfirmPreview={(id, hv) => void handleConfirmPreview(id, hv)}
                  onPlaceOrder={(id) => void handlePlaceOrder(id)}
                  onDismissPreview={() => setPreview(null)}
                  onOpenAuth={() => setAuthModal({ open: true, tab: 'login' })}
                />
              </div>
            </aside>
          </div>
        </main>

        {/* Premium Editorial Footer */}
        <footer className="mt-12 border-t border-[#E4DBCD] bg-[#1E1B18] text-[#FAF6F0]">
          <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 py-12 sm:px-6 md:grid-cols-12 lg:px-8">
            <div className="space-y-3 md:col-span-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F9571F] text-white">
                  <Sparkles className="h-4 w-4" />
                </div>
                <span className="font-display text-xl font-semibold">Twiggy Genie</span>
              </div>
              <p className="max-w-sm text-xs leading-relaxed text-[#E4DBCD]/85">
                Curated local kitchens across India, verified against your dietary, Jain, allergen,
                and budget guardrails through authenticated MCP tools and PostgreSQL transactions.
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'].map((city) => (
                  <button
                    key={city}
                    type="button"
                    onClick={() => {
                      setFilters((prev) => ({ ...prev, city }));
                      setMobileSection('discover');
                      workspaceRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="rounded-full border border-[#FAF6F0]/15 bg-[#FAF6F0]/5 px-2.5 py-1 text-[11px] font-medium text-[#FAF6F0]/90 transition hover:border-[#F9571F] hover:text-[#F9571F]"
                  >
                    {city}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 md:col-span-3">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[#F9571F]">
                Explore
              </p>
              <ul className="space-y-1.5 text-xs text-[#E4DBCD]">
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileSection('discover');
                      workspaceRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="transition hover:text-white"
                  >
                    Browse 120 Kitchens
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileSection('genie');
                      genieRef.current?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="transition hover:text-white"
                  >
                    Ask Genie AI Concierge
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setCartDrawerOpen(true)}
                    className="transition hover:text-white"
                  >
                    Open Quick Cart Drawer
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => setAuthModal({ open: true, tab: user ? 'profile' : 'register' })}
                    className="transition hover:text-white"
                  >
                    {user ? 'Dietary & Allergen Profile' : 'Create Diet Profile'}
                  </button>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5 md:col-span-4">
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[#F9571F]">
                Safety &amp; Verification
              </p>
              <ul className="space-y-1.5 text-xs text-[#E4DBCD]/90">
                <li>• Veg, Jain, Eggetarian &amp; 7-Allergen deterministic checks</li>
                <li>• Catalog prompt-injection sanitization &amp; address guardrails</li>
                <li>• Expiring preview confirmations &amp; ₹2,000+ second confirm</li>
              </ul>
            </div>
          </div>

          <div className="border-t border-[#FAF6F0]/10 px-4 py-4 text-center text-[11px] text-[#E4DBCD]/70">
            Twiggy Genie · Editorial Food Commerce &amp; Authenticated MCP Platform
          </div>
        </footer>

        <RestaurantMenuModal
          open={menuOpen}
          menu={menuData}
          loading={menuLoading}
          error={menuError}
          safeOnly={menuSafeOnly}
          addingDishId={addingDishId}
          cartError={menuCartError}
          differentRestaurantPrompt={differentRestaurantPrompt}
          onToggleSafeOnly={handleToggleMenuSafeOnly}
          onAddDish={(dishId, replace) => void handleAddDishFromMenu(dishId, replace)}
          onDismissReplacePrompt={() => setDifferentRestaurantPrompt(null)}
          onClose={() => setMenuOpen(false)}
        />

        <AuthModal
          key={`${authModal.open ? 'open' : 'closed'}-${authModal.tab}-${user?.id ?? 'anon'}`}
          open={authModal.open}
          initialTab={authModal.tab}
          token={token}
          currentUser={user}
          onClose={() => setAuthModal((prev) => ({ ...prev, open: false }))}
          onAuthSuccess={handleAuthSuccess}
          onProfileUpdated={(updatedUser) => {
            setUser(updatedUser);
            if (updatedUser.profile?.city) {
              setFilters((prev) => ({ ...prev, city: updatedUser.profile?.city ?? '' }));
            }
            if (token) {
              void loadAuthenticatedState(token);
            }
            showToast('Dietary & delivery profile updated');
          }}
        />

        {/* Animated Slide-Over Cart Drawer */}
        <AnimatePresence>
          {cartDrawerOpen && (
            <motion.div
              className="fixed inset-0 z-50 flex justify-end bg-[#1E1B18]/45 backdrop-blur-xs"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCartDrawerOpen(false)}
              role="dialog"
              aria-modal="true"
              aria-label="Cart Drawer"
            >
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 28, stiffness: 280 }}
                onClick={(e) => e.stopPropagation()}
                className="flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-[#E4DBCD] bg-[#FAF6F0] p-4 shadow-2xl sm:p-5"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="font-display text-lg font-semibold text-[#1E1B18]">
                    Quick Cart Drawer
                  </span>
                  <button
                    type="button"
                    onClick={() => setCartDrawerOpen(false)}
                    aria-label="Close cart drawer"
                    className="rounded-full border border-[#E4DBCD] bg-[#FFFDF9] p-1.5 text-[#5E574E] hover:text-[#1E1B18]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <CartAndCheckoutPanel
                  key={`drawer-${user?.id ?? 'anon'}`}
                  isAuthenticated={Boolean(token && user)}
                  user={user}
                  cart={cart}
                  preview={preview}
                  loading={cartLoading}
                  busyAction={cartBusyAction}
                  error={cartError}
                  isAgentStreaming={isStreaming}
                  onUpdateQty={(id, qty) => void handleUpdateCartQty(id, qty)}
                  onRemoveItem={(id) => void handleRemoveCartItem(id)}
                  onClearCart={() => void handleClearCart()}
                  onNaturalLanguageEdit={(text) => {
                    setCartDrawerOpen(false);
                    setMobileSection('genie');
                    void handleSendAgentMessage(text);
                  }}
                  onCreatePreview={(addr) => void handleCreatePreview(addr)}
                  onConfirmPreview={(id, hv) => void handleConfirmPreview(id, hv)}
                  onPlaceOrder={(id) => void handlePlaceOrder(id)}
                  onDismissPreview={() => setPreview(null)}
                  onOpenAuth={() => {
                    setCartDrawerOpen(false);
                    setAuthModal({ open: true, tab: 'login' });
                  }}
                />
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Floating Mobile Bottom Cart Bar */}
        <AnimatePresence>
          {cartItemCount > 0 && !cartDrawerOpen && (
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className="fixed inset-x-4 bottom-4 z-40 lg:hidden"
            >
              <button
                type="button"
                onClick={() => setCartDrawerOpen(true)}
                className="flex w-full items-center justify-between rounded-2xl bg-[#1E1B18] px-4 py-3 text-left text-[#FAF6F0] shadow-2xl"
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F9571F] text-white">
                    <ShoppingBag className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-xs font-semibold">
                      {cartItemCount} {cartItemCount === 1 ? 'item' : 'items'} in cart
                    </p>
                    <p className="font-mono text-[11px] text-[#E4DBCD]">
                      ₹{cart?.pricing.totalAmount ?? 0} · {cart?.restaurant?.name ?? ''}
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-[#F9571F] px-3 py-1 text-xs font-semibold text-white">
                  View Cart →
                </span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Animated Toast Notification */}
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              role="status"
              aria-live="polite"
              className="fixed right-4 bottom-4 z-50 inline-flex items-center gap-2 rounded-full border border-[#1E7B4E]/35 bg-[#1E1B18] px-4 py-2.5 text-xs font-semibold text-[#FAF6F0] shadow-xl"
            >
              <CheckCircle2 className="h-4 w-4 text-[#1E7B4E]" />
              <span>{toast.message}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
