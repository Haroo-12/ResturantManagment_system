import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { get, set } from "idb-keyval";
import {
  LayoutGrid,
  Minus,
  Plus,
  Printer,
  Receipt,
  Search,
  ShoppingCart,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import PageHeader from "../AdminPagesComponents/PageHeader";
import Modal from "../AdminPagesComponents/Modal";
import { calcOrderTotals, formatPKR } from "../Arrays/Mockdata";
import { supabase } from "../supabas.js";
import {
  POS_ORDERS,
  POS_EVENT,
  isPending,
  saveLocalOrder,
  startAutoSync,
  syncPendingOrders,
} from "../Logic/posSync.js";
import {
  aggregateSessionBill,
  closeSessionWithPayment,
  fetchSessionDetails,
  fetchSessionOrders,
  formatKotNumber,
  formatTableLabel,
  submitSessionOrderAndKot,
} from "../Logic/tableSessionOrders.js";

const MENU_CACHE = "pos-menu-cache";

const orderTypes = [
  { id: "dine-in", label: "Dine-in" },
  { id: "takeaway", label: "Takeaway" },
  { id: "walk-in", label: "Walk-in" },
];

const shortSessionId = (id) => (id ? String(id).slice(0, 8).toUpperCase() : "");

const getPriceVariants = (item, categoryName) => {
  const variants = [];

  if (item.hot_price != null) {
    variants.push({
      id: `${item.id}-hot`,
      menuItemId: item.id,
      name: item.name,
      option: "Hot",
      category: categoryName,
      price: Number(item.hot_price),
      cost: Number(item.cost || 0),
      available: item.is_available,
    });
  }

  if (item.iced_price != null) {
    variants.push({
      id: `${item.id}-iced`,
      menuItemId: item.id,
      name: item.name,
      option: "Iced",
      category: categoryName,
      price: Number(item.iced_price),
      cost: Number(item.cost || 0),
      available: item.is_available,
    });
  }

  if (!variants.length && item.price != null) {
    variants.push({
      id: String(item.id),
      menuItemId: item.id,
      name: item.name,
      option: item.option || "",
      category: categoryName,
      price: Number(item.price),
      cost: Number(item.cost || 0),
      available: item.is_available ?? item.available ?? true,
    });
  }

  return variants;
};

export default function POS({
  items = [],
  onCheckout,
  tableContext = null,
  onOpenTableManagement,
  onSessionClosed,
  onKotSent,
}) {
  const [menu, setMenu] = useState([]);
  const [categories, setCategories] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [offline, setOffline] = useState(!navigator.onLine);

  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [cart, setCart] = useState([]);
  const [orderType, setOrderType] = useState(tableContext?.sessionId ? "dine-in" : "takeaway");
  const [customerName, setCustomerName] = useState("");
  const [discount, setDiscount] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState("cod");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [localOrders, setLocalOrders] = useState([]);

  // Active Supabase table session state (from Table Management)
  const activeSessionId = tableContext?.sessionId || null;
  const activeTableLabel = tableContext
    ? formatTableLabel(tableContext.floorName, tableContext.tableName)
    : "";
  const [sessionOrders, setSessionOrders] = useState([]);
  const [sessionKotTickets, setSessionKotTickets] = useState([]);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [closingSession, setClosingSession] = useState(false);
  const [printTicketData, setPrintTicketData] = useState(null);
  const [finalReceiptData, setFinalReceiptData] = useState(null);
  const [finalReceiptPrinted, setFinalReceiptPrinted] = useState(false);

  const loadSessionData = useCallback(async (sessionId) => {
    if (!sessionId || !navigator.onLine) {
      setSessionOrders([]);
      setSessionKotTickets([]);
      return;
    }

    setSessionLoading(true);
    try {
      const { orders: sOrders, kotTickets } = await fetchSessionDetails(sessionId);
      setSessionOrders(sOrders);
      setSessionKotTickets(kotTickets);
    } catch (error) {
      console.error("Could not load table session orders:", error);
      setNotice("Could not load existing orders for this table session.");
    } finally {
      setSessionLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (activeSessionId) {
        setOrderType("dine-in");
        setCart([]);
        loadSessionData(activeSessionId);
      } else {
        setSessionOrders([]);
        setSessionKotTickets([]);
      }
    }, 0);

    return () => window.clearTimeout(timer);
  }, [activeSessionId, loadSessionData]);

  useEffect(() => {
    const handleAfterPrint = () => setPrintTicketData(null);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  const loadMenu = useCallback(async () => {
    setMenuLoading(true);

    // Cached menu is immediately available when offline or loading.
    try {
      const cached = await get(MENU_CACHE);
      if (Array.isArray(cached)) setMenu(cached);
    } catch (error) {
      console.error("Could not read cached POS menu:", error);
    }

    if (!navigator.onLine) {
      setMenuLoading(false);
      return;
    }

    try {
      const [{ data: categoryRows, error: categoryError }, { data: menuRows, error: menuError }] =
        await Promise.all([
          supabase.from("categories").select("id,name,is_active"),
          supabase
            .from("menu_items")
            .select("id,category_id,name,hot_price,iced_price,cost,is_available")
            .eq("is_available", true),
        ]);

      if (categoryError) throw categoryError;
      if (menuError) throw menuError;

      const activeCategories = (categoryRows || []).filter(
        (item) => item.is_active !== false
      );

      const formatted = (menuRows || []).flatMap((item) => {
        const matchingCategory = activeCategories.find(
          (cat) => String(cat.id) === String(item.category_id)
        );

        if (!matchingCategory || item.is_available === false) return [];

        return getPriceVariants(item, matchingCategory.name);
      });

      setCategories(activeCategories);
      setMenu(formatted);
      await set(MENU_CACHE, formatted);
    } catch (error) {
      console.error("POS menu refresh failed:", error);
      setNotice("Menu refresh failed. Showing the last cached menu if available.");
    } finally {
      setMenuLoading(false);
    }
  }, []);

  const loadLocalOrders = useCallback(async () => {
    try {
      const saved = (await get(POS_ORDERS)) || [];
      setLocalOrders(saved);
    } catch (error) {
      console.error("Could not load local POS orders:", error);
    }
  }, []);

  useEffect(() => {
    loadMenu();
    loadLocalOrders();

    // Sync pending orders now, when internet returns, and every 30 seconds.
    const stopSync = startAutoSync();

    const updateConnection = () => {
      setOffline(!navigator.onLine);
      if (navigator.onLine) loadMenu();
    };

    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    // The sync module fires this event whenever local orders change.
    window.addEventListener(POS_EVENT, loadLocalOrders);

    return () => {
      stopSync();
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
      window.removeEventListener(POS_EVENT, loadLocalOrders);
    };
  }, [loadMenu, loadLocalOrders]);

  const pendingCount = useMemo(
    () => localOrders.filter((order) => order.source === "pos" && isPending(order)).length,
    [localOrders]
  );

  // Remove synced orders from local state when they are removed from IndexedDB
  useEffect(() => {
    const handleSyncedRemoval = () => {
      setLocalOrders((prev) => prev.filter((order) => !order.itemsSynced || order.billOpen));
    };

    window.addEventListener(POS_EVENT, handleSyncedRemoval);
    return () => window.removeEventListener(POS_EVENT, handleSyncedRemoval);
  }, []);

  const available = useMemo(
    () => (menu.length ? menu : items).filter((item) => item.available !== false),
    [menu, items]
  );

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();

    return available.filter((item) => {
      const matchesQuery = !term || item.name.toLowerCase().includes(term);
      const matchesCategory = category === "all" || item.category === category;
      return matchesQuery && matchesCategory;
    });
  }, [available, query, category]);

  // No tax on top: menu prices are final, same as the website checkout
  // (grandTotal = sum of price*qty). Tax rate 0 keeps total = subtotal - discount.
  const totals = calcOrderTotals(cart, discount, 0);

  const addItem = (item) => {
    setCart((previous) => {
      const existing = previous.find((row) => String(row.id) === String(item.id));

      if (existing) {
        return previous.map((row) =>
          String(row.id) === String(item.id)
            ? { ...row, qty: row.qty + 1 }
            : row
        );
      }

      return [...previous, { ...item, qty: 1, printedQty: 0 }];
    });
  };

  const updateQty = (id, delta) => {
    setCart((previous) =>
      previous
        .map((row) =>
          String(row.id) === String(id)
            ? { ...row, qty: row.qty + delta }
            : row
        )
        .filter((row) => row.qty > 0)
    );
  };

  const resetTicket = () => {
    setCart([]);
    setCustomerName("");
    setDiscount(0);
  };

  const sessionBill = useMemo(
    () => aggregateSessionBill(sessionOrders),
    [sessionOrders]
  );

  useEffect(() => {
    if (!printTicketData) return;

    let innerRaf = 0;
    let timeoutId = 0;
    const outerRaf = window.requestAnimationFrame(() => {
      innerRaf = window.requestAnimationFrame(() => {
        timeoutId = window.setTimeout(() => {
          try {
            window.print();
          } catch (err) {
            console.error("Print dialog failed:", err);
            setNotice("Print failed. You can retry printing the final receipt.");
          }
        }, 50);
      });
    });

    return () => {
      window.cancelAnimationFrame(outerRaf);
      window.cancelAnimationFrame(innerRaf);
      window.clearTimeout(timeoutId);
    };
  }, [printTicketData]);

  const handlePrintFinalReceipt = () => {
    if (!finalReceiptData || finalReceiptPrinted) return;
    setFinalReceiptPrinted(true);
    setPrintTicketData(finalReceiptData);
  };

  // Dine-in with active session -> creates a NEW order + sequential KOT (ONLY new items).
  // Takeaway / Walk-in -> preserves exact existing offline-first checkout flow.
  const checkout = async () => {
    if (!cart.length) return;

    // 1) Dine-in with an active Table Management session
    if (orderType === "dine-in") {
      if (submitting) return;
      if (!activeSessionId) {
        setNotice("Please select a table from Table Management first.");
        setConfirmOpen(false);
        return;
      }

      if (!navigator.onLine) {
        setNotice("You are offline. Connect to the internet to submit table orders and KOT.");
        setConfirmOpen(false);
        return;
      }

      setSubmitting(true);
      try {
        const result = await submitSessionOrderAndKot({
          tableContext,
          items: cart,
          customerName,
          paymentMethod,
          total: totals.total,
        });

        await loadSessionData(activeSessionId);
        window.dispatchEvent(new Event(POS_EVENT));
        setConfirmOpen(false);
        setCart([]);
        setDiscount(0);

        if (result.kotWarning) {
          setNotice(result.kotWarning);
        } else {
          const kotLabel = formatKotNumber(result.kotTicket.kot_number);
          setNotice(
            `KOT #${kotLabel} saved and sent to Kitchen Printing for ${activeTableLabel} (Order #${result.order.id}).`
          );
          onKotSent?.(result.order.id);
        }
      } catch (error) {
        console.error("Failed to submit dine-in order and KOT:", error);
        setNotice(error.message || "Order could not be saved. Please try again.");
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // 2) Takeaway / Walk-in (unchanged existing offline-first flow)
    const now = new Date().toISOString();
    const localId = `POS-${Date.now()}`;

    const nextItems = cart.map((item) => ({
      ...item,
      printedQty: 0,
    }));

    const order = {
      localId,
      displayId: `#${localId}`,
      customerName: customerName.trim(),
      phone: "",
      type: orderType,
      table: "—",
      paymentMethod,
      items: nextItems,
      subtotal: totals.subtotal,
      discount: totals.discount,
      tax: totals.tax,
      total: totals.total,
      status: "pending",
      source: "pos",
      billOpen: false,
      createdAt: now,
      updatedAt: now,
      syncStatus: "pending",
      supabaseId: null,
    };

    try {
      await saveLocalOrder(order);

      let synced = false;
      if (navigator.onLine) {
        await syncPendingOrders();
        const saved = ((await get(POS_ORDERS)) || []).find(
          (row) => row.localId === localId
        );
        synced = Boolean(saved?.supabaseId) && saved?.itemsSynced !== false;
      }

      if (synced) {
        setNotice(`POS order ${order.displayId} saved and synced to Supabase.`);
      } else {
        setNotice(
          `POS order ${order.displayId} saved on this device. It will sync automatically when internet is available.`
        );
      }

      if (typeof onCheckout === "function") {
        onCheckout({
          ...order,
          id: order.displayId,
        });
      }

      setConfirmOpen(false);
      resetTicket();
    } catch (error) {
      console.error("Could not save POS order:", error);
      setNotice("Order could not be saved locally. Please try again.");
    }
  };

  const handleCloseTableSession = async () => {
    if (!activeSessionId || closingSession) return;
    if (finalReceiptData && finalReceiptData.sessionId === activeSessionId) {
      setCloseConfirmOpen(false);
      return;
    }
    if (cart.length > 0) {
      setNotice("Send or clear items currently in the cart before closing this table.");
      setCloseConfirmOpen(false);
      return;
    }

    setClosingSession(true);
    try {
      // Load the latest orders so the single final receipt includes every KOT in the session.
      const latestOrders = await fetchSessionOrders(activeSessionId);
      const completeBill = aggregateSessionBill(latestOrders);
      const resolvedCustomerName =
        customerName.trim() ||
        latestOrders.find((o) => o.customer_name && o.customer_name !== "Guest")
          ?.customer_name ||
        "Guest";
      const closedTableLabel = activeTableLabel;
      const closedSessionId = activeSessionId;

      await closeSessionWithPayment({
        sessionId: closedSessionId,
        paymentMethod,
      });

      const receipt = {
        variant: "receipt",
        sessionId: closedSessionId,
        title: "Final Customer Receipt",
        id: `Session #${shortSessionId(closedSessionId)}`,
        tableLabel: closedTableLabel,
        customerName: resolvedCustomerName,
        createdAt: new Date().toLocaleString(),
        orderCount: completeBill.orderCount,
        items: completeBill.items,
        subtotal: completeBill.subtotal,
        discount: completeBill.discount,
        tax: completeBill.tax,
        total: completeBill.total,
        paymentMethod,
        paymentStatus: "paid",
      };

      setCloseConfirmOpen(false);
      setSessionOrders([]);
      setSessionKotTickets([]);
      setFinalReceiptPrinted(false);
      setFinalReceiptData(receipt);
      resetTicket();
      setNotice(
        `Session closed and payment completed for ${closedTableLabel}. Table is now available.`
      );
      window.dispatchEvent(new Event(POS_EVENT));
      onSessionClosed?.();
    } catch (error) {
      console.error("Failed to close table session:", error);
      setNotice(error.message || "Could not close table session. Please try again.");
    } finally {
      setClosingSession(false);
    }
  };

  const displayedCategories = categories.length
    ? categories.map((item) => item.name)
    : [...new Set(available.map((item) => item.category).filter(Boolean))];

  const cartQty = useMemo(() => {
    const map = new Map();
    cart.forEach((row) => map.set(String(row.id), row.qty));
    return map;
  }, [cart]);

  const itemCount = cart.reduce((sum, row) => sum + row.qty, 0);
  const noticeIsWarning = /fail|could not|please|offline|warning/i.test(notice);

  return (
    <section>
      <style>{`
        @page {
          size: 80mm auto;
          margin: 0;
        }
        @media print {
          html, body {
            width: 80mm !important;
            height: auto !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #fff !important;
            overflow: visible !important;
          }
          body > *:not(.print-ticket):not(.pos-print-ticket) {
            display: none !important;
          }
          .print-ticket,
          .pos-print-ticket {
            display: block !important;
            visibility: visible !important;
            position: static !important;
            width: 72mm !important;
            margin: 0 auto !important;
            padding: 2mm 0 !important;
          }
          .ticket-card,
          .pos-ticket-card {
            display: block !important;
            visibility: visible !important;
            border: 0 !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            padding: 0 !important;
            width: 100% !important;
            font-size: 12px !important;
            break-inside: avoid;
          }
        }
      `}</style>
      {/* <PageHeader
        title="Point of Sale"
        subtitle="Manage dine-in tables, takeaway and walk-in orders."
      /> */}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
            offline
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}
        >
          {offline ? <WifiOff size={13} /> : <Wifi size={13} />}
          {offline
            ? "Offline: using the saved menu, orders stay on this device"
            : "Online"}
        </span>

        {pendingCount > 0 && (
          <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
            {pendingCount} {pendingCount > 1 ? "orders" : "order"} waiting to sync
          </span>
        )}
      </div>

      {notice && (
        <div
          className={`mb-4 flex items-start justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${
            noticeIsWarning
              ? "border-amber-200 bg-amber-50 text-amber-800"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Dismiss message"
            className="mt-0.5 shrink-0 opacity-60 hover:opacity-100"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-5">
        {/* Menu */}
        <div className="xl:col-span-3">
          <label className="relative mb-3 block">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search products"
              className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-9 text-sm outline-none focus:border-[#dc2626]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X size={16} />
              </button>
            )}
          </label>

          <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
            {["all", ...displayedCategories].map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setCategory(name)}
                className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-sm font-medium ${
                  category === name
                    ? "bg-[#dc2626] text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                {name === "all" ? "All" : name}
              </button>
            ))}
          </div>

          {menuLoading && available.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              Loading the menu...
            </p>
          ) : filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center text-sm text-slate-500">
              No products match your search. Try another name or category.
            </div>
          ) : (
            <div className="grid max-h-[70vh] grid-cols-2 gap-3 overflow-y-auto pr-1 sm:grid-cols-3 2xl:grid-cols-4">
              {filtered.map((item) => {
                const inCart = cartQty.get(String(item.id)) || 0;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addItem(item)}
                    className={`relative flex min-h-[104px] flex-col justify-between rounded-lg border bg-white p-3.5 text-left active:bg-slate-50 ${
                      inCart > 0
                        ? "border-[#dc2626]"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    {inCart > 0 && (
                      <span className="absolute right-2 top-2 flex h-6 min-w-[1.5rem] items-center justify-center rounded-full bg-[#dc2626] px-1.5 text-xs font-semibold text-white">
                        {inCart}
                      </span>
                    )}

                    <div className="pr-6">
                      <p className="text-xs text-slate-500">{item.category}</p>
                      <p className="mt-0.5 text-sm font-semibold leading-snug text-slate-900">
                        {item.name}
                      </p>
                      {item.option && (
                        <span className="mt-1.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                          {item.option}
                        </span>
                      )}
                    </div>

                    <p className="mt-3 text-sm font-semibold tabular-nums text-[#dc2626]">
                      {formatPKR(item.price)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Bill */}
        <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 xl:sticky xl:top-[84px] xl:col-span-2 xl:max-h-[calc(100dvh-100px)] xl:self-start xl:overflow-y-auto">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Current bill
              {itemCount > 0 && (
                <span className="ml-2 text-sm font-normal text-slate-500">
                  {itemCount} {itemCount > 1 ? "items" : "item"}
                </span>
              )}
            </h2>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={resetTicket}
                className="text-sm text-slate-500 hover:text-[#dc2626]"
              >
                Clear
              </button>
            )}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
            {orderTypes.map((type) => (
              <button
                key={type.id}
                type="button"
                onClick={() => {
                  setOrderType(type.id);
                  resetTicket();
                  setNotice("");
                }}
                className={`rounded-lg px-2 py-2 text-sm font-medium ${
                  orderType === type.id
                    ? "bg-[#dc2626] text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {type.label}
              </button>
            ))}
          </div>

          {orderType === "dine-in" && (
            <div className="mt-4">
              {activeSessionId ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-slate-700">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {activeTableLabel}
                      </p>
                      <p className="mt-0.5 text-amber-800">
                        Active session #{shortSessionId(activeSessionId)} ·{" "}
                        {sessionKotTickets.length} KOT
                        {sessionKotTickets.length === 1 ? "" : "s"} sent
                      </p>
                    </div>
                    {onOpenTableManagement && (
                      <button
                        type="button"
                        onClick={onOpenTableManagement}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <LayoutGrid size={12} />
                        Tables
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-center">
                  <p className="text-xs text-slate-600">
                    No dine-in table selected. Open a table from Table Management.
                  </p>
                  {onOpenTableManagement && (
                    <button
                      type="button"
                      onClick={onOpenTableManagement}
                      className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#dc2626] px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                    >
                      <LayoutGrid size={13} />
                      Open Table Management
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <input
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              className="min-w-0 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#dc2626]"
              placeholder="Customer name"
            />

            <select
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value)}
              className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#dc2626]"
            >
              <option value="cod">Cash on Delivery</option>
            </select>
          </div>

          {orderType === "dine-in" && activeSessionId && sessionBill.items.length > 0 && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-700">
                  Sent to kitchen ({sessionBill.orderCount}{" "}
                  {sessionBill.orderCount === 1 ? "order" : "orders"})
                </span>
                <span className="font-semibold tabular-nums text-slate-900">
                  {formatPKR(sessionBill.total)}
                </span>
              </div>
              <ul className="max-h-24 space-y-1 overflow-y-auto text-xs text-slate-600">
                {sessionBill.items.map((item) => (
                  <li key={item.id} className="flex justify-between gap-2">
                    <span className="truncate">
                      {item.qty}× {item.name}
                      {item.option ? ` (${item.option})` : ""}
                    </span>
                    <span className="shrink-0 tabular-nums">
                      {formatPKR(item.qty * item.price)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 max-h-64 min-h-0 flex-1 space-y-2 overflow-y-auto xl:max-h-none">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center rounded-lg bg-slate-50 px-3 py-8 text-center">
                <ShoppingCart size={26} className="text-slate-300" />
                <p className="mt-2 text-sm text-slate-500">
                  The bill is empty. Tap a product to add it.
                </p>
              </div>
            ) : (
              cart.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {item.name}
                      {item.option ? ` (${item.option})` : ""}
                    </p>
                    <p className="text-xs tabular-nums text-slate-500">
                      {formatPKR(item.price)} each
                    </p>
                  </div>

                  <div className="flex items-center rounded-lg border border-slate-200">
                    <button
                      type="button"
                      onClick={() => updateQty(item.id, -1)}
                      aria-label="Decrease quantity"
                      className="p-2 text-slate-600 hover:text-[#dc2626]"
                    >
                      <Minus size={14} />
                    </button>
                    <span className="w-7 text-center text-sm font-medium tabular-nums">
                      {item.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateQty(item.id, 1)}
                      aria-label="Increase quantity"
                      className="p-2 text-slate-600 hover:text-[#dc2626]"
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  <p className="hidden w-20 text-right text-sm font-semibold tabular-nums text-slate-900 sm:block">
                    {formatPKR(item.price * item.qty)}
                  </p>

                  <button
                    type="button"
                    onClick={() =>
                      setCart((previous) =>
                        previous.filter((row) => row.id !== item.id)
                      )
                    }
                    aria-label="Remove item"
                    className="p-1.5 text-slate-400 hover:text-[#dc2626]"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="sticky bottom-0 mt-4 shrink-0 border-t border-slate-200 bg-white pb-1 pt-3">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd className="tabular-nums">{formatPKR(totals.subtotal)}</dd>
              </div>
              {/* <div className="flex items-center justify-between text-slate-600">
                <dt>
                  <label htmlFor="pos-discount">Discount (PKR)</label>
                </dt>
                <dd>
                  <input
                    id="pos-discount"
                    type="number"
                    min="0"
                    value={discount}
                    onChange={(event) => setDiscount(Number(event.target.value) || 0)}
                    className="w-24 rounded-md border border-slate-200 px-2 py-1 text-right text-sm tabular-nums outline-none focus:border-[#dc2626]"
                  />
                </dd>
              </div> */}
              {/* <div className="flex justify-between text-slate-600">
                <dt>Tax (5%)</dt>
                <dd className="tabular-nums">{formatPKR(totals.tax)}</dd>
              </div> */}
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
                <dt>{orderType === "dine-in" && activeSessionId ? "New Order Total" : "Total"}</dt>
                <dd className="tabular-nums">{formatPKR(totals.total)}</dd>
              </div>
              {orderType === "dine-in" && activeSessionId && sessionBill.items.length > 0 && (
                <div className="flex justify-between text-sm font-semibold text-amber-800">
                  <dt>Session Total (All Orders)</dt>
                  <dd className="tabular-nums">{formatPKR(sessionBill.total + totals.total)}</dd>
                </div>
              )}
            </dl>

            <button
              type="button"
              disabled={!cart.length || (orderType === "dine-in" && !activeSessionId) || submitting}
              onClick={() => setConfirmOpen(true)}
              className="mt-4 w-full rounded-xl bg-[#dc2626] py-3 text-sm font-semibold text-white disabled:opacity-40"
            >
              {orderType === "dine-in"
                ? cart.length
                  ? `Send to Kitchen, ${formatPKR(totals.total)}`
                  : "Send to Kitchen"
                : cart.length
                ? `Checkout, ${formatPKR(totals.total)}`
                : "Checkout"}
            </button>

            {orderType === "dine-in" && activeSessionId && sessionBill.items.length > 0 && (
              <div className="mt-2">
                <button
                  type="button"
                  disabled={closingSession || sessionLoading}
                  onClick={() => setCloseConfirmOpen(true)}
                  className="w-full rounded-xl border border-emerald-300 bg-emerald-50 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                >
                  Complete Payment & Close Table ({formatPKR(sessionBill.total)})
                </button>
              </div>
            )}
          </div>
        </aside>
      </div>

      <Modal
        open={confirmOpen}
        title={orderType === "dine-in" ? "Send order to kitchen" : "Confirm checkout"}
        onClose={() => !submitting && setConfirmOpen(false)}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setConfirmOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm"
            >
              Back
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={checkout}
              className="rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              {submitting
                ? "Saving..."
                : orderType === "dine-in"
                ? "Send to Kitchen"
                : "Place order"}
            </button>
          </div>
        }
      >
        <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
          <div className="flex justify-between">
            <span>{orderTypes.find((type) => type.id === orderType)?.label}</span>
            <span>{orderType === "dine-in" ? activeTableLabel : "No table"}</span>
          </div>
          <div className="mt-1 flex justify-between">
            <span>Items</span>
            <span className="tabular-nums">{itemCount}</span>
          </div>
        </div>

        <p className="mt-3 text-sm text-slate-600">
          {orderType === "dine-in"
            ? "This creates a new order linked to the active table session and generates a KOT for these new items only. The table stays occupied until final checkout."
            : "This order will be saved on this device and shown in Kitchen Printing."}
        </p>
        <p className="mt-3 text-lg font-semibold tabular-nums text-slate-900">
          {formatPKR(totals.total)} ({paymentMethod})
        </p>
      </Modal>

      <Modal
        open={closeConfirmOpen}
        title="Complete payment & close table"
        onClose={() => !closingSession && setCloseConfirmOpen(false)}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={closingSession}
              onClick={() => setCloseConfirmOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={closingSession}
              onClick={handleCloseTableSession}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {closingSession ? "Closing..." : "Confirm Payment & Close"}
            </button>
          </div>
        }
      >
        <p className="text-sm text-slate-600">
          Confirm final payment for{" "}
          <span className="font-semibold text-slate-900">{activeTableLabel}</span>{" "}
          ({sessionBill.orderCount} {sessionBill.orderCount === 1 ? "order" : "orders"}).
          All orders and KOT records will be preserved and the table will become available.
        </p>
        <p className="mt-3 text-lg font-semibold tabular-nums text-slate-900">
          Total Due: {formatPKR(sessionBill.total)} ({paymentMethod})
        </p>
      </Modal>

      <Modal
        open={Boolean(finalReceiptData)}
        title="Final Customer Receipt"
        onClose={() => {
          setFinalReceiptData(null);
          setFinalReceiptPrinted(false);
        }}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setFinalReceiptData(null);
                setFinalReceiptPrinted(false);
              }}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm"
            >
              Close
            </button>
            <button
              type="button"
              disabled={finalReceiptPrinted}
              onClick={handlePrintFinalReceipt}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-semibold text-white hover:bg-[#b91c1c] disabled:opacity-50"
            >
              <Printer size={15} />
              {finalReceiptPrinted ? "Final Receipt Printed" : "Print Final Receipt"}
            </button>
          </div>
        }
      >
        {finalReceiptData && (
          <div className="space-y-3 text-sm text-slate-700">
            <div className="rounded-lg bg-slate-50 p-3">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Table</span>
                <span className="font-semibold text-slate-900">
                  {finalReceiptData.tableLabel}
                </span>
              </div>
              <div className="mt-1 flex justify-between gap-2">
                <span className="text-slate-500">Session</span>
                <span className="font-medium text-slate-900">
                  {finalReceiptData.id}
                </span>
              </div>
              <div className="mt-1 flex justify-between gap-2">
                <span className="text-slate-500">Customer</span>
                <span>{finalReceiptData.customerName}</span>
              </div>
              <div className="mt-1 flex justify-between gap-2">
                <span className="text-slate-500">Payment</span>
                <span className="capitalize font-medium text-emerald-700">
                  {finalReceiptData.paymentMethod} · {finalReceiptData.paymentStatus}
                </span>
              </div>
            </div>

            <ul className="max-h-48 space-y-1.5 overflow-y-auto border-y border-dashed border-slate-200 py-3">
              {(finalReceiptData.items || []).map((item, idx) => (
                <li key={`${item.id ?? idx}`} className="flex justify-between gap-3">
                  <span>
                    {item.qty}× {item.name}
                    {item.option ? ` (${item.option})` : ""}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {formatPKR(Number(item.qty || 0) * Number(item.price || 0))}
                  </span>
                </li>
              ))}
            </ul>

            <div className="space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="tabular-nums">{formatPKR(finalReceiptData.subtotal ?? 0)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span className="tabular-nums">{formatPKR(finalReceiptData.discount ?? 0)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Tax</span>
                <span className="tabular-nums">{formatPKR(finalReceiptData.tax ?? 0)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
                <span>Total</span>
                <span className="tabular-nums">{formatPKR(finalReceiptData.total ?? 0)}</span>
              </div>
            </div>
            <p className="text-center text-xs text-slate-500">
              Complete Session Bill · {finalReceiptData.orderCount}{" "}
              {finalReceiptData.orderCount === 1 ? "Order" : "Orders"}
            </p>
          </div>
        )}
      </Modal>

      {printTicketData &&
        createPortal(
          <div className="print-ticket pos-print-ticket hidden">
            <article className="ticket-card pos-ticket-card rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-800 shadow-sm">
              <p className="text-center text-xs font-semibold uppercase tracking-widest text-[#dc2626]">
                {printTicketData.title}
              </p>
              <h3 className="mt-1 text-center text-2xl font-bold text-slate-900">
                {printTicketData.id}
              </h3>
              <p className="mt-1 text-center text-sm font-bold text-slate-900">
                POS Order
              </p>
              <p className="mt-1 text-center text-xs text-slate-500">
                {printTicketData.createdAt}
              </p>
              <div className="my-4 border-t border-dashed border-slate-300" />
              <div className="space-y-1">
                <p>
                  <span className="text-slate-500">Table:</span>{" "}
                  {printTicketData.tableLabel}
                </p>
                <p>
                  <span className="text-slate-500">Customer:</span>{" "}
                  {printTicketData.customerName}
                </p>
              </div>
              <div className="my-4 border-t border-dashed border-slate-300" />
              <ul className="space-y-2">
                {(printTicketData.items || []).map((item, index) => (
                  <li key={`${item.id ?? index}`} className="flex justify-between gap-3">
                    <span className={printTicketData.variant === "kot" ? "text-base font-semibold text-slate-900" : ""}>
                      {item.qty}× {item.name}
                      {item.option ? ` (${item.option})` : ""}
                    </span>
                    {printTicketData.variant !== "kot" && (
                      <span className="whitespace-nowrap">
                        {formatPKR(Number(item.qty || 0) * Number(item.price || 0))}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              {printTicketData.variant !== "kot" ? (
                <>
                  <div className="my-4 border-t border-dashed border-slate-300" />
                  <div className="space-y-1">
                    <p className="flex justify-between text-slate-600">
                      <span>Subtotal</span>
                      <span>{formatPKR(printTicketData.subtotal ?? 0)}</span>
                    </p>
                    <p className="flex justify-between text-slate-600">
                      <span>Discount</span>
                      <span>{formatPKR(printTicketData.discount ?? 0)}</span>
                    </p>
                    <p className="flex justify-between text-slate-600">
                      <span>Tax</span>
                      <span>{formatPKR(printTicketData.tax ?? 0)}</span>
                    </p>
                  </div>
                  <p className="mt-3 flex justify-between border-t border-slate-200 pt-3 text-base font-bold text-slate-900">
                    <span>Total</span>
                    <span>{formatPKR(printTicketData.total ?? 0)}</span>
                  </p>
                  {printTicketData.paymentMethod && (
                    <p className="mt-3 text-center text-xs capitalize text-slate-600">
                      Payment: {printTicketData.paymentMethod}
                      {printTicketData.paymentStatus ? ` · ${printTicketData.paymentStatus}` : ""}
                    </p>
                  )}
                  <p className="mt-1 text-center text-xs text-slate-500">
                    Complete Bill · {printTicketData.orderCount}{" "}
                    {printTicketData.orderCount === 1 ? "Order" : "Orders"}
                  </p>
                </>
              ) : (
                <p className="mt-5 text-center text-xs text-slate-500">
                  {printTicketData.id} · Order ID {printTicketData.orderId}
                </p>
              )}
            </article>
          </div>,
          document.body
        )}
    </section>
  );
}