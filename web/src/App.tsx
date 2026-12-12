import { createBrowserRouter, RouterProvider, type RouteObject } from 'react-router'
import { Layout } from './components/layout/Layout'
import { ComingSoon } from './pages/ComingSoon'
import { Home } from './pages/Home'
import { Kit } from './pages/Kit'
import { NotFound } from './pages/NotFound'
import { RouteError } from './pages/RouteError'

const routes: RouteObject[] = [
  { index: true, element: <Home /> },
  { path: 'jobs', element: <ComingSoon title="Jobs" /> },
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
