import { lazy, Suspense } from 'react'
import App from './App.tsx'
import PortalSelection from './components/PortalSelection.tsx'

const AdminApp = lazy(() => import('./components/admin/AdminApp.tsx'))
const StaffApp = lazy(() => import('./components/staff/StaffApp.tsx'))

export default function PortalRouter() {
  const path = window.location.pathname
  const isAdminRoute = path === '/admin' || path.startsWith('/admin/')
  const isStaffRoute = path === '/staff' || path.startsWith('/staff/')

  return (
    <Suspense fallback={<main className="workspace-route-loading" role="status">Loading workspace…</main>}>
      {path === '/' ? <PortalSelection /> : isAdminRoute ? <AdminApp /> : isStaffRoute ? <StaffApp /> : <App />}
    </Suspense>
  )
}
