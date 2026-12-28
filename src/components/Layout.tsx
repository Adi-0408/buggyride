import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Car,
  CreditCard,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Route as RouteIcon,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Tag,
  UserCheck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData } from '../contexts/DataContext';
import { formatISTTime } from '../utils/formatters';
import { Drawer } from './ui/Drawer';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  badgeKey?: 'activeRides' | 'pendingKyc' | 'sos' | 'tickets';
  matchPaths?: string[];
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Command',
    items: [
      { to: '/overview', label: 'Overview', icon: LayoutDashboard },
      {
        to: '/live-monitor',
        label: 'Live Map',
        icon: MapPin,
        badgeKey: 'activeRides',
      },
      { to: '/analytics', label: 'Earnings & Payments', icon: BarChart3 },
    ],
  },
  {
    title: 'Operations',
    items: [
      { to: '/passengers', label: 'Customers', icon: Users },
      {
        to: '/drivers',
        label: 'Drivers & KYC',
        icon: UserCheck,
        badgeKey: 'pendingKyc',
        matchPaths: ['/drivers', '/kyc-queue'],
      },
      { to: '/vehicles', label: 'Vehicles', icon: Car },
      { to: '/rides', label: 'Rides', icon: RouteIcon },
    ],
  },
  {
    title: 'Finance & Growth',
    items: [
      { to: '/admin-wallet', label: 'Admin Wallet', icon: Wallet },
      {
        to: '/payments',
        label: 'Payments & Refunds',
        icon: CreditCard,
        matchPaths: ['/payments', '/refunds'],
      },
      {
        to: '/fares',
        label: 'Fares & Promos',
        icon: Tag,
        matchPaths: ['/fares', '/promos'],
      },
    ],
  },
  {
    title: 'Safety & Comms',
    items: [
      {
        to: '/complaints',
        label: 'Safety & Support',
        icon: ShieldAlert,
        badgeKey: 'sos',
        matchPaths: ['/complaints', '/ratings'],
      },
      {
        to: '/notifications',
        label: 'Messages & Downloads',
        icon: Bell,
        matchPaths: ['/notifications', '/reports'],
      },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  },
];

const ROUTE_TITLES: Record<string, string> = {
  '/overview': 'Overview',
  '/live-monitor': 'Live Map',
  '/analytics': 'Earnings & Payments',
  '/passengers': 'Customers & Users',
  '/drivers': 'Drivers & Approval',
  '/kyc-queue': 'Driver Document Review',
  '/vehicles': 'Vehicles',
  '/rides': 'Rides',
  '/admin-wallet': 'Admin Wallet',
  '/payments': 'Payments & Refunds',
  '/refunds': 'Refund Requests',
  '/fares': 'Prices & Discount Codes',
  '/promos': 'Discount Codes',
  '/ratings': 'Ratings & Reviews',
  '/complaints': 'Safety, Help & Ratings',
  '/notifications': 'Messages & Downloads',
  '/reports': 'Downloads & Reports',
  '/settings': 'Settings',
};

