import { useMemo, useState } from "react";
import { Bell, X } from "lucide-react";
import useNewOrderAlert from "./Logic/newOrderAlert.js";
import {
  ClipboardList,
  LayoutDashboard,
  LayoutGrid,
  Printer,
  ShoppingCart,
  Users,
  Wallet,
} from "lucide-react";
import Sidebar from "./AdminPagesComponents/Sidebar";
import Topbar from "./AdminPagesComponents/Topbar";
import Dashboard from "./Manager/Dashboard";
import OrdersManagement from "./Manager/OrdersManagement";
import POS from "./Manager/POS";
import TableManagement from "./Manager/TableManagement";
import KitchenPrinting from "./Manager/KitchenPrinting";
import Customers from "./Manager/Customers";
import DailyClosing from "./Manager/DailyClosing";
import {
  calcOrderTotals,
  cloneData,
  customers,
  enrichedOrders,
  managerProfile,
  menuItems,
} from "./Arrays/Mockdata";

const ACTIVE_TABLE_KEY = "tm-active-table-context";

const readActiveTableContext = () => {
  try {
    const saved = sessionStorage.getItem(ACTIVE_TABLE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
};

const navItems = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "orders", label: "Orders Management", icon: ClipboardList },
  { id: "tables", label: "Table Management", icon: LayoutGrid },
  { id: "pos", label: "POS", icon: ShoppingCart },
  { id: "kitchen", label: "Kitchen Printing", icon: Printer },
  { id: "customers", label: "Customers", icon: Users },
  { id: "closing", label: "Daily Closing", icon: Wallet },
];

export default function ManagerPanel() {
  const [page, setPage] = useState("dashboard");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [orders, setOrders] = useState(() => cloneData(enrichedOrders));
  const [menu] = useState(() => cloneData(menuItems));
  const [people] = useState(() => cloneData(customers));
  const [activeTableContext, setActiveTableContext] = useState(readActiveTableContext);
  const [kitchenSelectedOrderId, setKitchenSelectedOrderId] = useState("");
  const { alerts: newOrderAlerts, dismiss: dismissAlert } = useNewOrderAlert();

  const handleOpenTableOrder = (context) => {
    setActiveTableContext(context);
    try {
      sessionStorage.setItem(ACTIVE_TABLE_KEY, JSON.stringify(context));
    } catch {
      // Ignore storage quota/privacy errors
    }
    setPage("pos");
  };

  const handleSessionClosed = () => {
    setActiveTableContext(null);
    try {
      sessionStorage.removeItem(ACTIVE_TABLE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  const titles = useMemo(
    () => Object.fromEntries(navItems.map((item) => [item.id, item.label])),
    []
  );

  const updateStatus = (id, status) => {
    setOrders((prev) => prev.map((order) => (order.id === id ? { ...order, status } : order)));
  };

  const checkout = (ticket) => {
    const totals = calcOrderTotals(ticket.items, ticket.discount);
    setOrders((prev) => {
      if (ticket.existingOrderId) {
        return prev.map((order) =>
          order.id === ticket.existingOrderId
            ? {
                ...order,
                items: ticket.items,
                discount: totals.discount,
                subtotal: totals.subtotal,
                tax: totals.tax,
                total: totals.total,
                cost: totals.cost,
                profit: totals.profit,
              }
            : order
        );
      }
      const maxId = Math.max(...prev.map((order) => Number(String(order.id).replace(/\D/g, "")) || 0), 1000);
      return [
        {
          id: `ORD-${maxId + 1}`,
          source: "pos",
          customerId: "c6",
          paymentStatus: "paid",
          status: "confirmed",
          createdAt: "21 Oct 2026, 09:15 AM",
          notes: "",
          ...ticket,
          ...totals,
        },
        ...prev,
      ];
    });
    setPage("orders");
  };

  return (
<div className="min-h-screen bg-[var(--color-box)] text-slate-900 lg:pl-[20%]">
      <Sidebar
        title="Manager Panel"
        items={navItems}
        activeId={page}
        onSelect={setPage}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar
          title={titles[page]}
          onMenu={() => setSidebarOpen(true)}
          userName={managerProfile.name}
          role={managerProfile.role}
        />
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {page === "dashboard" ? (
            <Dashboard orders={orders} onViewOrder={() => setPage("orders")} onNavigate={setPage} />
          ) : null}
          {page === "orders" ? (
            <OrdersManagement
              orders={orders}
              onStatusChange={updateStatus}
              onConfirmed={(orderId) => {
                setKitchenSelectedOrderId(orderId || "");
                setPage("kitchen");
              }}
            />
          ) : null}
          {page === "tables" ? <TableManagement onOpenTableOrder={handleOpenTableOrder} /> : null}
          {page === "pos" ? (
            <POS
              items={menu}
              orders={orders}
              onCheckout={checkout}
              tableContext={activeTableContext}
              onOpenTableManagement={() => setPage("tables")}
              onSessionClosed={handleSessionClosed}
              onKotSent={(orderId) => {
                setKitchenSelectedOrderId(orderId ? `#${orderId}` : "");
                setPage("kitchen");
              }}
            />
          ) : null}
          {page === "kitchen" ? (
            <KitchenPrinting
              orders={orders}
              initialSelectedOrderId={kitchenSelectedOrderId}
            />
          ) : null}
          {page === "customers" ? <Customers customers={people} orders={orders} /> : null}
          {page === "closing" ? <DailyClosing /> : null}
        </main>
      </div>
      {/* Website se naya order aye to yahan khabar aati hai */}
      {newOrderAlerts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-[9999] flex w-[calc(100vw-2rem)] max-w-sm flex-col gap-2">
          {newOrderAlerts.map((alert) => (
            <div
              key={alert.id}
              className="flex items-start gap-3 rounded-2xl bg-[#dc2626] p-4 text-white shadow-2xl"
              role="alert"
            >
              <Bell className="mt-0.5 shrink-0 animate-bounce" size={22} />
              <button
                type="button"
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  setPage("orders");
                  dismissAlert(alert.id);
                }}
              >
                <p className="font-bold">New website order #{alert.id}!</p>
                <p className="text-sm text-white/85">
                  {alert.name} · Rs. {alert.total} — tap to open Orders
                </p>
              </button>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => dismissAlert(alert.id)}
                className="shrink-0 rounded-full p-1 hover:bg-white/20"
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
