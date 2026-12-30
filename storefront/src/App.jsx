import { liteClient as algoliasearch } from 'algoliasearch/lite'
import {
  InstantSearch,
  useSearchBox,
  useHits,
  useRefinementList,
  useMenu,
  useRange,
  useSortBy,
  useStats,
  useClearRefinements,
  usePagination,
} from 'react-instantsearch'
import { Disclosure, DisclosureButton, DisclosurePanel, Dialog, DialogPanel, DialogBackdrop, Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react'
import {
  MagnifyingGlassIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  MinusIcon,
  PlusIcon,
  FunnelIcon,
  XMarkIcon,
} from '@heroicons/react/20/solid'
import { MapPinIcon, TruckIcon, Cog8ToothIcon, WrenchScrewdriverIcon, EnvelopeIcon, ArrowLeftIcon, PhoneIcon } from '@heroicons/react/24/outline'
import clsx from 'clsx'
import { useState, useEffect } from 'react'
import { Routes, Route, Link, useParams, useLocation } from 'react-router-dom'

// The published page injects this dealer's Algolia credentials and index. For local
// development they come from storefront/.env instead (see .env.example).
const CONFIG = (typeof window !== 'undefined' && window.__INVENTORY__) || {}
const APP_ID = CONFIG.appId || import.meta.env.VITE_ALGOLIA_APP_ID
const SEARCH_KEY = CONFIG.searchKey || import.meta.env.VITE_ALGOLIA_SEARCH_KEY
const INDEX_NAME = CONFIG.indexName || import.meta.env.VITE_ALGOLIA_INDEX || 'inventory'

const searchClient = algoliasearch(APP_ID, SEARCH_KEY)

// HubSpot's public form-submission endpoint. Posting here creates (or updates) the contact in
// the dealer's own CRM with a form-submission timeline entry — what a dealer actually checks.
const LEAD_ENDPOINT = CONFIG.portalId && CONFIG.leadFormId
  ? `https://api.hsforms.com/submissions/v3/integration/submit/${CONFIG.portalId}/${CONFIG.leadFormId}`
  : null

async function submitLead(form, vehicle) {
  const data = new FormData(form)
  const detail = [
    vehicle?.year && vehicle?.make && vehicle?.model ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : null,
    vehicle?.stockNumber ? `Stock #${vehicle.stockNumber}` : null,
    vehicle?.vin ? `VIN ${vehicle.vin}` : null,
  ].filter(Boolean).join(' · ')
  // Vehicle identifiers ride along inside `message`: they are the whole point of the enquiry,
  // and using a default property avoids requiring a custom-property scope from the dealer.
  const message = [data.get('message'), detail && `— ${detail}`].filter(Boolean).join('\n\n')

  const res = await fetch(LEAD_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: [
        { name: 'firstname', value: data.get('first_name') || '' },
        { name: 'lastname', value: data.get('last_name') || '' },
        { name: 'email', value: data.get('email') || '' },
        { name: 'phone', value: data.get('phone') || '' },
        { name: 'message', value: message },
      ],
      context: {
        pageUri: typeof window !== 'undefined' ? window.location.href : '',
        pageName: detail || 'Vehicle inquiry',
      },
    }),
  })
  if (!res.ok) throw new Error(`Form submission failed (${res.status})`)
}

// Coerce before testing: a price arriving as the string "0" is truthy, and would render as
// "$0" — which reads as free rather than as "ask us". Anything at or below zero, or
// unparseable, is a vehicle without a published price.
const money = (n) => {
  const v = Number(n)
  return Number.isFinite(v) && v > 0 ? '$' + v.toLocaleString() : 'Call for Price'
}

// Sorting switches to a replica index. Names must derive from this dealer's own index, or
// picking a sort would show a different dealer's inventory. Installs do not create replicas,
// so the menu is hidden on published pages unless the page sets `sortReplicas: true`.
const HAS_SORT_REPLICAS = CONFIG.sortReplicas ?? !CONFIG.indexName
const SORTS = [
  { label: 'Relevance', value: INDEX_NAME },
  { label: 'Price: Low to High', value: `${INDEX_NAME}_price_asc` },
  { label: 'Price: High to Low', value: `${INDEX_NAME}_price_desc` },
  { label: 'Year: Newest', value: `${INDEX_NAME}_year_desc` },
]