export function Layout({ children }: { children: ReactNode }) {
  const { user, profile, role, logOut } = useAuth();
  const {
    activeRides,
    pendingKycCount,
    activeSosAlerts,
    openTicketsCount,
    appSettings,
    syncState,
    lastSyncAt,
  } = useData();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const pageTitle = ROUTE_TITLES[location.pathname] ?? 'BuggyRide Command Center';

  useEffect(() => {
    document.title = `${pageTitle} | BuggyRide Admin`;
  }, [pageTitle]);

  const badgeCount = (key?: NavItem['badgeKey']) => {
    if (key === 'activeRides') return activeRides.length;
    if (key === 'pendingKyc') return pendingKycCount;
    if (key === 'sos') return activeSosAlerts.length || openTicketsCount;
    if (key === 'tickets') return openTicketsCount;
    return 0;
  };

  const renderSidebarNav = (onNavigate?: () => void) => (
    <div className="flex h-full flex-col bg-navy text-white">
      <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
        <img
          src="/assets/app_logo.png"
          alt="BuggyRide logo"
          className="h-9 w-9 rounded-xl bg-brand object-cover p-0.5"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-base font-extrabold tracking-tight">
            <span>Buggy</span>
            <span className="text-brand">Ride</span>
          </div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Command Center
          </p>
        </div>
      </div>

      <nav aria-label="Primary" className="dark-scroll flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="mb-1.5 px-3 text-[10px] font-bold uppercase tracking-widest text-slate-400">
              {group.title}
            </p>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isGroupMatch =
                  item.matchPaths?.includes(location.pathname) ?? location.pathname === item.to;
                const count = badgeCount(item.badgeKey);
                const isSosAlert = item.badgeKey === 'sos' && activeSosAlerts.length > 0;
                return (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      onClick={onNavigate}
                      className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
                        isGroupMatch
                          ? 'bg-brand text-navy font-bold shadow-sm'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {count > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                            isSosAlert
                              ? 'bg-rose-500 text-white'
                              : isGroupMatch
                                ? 'bg-navy text-brand'
                                : 'bg-white/15 text-brand'
                          }`}
                        >
                          {count}
                        </span>
                      )}
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="mb-2 flex items-center gap-2.5 rounded-xl bg-white/5 px-3 py-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand text-xs font-extrabold text-navy">
            {(profile?.fullName ?? user?.email ?? 'A').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-white">
              {profile?.fullName ?? 'Staff Member'}
            </p>
            <p className="truncate text-[11px] text-slate-400">{user?.email}</p>
          </div>
          <span className="rounded-md bg-brand/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-brand">
            {role ?? 'staff'}
          </span>
        </div>
        <button
          type="button"
          onClick={async () => {
            await logOut();
            navigate('/login');
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-rose-500/20 hover:text-rose-200"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          Sign Out
        </button>
      </div>
    </div>
  );

  const isFullBleedMap = location.pathname === '/live-monitor';

  return (
    <div className="flex min-h-dvh bg-canvas text-ink">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      {/* Desktop fixed navy sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 lg:block">
        {renderSidebarNav()}
      </aside>

      {/* Mobile navigation drawer */}
      <Drawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="Navigation"
        side="left"
        widthClass="w-72"
        dark
      >
        <div className="-mx-5 -my-4 h-[calc(100%+2rem)]">
          {renderSidebarNav(() => setMobileMenuOpen(false))}
        </div>
      </Drawer>

      {/* Main workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur-sm sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink hover:bg-surface-muted lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-extrabold tracking-tight text-ink sm:text-xl">
                {pageTitle}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {appSettings.maintenanceMode && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900">
                <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                Maintenance ON
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                syncState === 'live'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : syncState === 'error'
                    ? 'border-rose-200 bg-rose-50 text-rose-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              <span className="relative flex h-2 w-2" aria-hidden="true">
                {syncState === 'live' && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    syncState === 'live'
                      ? 'bg-emerald-500'
                      : syncState === 'error'
                        ? 'bg-rose-500'
                        : 'bg-amber-500'
                  }`}
                />
              </span>
              {syncState === 'live'
                ? `LIVE • ${lastSyncAt ? formatISTTime(lastSyncAt) : 'Synced'}`
                : syncState === 'error'
                  ? 'Sync Issue'
                  : 'Syncing…'}
            </span>
            <span className="hidden items-center gap-1 rounded-full bg-navy px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-brand sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              {role ?? 'staff'}
            </span>
          </div>
        </header>

        {/* Global Live SOS Banner */}
        {activeSosAlerts.length > 0 && location.pathname !== '/complaints' && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-300 bg-rose-600 px-4 py-2 text-xs font-semibold text-white sm:px-6"
          >
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {activeSosAlerts.length} Active SOS Alert{activeSosAlerts.length > 1 ? 's' : ''} —{' '}
                {activeSosAlerts[0].triggeredByName} ({activeSosAlerts[0].locationText})
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/complaints')}
              className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50"
            >
              Respond Now
            </button>
          </div>
        )}

        <main
          id="main-content"
          tabIndex={-1}
          className={
            isFullBleedMap
              ? 'flex min-h-0 flex-1 flex-col overflow-hidden'
              : 'mx-auto w-full max-w-[1600px] flex-1 p-4 sm:p-6'
          }
        >
          {children}
        </main>
      </div>
    </div>
  );
}
