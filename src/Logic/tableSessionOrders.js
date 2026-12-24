import { supabase } from "../supabas.js";

/**
 * Formats a dynamic floor + table label, e.g. "Ground Floor — T-01".
 */
export function formatTableLabel(floorName, tableName) {
  const floor = String(floorName || "").trim();
  const table = String(tableName || "").trim();
  if (floor && table) return `${floor} — ${table}`;
  return table || floor || "";
}

/**
 * Formats a numeric KOT sequence as a zero-padded ticket label, e.g. "001".
 */
export function formatKotNumber(kotNumber) {
  if (kotNumber == null || kotNumber === "") return "";
  return String(kotNumber).padStart(3, "0");
}

/**
 * Batch-fetches existing KOT tickets (with item snapshots) for a list of order IDs.
 * Used by Kitchen Printing to display exact KOT numbers and per-KOT items without
 * creating duplicate tickets.
 */
export async function fetchKotTicketsForOrders(orderIds) {
  const ids = (orderIds || []).filter((id) => id != null && id !== "");
  if (!ids.length) return [];

  const { data, error } = await supabase
    .from("kot_tickets")
    .select("id, table_session_id, order_id, kot_number, created_at, kot_ticket_items(id, kot_ticket_id, order_item_id, quantity)")
    .in("order_id", ids)
    .order("kot_number", { ascending: true });

  if (error) throw error;
  return data || [];
}

/**
 * Fetches all orders (with order_items) linked to a table session,
 * ordered chronologically so KOT/receipt ordering is deterministic.
 */
export async function fetchSessionOrders(sessionId) {
  if (!sessionId) return [];

  const { data, error } = await supabase
    .from("orders")
    .select("*, order_items(*)")
    .eq("table_session_id", sessionId)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });

  if (error) throw error;
  return data || [];
}

/**
 * Fetches all KOT tickets (with kot_ticket_items) for a table session.
 */
export async function fetchSessionKotTickets(sessionId) {
  if (!sessionId) return [];

  const { data, error } = await supabase
    .from("kot_tickets")
    .select("*, kot_ticket_items(*)")
    .eq("table_session_id", sessionId)
    .order("kot_number", { ascending: true });

  if (error) throw error;
  return data || [];
}

/**
 * Loads both orders and KOT tickets for an active table session.
 */
export async function fetchSessionDetails(sessionId) {
  const [orders, kotTickets] = await Promise.all([
    fetchSessionOrders(sessionId),
    fetchSessionKotTickets(sessionId),
  ]);

  return { orders, kotTickets };
}

/**
 * Aggregates all order_items across every non-cancelled order in a table session
 * for the complete customer receipt.
 */
export function aggregateSessionBill(orders) {
  const activeOrders = (orders || []).filter((o) => o.status !== "cancelled");
  const grouped = new Map();

  for (const order of activeOrders) {
    for (const item of order.order_items || []) {
      const name = item.item_name || item.name || "";
      const option = item.option_label || item.option || "";
      const unitPrice = Number(item.unit_price ?? item.price ?? 0);
      const qty = Number(item.qty || 0);
      if (qty <= 0) continue;

      const key = `${item.menu_item_id ?? name}::${option}::${unitPrice}`;
      const existing = grouped.get(key);
      if (existing) {
        existing.qty += qty;
      } else {
        grouped.set(key, {
          id: key,
          menuItemId: item.menu_item_id ?? null,
          name,
          option,
          price: unitPrice,
          qty,
        });
      }
    }
  }

  const items = Array.from(grouped.values());
  const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const totalFromOrders = activeOrders.reduce(
    (sum, order) => sum + Number(order.total || 0),
    0
  );

  return {
    items,
    orderCount: activeOrders.length,
    subtotal,
    discount: Math.max(0, subtotal - totalFromOrders),
    tax: 0,
    total: activeOrders.length ? totalFromOrders : subtotal,
  };
}

/**
 * Builds a map of order_item_id -> total quantity already printed in KOT tickets.
 */
export function buildPrintedQtyMap(kotTickets) {
  const printedMap = new Map();
  for (const ticket of kotTickets || []) {
    for (const item of ticket.kot_ticket_items || []) {
      const key = String(item.order_item_id);
      const prev = printedMap.get(key) || 0;
      printedMap.set(key, prev + Number(item.quantity || 0));
    }
  }
  return printedMap;
}

