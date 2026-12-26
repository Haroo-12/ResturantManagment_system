import { X } from "lucide-react";

export default function Sidebar({
  brand = "Cafe Business",
  title,
  items,
  activeId,
  onSelect,
  open,
  onClose,
}) {
  return (
    <>
      <button
        type="button"
        className={`fixed inset-0 z-30 bg-slate-900/40 transition-opacity duration-200 lg:hidden ${
          open ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
        aria-label="Close sidebar"
        aria-hidden={!open}
        tabIndex={open ? 0 : -1}
        onClick={onClose}
      />

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex h-dvh w-72 max-w-[85vw] flex-col overflow-x-hidden border-r border-slate-200 bg-white shadow-xl transition-transform duration-200 ease-out lg:fixed lg:left-0 lg:top-0 lg:h-screen lg:w-[20%] lg:max-w-none lg:translate-x-0 lg:shadow-none ${
          open ? "translate-x-0" : "-translate-x-full pointer-events-none lg:pointer-events-auto"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold uppercase tracking-wider text-[#dc2626]">{brand}</p>
            <h2 className="mt-0.5 truncate text-lg font-semibold text-slate-900">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Close menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-x-hidden overflow-y-auto p-3">
          {items.map((item) => {
            const Icon = item.icon;
            const active = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelect(item.id);
                  onClose?.();
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium ${
                  active
                    ? "bg-[#dc2626] text-white shadow-sm"
                    : "text-slate-600 hover:bg-[var(--color-box)] hover:text-slate-900"
                }`}
              >
                {Icon ? <Icon size={18} className="shrink-0" /> : null}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
