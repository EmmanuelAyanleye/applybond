import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router'
import { Layout } from './components/layout/Layout'
import { ComingSoon } from './pages/ComingSoon'
import { Apply } from './pages/Apply'
import { Home } from './pages/Home'
import { JobBoard } from './pages/JobBoard'
import { JobPage } from './pages/JobPage'
import { Kit } from './pages/Kit'
import { MyApplications } from './pages/MyApplications'
import { NotFound } from './pages/NotFound'
import { RouteError } from './pages/RouteError'
import { Tracker } from './pages/Tracker'

const routes: RouteObject[] = [
  { index: true, element: <Home /> },
  { path: 'jobs', element: <JobBoard /> },
  { path: 'jobs/:jobId', element: <JobPage /> },
  { path: 'jobs/:jobId/apply', element: <Apply /> },
  { path: 'applications', element: <MyApplications /> },
  { path: 'applications/:applicationId', element: <Tracker /> },
  { path: 'stats', element: <ComingSoon title="Stats and spam log" /> },
  { path: 'login', element: <ComingSoon title="Log in" /> },
  { path: 'signup', element: <ComingSoon title="Create an employer account" /> },
  { path: 'dashboard/jobs/new', element: <ComingSoon title="Post a job" /> },
]

if (import.meta.env.DEV) routes.push({ path: 'kit', element: <Kit /> })
routes.push({ path: '*', element: <NotFound /> })

const router = createBrowserRouter([{ element: <Layout />, children: [{ errorElement: <RouteError />, children: routes }] }])

export default function App() {
  return <RouterProvider router={router} />
}
