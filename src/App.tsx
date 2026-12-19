import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CapacitorBridge } from './components/CapacitorBridge';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { PWAProvider } from './context/PWAContext';
import { ShopProvider } from './context/ShopContext';
import { I18nProvider, useT } from './i18n';

const LoginPage = lazy(() => import('./pages/LoginPage'));
const HomePage = lazy(() => import('./pages/HomePage'));
const ProductsPage = lazy(() => import('./pages/ProductsPage'));
const TradePage = lazy(() => import('./pages/TradePage'));
const DebtsPage = lazy(() => import('./pages/DebtsPage'));
const TransactionsPage = lazy(() => import('./pages/TransactionsPage'));
const LowStockPage = lazy(() => import('./pages/LowStockPage'));
const ReportsPage = lazy(() => import('./pages/ReportsPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));

const LoadingFallback: React.FC = () => {
  const { t } = useT();
  return (
    <div className="min-h-screen bg-light-surface text-light-on-surface-variant flex items-center justify-center text-[14px]">
      {t.auth.loading}
    </div>
  );
};

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, authReady, isEmailVerified, verificationCheckReady, isAdmin } = useAuth();
  if (!authReady) {
    return <LoadingFallback />;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (!isEmailVerified && !isAdmin) {
    if (!verificationCheckReady) {
      return <LoadingFallback />;
    }
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

export default function App() {
  return (
    <I18nProvider>
      <PWAProvider>
        <ErrorBoundary>
          <AuthProvider>
            <ShopProvider>
              <BrowserRouter>
                <CapacitorBridge />
                <Suspense fallback={<LoadingFallback />}>
                <Routes>
                  <Route path="/login" element={<LoginPage />} />
                  <Route
                    path="/"
                    element={
                      <ProtectedRoute>
                        <HomePage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/products"
                    element={
                      <ProtectedRoute>
                        <ProductsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/sell"
                    element={
                      <ProtectedRoute>
                        <TradePage mode="sale" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/purchase"
                    element={
                      <ProtectedRoute>
                        <TradePage mode="purchase" />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/debts"
                    element={
                      <ProtectedRoute>
                        <DebtsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/transactions"
                    element={
                      <ProtectedRoute>
                        <TransactionsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/low-stock"
                    element={
                      <ProtectedRoute>
                        <LowStockPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/reports"
                    element={
                      <ProtectedRoute>
                        <ReportsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/settings"
                    element={
                      <ProtectedRoute>
                        <SettingsPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/admin"
                    element={
                      <ProtectedRoute>
                        <AdminPage />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </ShopProvider>
        </AuthProvider>
      </ErrorBoundary>
      </PWAProvider>
    </I18nProvider>
  );
}
