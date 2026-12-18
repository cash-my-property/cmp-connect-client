import React from 'react';
import { Routes, Route, Navigate, Outlet, useLocation, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';

import DashboardPage from '../pages/home/DashboardPage';
import ActivityLogPage from '../pages/home/ActivityLogPage';

import PortfolioPage from '../pages/properties/PortfolioPage';
import AddPropertyPage from '../pages/properties/AddPropertyPage';
import EditPropertyPage from '../pages/properties/EditPropertyPage';
import ArchivePage from '../pages/properties/ArchivePage';
import CompliancePage from '../pages/properties/CompliancePage';
import BrandKitPage from '../pages/properties/BrandKitPage';

import PipelinePage from '../pages/clients/PipelinePage';
import EnquiriesPage from '../pages/clients/EnquiriesPage';
import ContactsPage from '../pages/clients/ContactsPage';
import MessagesPage from '../pages/clients/MessagesPage';

// /messages/:id (notification link) → /clients/messages/:id
function MessageLinkRedirect() {
  const { id } = useParams();
  return <Navigate to={`/clients/messages/${id}`} replace />;
}

import TransactionsPage from '../pages/transactions/TransactionsPage';
import PerformancePage from '../pages/growth/PerformancePage';
import LeadInsightsPage from '../pages/growth/LeadInsightsPage';
import SmartBoostPage from '../pages/growth/SmartBoostPage';
import CommunitySpotlightPage from '../pages/growth/CommunitySpotlightPage';
import SpotlightedPage from '../pages/growth/SpotlightedPage';
import MarketStandingPage from '../pages/growth/MarketStandingPage';

import WalletPage from '../pages/wallet/WalletPage';
import InvoicesPage from '../pages/wallet/InvoicesPage';
import CreditActivityPage from '../pages/wallet/CreditActivityPage';
import RefundsPage from '../pages/wallet/RefundsPage';
import ContractPage from '../pages/wallet/ContractPage';
import BillingPage from '../pages/wallet/BillingPage';
import PaymentSuccessPage from '../pages/wallet/PaymentSuccessPage';

import TeamPage from '../pages/team/TeamPage';
import MembersPage from '../pages/team/MembersPage';
import MemberProfilePage from '../pages/team/MemberProfilePage';
import AgentSummaryPage from '../pages/team/AgentSummaryPage';
import RolesPage from '../pages/team/RolesPage';

import AgencyProfilePage from '../pages/account/AgencyProfilePage';
import SecurityPage from '../pages/account/SecurityPage';
import NotificationsPage from '../pages/account/NotificationsPage';
import HelpPage from '../pages/help/HelpPage';
import WhatsNewPage from '../pages/help/WhatsNewPage';

import EntriesPage from '../pages/rto/EntriesPage';
import EnterPropertyPage from '../pages/rto/EnterPropertyPage';
import RtoDetailPage from '../pages/rto/RtoDetailPage';
import LiveDeskPage from '../pages/rto/LiveDeskPage';
import ResultsPage from '../pages/rto/ResultsPage';
import BiddersPage from '../pages/rto/BiddersPage';
import ChequesPage from '../pages/rto/ChequesPage';

import OnboardingLandingPage from '../pages/onboarding/OnboardingLandingPage';
import PricingPage from '../pages/public/PricingPage';
import TermsPage from '../pages/public/TermsPage';
import OnboardingSigninPage from '../pages/onboarding/OnboardingSigninPage';
import OnboardingSignupPage from '../pages/onboarding/OnboardingSignupPage';
import OnboardingWizardPage from '../pages/onboarding/OnboardingWizardPage';
import UploadPortalPage from '../pages/onboarding/UploadPortalPage';
import CmpConnectLoginPage from '../pages/onboarding/CmpConnectLoginPage';
import ChangePasswordPage from '../pages/onboarding/ChangePasswordPage';
import AcceptInvitePage from '../pages/onboarding/AcceptInvitePage';
import ResetPasswordPage from '../pages/onboarding/ResetPasswordPage';

import { DeveloperProvider } from '../context/DeveloperContext';
import DeveloperHomePage from '../pages/developer/DeveloperHomePage';
import ProjectsPage from '../pages/developer/ProjectsPage';
import ProjectDetailPage from '../pages/developer/ProjectDetailPage';
import ProjectFormPage from '../pages/developer/ProjectFormPage';
import AvailabilityPage from '../pages/developer/AvailabilityPage';
import DeveloperEnquiriesPage from '../pages/developer/DeveloperEnquiriesPage';
import DeveloperTeamPage from '../pages/developer/DeveloperTeamPage';
import DeveloperProfilePage from '../pages/developer/DeveloperProfilePage';

function ProtectedLayout() {
  const { account, mustChangePassword, isAuthLoading } = useApp();
  const location = useLocation();

  if (isAuthLoading) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--cmp-bg)' }}>
        <p className="muted" style={{ fontSize: '14px' }}>Loading session...</p>
      </div>
    );
  }

  if (!account) {
    return <Navigate to="/cmp-connect/login" state={{ from: location }} replace />;
  }

  if (mustChangePassword) {
    return <Navigate to="/cmp-connect/change-password" replace />;
  }

  return <Outlet />;
}

