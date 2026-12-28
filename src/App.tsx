import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './contexts/AuthContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { OverviewPage } from './pages/OverviewPage';
import { LiveMonitorPage } from './pages/LiveMonitorPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { PassengersPage } from './pages/PassengersPage';
import { DriversPage } from './pages/DriversPage';
import { VehiclesPage } from './pages/VehiclesPage';
import { RidesPage } from './pages/RidesPage';
import { AdminWalletPage } from './pages/AdminWalletPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { FaresPromosPage } from './pages/FaresPromosPage';
import { SupportSafetyPage } from './pages/SupportSafetyPage';
import { NotificationsReportsPage } from './pages/NotificationsReportsPage';
import { SettingsPage } from './pages/SettingsPage';

function ProtectedRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-navy text-white">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-brand border-t-transparent" />
        <p className="text-sm font-semibold tracking-wide text-slate-300">
          Connecting to BuggyRide Command Center…
        </p>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <Layout>
      <Routes>
        <Route path="/overview" element={<OverviewPage />} />
        <Route path="/live-monitor" element={<LiveMonitorPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
        <Route path="/passengers" element={<PassengersPage />} />
        <Route path="/drivers" element={<DriversPage defaultTab="all" />} />
        <Route path="/kyc-queue" element={<DriversPage defaultTab="pending_review" />} />
        <Route path="/vehicles" element={<VehiclesPage />} />
        <Route path="/rides" element={<RidesPage />} />
        <Route path="/admin-wallet" element={<AdminWalletPage />} />
        <Route path="/payments" element={<PaymentsPage defaultTab="transactions" />} />
        <Route path="/refunds" element={<PaymentsPage defaultTab="refunds" />} />
        <Route path="/fares" element={<FaresPromosPage defaultTab="fares" />} />
        <Route path="/promos" element={<FaresPromosPage defaultTab="promos" />} />
        <Route path="/complaints" element={<SupportSafetyPage defaultTab="sos" />} />
        <Route path="/ratings" element={<SupportSafetyPage defaultTab="ratings" />} />
        <Route path="/notifications" element={<NotificationsReportsPage />} />
        <Route path="/reports" element={<NotificationsReportsPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
    </Layout>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/*" element={<ProtectedRoutes />} />
      </Routes>
    </BrowserRouter>
  );
}
export default App;