function placeholder(seed, label) {
  const c = ['#3a4756', '#4a5568', '#334155', '#42505f'][seed % 4]
  const s = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="#20272f"/></linearGradient></defs><rect width="480" height="360" fill="url(#g)"/><g fill="none" stroke="#8794a3" stroke-width="5" opacity="0.55"><rect x="150" y="185" width="110" height="66" rx="7"/><rect x="262" y="160" width="82" height="91" rx="7"/><circle cx="185" cy="258" r="17"/><circle cx="305" cy="258" r="17"/></g><text x="240" y="140" fill="#aeb8c4" font-family="Inter,Arial" font-size="17" font-weight="700" text-anchor="middle" opacity="0.85">${label}</text></svg>`
  return 'data:image/svg+xml,' + encodeURIComponent(s)
}

/* ---------- condition: sliding segmented toggle (in the sidebar) ---------- */
function ConditionToggle() {
  const { items, refine } = useMenu({ attribute: 'condition' })
  const refined = items.find((i) => i.isRefined)?.value || ''
  const seg = [
    { v: 'New', label: 'New' },
    { v: '', label: 'All' },
    { v: 'Used', label: 'Used' },
  ]
  const idx = Math.max(0, seg.findIndex((s) => s.v === refined))
  return (
    <div role="radiogroup" aria-label="Condition" className="relative flex rounded-lg bg-[var(--color-fog)] p-1">
      <span
        aria-hidden="true"
        className="absolute top-1 bottom-1 rounded-md bg-brand shadow-sm transition-all duration-200 ease-out"
        style={{ width: 'calc((100% - 0.5rem) / 3)', left: `calc(0.25rem + ${idx} * (100% - 0.5rem) / 3)` }}
      />
      {seg.map((s, i) => (
        <button
          key={s.label}
          type="button"
          role="radio"
          aria-checked={i === idx}
          onClick={() => {
            if (s.v === '') { if (refined) refine(refined) } else if (s.v !== refined) refine(s.v)
          }}
          className={clsx(
            'relative z-10 flex-1 rounded-md py-2 text-center text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
            i === idx ? 'text-white' : 'text-[var(--color-slate)] hover:text-gray-700',
          )}
        >
          {s.label}
        </button>
      ))}
    </div>
  )
}

/* ---------- search + sort + stats ---------- */
function SearchBox() {
  const { query, refine } = useSearchBox()
  return (
    <div className="relative flex-1">
      <MagnifyingGlassIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-gray-400" />
      <label htmlFor="q" className="sr-only">Search inventory</label>
      <input
        id="q"
        value={query}
        onChange={(e) => refine(e.currentTarget.value)}
        placeholder="Search make, model, VIN, or stock #…"
        className="w-full rounded-lg border border-gray-200 bg-white py-3 pr-4 pl-11 text-sm shadow-sm outline-none placeholder:text-gray-400 focus:border-brand focus:ring-2 focus:ring-brand/30"
      />
    </div>
  )
}

function SortMenu() {
  const { currentRefinement, options, refine } = useSortBy({ items: SORTS })
  const current = options.find((o) => o.value === currentRefinement)
  return (
    <Menu as="div" className="relative inline-block text-left">
      <MenuButton className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50">
        {current?.label || 'Sort'}
        <ChevronDownIcon aria-hidden="true" className="-mr-1 size-5 text-gray-400" />
      </MenuButton>
      <MenuItems
        transition
        className="absolute right-0 z-10 mt-2 w-52 origin-top-right rounded-lg bg-white shadow-2xl ring-1 ring-black/5 transition focus:outline-hidden data-closed:scale-95 data-closed:opacity-0 data-enter:duration-100 data-leave:duration-75"
      >
        <div className="py-1">
          {options.map((o) => (
            <MenuItem key={o.value}>
              <button
                onClick={() => refine(o.value)}
                className={clsx(
                  'block w-full px-4 py-2 text-left text-sm data-focus:bg-gray-100',
                  o.value === currentRefinement ? 'font-semibold text-gray-900' : 'text-gray-500',
                )}
              >
                {o.label}
              </button>
            </MenuItem>
          ))}
        </div>
      </MenuItems>
    </Menu>
  )
}

function Stats() {
  const { nbHits } = useStats()
  return <p className="text-sm font-medium text-gray-500">{nbHits.toLocaleString()} trucks</p>
}

function ClearFilters() {
  const { canRefine, refine } = useClearRefinements()
  if (!canRefine) return null
  return (
    <button onClick={refine} className="text-sm font-semibold text-brand hover:text-brand-dark">
      Reset filters
    </button>
  )
}

/* ---------- sidebar filters ---------- */
function FilterList({ attribute, transform }) {
  const { items, refine } = useRefinementList({ attribute, limit: 8, transformItems: transform })
  if (!items.length) return <p className="text-sm text-gray-400">No options</p>
  return (
    <div className="space-y-3">
      {items.map((item, i) => {
        const id = `f-${attribute}-${i}`
        return (
          <div key={item.value} className="flex items-center gap-3">
            <input
              id={id}
              type="checkbox"
              checked={item.isRefined}
              onChange={() => refine(item.value)}
              className="size-4 rounded border-gray-300 text-brand focus:ring-brand"
            />
            <label htmlFor={id} className="flex-1 text-sm text-gray-600">{item.label}</label>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-500">{item.count}</span>
          </div>
        )
      })}
    </div>
  )
}

function PriceRange() {
  const { start, range, refine } = useRange({ attribute: 'price' })
  const min = Number.isFinite(start[0]) ? start[0] : ''
  const max = Number.isFinite(start[1]) ? start[1] : ''
  return (
    <div className="flex items-end gap-3">
      <label className="flex-1 text-xs font-semibold tracking-wide text-gray-400 uppercase">
        Min
        <input
          type="number"
          defaultValue={min}
          placeholder={range.min != null ? String(range.min) : '0'}
          onBlur={(e) => refine([e.currentTarget.value ? Number(e.currentTarget.value) : undefined, start[1]])}
          className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold outline-none focus:border-brand focus:ring-2 focus:ring-brand/30"
        />
      </label>
      <label className="flex-1 text-xs font-semibold tracking-wide text-gray-400 uppercase">
        Max
        <input
          type="number"
          defaultValue={max}
          placeholder={range.max != null ? String(range.max) : '0'}
          onBlur={(e) => refine([start[0], e.currentTarget.value ? Number(e.currentTarget.value) : undefined])}
          className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-sm font-semibold outline-none focus:border-brand focus:ring-2 focus:ring-brand/30"
        />
      </label>
    </div>
  )
}

function FacetPanel({ name, defaultOpen, children }) {
  return (
    <Disclosure as="div" defaultOpen={defaultOpen} className="border-b border-gray-200 py-6">
      <h3 className="-my-3 flow-root">
        <DisclosureButton className="group flex w-full items-center justify-between py-3 text-sm text-gray-400 hover:text-gray-500">
          <span className="font-semibold text-gray-900">{name}</span>
          <span className="ml-6 flex items-center">
            <PlusIcon aria-hidden="true" className="size-5 group-data-open:hidden" />
            <MinusIcon aria-hidden="true" className="size-5 group-not-data-open:hidden" />
          </span>
        </DisclosureButton>
      </h3>
      <DisclosurePanel className="pt-6">{children}</DisclosurePanel>
    </Disclosure>
  )
}

/* ---------- product grid ---------- */
function TruckCard({ hit }) {
  const label = `${hit.year} ${hit.make}`
  // Use the dealer's own photo when the feed supplies one — the generated placeholder is a
  // fallback for vehicles that have none, not the default for every card.
  const img = hit.photos?.[0] || placeholder(hit.year || 0, label)
  const eng = [hit.spec_engine_make, hit.spec_engine, hit.spec_horsepower && `${hit.spec_horsepower} HP`].filter(Boolean).join(' ')
  const miles = hit.miles != null ? `${Number(hit.miles).toLocaleString()} mi` : ''
  return (
    <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition hover:shadow-lg">
      <div className="relative aspect-[4/3] bg-gray-100">
        <img src={img} alt={`${hit.year} ${hit.make} ${hit.model}`} className="size-full object-cover" />
        <span className={clsx('absolute top-3 left-3 rounded-md px-2.5 py-1 text-[11px] font-bold tracking-wide text-white uppercase', hit.condition === 'New' ? 'bg-brand' : 'bg-slate')}>
          {hit.condition}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-3 p-4">
        <Link to={`/inventory/${hit.slug}`} state={{ hit }} className="text-base font-bold tracking-tight text-gray-900 uppercase after:absolute after:inset-0">
          {hit.year} {hit.make} {hit.model}
        </Link>
        {/* Only render a chip that has a value — a feed without engine data would otherwise
            produce empty grey capsules, which read as broken rather than as absent. */}
        <div className="flex flex-wrap gap-1.5 empty:hidden">
          {[[TruckIcon, hit.bodyType], [Cog8ToothIcon, eng], [WrenchScrewdriverIcon, hit.spec_transmission]]
            .filter(([, v]) => v)
            .map(([Icon, v], i) => (
              <span key={i} className="inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-1 text-xs font-medium text-gray-600">
                <Icon className="size-3.5" />{v}
              </span>
            ))}
        </div>
        <div className="flex items-center gap-1.5 border-t border-gray-100 pt-3 text-xs font-medium text-gray-500">
          <MapPinIcon className="size-4 shrink-0 text-brand" />{hit.locationId || '—'}
        </div>
        <div className="mt-auto flex items-end justify-between">
          <div>
            <p className="text-[11px] font-semibold tracking-wide text-gray-400 uppercase">Our Price</p>
            <p className="text-xl font-extrabold tracking-tight text-gray-900">{money(hit.price)}</p>
          </div>
          <p className="text-xs text-gray-400">{miles}</p>
        </div>
        <Link to={`/inventory/${hit.slug}`} state={{ hit }} className="relative z-10 flex items-center justify-center gap-2 rounded-xl bg-brand py-2.5 text-sm font-semibold text-white transition hover:bg-brand-dark">
          <EnvelopeIcon className="size-4" /> Check Availability
        </Link>
      </div>
    </div>
  )
}

function Grid() {
  const { items } = useHits()
  if (!items.length) return <p className="col-span-full py-16 text-center text-gray-500">No trucks match your filters.</p>
  return (
    <>
      {items.map((hit) => (
        <TruckCard key={hit.objectID} hit={hit} />
      ))}
    </>
  )
}

function Pagination() {
  const { pages, currentRefinement, nbPages, isFirstPage, isLastPage, refine } = usePagination()
  if (nbPages <= 1) return null
  const btn = 'min-w-10 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-semibold hover:bg-gray-50 disabled:opacity-40'
  return (
    <nav className="mt-10 flex justify-center gap-2">
      <button className={btn} disabled={isFirstPage} onClick={() => refine(currentRefinement - 1)}>Prev</button>
      {pages.map((p) => (
        <button key={p} onClick={() => refine(p)} className={clsx(btn, p === currentRefinement && 'border-brand bg-brand text-white hover:bg-brand')}>
          {p + 1}
        </button>
      ))}
      <button className={btn} disabled={isLastPage} onClick={() => refine(currentRefinement + 1)}>Next</button>
    </nav>
  )
}

/* ---------- shared filter set (desktop sidebar + mobile drawer) ---------- */
function Filters() {
  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <SearchBox />
      </div>
      <div className="border-b border-gray-200 pb-6">
        <h3 className="mb-3 text-sm font-semibold text-[var(--color-ink)]">Condition</h3>
        <ConditionToggle />
      </div>
      <FacetPanel name="Price" defaultOpen><PriceRange /></FacetPanel>
      <FacetPanel name="Location"><FilterList attribute="locationId" /></FacetPanel>
      <FacetPanel name="Year"><FilterList attribute="year" /></FacetPanel>
      <FacetPanel name="Make"><FilterList attribute="make" /></FacetPanel>
      <FacetPanel name="Model"><FilterList attribute="model" /></FacetPanel>
      <FacetPanel name="Drivetrain"><FilterList attribute="spec_axles" /></FacetPanel>
      <FacetPanel name="Fuel Type"><FilterList attribute="fuelType" /></FacetPanel>
    </>
  )
}

/* ---------- search route ---------- */
function Search() {
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  return (
    <InstantSearch searchClient={searchClient} indexName={INDEX_NAME} future={{ preserveSharedStateOnUnmount: true }}>
      <div className="min-h-screen bg-white">
        {/* mobile filter drawer */}
        <Dialog open={mobileFiltersOpen} onClose={setMobileFiltersOpen} className="relative z-40 lg:hidden">
          <DialogBackdrop transition className="fixed inset-0 bg-black/30 transition-opacity duration-300 data-closed:opacity-0" />
          <div className="fixed inset-0 z-40 flex">
            <DialogPanel transition className="relative ml-auto flex size-full max-w-xs transform flex-col overflow-y-auto bg-white p-5 shadow-xl transition duration-300 ease-in-out data-closed:translate-x-full">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-[var(--color-ink)]">Filters</h2>
                <button type="button" onClick={() => setMobileFiltersOpen(false)} aria-label="Close filters" className="rounded-md p-1 text-gray-400 hover:text-gray-600">
                  <XMarkIcon className="size-6" />
                </button>
              </div>
              <Filters />
            </DialogPanel>
          </div>
        </Dialog>

        <main className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between border-b border-gray-200 pt-10 pb-6">
            <h1 className="text-2xl font-bold tracking-tight text-[var(--color-ink)] sm:text-3xl">{CONFIG.pageTitle || 'Truck Inventory'}</h1>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-4 py-3 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 lg:hidden"
              >
                <FunnelIcon className="size-4" /> Filters
              </button>
              {HAS_SORT_REPLICAS && <SortMenu />}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-x-8 gap-y-10 pt-6 pb-24 lg:grid-cols-4">
            <form className="hidden lg:block">
              <Filters />
            </form>

            <section className="lg:col-span-3">
              <div className="mb-6 flex items-center justify-between">
                <Stats />
                <ClearFilters />
              </div>
              <div className="grid grid-cols-1 gap-x-6 gap-y-8 sm:grid-cols-2 xl:grid-cols-3">
                <Grid />
              </div>
              <Pagination />
            </section>
          </div>
        </main>
      </div>
    </InstantSearch>
  )
}

/* ---------- detail route ---------- */
function specRows(hit) {
  return [
    ['Stock #', hit.stockNumber],
    ['VIN', hit.vin || hit.objectID],
    ['Body Type', hit.bodyType],
    ['Fuel Type', hit.fuelType],
    ['Condition', hit.condition],
    ['Exterior Color', hit.extColor],
    ['Miles', hit.miles != null ? Number(hit.miles).toLocaleString() : null],
    ['Wheelbase', hit.spec_wheelbase && `${hit.spec_wheelbase}"`],
    ['Engine', hit.spec_engine],
    ['Engine Make', hit.spec_engine_make],
    ['Horsepower', hit.spec_horsepower && `${hit.spec_horsepower} HP`],
    ['Transmission', hit.spec_transmission],
    ['Transmission Model', hit.spec_transmission_model],
    ['Axles', hit.spec_axles],
    ['Rear Axle Make', hit.spec_rear_axle_make],
    ['Rear Axle Ratio', hit.spec_rear_axle_ratio],
    ['Suspension', hit.spec_suspension],
  ].filter(([, v]) => v != null && v !== '')
}

