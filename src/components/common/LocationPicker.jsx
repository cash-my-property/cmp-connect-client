import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MapPin, Loader2, X, Search, ChevronRight, FolderTree, Pencil, Info } from 'lucide-react';
import { cmpConnectApi } from '../../services/cmpConnectApi';
import './locationPicker.css';

// Location picker for the listing / RTO posting forms (our own location tree instead of Google autocomplete).
// Look and behaviour follow the client's cmp-location-checker.html:
//   search → GET /locations/search (150 ms debounce, 2+ chars, API order kept), select → GET /locations/:id,
//   browse → GET /locations/children. Save sends only locationId; "Location not listed" falls back to free text.
//
// onChange({ locationId, propertyLocation }) — only on a user action (pick / change / typing), so loading a saved
// location never marks the form dirty. onDetail(location|null) — the loaded detail (units[] etc.) for the Unit Number field.

const SEARCH_LIMIT = 12;

// GET /locations/:id, shared by the picker and the Unit Number field (one request per id per page visit)
const detailCache = new Map();
export function fetchLocationDetail(id) {
  const key = String(id);
  if (!detailCache.has(key)) {
    const p = cmpConnectApi.getLocation(key).then((res) => res?.data || null);
    p.catch(() => detailCache.delete(key));
    detailCache.set(key, p);
  }
  return detailCache.get(key);
}
const DEBOUNCE_MS = 150;

// "West Village, Al Furjan, Dubai" → name bold + ", Al Furjan, Dubai" faint
const restOf = (loc) => {
  const dn = loc?.displayName || '';
  const name = loc?.name || '';
  return dn.startsWith(name) ? dn.slice(name.length) : dn ? ` · ${dn}` : '';
};

// Optional info line from details: only the keys the API sent
export function locationInfoParts(loc) {
  const d = loc?.details || {};
  const parts = [];
  if (d.developer) parts.push(`Developer: ${d.developer}`);
  if (d.status) parts.push(`Status: ${d.status}`);
  if (d.percentComplete != null) parts.push(`${d.percentComplete}% complete`);
  if (d.transactions != null) parts.push(`${Number(d.transactions).toLocaleString()} DLD transactions`);
  if (d.metro) parts.push(`Metro: ${d.metro}`);
  if (d.mall) parts.push(`Mall: ${d.mall}`);
  if (d.stars != null) parts.push(`${d.stars}★ hotel`);
  if (d.street) parts.push(`Street: ${d.street}`);
  return parts;
}

function TypeTag({ loc }) {
  if (!loc?.typeLabel) return null;
  return <span className="lp-tag">{loc.typeLabel}</span>;
}

