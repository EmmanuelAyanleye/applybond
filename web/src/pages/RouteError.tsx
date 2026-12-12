import { isRouteErrorResponse, useRouteError } from 'react-router'
import { ButtonLink } from '../components/ui/Button'
import { NotFound } from './NotFound'

// Shown when a page crashes. Details stay out of production builds.
export function RouteError() {
  const error = useRouteError()
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFound />

  return (
    <section className="mx-auto flex max-w-7xl flex-col items-start gap-4 px-4 py-24 sm:px-6">
      <span className="mono-label text-spam-ink">Something broke</span>
      <h1 className="font-display text-display font-bold">This page hit an error.</h1>
      <p className="max-w-xl text-body text-muted">
        Nothing happened to any stake. Reload the page, or go back home and try again.
      </p>
      {import.meta.env.DEV && error instanceof Error && (
        <pre className="max-w-full overflow-auto rounded-md border border-line bg-raised p-4 font-mono text-code text-muted">
          {error.message}
        </pre>
      )}
      <ButtonLink to="/">Go home</ButtonLink>
    </section>
  )
}