const leadInput = 'w-full rounded-lg border border-gray-200 px-3 py-2.5 text-sm outline-none placeholder:text-gray-400 focus:border-brand focus:ring-2 focus:ring-brand/30'

function LeadModal({ open, onClose, vehicle }) {
  const [sent, setSent] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  const onSubmit = async (e) => {
    e.preventDefault()
    const form = e.currentTarget
    // No form provisioned for this portal yet: say so rather than showing a false "thanks".
    if (!LEAD_ENDPOINT) { setError("This site isn't set up to receive inquiries yet. Please call the dealer."); return }
    setSending(true); setError('')
    try {
      await submitLead(form, vehicle)
      setSent(true)
    } catch {
      setError('We could not send that just now. Please try again, or call the dealer.')
    } finally {
      setSending(false)
    }
  }
  const title = vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : ''
  const close = () => { onClose(false); setTimeout(() => setSent(false), 250) }
  return (
    <Dialog open={open} onClose={close} className="relative z-50">
      <DialogBackdrop transition className="fixed inset-0 bg-black/40 transition-opacity duration-200 data-closed:opacity-0" />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <DialogPanel transition className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl transition duration-200 data-closed:scale-95 data-closed:opacity-0">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h2 className="text-lg font-bold text-[var(--color-ink)]">Check Availability</h2>
              <p className="mt-0.5 text-sm text-[var(--color-slate)]">{title}{vehicle?.stockNumber ? ` · Stock #${vehicle.stockNumber}` : ''}</p>
            </div>
            <button type="button" onClick={close} aria-label="Close" className="rounded-md p-1 text-gray-400 hover:text-gray-600"><XMarkIcon className="size-5" /></button>
          </div>
          {sent ? (
            <div className="py-8 text-center">
              <p className="text-base font-semibold text-[var(--color-ink)]">Thanks — we'll be in touch shortly.</p>
              <button type="button" onClick={close} className="mt-6 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark">Done</button>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-3">
              {/* The vehicle the buyer is asking about, shown so they can confirm it and carried
                  as named fields so whatever handles the submission knows which truck it is. */}
              <div className="rounded-xl bg-gray-50 p-3">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-sm">
                  <div className="flex justify-between gap-2"><dt className="text-[var(--color-slate)]">Year</dt><dd className="font-semibold">{vehicle?.year || '—'}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-[var(--color-slate)]">Make</dt><dd className="font-semibold">{vehicle?.make || '—'}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-[var(--color-slate)]">Model</dt><dd className="font-semibold">{vehicle?.model || '—'}</dd></div>
                  <div className="flex justify-between gap-2"><dt className="text-[var(--color-slate)]">Stock #</dt><dd className="font-semibold">{vehicle?.stockNumber || '—'}</dd></div>
                </dl>
              </div>
              <input type="hidden" name="year" value={vehicle?.year ?? ''} />
              <input type="hidden" name="make" value={vehicle?.make ?? ''} />
              <input type="hidden" name="model" value={vehicle?.model ?? ''} />
              <input type="hidden" name="stock_number" value={vehicle?.stockNumber ?? ''} />
              <input type="hidden" name="vin" value={vehicle?.vin ?? ''} />
              <div className="grid grid-cols-2 gap-3">
                <input required name="first_name" placeholder="First name" className={leadInput} />
                <input required name="last_name" placeholder="Last name" className={leadInput} />
              </div>
              <input required type="email" name="email" placeholder="Email" className={leadInput} />
              <input type="tel" name="phone" placeholder="Phone" className={leadInput} />
              <textarea rows={3} name="message" defaultValue={title ? `I'm interested in the ${title}${vehicle?.stockNumber ? ` (Stock #${vehicle.stockNumber})` : ''}.` : ''} className={leadInput} />
              <button type="submit" disabled={sending} className="mt-1 w-full rounded-xl bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-60">
                {sending ? 'Sending…' : 'Send inquiry'}
              </button>
              {error && <p className="text-center text-xs font-medium text-red-600">{error}</p>}
              <p className="text-center text-xs text-gray-400">By submitting you agree to be contacted about this vehicle.</p>
            </form>
          )}
        </DialogPanel>
      </div>
    </Dialog>
  )
}

function Detail() {
  const { slug } = useParams()
  const location = useLocation()
  const [hit, setHit] = useState(location.state?.hit || null)
  const [leadOpen, setLeadOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    if (hit) return
    const vin = slug.split('-').pop().toUpperCase()
    searchClient
      .search({ requests: [{ indexName: INDEX_NAME, query: vin, hitsPerPage: 1 }] })
      .then((r) => setHit(r.results?.[0]?.hits?.[0] || null))
      .catch(() => setHit(null))
  }, [slug, hit])

  // Moving to another vehicle must reset the gallery: leaving the index where it was would
  // point past the end of a truck with fewer photos and render nothing.
  useEffect(() => { setActive(0); setShowAll(false) }, [slug])

  useEffect(() => {
    const n = hit?.photos?.length || 0
    if (n < 2) return
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') setActive((i) => (i - 1 + n) % n)
      if (e.key === 'ArrowRight') setActive((i) => (i + 1) % n)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [hit])

  if (!hit) return <div className="mx-auto max-w-3xl px-6 py-24 text-center text-gray-500">Loading vehicle…</div>

  const title = `${hit.year} ${hit.make} ${hit.model}`
  const photos = hit.photos && hit.photos.length ? hit.photos : ['']
  // Wrap around: reaching the last photo and pressing next should return to the first
  // rather than dead-ending, which is what a buyer flicking through 86 photos expects.
  const step = (d) => setActive((i) => (i + d + photos.length) % photos.length)
  const prev = () => step(-1)
  const next = () => step(1)
  const rows = specRows(hit)
  const half = Math.ceil(rows.length / 2)
  const cols = [rows.slice(0, half), rows.slice(half)]
  const highlights = [
    ['Engine', [hit.spec_engine_make, hit.spec_engine].filter(Boolean).join(' ')],
    ['Horsepower', hit.spec_horsepower && `${hit.spec_horsepower} HP`],
    ['Transmission', hit.spec_transmission],
    ['Miles', hit.miles != null ? Number(hit.miles).toLocaleString() : ''],
  ]

  return (
    <div className="min-h-screen bg-white">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <Link to="/" className="mb-6 inline-flex items-center gap-2 text-sm font-semibold text-[var(--color-slate)] hover:text-[var(--color-ink)]">
          <ArrowLeftIcon className="size-4" /> Back to inventory
        </Link>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-2">
          <div>
            <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-gray-100">
              <img src={photos[active] || placeholder(hit.year || 0, `${hit.year} ${hit.make}`)} alt={title} className="size-full object-cover" />
              <span className={clsx('absolute top-4 left-4 rounded-md px-3 py-1 text-xs font-bold tracking-wide text-white uppercase', hit.condition === 'New' ? 'bg-brand' : 'bg-slate')}>{hit.condition}</span>
              {photos.length > 1 && (
                <>
                  <button type="button" onClick={prev} aria-label="Previous photo"
                    className="absolute top-1/2 left-3 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-gray-800 shadow-md backdrop-blur transition hover:bg-white focus-visible:ring-2 focus-visible:ring-brand">
                    <ChevronLeftIcon className="size-5" />
                  </button>
                  <button type="button" onClick={next} aria-label="Next photo"
                    className="absolute top-1/2 right-3 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-gray-800 shadow-md backdrop-blur transition hover:bg-white focus-visible:ring-2 focus-visible:ring-brand">
                    <ChevronRightIcon className="size-5" />
                  </button>
                  <span className="absolute right-4 bottom-4 rounded-md bg-black/60 px-2.5 py-1 text-xs font-semibold text-white">
                    {active + 1} / {photos.length}
                  </span>
                </>
              )}
            </div>
            {photos.length > 1 && (
              <>
                <div className="mt-4 grid grid-cols-4 gap-3">
                  {photos.slice(0, showAll ? photos.length : 8).map((p, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setActive(i)}
                      aria-label={`Photo ${i + 1} of ${photos.length}`}
                      aria-current={i === active}
                      className={clsx(
                        'aspect-[4/3] overflow-hidden rounded-lg bg-gray-100 ring-1 transition',
                        i === active ? 'ring-2 ring-brand' : 'ring-gray-200 hover:ring-gray-400',
                      )}
                    >
                      <img src={p || placeholder((hit.year || 0) + i + 1, hit.make)} alt="" className="size-full object-cover" />
                    </button>
                  ))}
                </div>
                {/* Dealers upload dozens of photos per truck; showing four and silently dropping
                    the rest hides most of what they took the trouble to add. */}
                {photos.length > 8 && (
                  <button type="button" onClick={() => setShowAll((v) => !v)}
                    className="mt-3 text-sm font-semibold text-brand hover:underline">
                    {showAll ? 'Show fewer photos' : `Show all ${photos.length} photos`}
                  </button>
                )}
              </>
            )}
          </div>

          <div>
            <p className="text-sm font-semibold text-[var(--color-slate)]">{hit.bodyType} · Stock #{hit.stockNumber}</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight text-[var(--color-ink)] uppercase">{title}</h1>
            <div className="mt-3 flex items-center gap-2 text-sm font-medium text-[var(--color-slate)]">
              <MapPinIcon className="size-4 text-brand" /> {hit.locationId}
            </div>

            <div className="mt-6 rounded-2xl border border-gray-200 p-6">
              <p className="text-xs font-semibold tracking-wide text-[var(--color-slate)] uppercase">Our Price</p>
              <p className="text-4xl font-extrabold tracking-tight text-[var(--color-ink)]">{money(hit.price)}</p>
              <div className="mt-5 flex gap-3">
                <button type="button" onClick={() => setLeadOpen(true)} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand py-3 text-sm font-semibold text-white hover:bg-brand-dark"><EnvelopeIcon className="size-4" /> Check Availability</button>
                <button type="button" onClick={() => setLeadOpen(true)} className="flex items-center justify-center gap-2 rounded-xl border border-gray-200 px-5 py-3 text-sm font-semibold text-[var(--color-ink)] hover:bg-gray-50"><PhoneIcon className="size-4" /> Call</button>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-3">
              {highlights.map(([k, v]) => (
                <div key={k} className="rounded-xl bg-gray-50 p-4">
                  <p className="text-xs font-semibold tracking-wide text-[var(--color-slate)] uppercase">{k}</p>
                  <p className="mt-1 font-semibold text-[var(--color-ink)]">{v || '—'}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-10 rounded-2xl border border-gray-200 p-6 sm:p-8">
          <h2 className="text-lg font-bold text-[var(--color-ink)]">Basic Information</h2>
          <div className="mt-4 grid grid-cols-1 gap-x-14 sm:grid-cols-2">
            {cols.map((col, ci) => (
              <dl key={ci} className="divide-y divide-gray-100">
                {col.map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between py-3.5">
                    <dt className="text-sm text-[var(--color-slate)]">{k}</dt>
                    <dd className="text-sm font-semibold text-[var(--color-ink)]">{v}</dd>
                  </div>
                ))}
              </dl>
            ))}
          </div>
        </div>

        {hit.description && (
          <div className="mt-8 rounded-2xl border border-gray-200 p-6 sm:p-8">
            <h2 className="text-lg font-bold text-[var(--color-ink)]">Description</h2>
            <p className="mt-4 leading-relaxed text-[var(--color-slate)]">{hit.description}</p>
          </div>
        )}

        <SimilarVehicles hit={hit} />

        <LeadModal open={leadOpen} onClose={setLeadOpen} vehicle={hit} />
      </div>
    </div>
  )
}

/* ---------- routes (router provided by the entry: BrowserRouter for dev, HashRouter for embed) ---------- */
/**
 * Trucks like this one, ranked by Algolia rather than filtered by it.
 *
 * The previous version used facetFilters on make and bodyType. Those attributes were never
 * declared in attributesForFaceting, so every filtered query returned nothing and the code
 * fell through to an unfiltered one — which is why the rail showed unrelated vehicles.
 *
 * Querying the vehicle's own words instead puts textual relevance to work: same make and
 * model rank first, same body type next. `removeWordsIfNoResults: 'lastWords'` drops the
 * trailing terms until something matches, so a one-of-a-kind truck still gets neighbours
 * rather than an empty rail — and none of it depends on index configuration.
 */
function SimilarVehicles({ hit }) {
  const [items, setItems] = useState([])

  useEffect(() => {
    let cancelled = false
    const terms = [hit.make, hit.model, hit.bodyType].filter(Boolean).join(' ')
    if (!terms) { setItems([]); return }

    searchClient
      .search({
        requests: [{
          indexName: INDEX_NAME,
          query: terms,
          hitsPerPage: 8,
          removeWordsIfNoResults: 'lastWords',
        }],
      })
      .then((r) => {
        if (cancelled) return
        const found = (r.results?.[0]?.hits || [])
          .filter((h) => h.objectID !== hit.objectID)
          .slice(0, 6)
        setItems(found)
      })
      .catch(() => { if (!cancelled) setItems([]) })
    return () => { cancelled = true }
  }, [hit.objectID, hit.make, hit.model, hit.bodyType])

  if (items.length === 0) return null

  return (
    <section className="mt-14 border-t border-gray-200 pt-10">
      <h2 className="mb-5 text-lg font-bold text-[var(--color-ink)]">Similar trucks</h2>
      {/* A grid, not a scrolling rail: six fit on one screen at every breakpoint, so there is
          nothing to scroll and nothing hidden off the edge. */}
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {items.map((h) => (
          <li key={h.objectID}>
            <Link to={`/inventory/${h.slug}`} state={{ hit: h }}
              className="group block overflow-hidden rounded-2xl border border-gray-200 bg-white transition hover:shadow-lg">
              <div className="aspect-[4/3] overflow-hidden bg-gray-100">
                <img src={h.photos?.[0] || placeholder(h.year || 0, `${h.year} ${h.make}`)}
                  alt={`${h.year} ${h.make} ${h.model}`} loading="lazy"
                  className="size-full object-cover transition group-hover:scale-[1.03]" />
              </div>
              <div className="p-3">
                <p className="truncate text-sm font-bold tracking-tight text-gray-900 uppercase">{h.year} {h.make} {h.model}</p>
                <p className="mt-1 text-base font-extrabold tracking-tight text-gray-900">{money(h.price)}</p>
                <p className="mt-0.5 truncate text-xs text-gray-500">{h.miles != null ? `${Number(h.miles).toLocaleString()} mi` : ''}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Search />} />
      <Route path="/inventory/:slug" element={<Detail />} />
    </Routes>
  )
}
