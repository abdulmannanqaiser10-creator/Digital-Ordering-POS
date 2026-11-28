"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowRight,
  BellRing,
  Check,
  ChefHat,
  ChevronLeft,
  Coffee,
  Croissant,
  CupSoda,
  Gift,
  GlassWater,
  Heart,
  IceCream,
  Loader2,
  MapPin,
  Minus,
  Plus,
  ReceiptText,
  Search,
  SearchX,
  ShoppingBag,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { formatMoney } from "@/lib/utils";
import { COFFEE } from "@/lib/coffee";
import {
  PAYMENT_METHODS,
  PricingError,
  changeLineQty,
  isCartLine,
  lineKey,
  mergeCartLine,
  orderFlowPaths,
  resolveItemOptions,
  priceRequestedLine,
  quoteTotals,
  quoteTotalsWithDiscount,
  type PaymentMethodId,
} from "@/lib/order-pricing";
import { CategoryScroller } from "@/components/customer/CategoryScroller";
import { CoffeeImage } from "@/components/customer/CoffeeImage";
import { CustomerFrame, padTable } from "@/components/customer/CustomerFrame";
import {
  clearCartStorage,
  readCartRaw,
  readSubmitId,
  writeCartRaw,
  writeSubmitId,
} from "@/lib/storage-keys";
import {
  loadRewardAccount,
  loadRewardCatalog,
  lookupRewardsAccount,
  readRewardSession,
  rememberPlacedOrder,
  saveRewardAccount,
  type CheckoutRewards,
} from "@/lib/rewards-client";
import { describeRewardValue, rewardApplicability } from "@/lib/rewards";

type MenuItem = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  imageUrl: string | null;
  available: boolean;
  categoryId: string;
  featured: boolean;
  popular: boolean;
  todaySpecial: boolean;
  options: string | null;
};

type Category = {
  id: string;
  name: string;
  items: MenuItem[];
};

type CartLine = {
  key: string;
  menuItemId: string;
  name: string;
  imageUrl: string | null;
  unitPrice: number;
  quantity: number;
  variant?: string;
  addOns: { name: string; price: number }[];
  specialInstructions?: string;
};

type ActiveOrder = {
  id: string;
  orderNumber: string;
  status: string;
};

type RestaurantInfo = {
  name: string;
  slug: string;
  logo: string | null;
  coverImage: string | null;
  description: string | null;
  phone: string | null;
  whatsapp: string | null;
  address: string | null;
  googleMapsUrl: string | null;
  openingHours: Record<string, string>;
  socialLinks: Record<string, string>;
};

type View = "home" | "menu" | "item" | "cart" | "checkout";

function CategoryIcon({ name, className = "h-5 w-5" }: { name: string; className?: string }) {
  const label = name.toLowerCase();
  const Icon =
    label.includes("ice") || label.includes("cold")
      ? CupSoda
      : label.includes("mojito") || label.includes("juice") || label.includes("tea")
        ? GlassWater
        : label.includes("dessert") || label.includes("cake")
          ? IceCream
          : label.includes("bread") || label.includes("bakery")
            ? Croissant
            : label.includes("pizza") || label.includes("burger") || label.includes("main") || label.includes("pasta")
              ? UtensilsCrossed
              : Coffee;
  return <Icon className={className} aria-hidden />;
}

function itemBadge(item: MenuItem) {
  if (item.todaySpecial) return "Today\u2019s special";
  if (item.featured) return "Chef\u2019s pick";
  if (item.popular) return "Popular";
  return null;
}

function repriceLines(lines: CartLine[], categories: Category[]) {
  const items = new Map(categories.flatMap((category) => category.items).map((item) => [item.id, item]));
  let dropped = 0;
  const next = lines.flatMap((line) => {
    const item = items.get(line.menuItemId);
    if (!item?.available) {
      dropped += 1;
      return [];
    }
    try {
      const priced = priceRequestedLine(item, {
        menuItemId: item.id,
        quantity: 1,
        variant: line.variant ?? null,
        addOns: line.addOns.map((addOn) => addOn.name),
        specialInstructions: line.specialInstructions ?? null,
      });
      if (priced.unitPrice === line.unitPrice && priced.itemName === line.name && line.imageUrl === item.imageUrl) {
        return [line];
      }
      return [{ ...line, name: priced.itemName, unitPrice: priced.unitPrice, imageUrl: item.imageUrl }];
    } catch {
      dropped += 1;
      return [];
    }
  });
  return { lines: next, dropped };
}

function sameLines(left: CartLine[], right: CartLine[]) {
  return left.length === right.length && left.every((line, index) => line === right[index]);
}

function cartTitle(name: string) {
  return name.replace(/\s*\([^)]*\)\s*$/, "");
}

function cartOptions(line: Pick<CartLine, "variant" | "addOns" | "specialInstructions">) {
  return [line.variant, ...line.addOns.map((addOn) => addOn.name), line.specialInstructions].filter(Boolean).join(" · ");
}

