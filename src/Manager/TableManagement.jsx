import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
  LayoutGrid,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShoppingCart,
  Trash2,
  UtensilsCrossed,
  X,
} from "lucide-react";
import PageHeader from "../AdminPagesComponents/PageHeader";
import StatsCard from "../AdminPagesComponents/StatsCard";
import Modal from "../AdminPagesComponents/Modal";
import { supabase } from "../supabas.js";
import {
  checkFloorDeletable,
  checkTableDeletable,
  createFloor,
  createTable,
  deleteFloor,
  deleteTable,
  fetchTableManagementData,
  readCachedTableManagementData,
  startOrGetTableSession,
  updateFloor,
  updateTable,
} from "../Logic/tableManagement.js";

const formatOpenedTime = (isoString) => {
  if (!isoString) return "";
  try {
    return new Date(isoString).toLocaleString([], {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

const shortSessionId = (id) => {
  if (!id) return "";
  return String(id).slice(0, 8).toUpperCase();
};

export default function TableManagement({ onOpenTableOrder }) {
  const [floors, setFloors] = useState([]);
  const [tables, setTables] = useState([]);
  const [activeSessions, setActiveSessions] = useState([]);
  const [selectedFloorId, setSelectedFloorId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [startingTableId, setStartingTableId] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Floor modal state
  const [floorModalOpen, setFloorModalOpen] = useState(false);
  const [editingFloor, setEditingFloor] = useState(null);
  const [floorNameInput, setFloorNameInput] = useState("");

  // Table modal state
  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [editingTable, setEditingTable] = useState(null);
  const [tableNameInput, setTableNameInput] = useState("");

  // Safe delete confirmation state
  const [deleteDialog, setDeleteDialog] = useState(null);
  // shape: { type: "floor" | "table", item, checking, canDelete, reason }

  const loadData = useCallback(async ({ silent = false } = {}) => {
    // Hydrate cached floors/tables/sessions immediately when offline or loading.
    if (!navigator.onLine) {
      const cached = await readCachedTableManagementData();
      setFloors(cached.floors);
      setTables(cached.tables);
      setActiveSessions(cached.activeSessions);
      setSelectedFloorId((prev) => {
        if (prev && cached.floors.some((f) => f.id === prev)) return prev;
        return cached.floors[0]?.id || "";
      });
      setLoading(false);
      if (!silent) {
        setError("You are offline. Showing last saved floors and tables (read-only until online).");
      }
      return;
    }

    if (!silent) setLoading(true);
    try {
      const data = await fetchTableManagementData();
      setFloors(data.floors);
      setTables(data.tables);
      setActiveSessions(data.activeSessions);
      setError("");

      setSelectedFloorId((prev) => {
        if (prev && data.floors.some((f) => f.id === prev)) return prev;
        return data.floors[0]?.id || "";
      });
    } catch (err) {
      console.error("Failed to load table management data:", err);
      const cached = await readCachedTableManagementData();
      if (cached.floors.length || cached.tables.length) {
        setFloors(cached.floors);
        setTables(cached.tables);
        setActiveSessions(cached.activeSessions);
        setSelectedFloorId((prev) => {
          if (prev && cached.floors.some((f) => f.id === prev)) return prev;
          return cached.floors[0]?.id || "";
        });
      }
      setError(
        err.message ||
          "Could not load floors and tables. Check Supabase permissions and RLS policies."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      loadData({ silent: true });
    }, 0);

    let channel = null;

    const subscribe = () => {
      if (channel || !navigator.onLine) return;
      channel = supabase
        .channel("table-management-live")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "floors" },
          () => loadData({ silent: true })
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "restaurant_tables" },
          () => loadData({ silent: true })
        )
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "table_sessions" },
          () => loadData({ silent: true })
        )
        .subscribe();
    };

    const unsubscribe = () => {
      if (!channel) return;
      supabase.removeChannel(channel);
      channel = null;
    };

    const handleOnline = () => {
      subscribe();
      loadData({ silent: true });
    };

    subscribe();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", unsubscribe);

    return () => {
      window.clearTimeout(initialTimer);
      unsubscribe();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", unsubscribe);
    };
  }, [loadData]);

  // Lookup maps for fast rendering
  const activeSessionByTableId = useMemo(() => {
    const map = new Map();
    activeSessions.forEach((session) => {
      map.set(session.table_id, session);
    });
    return map;
  }, [activeSessions]);

  const floorStats = useMemo(() => {
    const stats = new Map();
    floors.forEach((floor) => {
      stats.set(floor.id, { total: 0, occupied: 0 });
    });

    tables.forEach((table) => {
      const entry = stats.get(table.floor_id) || { total: 0, occupied: 0 };
      entry.total += 1;
      if (activeSessionByTableId.has(table.id)) {
        entry.occupied += 1;
      }
      stats.set(table.floor_id, entry);
    });

    return stats;
  }, [floors, tables, activeSessionByTableId]);

  const selectedFloor = useMemo(
    () => floors.find((floor) => floor.id === selectedFloorId) || null,
    [floors, selectedFloorId]
  );

  const floorTables = useMemo(
    () => tables.filter((table) => table.floor_id === selectedFloorId),
    [tables, selectedFloorId]
  );

  const occupiedTotal = useMemo(() => {
    let count = 0;
    tables.forEach((table) => {
      if (activeSessionByTableId.has(table.id)) count += 1;
    });
    return count;
  }, [tables, activeSessionByTableId]);

  const availableTotal = Math.max(0, tables.length - occupiedTotal);

  // ---- Floor handlers ----

  const openAddFloorModal = () => {
    setEditingFloor(null);
    setFloorNameInput("");
    setFloorModalOpen(true);
  };

  const openEditFloorModal = (floor) => {
    setEditingFloor(floor);
    setFloorNameInput(floor.name || "");
    setFloorModalOpen(true);
  };

  const handleSaveFloor = async (event) => {
    event.preventDefault();
    const cleanName = floorNameInput.trim();
    if (!cleanName) {
      setError("Please enter a floor name.");
      return;
    }

    const duplicate = floors.some(
      (f) =>
        f.name.trim().toLowerCase() === cleanName.toLowerCase() &&
        f.id !== editingFloor?.id
    );
    if (duplicate) {
      setError(`A floor named "${cleanName}" already exists.`);
      return;
    }

    setSaving(true);
    setError("");
    try {
      if (editingFloor) {
        const updated = await updateFloor(editingFloor.id, cleanName);
        setFloors((prev) =>
          prev.map((floor) => (floor.id === updated.id ? updated : floor))
        );
        setNotice(`Floor renamed to "${updated.name}".`);
      } else {
        const created = await createFloor(cleanName);
        setFloors((prev) => [...prev, created]);
        setSelectedFloorId(created.id);
        setNotice(`Floor "${created.name}" created.`);
      }
      setFloorModalOpen(false);
    } catch (err) {
      console.error("Failed to save floor:", err);
      setError(err.message || "Could not save floor.");
    } finally {
      setSaving(false);
    }
  };

  const requestDeleteFloor = async (floor) => {
    setDeleteDialog({
      type: "floor",
      item: floor,
      checking: true,
      canDelete: false,
      reason: "",
    });

    try {
      const check = await checkFloorDeletable(floor.id);
      setDeleteDialog({
        type: "floor",
        item: floor,
        checking: false,
        canDelete: check.canDelete,
        reason: check.reason,
      });
    } catch (err) {
      console.error("Failed to check floor dependencies:", err);
      setDeleteDialog({
        type: "floor",
        item: floor,
        checking: false,
        canDelete: false,
        reason: err.message || "Could not verify floor dependencies.",
      });
    }
  };

  // ---- Table handlers ----

  const openAddTableModal = () => {
    if (!selectedFloor) return;
    setEditingTable(null);
    setTableNameInput("");
    setTableModalOpen(true);
  };

  const openEditTableModal = (table) => {
    setEditingTable(table);
    setTableNameInput(table.table_name || "");
    setTableModalOpen(true);
  };

  const handleSaveTable = async (event) => {
    event.preventDefault();
    const cleanName = tableNameInput.trim();
    if (!cleanName) {
      setError("Please enter a table name or number.");
      return;
    }

    const targetFloorId = editingTable?.floor_id || selectedFloorId;
    const duplicate = tables.some(
      (t) =>
        t.floor_id === targetFloorId &&
        t.table_name.trim().toLowerCase() === cleanName.toLowerCase() &&
        t.id !== editingTable?.id
    );
    if (duplicate) {
      setError(
        `Table "${cleanName}" already exists on ${selectedFloor?.name || "this floor"}.`
      );
      return;
    }

    setSaving(true);
    setError("");
    try {
      if (editingTable) {
        const updated = await updateTable(editingTable.id, cleanName);
        setTables((prev) =>
          prev.map((table) => (table.id === updated.id ? updated : table))
        );
        setNotice(`Table renamed to "${updated.table_name}".`);
      } else {
        const created = await createTable(selectedFloorId, cleanName);
        setTables((prev) => [...prev, created]);
        setNotice(
          `Table "${created.table_name}" added to ${selectedFloor?.name || "floor"}.`
        );
      }
      setTableModalOpen(false);
    } catch (err) {
      console.error("Failed to save table:", err);
      setError(err.message || "Could not save table.");
    } finally {
      setSaving(false);
    }
  };

  const requestDeleteTable = async (table) => {
    setDeleteDialog({
      type: "table",
      item: table,
      checking: true,
      canDelete: false,
      reason: "",
    });

    try {
      const check = await checkTableDeletable(table.id);
      setDeleteDialog({
        type: "table",
        item: table,
        checking: false,
        canDelete: check.canDelete,
        reason: check.reason,
      });
    } catch (err) {
      console.error("Failed to check table dependencies:", err);
      setDeleteDialog({
        type: "table",
        item: table,
        checking: false,
        canDelete: false,
        reason: err.message || "Could not verify table dependencies.",
      });
    }
  };

  const confirmDelete = async () => {
    if (!deleteDialog || !deleteDialog.canDelete) return;

    setSaving(true);
    setError("");
    try {
      if (deleteDialog.type === "floor") {
        const floorId = deleteDialog.item.id;
        await deleteFloor(floorId);
        const remaining = floors.filter((floor) => floor.id !== floorId);
        setFloors(remaining);
        if (selectedFloorId === floorId) {
          setSelectedFloorId(remaining[0]?.id || "");
        }
        setNotice(`Floor "${deleteDialog.item.name}" deleted.`);
      } else {
        const tableId = deleteDialog.item.id;
        await deleteTable(tableId);
        setTables((prev) => prev.filter((table) => table.id !== tableId));
        setNotice(`Table "${deleteDialog.item.table_name}" deleted.`);
      }
      setDeleteDialog(null);
    } catch (err) {
      console.error("Delete failed:", err);
      setError(err.message || "Could not delete record.");
      setDeleteDialog(null);
    } finally {
      setSaving(false);
    }
  };

  // ---- Session & POS handoff ----

  const handleOpenTable = async (table) => {
    setStartingTableId(table.id);
    setError("");
    try {
      const { session, created } = await startOrGetTableSession(table.id);

      // Update local active sessions immediately so UI reflects occupied status.
      setActiveSessions((prev) => {
        if (prev.some((s) => s.id === session.id)) return prev;
        return [...prev, session];
      });

      const context = {
        tableId: table.id,
        tableName: table.table_name,
        floorId: table.floor_id,
        floorName:
          floors.find((floor) => floor.id === table.floor_id)?.name || "",
        sessionId: session.id,
        sessionStatus: session.status,
        sessionOpenedAt: session.opened_at,
        created,
      };

      setNotice(
        created
          ? `Started session ${shortSessionId(session.id)} for ${table.table_name}.`
          : `Loaded active session ${shortSessionId(session.id)} for ${table.table_name}.`
      );

      onOpenTableOrder?.(context);
    } catch (err) {
      console.error("Failed to open table session:", err);
      setError(err.message || "Could not open a session for this table.");
    } finally {
      setStartingTableId(null);
    }
  };

  return (
    <section>
      <PageHeader
        title="Table Management"
        subtitle="Manage restaurant floors, tables, and active dine-in sessions."
        actions={
          <>
            <button
              type="button"
              onClick={() => loadData()}
              disabled={loading}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
              Refresh
            </button>
            <button
              type="button"
              onClick={openAddFloorModal}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#dc2626] px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700"
            >
              <Plus size={16} />
              Add Floor
            </button>
          </>
        }
      />

      {error && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span className="flex items-start gap-2">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={() => setError("")}
            aria-label="Dismiss error"
            className="shrink-0 opacity-60 hover:opacity-100"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {notice && (
        <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span className="flex items-start gap-2">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
            <span>{notice}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Dismiss message"
            className="shrink-0 opacity-60 hover:opacity-100"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Summary Stats */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatsCard
          title="Total Floors"
          value={floors.length}
          icon={Layers}
          tone="slate"
        />
        <StatsCard
          title="Total Tables"
          value={tables.length}
          icon={LayoutGrid}
          tone="red"
        />
        <StatsCard
          title="Available"
          value={availableTotal}
          icon={CheckCircle2}
          tone="emerald"
        />
        <StatsCard
          title="Occupied"
          value={occupiedTotal}
          icon={UtensilsCrossed}
          tone="amber"
        />
      </div>

      {loading && floors.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center text-sm text-slate-500">
          Loading floors and tables...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Floors List */}
          <aside className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-4 xl:col-span-3">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Floors</h2>
              <span className="text-xs text-slate-500">
                {floors.length} {floors.length === 1 ? "floor" : "floors"}
              </span>
            </div>

            {floors.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center">
                <Layers size={24} className="mx-auto text-slate-300" />
                <p className="mt-2 text-sm font-medium text-slate-700">
                  No floors yet
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Add your first floor (e.g., Ground Floor, Rooftop).
                </p>
                <button
                  type="button"
                  onClick={openAddFloorModal}
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#dc2626] px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                >
                  <Plus size={14} />
                  Add Floor
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {floors.map((floor) => {
                  const isSelected = floor.id === selectedFloorId;
                  const stat = floorStats.get(floor.id) || {
                    total: 0,
                    occupied: 0,
                  };

                  return (
                    <div
                      key={floor.id}
                      className={`group rounded-xl border p-3 transition ${
                        isSelected
                          ? "border-[#dc2626] bg-red-50/70 shadow-sm"
                          : "border-slate-200 bg-white hover:border-slate-300"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedFloorId(floor.id)}
                        className="w-full text-left"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900">
                            {floor.name}
                          </span>
                          <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                            {stat.total} {stat.total === 1 ? "table" : "tables"}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
                          <span className="text-emerald-700">
                            {Math.max(0, stat.total - stat.occupied)} free
                          </span>
                          <span>•</span>
                          <span
                            className={
                              stat.occupied > 0
                                ? "font-medium text-amber-700"
                                : "text-slate-500"
                            }
                          >
                            {stat.occupied} occupied
                          </span>
                        </div>
                      </button>

                      <div className="mt-2.5 flex items-center justify-end gap-1 border-t border-slate-100 pt-2">
                        <button
                          type="button"
                          onClick={() => openEditFloorModal(floor)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-600 hover:bg-white hover:text-slate-900"
                          title="Edit floor"
                        >
                          <Pencil size={13} />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => requestDeleteFloor(floor)}
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                          title="Delete floor"
                        >
                          <Trash2 size={13} />
                          Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>

          {/* Tables Panel */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 lg:col-span-8 xl:col-span-9">
            {!selectedFloor ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 px-6 py-20 text-center">
                <LayoutGrid size={28} className="text-slate-300" />
                <p className="mt-3 text-base font-semibold text-slate-800">
                  Select or create a floor
                </p>
                <p className="mt-1 max-w-sm text-sm text-slate-500">
                  Choose a floor from the list to view, add, edit, or manage its
                  tables and active sessions.
                </p>
              </div>
            ) : (
              <>
                <div className="mb-4 flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-semibold text-slate-900">
                      {selectedFloor.name}
                    </h2>
                    <p className="mt-0.5 text-sm text-slate-500">
                      {floorTables.length}{" "}
                      {floorTables.length === 1 ? "table" : "tables"} on this
                      floor
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openAddTableModal}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800"
                  >
                    <Plus size={16} />
                    Add Table
                  </button>
                </div>

                {floorTables.length === 0 ? (
                  <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 px-6 py-16 text-center">
                    <UtensilsCrossed size={26} className="text-slate-300" />
                    <p className="mt-3 text-sm font-semibold text-slate-800">
                      No tables on {selectedFloor.name}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Add tables such as T-01, T-02, or VIP-1.
                    </p>
                    <button
                      type="button"
                      onClick={openAddTableModal}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#dc2626] px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-700"
                    >
                      <Plus size={15} />
                      Add First Table
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {floorTables.map((table) => {
                      const session = activeSessionByTableId.get(table.id);
                      const isOccupied = Boolean(session);
                      const isBusy = startingTableId === table.id;

                      return (
                        <article
                          key={table.id}
                          className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                            isOccupied
                              ? "border-amber-300 bg-amber-50/40"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <h3 className="text-lg font-bold text-slate-900">
                                  {table.table_name}
                                </h3>
                                <p className="text-xs text-slate-500">
                                  {selectedFloor.name}
                                </p>
                              </div>
                              <span
                                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                  isOccupied
                                    ? "border-amber-200 bg-amber-100 text-amber-800"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-700"
                                }`}
                              >
                                {isOccupied ? "Occupied" : "Available"}
                              </span>
                            </div>

                            {isOccupied ? (
                              <div className="mt-3 rounded-xl border border-amber-200/80 bg-white/80 p-2.5 text-xs text-slate-600">
                                <p className="font-semibold text-amber-900">
                                  Active Session: #{shortSessionId(session.id)}
                                </p>
                                <p className="mt-1 flex items-center gap-1 text-slate-500">
                                  <Clock size={12} />
                                  Opened {formatOpenedTime(session.opened_at)}
                                </p>
                              </div>
                            ) : (
                              <div className="mt-3 rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-500">
                                Ready for a new dine-in session
                              </div>
                            )}
                          </div>

                          <div className="mt-4 space-y-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleOpenTable(table)}
                              className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
                                isOccupied
                                  ? "bg-amber-600 text-white hover:bg-amber-700"
                                  : "bg-[#dc2626] text-white hover:bg-red-700"
                              }`}
                            >
                              {isOccupied ? (
                                <>
                                  <ShoppingCart size={15} />
                                  {isBusy
                                    ? "Opening session..."
                                    : "Open Session / Add Items"}
                                </>
                              ) : (
                                <>
                                  <Play size={15} />
                                  {isBusy ? "Starting session..." : "Start Order"}
                                </>
                              )}
                            </button>

                            <div className="flex items-center justify-end gap-1 border-t border-slate-200/60 pt-2">
                              <button
                                type="button"
                                onClick={() => openEditTableModal(table)}
                                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                              >
                                <Pencil size={13} />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => requestDeleteTable(table)}
                                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                              >
                                <Trash2 size={13} />
                                Delete
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Add / Edit Floor Modal */}
      <Modal
        open={floorModalOpen}
        title={editingFloor ? "Edit Floor" : "Add Floor"}
        onClose={() => !saving && setFloorModalOpen(false)}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setFloorModalOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="floor-form"
              disabled={saving}
              className="rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {saving ? "Saving..." : editingFloor ? "Save Changes" : "Create Floor"}
            </button>
          </div>
        }
      >
        <form id="floor-form" onSubmit={handleSaveFloor} className="space-y-3">
          <div>
            <label
              htmlFor="floor-name"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Floor Name
            </label>
            <input
              id="floor-name"
              type="text"
              autoFocus
              value={floorNameInput}
              onChange={(event) => setFloorNameInput(event.target.value)}
              placeholder="e.g., Ground Floor, First Floor, Rooftop"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#dc2626] focus:ring-2 focus:ring-red-100"
            />
          </div>
        </form>
      </Modal>

      {/* Add / Edit Table Modal */}
      <Modal
        open={tableModalOpen}
        title={
          editingTable
            ? "Edit Table"
            : `Add Table${selectedFloor ? ` — ${selectedFloor.name}` : ""}`
        }
        onClose={() => !saving && setTableModalOpen(false)}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setTableModalOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="table-form"
              disabled={saving}
              className="rounded-lg bg-[#dc2626] px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
            >
              {saving ? "Saving..." : editingTable ? "Save Changes" : "Add Table"}
            </button>
          </div>
        }
      >
        <form id="table-form" onSubmit={handleSaveTable} className="space-y-3">
          <div>
            <label
              htmlFor="table-name"
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              Table Name / Number
            </label>
            <input
              id="table-name"
              type="text"
              autoFocus
              value={tableNameInput}
              onChange={(event) => setTableNameInput(event.target.value)}
              placeholder="e.g., T-01, T-02, Outdoor-1"
              className="w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-[#dc2626] focus:ring-2 focus:ring-red-100"
            />
          </div>
        </form>
      </Modal>

      {/* Safe Deletion Confirmation Modal */}
      <Modal
        open={Boolean(deleteDialog)}
        title={
          deleteDialog?.type === "floor" ? "Delete Floor" : "Delete Table"
        }
        onClose={() => !saving && setDeleteDialog(null)}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setDeleteDialog(null)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              {deleteDialog?.canDelete ? "Cancel" : "Close"}
            </button>
            {deleteDialog?.canDelete && (
              <button
                type="button"
                disabled={saving}
                onClick={confirmDelete}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {saving ? "Deleting..." : "Confirm Delete"}
              </button>
            )}
          </div>
        }
      >
        {deleteDialog?.checking ? (
          <p className="text-sm text-slate-600">
            Checking active sessions and historical records...
          </p>
        ) : deleteDialog?.canDelete ? (
          <div className="space-y-2 text-sm text-slate-600">
            <p>
              Are you sure you want to delete{" "}
              <span className="font-semibold text-slate-900">
                {deleteDialog.type === "floor"
                  ? deleteDialog.item.name
                  : deleteDialog.item.table_name}
              </span>
              ?
            </p>
            <p className="text-xs text-slate-500">
              No active sessions or historical dependencies were found. This
              action cannot be undone.
            </p>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-700" />
            <div>
              <p className="font-semibold">Deletion blocked</p>
              <p className="mt-1 text-xs text-amber-800">
                {deleteDialog?.reason}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
