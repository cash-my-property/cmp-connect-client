import React, { useEffect, useId, useState } from 'react';
import { fetchLocationDetail } from './LocationPicker';

// Unit Number field: when the picked location (locationId) is a building / hotel with unit numbers on file
// (GET /locations/:id → units[]), suggest them while typing (native datalist filters as you type). Free typing always allowed.
export default function UnitNumberInput({ locationId, value, onChange, placeholder = 'e.g. 2104', ...rest }) {
  const listId = useId();
  const [loc, setLoc] = useState(null);

  useEffect(() => {
    let alive = true;
    if (!locationId) { setLoc(null); return undefined; }
    fetchLocationDetail(locationId).then((d) => { if (alive) setLoc(d); }).catch(() => { if (alive) setLoc(null); });
    return () => { alive = false; };
  }, [locationId]);

  const units = (loc?.type === 'building' || loc?.type === 'hotel') && Array.isArray(loc?.units) ? loc.units : [];
  return (
    <>
      <input
        {...rest}
        placeholder={units.length ? [placeholder, `${units.length.toLocaleString()} units on file`].filter(Boolean).join(' · ') : placeholder}
        value={value}
        list={units.length ? listId : undefined}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
      />
      {units.length > 0 && (
        <datalist id={listId}>
          {units.map((u) => <option key={u} value={u} />)}
        </datalist>
      )}
    </>
  );
}
