import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import './index.css'
import { SessionProvider } from './state/session'
import { setToastHandler } from './lib/toast'
import { useToast } from '../components/ui'
import { Shell } from './components/shell'
import { Skeleton } from './components/ui'

const Dashboard = lazy(() => import('./pages/dashboard'))
const Users = lazy(() => import('./pages/users'))
const UserDetail = lazy(() => import('./pages/user-detail'))
const Entities = lazy(() => import('./pages/entities'))
const EntityDetail = lazy(() => import('./pages/entity-detail'))
const Placements = lazy(() => import('./pages/placements'))
const PlacementRequests = lazy(() => import('./pages/placement-requests'))
const Applications = lazy(() => import('./pages/applications'))
const Services = lazy(() => import('./pages/services'))
const Support = lazy(() => import('./pages/support'))
const Content = lazy(() => import('./pages/content'))
const WebsiteCms = lazy(() => import('./pages/website-cms'))
const LegalPolicies = lazy(() => import('./pages/legal-policies'))
const Communications = lazy(() => import('./pages/communications'))
const Automations = lazy(() => import('./pages/automations'))
const Analytics = lazy(() => import('./pages/analytics'))
const Reports = lazy(() => import('./pages/reports'))
const Access = lazy(() => import('./pages/access'))
const Audit = lazy(() => import('./pages/audit'))
const Health = lazy(() => import('./pages/health'))
const DataGov = lazy(() => import('./pages/data'))
const Workspace = lazy(() => import('./pages/workspace'))
const NotFound = lazy(() => import('./pages/not-found'))

function Loading() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading page">
      <Skeleton className="h-6 w-56" />
      <Skeleton className="h-4 w-96" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

/**
 * The supplied Master Administration Dashboard, mounted at /admin/*.
 * Routes are relative to /admin so the existing ProtectedAdminRoute guard and
 * the rest of the InternshipNode application stay untouched.
 */
export default function AdminDashboardApp() {
  const showToast = useToast()
  setToastHandler(showToast)
  return (
    <SessionProvider>
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<Suspense fallback={<Loading />}><Dashboard /></Suspense>} />
          <Route path="users" element={<Suspense fallback={<Loading />}><Users /></Suspense>} />
          <Route path="users/:id" element={<Suspense fallback={<Loading />}><UserDetail /></Suspense>} />
          <Route path="organisations" element={<Suspense fallback={<Loading />}><Entities kind="host" /></Suspense>} />
          <Route path="organisations/:id" element={<Suspense fallback={<Loading />}><EntityDetail /></Suspense>} />
          <Route path="institutions" element={<Suspense fallback={<Loading />}><Entities kind="institution" /></Suspense>} />
          <Route path="institutions/:id" element={<Suspense fallback={<Loading />}><EntityDetail /></Suspense>} />
          <Route path="placements" element={<Suspense fallback={<Loading />}><Placements /></Suspense>} />
          <Route path="placement-requests" element={<Suspense fallback={<Loading />}><PlacementRequests /></Suspense>} />
          <Route path="applications" element={<Suspense fallback={<Loading />}><Applications /></Suspense>} />
          <Route path="services" element={<Suspense fallback={<Loading />}><Services /></Suspense>} />
          <Route path="support" element={<Suspense fallback={<Loading />}><Support /></Suspense>} />
          <Route path="content" element={<Suspense fallback={<Loading />}><Content /></Suspense>} />
          <Route path="website" element={<Suspense fallback={<Loading />}><WebsiteCms /></Suspense>} />
          <Route path="legal" element={<Suspense fallback={<Loading />}><LegalPolicies /></Suspense>} />
          <Route path="communications" element={<Suspense fallback={<Loading />}><Communications /></Suspense>} />
          <Route path="automations" element={<Suspense fallback={<Loading />}><Automations /></Suspense>} />
          <Route path="analytics" element={<Suspense fallback={<Loading />}><Analytics /></Suspense>} />
          <Route path="reports" element={<Suspense fallback={<Loading />}><Reports /></Suspense>} />
          <Route path="access" element={<Suspense fallback={<Loading />}><Access /></Suspense>} />
          <Route path="audit" element={<Suspense fallback={<Loading />}><Audit /></Suspense>} />
          <Route path="health" element={<Suspense fallback={<Loading />}><Health /></Suspense>} />
          <Route path="data" element={<Suspense fallback={<Loading />}><DataGov /></Suspense>} />
          <Route path="workspace" element={<Suspense fallback={<Loading />}><Workspace /></Suspense>} />
          <Route path="*" element={<Suspense fallback={<Loading />}><NotFound /></Suspense>} />
        </Route>
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </SessionProvider>
  )
}
