import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router'
import { Layout } from './components/layout/Layout'
import { RequireEmployer } from './components/auth/RequireEmployer'
import { EmployerLayout } from './components/employer/EmployerLayout'
import { Home } from './pages/Home'
import { JobBoard } from './pages/JobBoard'
import { JobPage } from './pages/JobPage'
import { Kit } from './pages/Kit'
import { MyApplications } from './pages/MyApplications'
import { NotFound } from './pages/NotFound'
import { RouteError } from './pages/RouteError'

// Pages only some visitors need (applying, tracking, the employer area) load on demand.
const routes: RouteObject[] = [
  { index: true, element: <Home /> },
  { path: 'jobs', element: <JobBoard /> },
  { path: 'jobs/:jobId', element: <JobPage /> },
  { path: 'jobs/:jobId/apply', lazy: () => import('./pages/Apply').then((m) => ({ Component: m.Apply })) },
  { path: 'applications', element: <MyApplications /> },
  { path: 'applications/:applicationId', lazy: () => import('./pages/Tracker').then((m) => ({ Component: m.Tracker })) },
  { path: 't/:code', lazy: () => import('./pages/ShortLinkPage').then((m) => ({ Component: m.ShortLinkPage })) },
  { path: 'stats', lazy: () => import('./pages/Stats').then((m) => ({ Component: m.Stats })) },
  { path: 'login', lazy: () => import('./pages/employer/Login').then((m) => ({ Component: m.Login })) },
  { path: 'signup', lazy: () => import('./pages/employer/Signup').then((m) => ({ Component: m.Signup })) },
  {
    path: 'dashboard',
    element: (
      <RequireEmployer>
        <EmployerLayout />
      </RequireEmployer>
    ),
    children: [
      { index: true, lazy: () => import('./pages/employer/Dashboard').then((m) => ({ Component: m.Dashboard })) },
      { path: 'jobs/new', lazy: () => import('./pages/employer/PostJob').then((m) => ({ Component: m.PostJob })) },
      { path: 'jobs/:jobId', lazy: () => import('./pages/employer/Review').then((m) => ({ Component: m.Review })) },
      { path: 'jobs/:jobId/edit', lazy: () => import('./pages/employer/EditJob').then((m) => ({ Component: m.EditJob })) },
      { path: 'account', lazy: () => import('./pages/employer/Account').then((m) => ({ Component: m.Account })) },
    ],
  },
]

if (import.meta.env.DEV) routes.push({ path: 'kit', element: <Kit /> })
routes.push({ path: '*', element: <NotFound /> })

const router = createBrowserRouter([{ element: <Layout />, children: [{ errorElement: <RouteError />, children: routes }] }])

export default function App() {
  return <RouterProvider router={router} />
}
