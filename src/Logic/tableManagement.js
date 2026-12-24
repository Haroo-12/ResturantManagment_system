import { get, set } from "idb-keyval";
import { supabase } from "../supabas.js";

const FLOORS_CACHE = "tm-floors-cache";
const TABLES_CACHE = "tm-tables-cache";
const ACTIVE_SESSIONS_CACHE = "tm-active-sessions-cache";

/**
 * Reads cached floors, tables, and active sessions from IndexedDB
 * (same idb-keyval pattern as POS menu caching).
 */
export async function readCachedTableManagementData() {
  try {
    const [floors, tables, activeSessions] = await Promise.all([
      get(FLOORS_CACHE),
      get(TABLES_CACHE),
      get(ACTIVE_SESSIONS_CACHE),
    ]);

    return {
      floors: Array.isArray(floors) ? floors : [],
      tables: Array.isArray(tables) ? tables : [],
      activeSessions: Array.isArray(activeSessions) ? activeSessions : [],
    };
  } catch (error) {
    console.error("Could not read cached table management data:", error);
    return { floors: [], tables: [], activeSessions: [] };
  }
}

/**
 * Saves the latest Supabase snapshot into IndexedDB for instant reload/offline view.
 */
export async function writeCachedTableManagementData({
  floors = [],
  tables = [],
  activeSessions = [],
}) {
  try {
    await Promise.all([
      set(FLOORS_CACHE, floors),
      set(TABLES_CACHE, tables),
      set(ACTIVE_SESSIONS_CACHE, activeSessions),
    ]);
  } catch (error) {
    console.error("Could not cache table management data:", error);
  }
}

/**
 * Fetches all floors ordered by creation time then name.
 */
export async function fetchFloors() {
  const { data, error } = await supabase
    .from("floors")
    .select("id, name, created_at")
    .order("created_at", { ascending: true })
    .order("name", { ascending: true });

  if (error) throw error;
  return data || [];
}

/**
 * Fetches all restaurant tables ordered by creation time then table_name.
 */
export async function fetchTables() {
  const { data, error } = await supabase
    .from("restaurant_tables")
    .select("id, floor_id, table_name, created_at")
    .order("created_at", { ascending: true })
    .order("table_name", { ascending: true });

  if (error) throw error;
  return data || [];
}

/**
 * Fetches all currently active table sessions (status = 'active').
 * Table availability is derived directly from this list because
 * restaurant_tables does not store a redundant status column.
 */
export async function fetchActiveSessions() {
  const { data, error } = await supabase
    .from("table_sessions")
    .select("id, table_id, status, opened_at, closed_at")
    .eq("status", "active")
    .order("opened_at", { ascending: true });

  if (error) throw error;
  return data || [];
}

/**
 * Loads floors, tables, and active sessions in parallel.
 */
export async function fetchTableManagementData() {
  const [floors, tables, activeSessions] = await Promise.all([
    fetchFloors(),
    fetchTables(),
    fetchActiveSessions(),
  ]);

  const snapshot = { floors, tables, activeSessions };
  await writeCachedTableManagementData(snapshot);
  return snapshot;
}

/**
 * Creates a new floor.
 */
export async function createFloor(name) {
  const cleanName = String(name || "").trim();
  if (!cleanName) throw new Error("Floor name is required.");

  const { data, error } = await supabase
    .from("floors")
    .insert({ name: cleanName })
    .select("id, name, created_at")
    .single();

  if (error) throw error;
  return data;
}

/**
 * Updates an existing floor's name.
 */
export async function updateFloor(id, name) {
  const cleanName = String(name || "").trim();
  if (!cleanName) throw new Error("Floor name is required.");

  const { data, error } = await supabase
    .from("floors")
    .update({ name: cleanName })
    .eq("id", id)
    .select("id, name, created_at")
    .single();

  if (error) throw error;
  return data;
}

/**
 * Checks whether a floor can be safely deleted.
 * Blocks deletion if any tables still belong to this floor.
 */