export function CustomerMenu({
  restaurant,
  categories: initialCategories,
  tableNumber,
  activeOrder = null,
}: {
  restaurant: RestaurantInfo;
  categories: Category[];
  tableNumber: number;
  activeOrder?: ActiveOrder | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const paths = orderFlowPaths(restaurant.slug, tableNumber);
  const cartStorageKey = `${restaurant.slug}:${tableNumber}`;

  const [categories, setCategories] = useState(initialCategories);
  const [categoriesBaseline, setCategoriesBaseline] = useState(initialCategories);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartReady, setCartReady] = useState(false);
  const [search, setSearch] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [orderType, setOrderType] = useState<"DINE_IN" | "TAKE_AWAY">("DINE_IN");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [serviceBusy, setServiceBusy] = useState<"WAITER" | "BILL" | null>(null);
  const [detailFor, setDetailFor] = useState<string | null>(null);
  const [detailQty, setDetailQty] = useState(1);
  const [detailVariant, setDetailVariant] = useState("");
  const [detailAddOns, setDetailAddOns] = useState<string[]>([]);
  const [detailInstructions, setDetailInstructions] = useState("");
  const [rewardOffers, setRewardOffers] = useState<{ id: string; name: string; pointsCost: number }[]>([]);
  const [checkoutRewards, setCheckoutRewards] = useState<CheckoutRewards | null>(null);
  const [selectedRewardId, setSelectedRewardId] = useState<string | null>(null);
  const [rewardsChecking, setRewardsChecking] = useState(false);
  const submitLock = useRef(false);
  const rewardCardRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const categoriesRef = useRef(categories);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearchRef = useRef(false);

  useEffect(() => {
    categoriesRef.current = categories;
  }, [categories]);

  const editingOrderId = searchParams.get("orderId");
  const editMode = searchParams.get("mode");
  const isEditMode = Boolean(editingOrderId);
  const itemId = searchParams.get("item");
  const activeCategory = searchParams.get("category") || "all";
  const viewParam = searchParams.get("view");
  const view: View =
    viewParam === "menu" || viewParam === "item" || viewParam === "cart" || viewParam === "checkout"
      ? viewParam
      : "home";

  if (initialCategories !== categoriesBaseline) {
    setCategoriesBaseline(initialCategories);
    setCategories(initialCategories);
  }

  useEffect(() => {
    let cancelled = false;
    async function refreshMenu() {
      try {
        const res = await fetch(`/api/menu?slug=${encodeURIComponent(restaurant.slug)}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data.categories)) setCategories(data.categories);
      } catch {
        /* Keep the last menu if the network drops. */
      }
    }
    refreshMenu();
    const id = setInterval(refreshMenu, 15000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [restaurant.slug]);

  // Load the active loyalty rewards from the shared database for the home preview.
  useEffect(() => {
    if (!restaurant.slug) return;
    let cancelled = false;
    loadRewardCatalog(restaurant.slug)
      .then((snapshot) => {
        if (!cancelled) setRewardOffers(snapshot.rewards);
      })
      .catch(() => {
        // The rewards preview is optional; the rewards page itself surfaces errors.
      });
    return () => {
      cancelled = true;
    };
  }, [restaurant.slug]);

  // Prefill checkout contact details from the customer's saved rewards account.
  useEffect(() => {
    if (view !== "checkout" || isEditMode) return;
    const sessionPhone = readRewardSession(restaurant.slug);
    if (!sessionPhone) return;
    let cancelled = false;
    loadRewardAccount(restaurant.slug, sessionPhone)
      .then((account) => {
        if (cancelled || !account) return;
        setCustomerPhone((current) => current || account.phone);
      })
      .catch(() => {
        // No saved account yet; leave the fields blank for the customer to fill.
      });
    return () => {
      cancelled = true;
    };
  }, [view, isEditMode, restaurant.slug]);

  // Returning customer: look the number up so the balance and rewards appear live.
  useEffect(() => {
    if (view !== "checkout" || isEditMode) {
      return;
    }
    const phone = customerPhone.trim();
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (phone.length < 6) {
        if (!cancelled) {
          setCheckoutRewards(null);
          setSelectedRewardId(null);
          setRewardsChecking(false);
        }
        return;
      }
      setRewardsChecking(true);
      void lookupRewardsAccount(restaurant.slug, phone).then((result) => {
        if (cancelled) return;
        setCheckoutRewards(result);
        if (!result?.found) setSelectedRewardId(null);
        setRewardsChecking(false);
      });
    }, 450);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [customerPhone, isEditMode, restaurant.slug, view]);

  useEffect(() => {
    let cancelled = false;
    async function initCart() {
      if (editingOrderId) {
        try {
          const res = await fetch(`/api/orders/${editingOrderId}`, { cache: "no-store" });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.order || cancelled) {
            if (!cancelled && !res.ok) setError("Could not load this order for editing.");
            return;
          }
          const order = data.order as {
            customerName?: string | null;
            customerPhone?: string | null;
            customerEmail?: string | null;
            orderType?: string | null;
            payments?: { method?: string | null }[];
            items?: {
              menuItemId: string | null;
              itemName: string;
              unitPrice: number;
              quantity: number;
              selectedOptions?: string | null;
              menuItem?: { imageUrl?: string | null } | null;
            }[];
          };
          const loaded: CartLine[] = [];
          let missing = false;
          for (const item of order.items ?? []) {
            if (!item.menuItemId) {
              missing = true;
              continue;
            }
            let variant: string | undefined;
            let addOns: { name: string; price: number }[] = [];
            let instructions: string | undefined;
            try {
              const parsed = JSON.parse(item.selectedOptions || "{}") as {
                variant?: string | null;
                addOns?: { name?: string; price?: number }[];
                specialInstructions?: string | null;
              };
              variant = parsed.variant || undefined;
              addOns = Array.isArray(parsed.addOns)
                ? parsed.addOns
                    .filter((addOn) => addOn?.name)
                    .map((addOn) => ({ name: String(addOn.name), price: Number(addOn.price) || 0 }))
                : [];
              instructions = parsed.specialInstructions || undefined;
            } catch {
              addOns = [];
            }
            loaded.push({
              key: lineKey(item.menuItemId, variant, addOns.map((addOn) => addOn.name), instructions),
              menuItemId: item.menuItemId,
              name: item.itemName,
              imageUrl: item.menuItem?.imageUrl ?? null,
              unitPrice: item.unitPrice,
              quantity: item.quantity,
              variant,
              addOns,
              specialInstructions: instructions,
            });
          }
          if (cancelled) return;
          setCart(repriceLines(loaded, categoriesRef.current).lines);
          setCustomerName(order.customerName && order.customerName !== "Guest" ? order.customerName : "");
          setCustomerPhone(order.customerPhone || "");
          setCustomerEmail(order.customerEmail || "");
          if (order.orderType === "TAKE_AWAY" || order.orderType === "DINE_IN") setOrderType(order.orderType);
          const method = order.payments?.[0]?.method;
          if (method === "PAY_AT_COUNTER" || method === "CASH" || method === "CARD" || method === "DIGITAL") {
            setPaymentMethod(method);
          }
          if (missing) setError("Part of this order is no longer on the menu.");
        } catch {
          if (!cancelled) setError("Could not load this order for editing.");
        } finally {
          if (!cancelled) setCartReady(true);
        }
        return;
      }

      try {
        const raw = readCartRaw(restaurant.slug, tableNumber);
        if (raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed) && !cancelled) {
            setCart(repriceLines(parsed.filter(isCartLine), categoriesRef.current).lines);
          }
        }
      } catch {
        /* Ignore a damaged saved cart. */
      } finally {
        if (!cancelled) setCartReady(true);
      }
    }
    initCart();
    return () => {
      cancelled = true;
    };
  }, [cartStorageKey, editingOrderId, restaurant.slug, tableNumber]);

  useEffect(() => {
    if (!cartReady) return;
    let dropped = 0;
    // The fetched menu is the source of truth; reconcile the saved cart whenever it changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCart((current) => {
      const result = repriceLines(current, categories);
      dropped = result.dropped;
      return sameLines(current, result.lines) ? current : result.lines;
    });
    if (dropped > 0) setToast("Some items are no longer available and were removed.");
  }, [categories, cartReady]);

  useEffect(() => {
    if (!cartReady) return;
    try {
      writeCartRaw(restaurant.slug, tableNumber, JSON.stringify(cart));
    } catch {
      /* Storage can be unavailable in private browsing. */
    }
  }, [cart, cartReady, restaurant.slug, tableNumber]);

  useEffect(() => {
    if (editMode !== "edit" || !editingOrderId || searchParams.get("view") === "checkout") return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("view", "checkout");
    router.replace(`${pathname}?${params.toString()}`);
  }, [editMode, editingOrderId, pathname, router, searchParams]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(id);
  }, [toast]);

  // Focus the search field after the header search icon opens the menu view.
  useEffect(() => {
    if (view !== "menu" || !focusSearchRef.current) return;
    focusSearchRef.current = false;
    const id = window.setTimeout(() => searchRef.current?.focus(), 90);
    return () => window.clearTimeout(id);
  }, [view]);

  const itemsById = useMemo(
    () => new Map(categories.flatMap((category) => category.items).map((item) => [item.id, item])),
    [categories]
  );

  const itemCategoryNames = useMemo(
    () =>
      new Map(
        categories.flatMap((category) => category.items.map((item) => [item.id, category.name] as const))
      ),
    [categories]
  );

  const deferredSearch = useDeferredValue(search);
  const normalizedQuery = deferredSearch.trim().toLowerCase();
  const searching = normalizedQuery.length > 0;

  const visibleItems = useMemo(() => {
    const available = categories.flatMap((category) => category.items.filter((item) => item.available));
    if (normalizedQuery) {
      const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
      return available.filter((item) => {
        const haystack = `${item.name} ${item.description ?? ""} ${itemCategoryNames.get(item.id) ?? ""}`.toLowerCase();
        return tokens.every((token) => haystack.includes(token));
      });
    }
    if (activeCategory === "all") return available;
    return available.filter((item) => item.categoryId === activeCategory);
  }, [activeCategory, categories, itemCategoryNames, normalizedQuery]);

  const navCategories = useMemo(
    () => categories.filter((category) => category.items.some((item) => item.available)),
    [categories]
  );

  const availableItems = useMemo(
    () => categories.flatMap((category) => category.items).filter((item) => item.available),
    [categories]
  );

  const cartSubtotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0),
    [cart]
  );
  const quote = quoteTotals(cartSubtotal);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);

  const rewardLines = useMemo(
    () =>
      cart.map((line) => ({
        menuItemId: line.menuItemId,
        unitPrice: line.unitPrice,
        subtotal: line.unitPrice * line.quantity,
      })),
    [cart]
  );
  const rewardPoints = checkoutRewards?.found ? checkoutRewards.balance : 0;
  const rewardChoices = useMemo(() => {
    if (!checkoutRewards?.found || !checkoutRewards.program?.enabled) return [];
    return checkoutRewards.rewards.map((reward) => ({
      reward,
      check: rewardApplicability(reward, rewardPoints, rewardLines),
    }));
  }, [checkoutRewards, rewardPoints, rewardLines]);
  const selectedRewardChoice = rewardChoices.find((choice) => choice.reward.id === selectedRewardId) ?? null;
  const rewardDiscount = selectedRewardChoice?.check.eligible ? selectedRewardChoice.check.discount : 0;
  // Matches the server: the reward comes off the order amount, then 10% tax is
  // charged on the discounted amount.
  const checkoutQuote = quoteTotalsWithDiscount(cartSubtotal, rewardDiscount);

  // Drop a selected reward as soon as it no longer applies (cart or balance changed).
  const [rewardChoicesSeen, setRewardChoicesSeen] = useState(rewardChoices);
  if (rewardChoicesSeen !== rewardChoices) {
    setRewardChoicesSeen(rewardChoices);
    if (
      selectedRewardId &&
      !rewardChoices.some((choice) => choice.reward.id === selectedRewardId && choice.check.eligible)
    ) {
      setSelectedRewardId(null);
    }
  }
  const detailItem = itemId ? itemsById.get(itemId) ?? null : null;
  if (view === "item" && itemId && detailItem && detailFor !== itemId) {
    const parsed = resolveItemOptions(detailItem);
    setDetailFor(itemId);
    setDetailVariant(parsed.variants[0]?.name ?? "");
    setDetailAddOns([]);
    setDetailQty(1);
    setDetailInstructions("");
  }
  const featured = availableItems.filter((item) => item.featured || item.todaySpecial || item.popular).slice(0, 4);
  const spotlight =
    availableItems.find((item) => /biryani/i.test(item.name)) ??
    featured[0] ??
    availableItems[0] ??
    null;

  function go(next: View, extra?: { item?: string; category?: string }) {
    const params = new URLSearchParams(searchParams.toString());
    if (next === "home") {
      params.delete("view");
      params.delete("item");
      params.delete("category");
    } else {
      params.set("view", next);
      if (next === "item" && extra?.item) params.set("item", extra.item);
      else params.delete("item");
      if (extra && "category" in extra) {
        if (extra.category && extra.category !== "all") params.set("category", extra.category);
        else params.delete("category");
      }
    }
    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function openSearch() {
    focusSearchRef.current = true;
    if (view === "menu") {
      focusSearchRef.current = false;
      window.setTimeout(() => searchRef.current?.focus(), 30);
      return;
    }
    go("menu", { category: "all" });
  }

  function clearSearch() {
    setSearch("");
    searchRef.current?.focus();
  }

  function saveCart(recipe: (current: CartLine[]) => CartLine[]) {
    setCart((current) => {
      const next = recipe(current);
      try {
        writeCartRaw(restaurant.slug, tableNumber, JSON.stringify(next));
      } catch {
        /* Storage can be unavailable in private browsing. */
      }
      return next;
    });
  }

  function flash(message: string) {
    setToast(message);
  }

  async function sendTableRequest(type: "WAITER" | "BILL") {
    if (serviceBusy) return;
    setServiceBusy(type);
    try {
      const res = await fetch("/api/table-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurantSlug: restaurant.slug, tableNumber, type }),
      });
      const data = await res.json().catch(() => ({}));
      flash(res.ok ? data.request?.message || "Request sent." : "Could not send that request. Please try again.");
    } catch {
      flash("Could not send that request. Please try again.");
    } finally {
      setServiceBusy(null);
    }
  }

  function addCurrentItem() {
    if (!detailItem) return;
    try {
      const priced = priceRequestedLine(detailItem, {
        menuItemId: detailItem.id,
        quantity: detailQty,
        variant: detailVariant || null,
        addOns: detailAddOns,
        specialInstructions: detailInstructions,
      });
      const parsed = resolveItemOptions(detailItem);
      const line: CartLine = {
        key: lineKey(detailItem.id, detailVariant, detailAddOns, detailInstructions),
        menuItemId: detailItem.id,
        name: priced.itemName,
        imageUrl: detailItem.imageUrl,
        unitPrice: priced.unitPrice,
        quantity: detailQty,
        variant: detailVariant || undefined,
        addOns: detailAddOns.map((name) => ({
          name,
          price: parsed.addOns.find((addOn) => addOn.name === name)?.price ?? 0,
        })),
        specialInstructions: detailInstructions.trim() || undefined,
      };
      saveCart((current) => mergeCartLine(current, line));
      flash("Added to cart");
      // Back to the menu so the guest can keep browsing; the View Cart bar is waiting there.
      go("menu");
    } catch (caught) {
      flash(caught instanceof PricingError ? caught.message : "Could not add this item.");
    }
  }

  async function placeOrder() {
    setError(null);
    if (!cart.length) {
      setError("Your cart is empty.");
      return;
    }
    if (!paymentMethod) {
      setError("Choose how you would like to pay at the café.");
      return;
    }
    if (customerPhone.trim() && !/^[+0-9][0-9\s()-]{6,}$/.test(customerPhone.trim())) {
      setError("Enter a valid phone number or leave it blank.");
      return;
    }
    if (submitLock.current) return;
    submitLock.current = true;
    setSubmitting(true);
    try {
      let sessionId: string | undefined;
      if (!isEditMode) {
        sessionId = readSubmitId(restaurant.slug, tableNumber) || crypto.randomUUID();
        writeSubmitId(restaurant.slug, tableNumber, sessionId);
      }
      const res = await fetch(isEditMode ? `/api/orders/${editingOrderId}` : "/api/orders", {
        method: isEditMode ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantSlug: restaurant.slug,
          tableNumber,
          customerName: customerName.trim() || null,
          customerPhone: customerPhone.trim() || null,
          customerEmail: customerEmail.trim() || null,
          orderType,
          paymentMethod,
          sessionId,
          rewardsPhone: selectedRewardChoice?.check.eligible && checkoutRewards?.found ? checkoutRewards.phone : null,
          rewardId: selectedRewardChoice?.check.eligible ? selectedRewardChoice.reward.id : null,
          items: cart.map((line) => ({
            menuItemId: line.menuItemId,
            quantity: line.quantity,
            variant: line.variant ?? null,
            addOns: line.addOns.map((addOn) => addOn.name),
            specialInstructions: line.specialInstructions ?? null,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not place the order.");
        if (data.code === "REWARDS_ACCOUNT_REQUIRED" || data.code === "REWARD_BALANCE_CHANGED") {
          setSelectedRewardId(null);
        }
        return;
      }
      const orderId = data.order?.id as string | undefined;
      if (!orderId) {
        setError("The café did not confirm this order. Please try again.");
        return;
      }
      clearCartStorage(restaurant.slug, tableNumber);
      saveCart(() => []);
      setSelectedRewardId(null);
      setCheckoutRewards(null);
      rememberPlacedOrder(restaurant.slug, orderId);
      const rewardPhone = readRewardSession(restaurant.slug);
      if (rewardPhone) {
        try {
          await saveRewardAccount({
            restaurantSlug: restaurant.slug,
            phone: rewardPhone,
            countryCode: "+92",
            orderIds: [orderId],
            tableNumber,
          });
        } catch {
          /* The order is already saved. Points stay pending until rewards opens. */
        }
      }
      const confirm = new URLSearchParams();
      confirm.set("view", "confirm");
      if (isEditMode) confirm.set("updated", "1");
      if (data.reward?.name) confirm.set("applied", String(data.reward.name));
      if (data.rewardWarning) confirm.set("warn", "1");
      if (typeof data.pointsEarned === "number" && data.pointsEarned > 0) confirm.set("pts", String(data.pointsEarned));
      router.push(`${paths.order(orderId)}?${confirm.toString()}`);
    } catch {
      setError("Network error. You can try again. If the order already went through, this will open the same order.");
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  const detailParsed = detailItem ? resolveItemOptions(detailItem) : null;
  let detailQuote: { unitPrice: number; subtotal: number } | null = null;
  let detailError: string | null = null;
  if (detailItem) {
    try {
      const priced = priceRequestedLine(detailItem, {
        menuItemId: detailItem.id,
        quantity: detailQty,
        variant: detailVariant || null,
        addOns: detailAddOns,
        specialInstructions: detailInstructions,
      });
      detailQuote = { unitPrice: priced.unitPrice, subtotal: priced.subtotal };
    } catch (caught) {
      detailError = caught instanceof PricingError ? caught.message : "This item cannot be added.";
    }
  }

  return (
    <CustomerFrame
      slug={restaurant.slug}
      tableNumber={tableNumber}
      view={view}
      cartCount={cartCount}
      homeHref={paths.home}
      menuHref={paths.menu}
      cartHref={paths.cart}
      restaurantName={restaurant.name}
      onSearch={openSearch}
      service={{
        busy: serviceBusy,
        onWaiter: () => sendTableRequest("WAITER"),
        onBill: () => sendTableRequest("BILL"),
      }}
    >
      {view === "home" && (
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(19rem,0.85fr)] lg:items-start lg:gap-7">
          <section className="animate-fade-up relative min-h-[22rem] overflow-hidden rounded-[2rem] shadow-[var(--shadow)] sm:min-h-[28rem] lg:min-h-[34rem]">
            <CoffeeImage
              src={restaurant.coverImage || COFFEE.hero}
              alt={`${restaurant.name} dining`}
              className="absolute inset-0 h-full w-full object-cover"
              priority
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/10" />
            <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-4 sm:p-6">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--champagne)]/35 bg-[var(--navy)]/40 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-[var(--champagne)] backdrop-blur">
                <Sparkles className="h-3.5 w-3.5" aria-hidden /> Digital menu
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--champagne)]/35 bg-[var(--navy)]/40 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--champagne)] backdrop-blur">
                <MapPin className="h-3.5 w-3.5" aria-hidden /> Table {padTable(tableNumber)}
              </span>
            </div>
            <div className="relative flex h-full min-h-[22rem] flex-col justify-end p-5 text-white sm:min-h-[28rem] sm:p-8 lg:min-h-[34rem] lg:p-10">
              <p className="text-[10px] font-semibold uppercase tracking-[0.32em] text-white/75">Welcome to</p>
              <h1 className="menu-title mt-2 text-5xl text-white sm:text-7xl lg:text-8xl">{restaurant.name}</h1>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-white/85 sm:text-base">
                {restaurant.description || "We Cook With Passion."}
              </p>
              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                <button type="button" onClick={() => go("menu")} className="menu-btn menu-btn--inline">
                  Explore menu <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={openSearch}
                  className="menu-btn-secondary menu-btn--inline menu-btn--on-dark"
                >
                  <Search className="h-4 w-4" aria-hidden /> Search items
                </button>
              </div>
            </div>
          </section>

          <div className="grid min-w-0 gap-4">
            {spotlight && (
              <button
                type="button"
                onClick={() => go("item", { item: spotlight.id })}
                className="menu-card menu-card-hover group animate-fade-up overflow-hidden text-left"
                style={{ animationDelay: "80ms" }}
              >
                <div className="menu-media relative h-36 w-full sm:h-40">
                  <CoffeeImage
                    src={spotlight.imageUrl || COFFEE.hero}
                    alt={spotlight.name}
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
                  {itemBadge(spotlight) && (
                    <span className="menu-badge absolute left-3 top-3">{itemBadge(spotlight)}</span>
                  )}
                </div>
                <div className="p-4">
                  <span className="menu-eyebrow">Our signature</span>
                  <span className="mt-1.5 flex items-start justify-between gap-3">
                    <span className="font-display block text-xl leading-tight sm:text-2xl">{spotlight.name}</span>
                    <span className="shrink-0 rounded-full bg-[var(--gold-soft)] px-2.5 py-1 text-sm font-bold text-[var(--gold-bright)]">
                      {formatMoney(spotlight.price)}
                    </span>
                  </span>
                  <span className="mt-1.5 line-clamp-2 block text-xs leading-relaxed text-[var(--text-muted)]">
                    {spotlight.description}
                  </span>
                  <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-[var(--gold-bright)]">
                    View dish <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </span>
                </div>
              </button>
            )}

            {activeOrder && (activeOrder.status === "NEW" || activeOrder.status === "ACCEPTED") && (
              <Link
                href={`${paths.menu}&orderId=${encodeURIComponent(activeOrder.id)}&mode=edit`}
                className="menu-card menu-card-hover flex items-center justify-between gap-3 px-4 py-3.5 text-sm font-semibold text-[var(--gold-bright)]"
              >
                <span className="inline-flex items-center gap-2">
                  <ReceiptText className="h-4 w-4" aria-hidden /> Edit {activeOrder.orderNumber}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            )}

            <div className="menu-card animate-fade-up p-4" style={{ animationDelay: "140ms" }}>
              <div className="flex items-center justify-between gap-3">
                <span className="menu-eyebrow">At your table</span>
                <span className="menu-chip">Table {padTable(tableNumber)}</span>
              </div>
              <div className="mt-3 grid gap-2">
                <button
                  type="button"
                  disabled={serviceBusy !== null}
                  onClick={() => sendTableRequest("WAITER")}
                  className="flex min-h-12 items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-left text-sm font-medium transition-colors hover:border-[var(--gold)] disabled:opacity-60"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--gold-soft)] text-[var(--gold-bright)]">
                    <BellRing className="h-4 w-4" aria-hidden />
                  </span>
                  {serviceBusy === "WAITER" ? "Calling your waiter…" : "Call waiter"}
                </button>
                <button
                  type="button"
                  disabled={serviceBusy !== null}
                  onClick={() => sendTableRequest("BILL")}
                  className="flex min-h-12 items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-left text-sm font-medium transition-colors hover:border-[var(--gold)] disabled:opacity-60"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--gold-soft)] text-[var(--gold-bright)]">
                    <ReceiptText className="h-4 w-4" aria-hidden />
                  </span>
                  {serviceBusy === "BILL" ? "Requesting your bill…" : "Request bill"}
                </button>
              </div>
            </div>

            {rewardOffers.length > 0 && (
              <div className="menu-card animate-fade-up p-4" style={{ animationDelay: "200ms" }}>
                <div className="flex items-center justify-between gap-3">
                  <h2 className="flex items-center gap-2 font-display text-xl">
                    <Gift className="h-5 w-5 text-[var(--gold)]" aria-hidden />
                    Rewards
                  </h2>
                  <Link href={paths.rewards()} className="text-xs font-semibold text-[var(--gold-bright)] hover:underline">
                    View all
                  </Link>
                </div>
                <ul className="mt-3 grid gap-2">
                  {rewardOffers.slice(0, 3).map((reward) => (
                    <li key={reward.id} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">{reward.name}</span>
                      <span className="shrink-0 rounded-full bg-[var(--gold-soft)] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[var(--gold-bright)]">
                        {reward.pointsCost.toLocaleString()} pts
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="min-w-0 lg:col-span-2">
            {navCategories.length === 0 ? (
              <p className="text-sm text-[var(--text-muted)]">The menu is being updated. Please check again in a moment.</p>
            ) : (
              <section className="animate-fade-up" style={{ animationDelay: "160ms" }}>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <p className="menu-eyebrow">Browse the menu</p>
                    <h2 className="menu-title mt-1 text-2xl sm:text-3xl">What are you craving?</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => go("menu", { category: "all" })}
                    className="shrink-0 text-xs font-semibold text-[var(--gold-bright)] hover:underline"
                  >
                    Full menu
                  </button>
                </div>
                <div className="mt-3">
                  <CategoryScroller label="Food categories">
                    <button
                      type="button"
                      onClick={() => go("menu", { category: "all" })}
                      className="menu-card menu-card-hover group relative h-40 w-32 overflow-hidden text-left sm:h-44 sm:w-36"
                    >
                      <CoffeeImage
                        src={spotlight?.imageUrl || COFFEE.hero}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                      <span className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                      <span className="absolute inset-x-0 bottom-0 p-3 text-white">
                        <Coffee className="h-4 w-4" aria-hidden />
                        <span className="mt-1 block font-display text-lg leading-tight">Everything</span>
                        <span className="text-[10px] uppercase tracking-[0.16em] text-white/75">
                          {availableItems.length} dishes
                        </span>
                      </span>
                    </button>
                    {navCategories.map((category) => {
                      const preview = category.items.find((item) => item.available);
                      return (
                        <button
                          key={category.id}
                          type="button"
                          onClick={() => go("menu", { category: category.id })}
                          className="menu-card menu-card-hover group relative h-40 w-32 overflow-hidden text-left sm:h-44 sm:w-36"
                        >
                          <CoffeeImage
                            src={preview?.imageUrl || COFFEE.fallback}
                            alt=""
                            className="absolute inset-0 h-full w-full object-cover"
                          />
                          <span className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                          <span className="absolute inset-x-0 bottom-0 p-3 text-white">
                            <CategoryIcon name={category.name} className="h-4 w-4" />
                            <span className="mt-1 line-clamp-2 block font-display text-lg leading-tight">
                              {category.name}
                            </span>
                            <span className="text-[10px] uppercase tracking-[0.16em] text-white/75">
                              {category.items.filter((item) => item.available).length} items
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </CategoryScroller>
                </div>
              </section>
            )}
          </div>

          {featured.length > 0 && (
            <section className="min-w-0 lg:col-span-2">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="menu-eyebrow flex items-center gap-1.5">
                    <ChefHat className="h-3.5 w-3.5" aria-hidden /> Chef&apos;s picks
                  </p>
                  <h2 className="menu-title mt-1 text-2xl sm:text-3xl">Worth coming back for</h2>
                </div>
              </div>
              <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {featured.map((item) => (
                  <li key={item.id} className="min-w-0">
                    <button
                      type="button"
                      onClick={() => go("item", { item: item.id })}
                      className="menu-card menu-card-hover group block h-full w-full overflow-hidden text-left"
                    >
                      <span className="menu-media relative block aspect-[4/3] w-full">
                        <CoffeeImage
                          src={item.imageUrl || COFFEE.fallback}
                          alt={item.name}
                          className="h-full w-full object-cover"
                        />
                        {itemBadge(item) && <span className="menu-badge absolute left-2.5 top-2.5">{itemBadge(item)}</span>}
                      </span>
                      <span className="block p-3.5">
                        <span className="block truncate font-display text-lg leading-tight">{item.name}</span>
                        <span className="mt-1 block text-sm font-bold text-[var(--gold)]">
                          {formatMoney(item.price)}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {view === "menu" && (
        <div className="animate-fade-in">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <button
                type="button"
                onClick={() => go("home")}
                className="mb-2 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-[var(--gold-bright)]"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden /> Home
              </button>
              <p className="menu-eyebrow">The menu</p>
              <h1 className="menu-title mt-1 text-3xl sm:text-4xl">Crafted fresh.</h1>
              <p className="mt-1.5 max-w-lg text-sm text-[var(--text-muted)]">
                Search the full menu or browse by category. Every dish is prepared to order.
              </p>
            </div>
            <span className="menu-chip">
              <UtensilsCrossed className="h-3.5 w-3.5" aria-hidden /> {availableItems.length} dishes
            </span>
          </div>

          <div className="sticky-search sticky z-30 -mx-4 mt-4 border-y border-[var(--border)]/70 bg-[rgba(246,240,230,0.94)] px-4 py-2.5 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
            <div role="search" className="relative">
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-[1.15rem] w-[1.15rem] -translate-y-1/2 text-[var(--gold)]"
                aria-hidden
              />
              <input
                ref={searchRef}
                type="text"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                spellCheck={false}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    clearSearch();
                  }
                }}
                placeholder="Search Items"
                aria-label="Search Items"
                aria-controls="menu-results"
                className="menu-input menu-search"
              />
              {search && (
                <button type="button" onClick={clearSearch} className="menu-search-clear" aria-label="Clear search">
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )}
            </div>
            {!searching && (
              <div className="mt-2.5">
                <CategoryScroller label="Menu categories">
                  <button
                    type="button"
                    aria-pressed={activeCategory === "all"}
                    onClick={() => go("menu", { category: "all" })}
                    className={`min-h-9 rounded-full px-4 text-sm font-medium transition-colors ${
                      activeCategory === "all"
                        ? "menu-chip--active border border-transparent bg-[var(--navy)] text-[var(--champagne)]"
                        : "border border-[var(--border)] bg-[var(--bg-card)]/80 text-[var(--text-muted)] hover:border-[var(--gold)]"
                    }`}
                  >
                    All
                  </button>
                  {navCategories.map((category) => (
                    <button
                      key={category.id}
                      type="button"
                      aria-pressed={activeCategory === category.id}
                      onClick={() => go("menu", { category: category.id })}
                      className={`min-h-9 rounded-full px-4 text-sm font-medium transition-colors ${
                        activeCategory === category.id
                          ? "menu-chip--active border border-transparent bg-[var(--navy)] text-[var(--champagne)]"
                          : "border border-[var(--border)] bg-[var(--bg-card)]/80 text-[var(--text-muted)] hover:border-[var(--gold)]"
                      }`}
                    >
                      {category.name}
                    </button>
                  ))}
                </CategoryScroller>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2" aria-live="polite">
            <p className="text-sm text-[var(--text-muted)]" role="status">
              {searching ? (
                <>
                  <span className="font-semibold text-[var(--text)]">{visibleItems.length}</span>{" "}
                  {visibleItems.length === 1 ? "result" : "results"} for{" "}
                  <span className="font-medium text-[var(--text)]">&ldquo;{deferredSearch.trim()}&rdquo;</span>
                </>
              ) : (
                <>
                  <span className="font-semibold text-[var(--text)]">{visibleItems.length}</span> items
                </>
              )}
            </p>
            {searching ? (
              <button
                type="button"
                onClick={clearSearch}
                className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-card)]/70 px-3 text-xs font-semibold text-[var(--gold-bright)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden /> Clear search
              </button>
            ) : activeCategory !== "all" ? (
              <button
                type="button"
                onClick={() => go("menu", { category: "all" })}
                className="text-xs font-semibold text-[var(--gold-bright)] hover:underline"
              >
                Show all categories
              </button>
            ) : null}
          </div>

          <div id="menu-results">
            {visibleItems.length === 0 ? (
              <div className="menu-card mt-4 px-5 py-10 text-center sm:py-14">
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-soft)] text-[var(--gold-bright)]">
                  <SearchX className="h-7 w-7" aria-hidden />
                </span>
                <h2 className="menu-title mt-4 text-2xl">No items found</h2>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[var(--text-muted)]">
                  {searching ? (
                    <>
                      We couldn&apos;t find anything matching{" "}
                      <span className="font-medium text-[var(--text)]">&ldquo;{deferredSearch.trim()}&rdquo;</span>. Try a
                      different dish, drink, or category.
                    </>
                  ) : (
                    "There are no items in this category right now."
                  )}
                </p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {searching && (
                    <button type="button" onClick={clearSearch} className="menu-btn menu-btn--inline">
                      <X className="h-4 w-4" aria-hidden /> Clear search
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      go("menu", { category: "all" });
                    }}
                    className="menu-btn-secondary menu-btn--inline"
                  >
                    View full menu
                  </button>
                </div>
              </div>
            ) : (
              <ul className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {visibleItems.map((item, index) => {
                  const badge = itemBadge(item);
                  const categoryName = itemCategoryNames.get(item.id);
                  return (
                    <li
                      key={item.id}
                      className="min-w-0 animate-fade-up"
                      style={{ animationDelay: `${Math.min(index * 35, 280)}ms` }}
                    >
                      <article className="menu-card menu-card-hover group flex h-full items-stretch gap-3 p-2.5 md:block md:p-0">
                        <button
                          type="button"
                          onClick={() => go("item", { item: item.id })}
                          className="menu-media relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl md:aspect-[4/3] md:h-auto md:w-full md:rounded-none"
                          aria-label={`View ${item.name}`}
                        >
                          <CoffeeImage
                            src={item.imageUrl || COFFEE.fallback}
                            alt={item.name}
                            className="h-full w-full object-cover"
                          />
                          {badge && (
                            <span className="menu-badge absolute left-2 top-2 max-w-[calc(100%-1rem)] truncate">
                              {badge}
                            </span>
                          )}
                        </button>
                        <div className="flex min-w-0 flex-1 flex-col px-0.5 md:p-4">
                          <button
                            type="button"
                            onClick={() => go("item", { item: item.id })}
                            className="min-w-0 text-left"
                          >
                            {searching && categoryName && (
                              <span className="menu-eyebrow block truncate">{categoryName}</span>
                            )}
                            <span className="mt-0.5 line-clamp-2 block font-display text-lg leading-snug">
                              {item.name}
                            </span>
                            <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-[var(--text-muted)]">
                              {item.description}
                            </span>
                          </button>
                          <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                            <span className="text-sm font-bold text-[var(--gold)]">
                              {formatMoney(item.price)}
                            </span>
                            <button
                              type="button"
                              onClick={() => go("item", { item: item.id })}
                              className="inline-flex min-h-9 items-center gap-1 rounded-full bg-[var(--navy)] px-3 text-[11px] font-bold uppercase tracking-wide text-[var(--champagne)] transition hover:bg-[#123052]"
                              aria-label={`Add ${item.name}`}
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden /> Add
                            </button>
                          </div>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {view === "item" && (
        <section className="animate-fade-in">
          {!detailItem || !detailParsed ? (
            <div className="menu-card mx-auto max-w-md p-8 text-center">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-soft)] text-[var(--gold-bright)]">
                <UtensilsCrossed className="h-7 w-7" aria-hidden />
              </span>
              <h1 className="menu-title mt-4 text-3xl">Item unavailable</h1>
              <p className="mt-2 text-sm text-[var(--text-muted)]">This product is not on the menu right now.</p>
              <button type="button" className="menu-btn mt-5" onClick={() => go("menu")}>
                Back to Menu
              </button>
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start lg:gap-8">
              <div className="relative lg:sticky lg:top-28">
                <button
                  type="button"
                  onClick={() => go("menu")}
                  className="mb-3 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-[var(--gold-bright)] lg:hidden"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden /> Menu
                </button>
                <div className="menu-media relative overflow-hidden rounded-[1.75rem] shadow-[var(--shadow)]">
                  <CoffeeImage
                    src={detailItem.imageUrl || COFFEE.latte}
                    alt={detailItem.name}
                    className="aspect-[4/3] h-auto max-h-[30rem] w-full object-cover"
                    priority
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent" />
                  {itemBadge(detailItem) && (
                    <span className="menu-badge absolute left-3 top-3">{itemBadge(detailItem)}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => go("menu")}
                    className="absolute right-3 top-3 hidden min-h-10 items-center gap-1 rounded-full bg-[var(--bg-card)]/90 px-3.5 text-sm font-semibold text-[var(--text)] backdrop-blur lg:inline-flex"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden /> Menu
                  </button>
                </div>
              </div>

              <div className="min-w-0">
                <p className="menu-eyebrow">{itemCategoryNames.get(detailItem.id) ?? "From the kitchen"}</p>
                <h1 className="menu-title mt-1.5 text-3xl sm:text-4xl">{detailItem.name}</h1>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">{detailItem.description}</p>
                <p className="mt-4 text-2xl font-bold text-[var(--gold-bright)]">
                  {formatMoney(detailQuote?.unitPrice ?? detailItem.price)}
                </p>

                {detailParsed.variants.length > 0 && (
                  <fieldset className="mt-6">
                    <legend className="text-sm font-semibold">Choose a size</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {detailParsed.variants.map((variant) => (
                        <button
                          key={variant.name}
                          type="button"
                          aria-pressed={detailVariant === variant.name}
                          onClick={() => setDetailVariant(variant.name)}
                          className={`min-h-11 rounded-full border px-4 text-sm font-medium transition-colors ${
                            detailVariant === variant.name
                              ? "border-[var(--gold)] bg-[var(--gold)] text-[#fffaf3]"
                              : "border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--gold)]"
                          }`}
                        >
                          {variant.name}
                          {variant.priceAdj > 0 ? ` · +${formatMoney(variant.priceAdj)}` : ""}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                )}

                {detailParsed.addOns.length > 0 && (
                  <fieldset className="mt-6">
                    <legend className="text-sm font-semibold">Add-ons</legend>
                    <div className="mt-2 grid gap-2">
                      {detailParsed.addOns.map((addOn) => (
                        <label
                          key={addOn.name}
                          className={`flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-2xl border px-3 transition-colors ${
                            detailAddOns.includes(addOn.name)
                              ? "border-[var(--gold)] bg-[var(--gold-soft)]"
                              : "border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--gold)]"
                          }`}
                        >
                          <span className="flex items-center gap-3 text-sm font-medium">
                            <input
                              type="checkbox"
                              checked={detailAddOns.includes(addOn.name)}
                              onChange={(event) =>
                                setDetailAddOns((current) =>
                                  event.target.checked
                                    ? [...current, addOn.name]
                                    : current.filter((name) => name !== addOn.name)
                                )
                              }
                              className="h-4 w-4 accent-[var(--gold)]"
                            />
                            {addOn.name}
                          </span>
                          <span className="text-sm font-semibold text-[var(--gold-bright)]">
                            +{formatMoney(addOn.price)}
                          </span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )}

                <label className="mt-6 block text-sm font-semibold">
                  Special instructions
                  <span className="ml-1 font-normal text-[var(--text-dim)]">(optional)</span>
                  <textarea
                    value={detailInstructions}
                    onChange={(event) => setDetailInstructions(event.target.value)}
                    maxLength={240}
                    rows={3}
                    placeholder="e.g. Less sugar, extra ice…"
                    className="menu-input mt-2 font-normal"
                  />
                </label>

                <div className="mt-6 flex items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] p-2.5">
                  <span className="pl-1 text-sm font-medium">Quantity</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-card)] transition-colors hover:border-[var(--gold)]"
                      onClick={() => setDetailQty((qty) => Math.max(1, qty - 1))}
                    >
                      <Minus className="h-4 w-4" aria-hidden />
                    </button>
                    <span className="w-8 text-center text-lg font-semibold tabular-nums" aria-live="polite">
                      {detailQty}
                    </span>
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[var(--gold)] text-[#fffaf3] transition-colors hover:bg-[var(--gold-bright)]"
                      onClick={() => setDetailQty((qty) => Math.min(99, qty + 1))}
                    >
                      <Plus className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                </div>

                {detailError && <p className="mt-3 text-sm text-[var(--danger)]">{detailError}</p>}
                <button type="button" className="menu-btn mt-5" disabled={!detailQuote} onClick={addCurrentItem}>
                  Add to Cart{detailQuote ? ` · ${formatMoney(detailQuote.subtotal)}` : ""}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {view === "cart" && (
        <section className="animate-fade-in">
          <button
            type="button"
            onClick={() => go("menu")}
            className="mb-2 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-[var(--gold-bright)]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden /> Menu
          </button>
          <p className="menu-eyebrow">Your selection</p>
          <h1 className="menu-title mt-1 text-3xl sm:text-4xl">Your cart</h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            {cartCount > 0
              ? `${cartCount} ${cartCount === 1 ? "item" : "items"} ready for the kitchen.`
              : "Nothing here yet."}
          </p>

          {cart.length === 0 ? (
            <div className="menu-card mt-5 px-5 py-12 text-center">
              <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-soft)] text-[var(--gold-bright)]">
                <ShoppingBag className="h-7 w-7" aria-hidden />
              </span>
              <h2 className="menu-title mt-4 text-2xl">Your cart is empty</h2>
              <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--text-muted)]">
                Browse the menu and add a dish to get started.
              </p>
              <button type="button" className="menu-btn mt-5" onClick={() => go("menu")}>
                Explore the menu <ArrowRight className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ) : (
            <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,21rem)] lg:items-start">
              <ul className="grid min-w-0 gap-3">
                {cart.map((line) => (
                  <li key={line.key} className="menu-card flex gap-3 p-3 sm:p-4">
                    <CoffeeImage
                      src={line.imageUrl}
                      alt=""
                      className="h-20 w-20 shrink-0 rounded-2xl object-cover sm:h-24 sm:w-24"
                    />
                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-display text-lg leading-snug">{cartTitle(line.name)}</p>
                          {cartOptions(line) && (
                            <p className="mt-0.5 text-xs leading-relaxed text-[var(--text-muted)]">{cartOptions(line)}</p>
                          )}
                        </div>
                        <p className="shrink-0 text-sm font-bold tabular-nums text-[var(--gold-bright)]">
                          {formatMoney(line.unitPrice * line.quantity)}
                        </p>
                      </div>
                      <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                        <button
                          type="button"
                          aria-label={`Decrease ${line.name}`}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-card)] transition-colors hover:border-[var(--gold)]"
                          onClick={() => saveCart((current) => changeLineQty(current, line.key, line.quantity - 1))}
                        >
                          <Minus className="h-4 w-4" aria-hidden />
                        </button>
                        <span className="w-6 text-center text-sm font-semibold tabular-nums" aria-live="polite">
                          {line.quantity}
                        </span>
                        <button
                          type="button"
                          aria-label={`Increase ${line.name}`}
                          className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-card)] transition-colors hover:border-[var(--gold)]"
                          onClick={() => saveCart((current) => changeLineQty(current, line.key, line.quantity + 1))}
                        >
                          <Plus className="h-4 w-4" aria-hidden />
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${line.name}`}
                          className="ml-auto inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--danger)] transition-colors hover:bg-red-50"
                          onClick={() => saveCart((current) => changeLineQty(current, line.key, 0))}
                        >
                          <Trash2 className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <aside className="menu-card h-fit p-5 lg:sticky lg:top-28">
                <p className="menu-eyebrow">Order summary</p>
                <h2 className="menu-title mt-1 text-2xl">Almost there</h2>
                <div className="mt-4">
                  <TotalRows quote={quote} />
                </div>
                <button type="button" className="menu-btn mt-5" onClick={() => go("checkout")}>
                  Proceed to Checkout <ArrowRight className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => go("menu")}
                  className="mt-2 w-full text-center text-xs font-semibold text-[var(--gold-bright)] hover:underline"
                >
                  Add more items
                </button>
              </aside>
            </div>
          )}
        </section>
      )}

      {view === "checkout" && (
        <section className="animate-fade-in">
          <button
            type="button"
            onClick={() => go("cart")}
            className="mb-2 inline-flex min-h-9 items-center gap-1 text-sm font-medium text-[var(--gold-bright)]"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden /> Cart
          </button>
          <p className="menu-eyebrow">Final step</p>
          <h1 className="menu-title mt-1 text-3xl sm:text-4xl">{isEditMode ? "Update your order" : "Checkout"}</h1>
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            Contact details are optional. Payment is taken at the café.
          </p>

          {cart.length === 0 ? (
            <div className="menu-card mt-5 px-5 py-12 text-center">
              <h2 className="menu-title text-2xl">Nothing to check out</h2>
              <p className="mt-2 text-sm text-[var(--text-muted)]">Add something from the menu first.</p>
              <button type="button" className="menu-btn mt-5" onClick={() => go("menu")}>
                Back to Menu
              </button>
            </div>
          ) : (
            <form
              className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,23rem)] lg:items-start"
              onSubmit={(event) => {
                event.preventDefault();
                void placeOrder();
              }}
            >
              <div className="grid min-w-0 gap-4">
                <div className="menu-card p-4 sm:p-5">
                  <h2 className="menu-title text-xl">Your details</h2>
                  <div className="mt-3 grid gap-3">
                    <label className="text-sm font-medium">
                      Full name <span className="font-normal text-[var(--text-dim)]">(optional)</span>
                      <input
                        value={customerName}
                        onChange={(event) => setCustomerName(event.target.value)}
                        maxLength={100}
                        autoComplete="name"
                        placeholder="Your name"
                        className="menu-input mt-1.5"
                      />
                    </label>
                    <label className="text-sm font-medium">
                      Phone number <span className="font-normal text-[var(--text-dim)]">(optional)</span>
                      <input
                        value={customerPhone}
                        onChange={(event) => setCustomerPhone(event.target.value)}
                        maxLength={30}
                        autoComplete="tel"
                        inputMode="tel"
                        placeholder="Your phone"
                        className="menu-input mt-1.5"
                      />
                    </label>
                  </div>
                </div>

                <div className="menu-card p-4 sm:p-5">
                  <h2 className="menu-title text-xl">How are you dining?</h2>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {(
                      [
                        ["DINE_IN", "Dine-in"],
                        ["TAKE_AWAY", "Takeaway"],
                      ] as const
                    ).map(([value, label]) => (
                      <label
                        key={value}
                        className={`flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-full border text-sm font-medium transition-colors ${
                          orderType === value
                            ? "border-[var(--gold)] bg-[var(--gold)] text-[#fffaf3]"
                            : "border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--gold)]"
                        }`}
                      >
                        <input
                          type="radio"
                          name="orderType"
                          value={value}
                          checked={orderType === value}
                          onChange={() => setOrderType(value)}
                          className="sr-only"
                        />
                        {value === "TAKE_AWAY" && <Heart className="h-4 w-4" aria-hidden />}
                        {label}
                      </label>
                    ))}
                  </div>
                  {orderType === "DINE_IN" ? (
                    <div className="mt-3">
                      <label className="text-sm font-medium">
                        Table
                        <select
                          className="menu-input mt-1.5"
                          value={String(tableNumber)}
                          aria-label="Table"
                          onChange={() => undefined}
                        >
                          <option value={String(tableNumber)}>Table {padTable(tableNumber)}</option>
                        </select>
                      </label>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs leading-relaxed text-[var(--text-muted)]">
                      Takeaway from the table {padTable(tableNumber)} menu. The café still receives the table so they
                      can find your order.
                    </p>
                  )}
                </div>

                <div className="menu-card p-4 sm:p-5">
                  <h2 className="menu-title text-xl">Payment method</h2>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {PAYMENT_METHODS.map((method) => (
                      <label
                        key={method.id}
                        className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border px-3 text-sm font-medium transition-colors ${
                          paymentMethod === method.id
                            ? "border-[var(--gold)] bg-[var(--gold-soft)]"
                            : "border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--gold)]"
                        }`}
                      >
                        <input
                          type="radio"
                          name="paymentMethod"
                          value={method.id}
                          checked={paymentMethod === method.id}
                          onChange={() => setPaymentMethod(method.id)}
                          className="h-4 w-4 accent-[var(--gold)]"
                        />
                        {method.label}
                      </label>
                    ))}
                  </div>
                  <p className="mt-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
                    This choice is sent with the order. Payment is taken at the café and is not charged in the app.
                  </p>
                </div>

                {!isEditMode && (
                  <div className="menu-card p-4 sm:p-5">
                    <h2 className="menu-title flex items-center gap-2 text-xl">
                      <Gift className="h-5 w-5 text-[var(--gold)]" aria-hidden /> Café Foodizo Rewards
                    </h2>
                    {rewardsChecking ? (
                      <p className="mt-3 flex items-center gap-2 text-sm text-[var(--text-muted)]">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Checking your rewards…
                      </p>
                    ) : checkoutRewards?.found ? (
                      <div className="mt-3 grid gap-2">
                        <p className="text-sm text-[var(--text-muted)]">
                          You have{" "}
                          <span className="font-semibold text-[var(--text)]">
                            {rewardPoints.toLocaleString()} points
                          </span>
                          .
                          {rewardChoices.length === 0
                            ? " No rewards you can use on this order right now."
                            : " Apply one to this order:"}
                        </p>
                        {rewardChoices.map(({ reward, check }) => {
                          const selected = selectedRewardId === reward.id;
                          return (
                            <button
                              key={reward.id}
                              type="button"
                              ref={(el) => {
                                rewardCardRefs.current.set(reward.id, el);
                              }}
                              aria-pressed={selected}
                              aria-disabled={!check.eligible}
                              onClick={() => {
                                if (check.eligible) {
                                  setSelectedRewardId(reward.id);
                                  return;
                                }
                                // Ineligible cards stay clickable but visibly react so the
                                // reason under the card reads as the explanation, not a dead control.
                                rewardCardRefs.current
                                  .get(reward.id)
                                  ?.animate(
                                    [
                                      { transform: "translateX(0)" },
                                      { transform: "translateX(-4px)" },
                                      { transform: "translateX(4px)" },
                                      { transform: "translateX(0)" },
                                    ],
                                    { duration: 280, easing: "ease-in-out" }
                                  );
                              }}
                              className={`flex min-h-12 w-full items-center gap-3 rounded-2xl border px-3 text-left text-sm transition-colors ${
                                selected
                                  ? "border-[var(--gold)] bg-[var(--gold-soft)]"
                                  : check.eligible
                                    ? "border-[var(--border)] bg-[var(--bg-card)] hover:border-[var(--gold)]"
                                    : "border-[var(--border)] bg-[var(--bg-card)] opacity-60"
                              }`}
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block font-medium">{reward.name}</span>
                                <span className="mt-0.5 block text-xs text-[var(--text-muted)]">
                                  {reward.pointsCost.toLocaleString()} points · {describeRewardValue(reward)}
                                  {check.eligible
                                    ? ` · saves ${formatMoney(check.discount)}`
                                    : ` · ${check.reason ?? "Not applicable to this order"}`}
                                </span>
                              </span>
                              {selected ? (
                                <Check className="h-4 w-4 shrink-0 text-[var(--gold-bright)]" aria-hidden />
                              ) : (
                                <span
                                  className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                                    check.eligible
                                      ? "border-[var(--gold)] text-[var(--gold-bright)]"
                                      : "border-[var(--border)] text-[var(--text-muted)]"
                                  }`}
                                >
                                  {check.eligible ? "Eligible" : "Locked"}
                                </span>
                              )}
                            </button>
                          );
                        })}
                        {selectedRewardChoice && (
                          <button
                            type="button"
                            onClick={() => setSelectedRewardId(null)}
                            className="justify-self-start text-xs font-semibold text-[var(--gold-bright)] hover:underline"
                          >
                            Remove reward
                          </button>
                        )}
                      </div>
                    ) : customerPhone.trim().length >= 6 ? (
                      <p className="mt-3 text-sm text-[var(--text-muted)]">
                        This number isn&apos;t on Café Foodizo Rewards yet.{" "}
                        <Link href={paths.rewardsJoin()} className="font-semibold text-[var(--gold-bright)] hover:underline">
                          Create an account
                        </Link>{" "}
                        to earn points on this order.
                      </p>
                    ) : (
                      <p className="mt-3 text-sm text-[var(--text-muted)]">
                        Add your phone number above to check your points and apply rewards.
                      </p>
                    )}
                  </div>
                )}
              </div>

              <aside className="menu-card h-fit p-5 lg:sticky lg:top-28">
                <h2 className="menu-title text-2xl">Order summary</h2>
                <ul className="mt-3 grid gap-2 text-sm">
                  {cart.map((line) => (
                    <li key={line.key} className="flex justify-between gap-3">
                      <span className="min-w-0">
                        <span className="font-medium text-[var(--gold-bright)]">{line.quantity}×</span>{" "}
                        {cartTitle(line.name)}
                      </span>
                      <span className="shrink-0 tabular-nums">{formatMoney(line.unitPrice * line.quantity)}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 border-t border-[var(--border)] pt-4">
                  <TotalRows
                    quote={checkoutQuote}
                    originalLabel="Original amount"
                    discountLabel={
                      selectedRewardChoice
                        ? `Rewards discount · ${describeRewardValue(selectedRewardChoice.reward)}`
                        : "Rewards discount"
                    }
                    totalLabel="Final payable amount"
                  />
                </div>
                {error && (
                  <p
                    role="alert"
                    className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-[var(--danger)]"
                  >
                    {error}
                  </p>
                )}
                <button
                  type="submit"
                  className="menu-btn mt-4"
                  disabled={submitting || !cart.length || !paymentMethod || !cartReady}
                >
                  {submitting
                    ? isEditMode
                      ? "Updating order…"
                      : "Placing order…"
                    : `${isEditMode ? "Update order" : "Place Order"} · ${formatMoney(
                        isEditMode ? quote.total : checkoutQuote.total
                      )}`}
                </button>
              </aside>
            </form>
          )}
        </section>
      )}

      {cartCount > 0 && (view === "home" || view === "menu") && (
        <div className="sticky bottom-[calc(5.75rem+env(safe-area-inset-bottom))] z-30 mx-auto mt-5 w-full max-w-md px-1 sm:max-w-lg lg:bottom-4">
          <button type="button" onClick={() => go("cart")} className="menu-btn shadow-lg">
            <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-white/15 px-1.5 text-xs font-bold">
              {cartCount}
            </span>
            {formatMoney(quote.total)} · View Cart
            <ArrowRight className="h-4 w-4" aria-hidden />
          </button>
        </div>
      )}

      {toast && (
        <div
          role="status"
          className="fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-1/2 z-50 max-w-[calc(100vw-2rem)] -translate-x-1/2 truncate rounded-full bg-[var(--text)] px-4 py-2.5 text-sm font-medium text-[#fffaf3] shadow-lg lg:bottom-6"
        >
          {toast}
        </div>
      )}
    </CustomerFrame>
  );
}

