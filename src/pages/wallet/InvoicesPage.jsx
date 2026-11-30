import InvoicesLive from './InvoicesLive';

// Wallet → Invoices: Stripe invoices (GET /billing/subscription?include=invoices)
export default function InvoicesPage() {
  return <InvoicesLive />;
}