/**
 * Returns the next sequential kot_number within a table session.
 */
async function getNextKotNumber(sessionId) {
  const { data, error } = await supabase
    .from("kot_tickets")
    .select("kot_number")
    .eq("table_session_id", sessionId)
    .order("kot_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data?.kot_number ? Number(data.kot_number) + 1 : 1;
}

/**
 * Inserts a new KOT ticket and its item snapshots.
 * Handles sequential numbering retries if a concurrent insert hits 23505.
 */
async function insertKotTicketWithItems(sessionId, orderId, itemSnapshots) {
  const cleanSnapshots = (itemSnapshots || []).filter(
    (item) => Number(item.quantity || 0) > 0
  );
  if (!cleanSnapshots.length) {
    throw new Error("No items available to create a KOT ticket.");
  }

  let kotTicket = null;
  let lastError = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const kotNumber = await getNextKotNumber(sessionId);
    const { data, error } = await supabase
      .from("kot_tickets")
      .insert({
        table_session_id: sessionId,
        order_id: orderId,
        kot_number: kotNumber,
      })
      .select("id, table_session_id, order_id, kot_number, created_at")
      .single();

    if (!error) {
      kotTicket = data;
      break;
    }

    lastError = error;
    if (error.code !== "23505") break;
  }

  if (!kotTicket) {
    throw lastError || new Error("Could not create KOT ticket.");
  }

  const rows = cleanSnapshots.map((item) => ({
    kot_ticket_id: kotTicket.id,
    order_item_id: item.order_item_id,
    quantity: Number(item.quantity),
  }));

  const { data: insertedItems, error: itemsError } = await supabase
    .from("kot_ticket_items")
    .insert(rows)
    .select("id, kot_ticket_id, order_item_id, quantity");

  if (itemsError) throw itemsError;

  return { kotTicket, kotItems: insertedItems || [] };
}

/**
 * Saves a NEW order for an active table session, inserts its order_items,
 * and creates a sequential KOT ticket containing ONLY the newly submitted items.
 * Does NOT overwrite previous orders or close the table session.
 */
export async function submitSessionOrderAndKot({
  tableContext,
  items,
  customerName,
  paymentMethod,
  total,
}) {
  if (!tableContext?.sessionId) {
    throw new Error("No active table session selected.");
  }
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("Cart is empty. Add items before sending to kitchen.");
  }

  const now = new Date().toISOString();
  const dbPaymentMethod = paymentMethod === "online" ? "online" : "cod";
  const tableLabel = formatTableLabel(
    tableContext.floorName,
    tableContext.tableName
  );

  // 1) Create a NEW order row linked to the SAME active table_session_id.
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .insert({
      customer_title: "POS",
      customer_name: String(customerName || "").trim() || "Guest",
      mobile: "",
      address: "",
      landmark: "",
      instructions: `[POS] dine-in · ${tableLabel}`,
      payment_method: dbPaymentMethod,
      payment_status: "unpaid",
      total: Number(total || 0),
      status: "confirmed",
      table_session_id: tableContext.sessionId,
      created_at: now,
    })
    .select("*")
    .single();

  if (orderError) throw orderError;

  // 2) Insert order_items linked to the new BIGINT order.id.
  const orderItemRows = items.map((item) => ({
    order_id: order.id,
    menu_item_id: item.menuItemId ?? null,
    item_name: item.name,
    option_label: item.option || "",
    qty: Number(item.qty),
    unit_price: Number(item.price),
    cost_price: item.cost ?? null,
    note: item.note || "",
  }));

  const { data: insertedOrderItems, error: itemsError } = await supabase
    .from("order_items")
    .insert(orderItemRows)
    .select("*");

  if (itemsError) {
    throw new Error(
      `Order #${order.id} was created, but its items could not be saved: ${itemsError.message}`
    );
  }

  // 3) Save KOT record and item snapshot BEFORE printing.
  try {
    const snapshots = (insertedOrderItems || []).map((row) => ({
      order_item_id: row.id,
      quantity: row.qty,
    }));

    const { kotTicket, kotItems } = await insertKotTicketWithItems(
      tableContext.sessionId,
      order.id,
      snapshots
    );

    return {
      order: { ...order, order_items: insertedOrderItems || [] },
      orderItems: insertedOrderItems || [],
      kotTicket,
      kotItems,
      kotWarning: "",
    };
  } catch (kotError) {
    // Never silently lose the saved order if KOT creation fails.
    console.error("KOT creation failed after order save:", kotError);
    return {
      order: { ...order, order_items: insertedOrderItems || [] },
      orderItems: insertedOrderItems || [],
      kotTicket: null,
      kotItems: [],
      kotWarning: `Order #${order.id} was saved, but KOT creation failed: ${kotError.message}`,
    };
  }
}

