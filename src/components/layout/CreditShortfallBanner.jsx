import React from 'react';
import { NavLink } from 'react-router-dom';
import { Coins, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';

// Publish par 402 INSUFFICIENT_CREDITS → wallet mein itne credits nahi.
// Page apna error dikhata hai; ye upar batata hai kitne chahiye / kitne hain, aur Billing ka rasta.
export default function CreditShortfallBanner() {
  const { creditShortfall, clearCreditShortfall, canChangePackage } = useApp();
  if (!creditShortfall) return null;

  const { needed, balance, location, kind } = creditShortfall;
  // Kis cheez ke credits: listing publish / RTO property / project submit
  const what = kind === 'RTO' ? 'Entering this Real Time Offer property' : kind === 'PROJECT' ? 'Submitting this project' : 'Publishing this listing';
  const text = needed != null && balance != null
    ? `${what}${location ? ` in ${location}` : ''} needs ${needed.toLocaleString('en-US')} credits and your wallet has ${balance.toLocaleString('en-US')}.`
    : (creditShortfall.message || 'Your wallet does not have enough credits to publish this listing.');

  return (
    <div className="brn-compliance-banner pay-overdue-banner warning" role="alert">
      <div className="pay-overdue-text">
        <Coins size={15} aria-hidden="true" />
        <span className="pay-overdue-title">Not enough credits:</span>
        <span className="pay-overdue-msg">
          {text} {canChangePackage ? 'Buy a credit top-up or upgrade the package.' : 'Ask the account owner to add credits.'}
        </span>
      </div>
      <div className="pay-overdue-actions">
        <NavLink to="/wallet" onClick={clearCreditShortfall}>
          {canChangePackage ? 'Buy credits' : 'View wallet'}
        </NavLink>
        {canChangePackage && (
          <NavLink to="/pricing" onClick={clearCreditShortfall}>Upgrade package</NavLink>
        )}
        <button type="button" onClick={clearCreditShortfall} aria-label="Dismiss">
          <X size={14} />
        </button>
      </div>
    </div>
  );
}