function TotalRows({
  quote,
  originalLabel = "Subtotal",
  discountLabel = "Rewards discount",
  totalLabel = "Total",
}: {
  quote: { subtotal: number; tax: number; total: number; taxRate: number; discount?: number };
  originalLabel?: string;
  discountLabel?: string;
  totalLabel?: string;
}) {
  return (
    <dl className="grid gap-2 text-sm">
      <div className="flex justify-between gap-3">
        <dt className="text-[var(--text-muted)]">{originalLabel}</dt>
        <dd className="font-medium tabular-nums">{formatMoney(quote.subtotal)}</dd>
      </div>
      {quote.discount ? (
        <div className="flex justify-between gap-3 text-[var(--gold-bright)]">
          <dt className="font-semibold">{discountLabel}</dt>
          <dd className="font-semibold tabular-nums">−{formatMoney(quote.discount)}</dd>
        </div>
      ) : null}
      <div className="flex justify-between gap-3">
        <dt className="text-[var(--text-muted)]">Tax ({Math.round(quote.taxRate * 100)}%)</dt>
        <dd className="tabular-nums">{formatMoney(quote.tax)}</dd>
      </div>
      <div className="flex justify-between gap-3 border-t border-[var(--border)] pt-2 text-base font-semibold">
        <dt>{totalLabel}</dt>
        <dd className="tabular-nums">{formatMoney(quote.total)}</dd>
      </div>
    </dl>
  );
}