export async function checkFloorDeletable(floorId) {
  const { count, error } = await supabase
    .from("restaurant_tables")
    .select("id", { count: "exact", head: true })
    .eq("floor_id", floorId);

  if (error) throw error;

  if ((count || 0) > 0) {
    return {
      canDelete: false,
      reason: `This floor still has ${count} ${count === 1 ? "table" : "tables"}. Delete all tables on this floor first.`,
    };
  }

  return { canDelete: true, reason: "" };
}

/**
 * Safely deletes a floor only when no tables belong to it.
 */
export async function deleteFloor(floorId) {
  const check = await checkFloorDeletable(floorId);
  if (!check.canDelete) {
    throw new Error(check.reason);
  }

  const { error } = await supabase.from("floors").delete().eq("id", floorId);
  if (error) throw error;
}

/**
 * Creates a new table inside a floor.
 */
export async function createTable(floorId, tableName) {
  const cleanName = String(tableName || "").trim();
  if (!floorId) throw new Error("Please select a floor first.");
  if (!cleanName) throw new Error("Table name/number is required.");

  const { data, error } = await supabase
    .from("restaurant_tables")
    .insert({ floor_id: floorId, table_name: cleanName })
    .select("id, floor_id, table_name, created_at")
    .single();

  if (error) throw error;
  return data;
}

/**
 * Updates an existing table's name/number.
 */
export async function updateTable(id, tableName) {
  const cleanName = String(tableName || "").trim();
  if (!cleanName) throw new Error("Table name/number is required.");

  const { data, error } = await supabase
    .from("restaurant_tables")
    .update({ table_name: cleanName })
    .eq("id", id)
    .select("id, floor_id, table_name, created_at")
    .single();

  if (error) throw error;
  return data;
}

/**
 * Checks whether a table can be safely deleted.
 * Blocks deletion if there is an active session or any historical session
 * (which could be linked to orders or KOT tickets).
 */
export async function checkTableDeletable(tableId) {
  const { data: activeSessions, error: activeError } = await supabase
    .from("table_sessions")
    .select("id")
    .eq("table_id", tableId)
    .eq("status", "active")
    .limit(1);

  if (activeError) throw activeError;

  if ((activeSessions || []).length > 0) {
    return {
      canDelete: false,
      reason: "This table currently has an active session and cannot be deleted.",
    };
  }

  const { count: totalSessions, error: countError } = await supabase
    .from("table_sessions")
    .select("id", { count: "exact", head: true })
    .eq("table_id", tableId);

  if (countError) throw countError;

  if ((totalSessions || 0) > 0) {
    return {
      canDelete: false,
      reason: `This table has ${totalSessions} historical ${totalSessions === 1 ? "session" : "sessions"} linked to past records and cannot be deleted.`,
    };
  }

  return { canDelete: true, reason: "" };
}

/**
 * Safely deletes a table only when it has no active or historical sessions.
 */
export async function deleteTable(tableId) {
  const check = await checkTableDeletable(tableId);
  if (!check.canDelete) {
    throw new Error(check.reason);
  }

  const { error } = await supabase
    .from("restaurant_tables")
    .delete()
    .eq("id", tableId);

  if (error) throw error;
}

/**
 * Returns the active session for a given table, or null if available.
 */
export async function getActiveSessionForTable(tableId) {
  const { data, error } = await supabase
    .from("table_sessions")
    .select("id, table_id, status, opened_at, closed_at")
    .eq("table_id", tableId)
    .eq("status", "active")
    .order("opened_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
}

/**
 * Starts a new active session for an available table, or returns the
 * existing active session if the table is already occupied.
 * Guarantees only one active session is used per table.
 */
export async function startOrGetTableSession(tableId) {
  if (!tableId) throw new Error("Table ID is required.");

  const existing = await getActiveSessionForTable(tableId);
  if (existing) {
    return { session: existing, created: false };
  }

  const { data, error } = await supabase
    .from("table_sessions")
    .insert({ table_id: tableId, status: "active" })
    .select("id, table_id, status, opened_at, closed_at")
    .single();

  if (error) {
    // Handle race condition if unique partial index prevents duplicate active sessions.
    if (error.code === "23505") {
      const concurrent = await getActiveSessionForTable(tableId);
      if (concurrent) {
        return { session: concurrent, created: false };
      }
    }
    throw error;
  }

  return { session: data, created: true };
}