/**
 * Checks whether an order inside a table session has any unprinted quantities
 * compared to kot_ticket_items. If so, creates the next sequential KOT ticket
 * for ONLY those unprinted items. Otherwise returns created: false.
 */
export async function createKotForUnprintedOrderItems(sessionId, orderId) {
  if (!sessionId || !orderId) {
    throw new Error("Session ID and Order ID are required.");
  }

  const [{ orders, kotTickets }, existingOrderItemsRes] = await Promise.all([
    fetchSessionDetails(sessionId),
    supabase
      .from("order_items")
      .select("*")
      .eq("order_id", orderId)
      .order("id", { ascending: true }),
  ]);

  if (existingOrderItemsRes.error) throw existingOrderItemsRes.error;
  const orderItems = existingOrderItemsRes.data || [];
  const printedMap = buildPrintedQtyMap(kotTickets);

  const unprintedSnapshots = [];
  const unprintedDisplayItems = [];

  for (const row of orderItems) {
    const alreadyPrinted = printedMap.get(String(row.id)) || 0;
    const remaining = Math.max(0, Number(row.qty || 0) - alreadyPrinted);
    if (remaining > 0) {
      unprintedSnapshots.push({ order_item_id: row.id, quantity: remaining });
      unprintedDisplayItems.push({
        id: row.id,
        name: row.item_name || "",
        option: row.option_label || "",
        qty: remaining,
        price: Number(row.unit_price || 0),
      });
    }
  }

  if (unprintedSnapshots.length === 0) {
    // No unprinted items — return the existing KOT ticket for this order (reprint)
    // without creating a duplicate KOT record.
    const existingKot = [...kotTickets]
      .reverse()
      .find((ticket) => String(ticket.order_id) === String(orderId));

    const itemById = new Map(orderItems.map((row) => [String(row.id), row]));
    const reprintItems = existingKot
      ? (existingKot.kot_ticket_items || []).map((ki) => {
          const row = itemById.get(String(ki.order_item_id));
          return {
            id: ki.order_item_id,
            name: row?.item_name || "",
            option: row?.option_label || "",
            qty: Number(ki.quantity || 0),
            price: Number(row?.unit_price || 0),
          };
        })
      : orderItems.map((row) => ({
          id: row.id,
          name: row.item_name || "",
          option: row.option_label || "",
          qty: Number(row.qty || 0),
          price: Number(row.unit_price || 0),
        }));

    return {
      created: false,
      kotTicket: existingKot || null,
      items: reprintItems,
      orders,
    };
  }

  const { kotTicket } = await insertKotTicketWithItems(
    sessionId,
    orderId,
    unprintedSnapshots
  );

  return {
    created: true,
    kotTicket,
    items: unprintedDisplayItems,
    orders,
  };
}

/**
 * Completes payment for all non-cancelled orders in a table session
 * and closes the session (setting status='closed' and closed_at).
 * Preserves ALL historical orders, order_items, and KOT records.
 */
export async function closeSessionWithPayment({ sessionId, paymentMethod }) {
  if (!sessionId) throw new Error("Session ID is required.");

  const dbPaymentMethod = paymentMethod === "online" ? "online" : "cod";
  const now = new Date().toISOString();

  // 1) Mark all non-cancelled orders in this session as paid and delivered.
  const { error: ordersError } = await supabase
    .from("orders")
    .update({
      payment_method: dbPaymentMethod,
      payment_status: "paid",
      status: "delivered",
    })
    .eq("table_session_id", sessionId)
    .neq("status", "cancelled");

  if (ordersError) throw ordersError;

  // 2) Close the table session so the table becomes available again.
  const { data: closedSession, error: sessionError } = await supabase
    .from("table_sessions")
    .update({
      status: "closed",
      closed_at: now,
    })
    .eq("id", sessionId)
    .select("id, table_id, status, opened_at, closed_at")
    .single();

  if (sessionError) throw sessionError;

  return closedSession;
}
