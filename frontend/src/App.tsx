import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { RootGate } from './components/RootGate'
import { useCurrentUser } from './hooks/useCurrentUser'
import { AdminPage } from './pages/Admin'
import { DashboardPage } from './pages/Dashboard'
import { EventDetailPage } from './pages/EventDetail'
import { EventsPage } from './pages/Events'
import { InventoriesPage } from './pages/Inventories'
import { LoginPage } from './pages/Login'
import { MyDefaultsPage } from './pages/MyDefaults'

const queryClient = new QueryClient()

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppRoutes />
    </QueryClientProvider>
  )
}

function AppRoutes() {
  // RootGate renders nothing while this loads, so a deep link to /admin is not
  // sent to the catch-all before the route exists.
  const { user } = useCurrentUser()
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<RootGate />}>
          <Route index element={<DashboardPage />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="events/:id" element={<EventDetailPage />} />
          <Route path="inventories" element={<InventoriesPage />} />
          {/* A picked inventory is addressable, so it can be linked to
              directly (e.g. from an event's Inventory card). */}
          <Route path="inventories/:inventoryId" element={<InventoriesPage />} />
          <Route path="my-defaults" element={<MyDefaultsPage />} />
          {/* Registered only for an admin, so for anyone else /admin falls to the
              catch-all below like any unknown address. */}
          {user?.isAdmin && <Route path="admin" element={<AdminPage />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