function LocationRow({ loc, active, onPick, onDrill, onHover }) {
  return (
    <div className={`lp-row${active ? ' is-active' : ''}`} onMouseEnter={onHover}>
      <button type="button" className="lp-row-main" onMouseDown={(e) => e.preventDefault()} onClick={() => onPick(loc)}>
        <MapPin size={15} className="lp-row-pin" />
        <span className="lp-row-text">
          <strong>{loc.name}</strong>
          <span className="faint">{restOf(loc)}</span>
        </span>
        <TypeTag loc={loc} />
      </button>
      {onDrill && (
        <button type="button" className="lp-drill" title="Show locations inside" onClick={() => onDrill(loc)}>
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  );
}

const isLeaf = (loc) => loc?.type === 'building' || loc?.type === 'hotel';

export default function LocationPicker({
  value = '',
  locationId = null,
  onChange,
  onDetail,
  disabled = false,
  placeholder = 'Search area, community, project or building…'
}) {
  // picked (a location from the tree) | search | manual (free text: "Location not listed")
  const [mode, setMode] = useState(locationId ? 'picked' : value ? 'manual' : 'search');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [query, setQuery] = useState('');
  const [buildings, setBuildings] = useState(false);
  const [results, setResults] = useState([]);
  const [total, setTotal] = useState(0);
  const [searched, setSearched] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  const [browseOpen, setBrowseOpen] = useState(false);
  const [browseTrail, setBrowseTrail] = useState([]); // [{id, name}] — from the row's ancestors[]
  const [browseRows, setBrowseRows] = useState([]);
  const [browseTotal, setBrowseTotal] = useState(0);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState(null); // { parent, trail } — retry ke liye
  const browseSeq = useRef(0);

  const boxRef = useRef(null);
  const inputRef = useRef(null);
  const searchSeq = useRef(0);
  const loadedId = useRef(null);

  const emit = (payload) => onChange?.(payload);
  const detailCb = useRef(onDetail);
  detailCb.current = onDetail;
  const showDetail = useCallback((loc) => { setDetail(loc); detailCb.current?.(loc); }, []);

  // Load the picked location's detail (edit pre-fill, or after a pick) — units for the Unit Number field
  const loadDetail = useCallback(async (id, fallback) => {
    loadedId.current = String(id);
    setDetailLoading(true);
    setDetailError('');
    if (fallback) showDetail(fallback);
    try {
      const loc = await fetchLocationDetail(id);
      if (loadedId.current !== String(id)) return;
      showDetail(loc);
    } catch (err) {
      if (loadedId.current !== String(id)) return;
      setDetailError(err?.message || 'Could not load this location.');
    } finally {
      if (loadedId.current === String(id)) setDetailLoading(false);
    }
  }, [showDetail]);

  // Parent sets / changes locationId (edit page loaded) → fetch the detail once per id
  useEffect(() => {
    if (locationId) {
      setMode('picked');
      if (loadedId.current !== String(locationId)) loadDetail(locationId);
    } else if (mode === 'picked') {
      loadedId.current = null;
      showDetail(null);
      setMode(value ? 'manual' : 'search');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationId]);

  // Old listings (Google free text, no locationId) open in manual mode with their text
  useEffect(() => {
    if (!locationId && value && mode === 'search' && !query) setMode('manual');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  // Search: 150 ms debounce, nothing under 2 characters, API order kept as-is
  useEffect(() => {
    if (mode !== 'search') return undefined;
    const q = query.trim();
    if (q.length < 2) {
      searchSeq.current += 1;
      setResults([]);
      setTotal(0);
      setSearched('');
      setLoading(false);
      setError('');
      return undefined;
    }
    const seq = ++searchSeq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await cmpConnectApi.searchLocations({ q, buildings, limit: SEARCH_LIMIT });
        if (seq !== searchSeq.current) return;
        const rows = Array.isArray(res?.data) ? res.data : [];
        setResults(rows);
        setTotal(res?.total ?? rows.length);
        setSearched(q);
        setError('');
        setActive(rows.length ? 0 : -1);
        setOpen(true);
      } catch (err) {
        if (seq !== searchSeq.current) return;
        setResults([]);
        setTotal(0);
        setSearched(q);
        setError(err?.message || 'Location search failed.');
        setOpen(true);
      } finally {
        if (seq === searchSeq.current) setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query, buildings, mode]);

  // Close the dropdown on an outside click
  useEffect(() => {
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const pick = (loc) => {
    setOpen(false);
    setBrowseOpen(false);
    setMode('picked');
    // Form gets the id + label at once; units etc. follow when the detail loads
    emit({ locationId: loc.id, propertyLocation: loc.displayName });
    loadDetail(loc.id, loc);
  };

  const startChange = () => {
    loadedId.current = null;
    showDetail(null);
    setDetailError('');
    setMode('search');
    setQuery('');
    emit({ locationId: null, propertyLocation: '' });
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const goManual = () => {
    setOpen(false);
    setBrowseOpen(false);
    loadedId.current = null;
    showDetail(null);
    setMode('manual');
    const text = query.trim() || value || '';
    emit({ locationId: null, propertyLocation: text });
  };

  const goSearch = () => {
    setMode('search');
    setQuery('');
    emit({ locationId: null, propertyLocation: '' });
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { setOpen(false); return; }
    if (!open || !results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => (i + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i <= 0 ? results.length - 1 : i - 1)); }
    else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(results[active]); }
  };

  // Browse: emirates → children (first 300 + total); trail from the row's ancestors[]
  // Sequence guard: sirf aakhri click ka jawab lagta hai (purana slow jawab naye trail ke neeche na aaye)
  const loadChildren = useCallback(async (parent, trail) => {
    const seq = ++browseSeq.current;
    setBrowseLoading(true);
    setBrowseError(null);
    setBrowseTrail(trail);
    try {
      const res = await cmpConnectApi.getLocationChildren(parent?.id || undefined);
      if (seq !== browseSeq.current) return;
      const rows = Array.isArray(res?.data) ? res.data : [];
      setBrowseRows(rows);
      setBrowseTotal(res?.total ?? rows.length);
    } catch {
      if (seq !== browseSeq.current) return;
      setBrowseRows([]);
      setBrowseTotal(0);
      setBrowseError({ parent, trail });
    } finally {
      if (seq === browseSeq.current) setBrowseLoading(false);
    }
  }, []);

  const toggleBrowse = () => {
    const next = !browseOpen;
    setBrowseOpen(next);
    setOpen(false);
    if (next && !browseRows.length) loadChildren(null, []);
  };

  const drill = (loc) => loadChildren(loc, [...(loc.ancestors || []).map((a) => ({ id: a.id, name: a.name })), { id: loc.id, name: loc.name }]);

  // ---------- picked ----------
  if (mode === 'picked') {
    const loc = detail;
    const info = locationInfoParts(loc);
    return (
      <div className="lp">
        <div className="lp-picked">
          <MapPin size={18} className="lp-row-pin" />
          <div className="lp-picked-body">
            {loc ? (
              <>
                <div className="lp-picked-title">
                  <strong>{loc.displayName || loc.name}</strong>
                  <TypeTag loc={loc} />
                  {detailLoading && <Loader2 size={14} className="spin" />}
                </div>
                {loc.hiddenArea && <div className="lp-small faint">DLD official area: {loc.hiddenArea}</div>}
                {info.length > 0 && <div className="lp-small faint">{info.join(' · ')}</div>}
                {Array.isArray(loc.units) && loc.units.length > 0 && (
                  <div className="lp-small faint">{loc.units.length.toLocaleString()} unit number{loc.units.length === 1 ? "" : "s"} on file</div>
                )}
              </>
            ) : detailLoading ? (
              <div className="lp-small faint"><Loader2 size={14} className="spin" /> Loading location…</div>
            ) : (
              <div className="lp-picked-title"><strong>{value || 'Location'}</strong></div>
            )}
            {detailError && <div className="lp-small lp-error">{detailError}</div>}
          </div>
          {!disabled && (
            <button type="button" className="lp-link" onClick={startChange}>
              <Pencil size={13} /> Change
            </button>
          )}
        </div>
      </div>
    );
  }

  // ---------- manual (location not listed) ----------
  if (mode === 'manual') {
    return (
      <div className="lp">
        <input
          type="text"
          value={value}
          disabled={disabled}
          placeholder="Type the full location, e.g. Building, Community, Emirate"
          onChange={(e) => emit({ locationId: null, propertyLocation: e.target.value })}
        />
        <div className="lp-under">
          <span className="lp-small faint"><Info size={12} /> Entered by hand: not linked to the location list.</span>
          {!disabled && (
            <button type="button" className="lp-link" onClick={goSearch}>
              <Search size={13} /> Pick from the location list
            </button>
          )}
        </div>
      </div>
    );
  }

  // ---------- search ----------
  const q = query.trim();
  return (
    <div className="lp" ref={boxRef}>
      {/* Above the box so the open dropdown never covers the checkbox */}
      <div className="lp-under lp-over">
        <label className="lp-check">
          <input type="checkbox" checked={buildings} onChange={(e) => setBuildings(e.target.checked)} disabled={disabled} />
          Also search numbered buildings, villas and plots
        </label>
        <span className="lp-actions">
          <button type="button" className="lp-link" onClick={toggleBrowse} disabled={disabled}>
            <FolderTree size={13} /> {browseOpen ? 'Hide browse' : 'Browse'}
          </button>
          <button type="button" className="lp-link" onClick={goManual} disabled={disabled}>
            Location not listed?
          </button>
        </span>
      </div>

      <div className="lp-input-wrap">
        <Search size={16} className="lp-input-icon" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          disabled={disabled}
          placeholder={placeholder}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
          onFocus={() => { if (searched) setOpen(true); }}
          onKeyDown={onKeyDown}
          autoComplete="off"
        />
        <span className="lp-input-tail">
          {loading && <Loader2 size={15} className="spin" />}
          {query && !disabled && (
            <button type="button" className="lp-clear" title="Clear" onClick={() => { setQuery(''); inputRef.current?.focus(); }}>
              <X size={15} />
            </button>
          )}
        </span>

        {open && q.length >= 2 && searched && (
          <div className="lp-dropdown">
            {results.map((loc, i) => (
              <LocationRow key={loc.id} loc={loc} active={i === active} onPick={pick} onHover={() => setActive(i)} />
            ))}
            <div className="lp-note">
              {error
                ? <span className="lp-error">{error}</span>
                : results.length
                  ? `Showing ${results.length} of ${Number(total).toLocaleString()} matches`
                  : <>No location matches "{searched}". <button type="button" className="lp-link" onClick={goManual}>Location not listed?</button></>}
            </div>
          </div>
        )}
      </div>

      {browseOpen && (
        <div className="lp-browse">
          <div className="lp-trail">
            <button type="button" className="lp-crumb" onClick={() => loadChildren(null, [])}>UAE</button>
            {browseTrail.map((c, i) => (
              <React.Fragment key={c.id}>
                <ChevronRight size={13} className="faint" />
                <button
                  type="button"
                  className="lp-crumb"
                  disabled={i === browseTrail.length - 1}
                  onClick={() => loadChildren(c, browseTrail.slice(0, i + 1))}
                >
                  {c.name}
                </button>
              </React.Fragment>
            ))}
            {browseLoading && <Loader2 size={14} className="spin" />}
          </div>
          <div className="lp-browse-list">
            {browseRows.map((loc) => (
              <LocationRow key={loc.id} loc={loc} onPick={pick} onDrill={isLeaf(loc) ? null : drill} />
            ))}
            {!browseLoading && browseError && (
              <div className="lp-note" role="alert">
                Could not load these locations.{' '}
                <button type="button" className="lp-link" onClick={() => loadChildren(browseError.parent, browseError.trail)}>Retry</button>
              </div>
            )}
            {!browseLoading && !browseError && !browseRows.length && <div className="lp-note">Nothing inside this location.</div>}
          </div>
          {browseRows.length > 0 && (
            <div className="lp-note">
              Showing {browseRows.length.toLocaleString()} of {Number(browseTotal).toLocaleString()}
              {browseTotal > browseRows.length ? ' (search to find the rest)' : ''}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
