// Route-level skeleton loaders — har page ke layout jaisi shape,
// taake navigation par page na hile (CLS-free loading).

const Block = ({ className = "" }) => (
  <div className={`animate-pulse rounded bg-gray-200 ${className}`} />
);

const wrap = "min-h-screen animate-pulse bg-[#fffafa]";

// /allfood — TopNavbor + SearchBar + Popular + category sections
export const MenuPageSkeleton = () => (
  <div className={wrap} aria-busy="true" aria-label="Loading menu">
    {/* TopNavbor */}
    <div className="h-14 bg-gray-100" />
    {/* SearchBar */}
    <div className="flex justify-center pt-7">
      <Block className="h-[44px] w-[90%] rounded-full sm:h-[50px] lg:h-[56px] lg:w-[40%]" />
    </div>
    {/* Popular items */}
    <div className="px-4 pt-7 lg:px-8">
      <Block className="h-8 w-44" />
      <Block className="mt-2 h-5 w-36" />
      <div className="mt-7 flex flex-wrap justify-center gap-5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="w-[46%] overflow-hidden rounded-2xl bg-white lg:w-[23%]">
            <Block className="aspect-square rounded-2xl" />
            <div className="px-3 pb-5 pt-3">
              <Block className="h-6 w-3/4" />
              <Block className="mt-3 h-6 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    </div>
    {/* Category banner + menu cards */}
    {[0, 1].map((s) => (
      <div key={s}>
        <div className="mx-auto mt-8 flex h-32 w-[96%] items-center justify-center rounded-xl sm:h-44">
          <Block className="h-10 w-1/2" />
        </div>
        <div className="flex flex-wrap items-center justify-center gap-4 px-2 pt-7 lg:pt-10">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="flex w-full gap-2 rounded-xl bg-gray-100 px-2 py-2 sm:px-3 lg:w-[32%]"
            >
              <div className="flex w-[65%] flex-col gap-3 px-1 sm:px-2">
                <Block className="h-6 w-3/4" />
                <Block className="h-4 w-1/2" />
                <Block className="h-4 w-2/3" />
              </div>
              <div className="flex w-[35%] items-center pt-2">
                <Block className="aspect-square w-full rounded-xl" />
              </div>
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
);

// /allfood/:categoryId/:itemId — product modal: image half + details half
export const ProductPageSkeleton = () => (
  <div className="fixed inset-0 z-50 flex justify-center bg-black/50 p-3 sm:p-6">
    <div className="relative flex h-[90dvh] max-h-[650px] w-full max-w-[900px] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl md:flex-row">
      <div className="md:w-1/2">
        <Block className="h-[260px] w-full rounded-none sm:h-[320px] md:h-full" />
      </div>
      <div className="flex flex-1 flex-col gap-4 p-5 sm:p-7 md:w-1/2">
        <Block className="h-9 w-2/3" />
        <Block className="h-5 w-1/3" />
        <Block className="h-5 w-1/2" />
        <div className="mt-4 flex gap-3">
          <Block className="h-12 flex-1 rounded-2xl" />
          <Block className="h-12 w-24 rounded-2xl" />
        </div>
        <Block className="mt-auto h-14 w-full rounded-2xl" />
      </div>
    </div>
  </div>
);

// /checkout — form left, summary right (lg:grid-cols-[1fr_400px])
export const CheckoutPageSkeleton = () => (
  <div className="min-h-screen bg-gray-50 px-3 py-4 sm:px-6 sm:py-8">
    <div className="mx-auto grid w-full max-w-[1200px] gap-6 pt-12 lg:grid-cols-[1fr_400px]">
      <div className="space-y-4">
        <Block className="h-16 w-56 rounded-2xl" />
        <div className="space-y-4 rounded-3xl border border-gray-100 bg-white p-4 shadow-sm sm:p-8">
          <Block className="h-6 w-40" />
          {[0, 1, 2, 3].map((i) => (
            <div key={i}>
              <Block className="mb-2 h-4 w-28" />
              <Block className="h-12 w-full rounded-2xl sm:h-14" />
            </div>
          ))}
          <Block className="h-14 w-full rounded-2xl" />
        </div>
      </div>
      <aside className="space-y-4 lg:sticky lg:top-6 lg:self-start">
        <div className="space-y-3 rounded-3xl border border-gray-100 bg-white p-4 shadow-sm">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-3">
              <Block className="size-16 shrink-0 rounded-xl sm:size-20" />
              <div className="flex-1 space-y-2">
                <Block className="h-4 w-3/4" />
                <Block className="h-4 w-1/2" />
              </div>
            </div>
          ))}
          <Block className="h-px w-full" />
          <Block className="h-6 w-full" />
        </div>
        <Block className="h-14 w-full rounded-2xl" />
      </aside>
    </div>
  </div>
);

// /signin aur /signup — centered card
export const AuthPageSkeleton = () => (
  <div className={wrap}>
    <div className="grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-md space-y-4 rounded-3xl border border-white bg-white/90 p-7 shadow-xl">
        <Block className="mx-auto h-12 w-12 rounded-2xl" />
        <Block className="mx-auto h-8 w-2/3" />
        <Block className="mx-auto h-4 w-1/2" />
        {[0, 1].map((i) => (
          <div key={i} className="space-y-2">
            <Block className="h-4 w-24" />
            <Block className="h-12 w-full rounded-xl" />
          </div>
        ))}
        <Block className="h-12 w-full rounded-xl" />
      </div>
    </div>
  </div>
);

// /managerpanel aur /owneradminpanel — sidebar + topbar + content
export const AdminPanelSkeleton = () => (
  <div className="flex min-h-screen bg-[var(--color-box)]">
    {/* Sidebar */}
    <aside className="hidden w-1/5 shrink-0 flex-col gap-3 border-r border-slate-200 bg-white p-4 lg:flex">
      <Block className="h-10 w-3/4" />
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <Block key={i} className="h-10 w-full rounded-xl" />
      ))}
    </aside>
    <div className="min-w-0 flex-1 p-4 sm:p-6">
      {/* Topbar */}
      <div className="mb-6 flex items-center justify-between">
        <Block className="h-8 w-48" />
        <Block className="h-10 w-32 rounded-xl" />
      </div>
      {/* Stats cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-2xl border border-slate-200 bg-white p-5">
            <Block className="h-4 w-24" />
            <Block className="mt-3 h-8 w-32" />
          </div>
        ))}
      </div>
      {/* Table */}
      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-5">
        <Block className="h-6 w-40" />
        <div className="mt-4 space-y-3">
          {[0, 1, 2, 3, 4].map((i) => (
            <Block key={i} className="h-10 w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  </div>
);
