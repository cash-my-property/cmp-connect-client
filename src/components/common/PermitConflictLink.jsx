import React from 'react';
import { NavLink } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';

// Permit rule (backend 10 Dec): one listing per permit number per company, max 3 companies.
// 409 PERMIT_IN_USE_SAME_COMPANY → details { listingId, listingRef, agent, status }: link to that listing.
// 409 PERMIT_LIMIT_REACHED → message only (no link).
export function permitConflictOf(err) {
  const data = err?.data;
  if (data?.code !== 'PERMIT_IN_USE_SAME_COMPANY' || !data?.details?.listingId) return null;
  return data.details;
}

export default function PermitConflictLink({ conflict, style }) {
  if (!conflict?.listingId) return null;
  return (
    <NavLink
      to={`/properties/${conflict.listingId}/edit`}
      style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '13px', fontWeight: 600, color: 'inherit', textDecoration: 'underline', whiteSpace: 'nowrap', ...style }}
    >
      Open that listing{conflict.listingRef ? ` (${conflict.listingRef})` : ''} <ExternalLink size={13} />
    </NavLink>
  );
}