function PermissionGuard({ required, requiredAny, redirectTo = '/' }) {
  const { can, hasAny } = useApp();

  let hasAccess = true;
  if (requiredAny) {
    hasAccess = Array.isArray(requiredAny) ? hasAny(...requiredAny) : can(requiredAny);
  } else if (required) {
    hasAccess = Array.isArray(required) ? can(...required) : can(required);
  }

  if (!hasAccess) {
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}

function AgencyOnlyGuard({ redirectTo = '/' }) {
  const { account } = useApp();

  // Real Time Offer is exclusively available to AGENCY accounts (developers get 403 / redirect)
  if (account && account.accountType && account.accountType !== 'AGENCY') {
    return <Navigate to={redirectTo} replace />;
  }

  return <Outlet />;
}

// Workspace guard: developer account ko agency hubs (listings / real time) nahi, agency ko /developer nahi
function WorkspaceGuard({ workspace }) {
  const { isDeveloper } = useApp();
  if (workspace === 'agency' && isDeveloper) return <Navigate to="/developer" replace />;
  if (workspace === 'developer' && !isDeveloper) return <Navigate to="/" replace />;
  return <Outlet />;
}

export default function AppRoutes() {
  const { isAuthenticated } = useApp();

  return (
    <Routes>
      {/* Public CMP Connect Auth Routes */}
      <Route
        path="/cmp-connect/login"
        element={<CmpConnectLoginPage />}
      />
      <Route
        path="/cmp-connect/change-password"
        element={<ChangePasswordPage />}
      />
      <Route
        path="/signin"
        element={isAuthenticated ? <Navigate to="/" replace /> : <CmpConnectLoginPage />}
      />
      <Route
        path="/login"
        element={isAuthenticated ? <Navigate to="/" replace /> : <CmpConnectLoginPage />}
      />

      {/* Public: pricing + terms (signup ke left panel se link) */}
      <Route path="/pricing" element={<PricingPage />} />
      <Route path="/terms" element={<TermsPage />} />

      {/* Public Onboarding & Registration */}
      <Route path="/cmp-connect/register" element={<OnboardingSignupPage />} />
      <Route path="/onboarding" element={<OnboardingLandingPage />} />
      <Route path="/signup" element={<OnboardingSignupPage />} />
      <Route path="/register" element={<OnboardingSignupPage />} />
      <Route path="/apply" element={<OnboardingWizardPage />} />
      <Route path="/onboarding/apply" element={<OnboardingWizardPage />} />

      {/* Standalone CMP Connect Document Upload Portal (Token Auth - Public) */}
      <Route path="/cmp-connect/upload/:token" element={<UploadPortalPage />} />
      <Route path="/upload/:token" element={<UploadPortalPage />} />

      {/* Public Team Invite Acceptance (Token Auth - Public) */}
      <Route path="/cmp-connect/accept-invite/:token" element={<AcceptInvitePage />} />
      <Route path="/accept-invite/:token" element={<AcceptInvitePage />} />

      {/* Public Password Reset (Token Auth - Public) */}
      <Route path="/cmp-connect/reset-password/:token" element={<ResetPasswordPage />} />
      <Route path="/reset-password/:token" element={<ResetPasswordPage />} />

      {/* Protected Internal Portal Hubs */}
      <Route element={<ProtectedLayout />}>
        {/* Agency workspace */}
        <Route element={<WorkspaceGuard workspace="agency" />}>
        {/* Home Hub */}
        <Route path="/" element={<DashboardPage />} />
        <Route path="/activity" element={<ActivityLogPage />} />

        {/* Properties Hub */}
        <Route element={<PermissionGuard requiredAny={['listings.view', 'listings.create']} redirectTo="/" />}>
          <Route path="/properties" element={<PortfolioPage />} />
          <Route element={<PermissionGuard required="listings.create" redirectTo="/properties" />}>
            <Route path="/properties/new" element={<AddPropertyPage />} />
            <Route path="/properties/add" element={<AddPropertyPage />} />
          </Route>
          <Route path="/properties/:id/edit" element={<EditPropertyPage />} />
          <Route path="/properties/edit" element={<EditPropertyPage />} />
          <Route path="/properties/compliance" element={<CompliancePage />} />
          <Route element={<PermissionGuard required="company.watermark" redirectTo="/properties" />}>
            <Route path="/properties/brand-kit" element={<BrandKitPage />} />
          </Route>
          <Route path="/properties/archive" element={<ArchivePage />} />
        </Route>

        {/* Clients Hub */}
        <Route element={<PermissionGuard required="leads.view" redirectTo="/" />}>
          <Route path="/clients" element={<PipelinePage />} />
          <Route path="/clients/pipeline" element={<PipelinePage />} />
          <Route path="/clients/enquiries" element={<EnquiriesPage />} />
          <Route path="/clients/contacts" element={<ContactsPage />} />
          <Route path="/clients/messages" element={<MessagesPage />} />
          <Route path="/clients/messages/:id" element={<MessagesPage />} />
          {/* Bell / push ka link /messages/:id hai */}
          <Route path="/messages" element={<Navigate to="/clients/messages" replace />} />
          <Route path="/messages/:id" element={<MessageLinkRedirect />} />
        </Route>

        {/* Transactions Hub */}
        <Route element={<PermissionGuard required="transactions.view" redirectTo="/" />}>
          <Route path="/transactions" element={<TransactionsPage />} />
        </Route>

        {/* Growth Hub */}
        <Route element={<PermissionGuard requiredAny={['insights.listings_view', 'insights.leads_view', 'listings.spotlight']} redirectTo="/" />}>
          <Route path="/growth" element={<PerformancePage />} />
          <Route path="/growth/performance" element={<PerformancePage />} />
          <Route path="/insights" element={<PerformancePage />} />
          <Route path="/growth/market" element={<MarketStandingPage />} />
          <Route path="/market" element={<MarketStandingPage />} />
          <Route path="/growth/insights" element={<LeadInsightsPage />} />
          <Route path="/growth/enquiries" element={<LeadInsightsPage />} />
          <Route path="/growth/smart-boost" element={<SmartBoostPage />} />
          {/* Spotlight GET + POST dono ko listings.spotlight chahiye (backend homeRoutes) */}
          <Route element={<PermissionGuard required="listings.spotlight" redirectTo="/growth" />}>
            <Route path="/growth/spotlight" element={<CommunitySpotlightPage />} />
            <Route path="/growth/spotlighted" element={<SpotlightedPage />} />
          </Route>
        </Route>

        {/* Members Hub (Standalone) */}
        <Route element={<PermissionGuard required="team.view" redirectTo="/" />}>
          <Route path="/members" element={<MembersPage />} />
          <Route path="/members/:id" element={<MemberProfilePage />} />
        </Route>

        {/* Team Hub */}
        <Route element={<PermissionGuard requiredAny={['team.view', 'insights.agents_view', 'roles.view']} redirectTo="/" />}>
          <Route path="/team" element={<TeamPage />} />
          <Route element={<PermissionGuard required="team.view" redirectTo="/team" />}>
            <Route path="/team/members" element={<MembersPage />} />
            <Route path="/team/members/:id" element={<MemberProfilePage />} />
            <Route path="/team/agents/:id" element={<AgentSummaryPage />} />
            <Route path="/team/summary" element={<AgentSummaryPage />} />
          </Route>
          <Route element={<PermissionGuard required="roles.view" redirectTo="/team" />}>
            <Route path="/team/roles" element={<RolesPage />} />
          </Route>
        </Route>

        <Route path="/account" element={<AgencyProfilePage />} />
        </Route>

        {/* Developer workspace */}
        <Route element={<WorkspaceGuard workspace="developer" />}>
          <Route element={<DeveloperProvider />}>
            <Route path="/developer" element={<DeveloperHomePage />} />
            <Route path="/developer/projects" element={<ProjectsPage />} />
            <Route path="/developer/projects/new" element={<ProjectFormPage />} />
            <Route path="/developer/projects/:id" element={<ProjectDetailPage />} />
            <Route path="/developer/projects/:id/edit" element={<ProjectFormPage />} />
            <Route path="/developer/availability" element={<AvailabilityPage />} />
            <Route path="/developer/enquiries" element={<DeveloperEnquiriesPage />} />
            <Route path="/developer/team" element={<DeveloperTeamPage />} />
            <Route path="/developer/profile" element={<DeveloperProfilePage />} />
          </Route>
        </Route>

        {/* Wallet Hub */}
        <Route element={<PermissionGuard requiredAny={['contracts.view', 'credits.calculator', 'credits.history_view']} redirectTo="/" />}>
          <Route path="/wallet" element={<WalletPage />} />
          <Route element={<PermissionGuard requiredAny={['credits.history_view', 'contracts.view']} redirectTo="/wallet" />}>
            <Route path="/wallet/activity" element={<CreditActivityPage />} />
          </Route>
          <Route element={<PermissionGuard requiredAny={['credits.return_request', 'contracts.view']} redirectTo="/wallet" />}>
            <Route path="/wallet/refunds" element={<RefundsPage />} />
          </Route>
          <Route element={<PermissionGuard required="contracts.view" redirectTo="/wallet" />}>
            <Route path="/wallet/contract" element={<ContractPage />} />
            <Route path="/wallet/invoices" element={<InvoicesPage />} />
          </Route>
        </Route>

        {/* Billing (Stripe) — sab members plan dekh sakte hain; Stripe yahin wapas bhejta hai */}
        <Route path="/billing" element={<BillingPage />} />
        {/* Stripe pay ke baad — poora page (AppShell ke bahar), login zaroori */}
        <Route path="/billing/success" element={<PaymentSuccessPage />} />

        {/* Account Hub (shared) */}
        <Route path="/account/security" element={<SecurityPage />} />
        <Route path="/account/notifications" element={<NotificationsPage />} />

        {/* Help Hub */}
        <Route path="/help" element={<HelpPage />} />
        <Route path="/help/whats-new" element={<WhatsNewPage />} />

        {/* Real Time Offer Hub (Agencies Only) */}
        <Route element={<WorkspaceGuard workspace="agency" />}>
        <Route element={<AgencyOnlyGuard redirectTo="/" />}>
          <Route element={<PermissionGuard requiredAny={['listings.view', 'listings.create', 'team.view', 'insights.agents_view', 'roles.view']} redirectTo="/" />}>
            {/* Backend rtoRoutes: properties / desk / results / registrations / cheques sab listings.view maangte hain */}
            <Route element={<PermissionGuard required="listings.view" redirectTo="/rto/team" />}>
              <Route path="/rto" element={<EntriesPage />} />
              <Route path="/rto/entries" element={<EntriesPage />} />
              <Route path="/rto/desk" element={<LiveDeskPage />} />
              <Route path="/rto/offers" element={<BiddersPage />} />
              <Route path="/rto/bidders" element={<BiddersPage />} />
              <Route path="/rto/cheques" element={<BiddersPage />} />
              <Route path="/rto/results" element={<ResultsPage />} />
            </Route>
            <Route element={<PermissionGuard required="team.view" redirectTo="/rto" />}>
              <Route path="/rto/members" element={<MembersPage />} />
              <Route path="/rto/members/:id" element={<MemberProfilePage />} />
            </Route>
            <Route path="/rto/team" element={<TeamPage />} />
            <Route path="/rto/team/leaderboard" element={<TeamPage />} />
            {/* Backend getMemberSummary: apni summary = insights.agent_dashboard_view, doosron ki = insights.agents_view (team.view nahi) */}
            <Route element={<PermissionGuard requiredAny={['insights.agent_dashboard_view', 'insights.agents_view']} redirectTo="/rto/team" />}>
              <Route path="/rto/team/summary" element={<AgentSummaryPage />} />
              <Route path="/rto/team/agents/:id" element={<AgentSummaryPage />} />
            </Route>
            <Route element={<PermissionGuard required="roles.view" redirectTo="/rto/team" />}>
              <Route path="/rto/team/roles" element={<RolesPage />} />
            </Route>
            <Route element={<PermissionGuard required="listings.create" redirectTo="/rto" />}>
              <Route path="/rto/new" element={<EnterPropertyPage />} />
            </Route>
            <Route element={<PermissionGuard required="listings.view" redirectTo="/rto/team" />}>
              <Route path="/rto/:id/edit" element={<EnterPropertyPage />} />
              <Route path="/rto/:id" element={<RtoDetailPage />} />
            </Route>
          </Route>
        </Route>
        </Route>
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to={isAuthenticated ? "/" : "/signin"} replace />} />
    </Routes>
  );
}
