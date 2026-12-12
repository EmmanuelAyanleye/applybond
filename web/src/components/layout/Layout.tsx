import { useEffect } from 'react'
import { Outlet, ScrollRestoration, useLocation } from 'react-router'
import { scrollToSection } from '../../lib/scroll'
import { AuthProvider } from '../auth/AuthProvider'
import { FiberBanner } from './FiberBanner'
import { Footer } from './Footer'
import { Header } from './Header'

export function Layout() {
  const location = useLocation()
  const { pathname } = location
  const scrollTo = (location.state as { scrollTo?: string } | null)?.scrollTo

  // Arriving from another page via a section link: land on the page, then glide to the section.
  useEffect(() => {
    if (!scrollTo) return
    const t = setTimeout(() => scrollToSection(scrollTo), 80)
    return () => clearTimeout(t)
  }, [location.key, scrollTo])

  // Cards with the card-glow class get a spotlight that follows the pointer.
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest?.<HTMLElement>('.card-glow')
      if (!card) return
      const r = card.getBoundingClientRect()
      card.style.setProperty('--x', `${e.clientX - r.left}px`)
      card.style.setProperty('--y', `${e.clientY - r.top}px`)
    }
    document.addEventListener('pointermove', onMove, { passive: true })
    return () => document.removeEventListener('pointermove', onMove)
  }, [])

  // Elements marked data-reveal fade up the first time they scroll into view.
  useEffect(() => {
    const items = document.querySelectorAll<HTMLElement>('[data-reveal]:not([data-visible])')
    if (!('IntersectionObserver' in window)) return
    document.documentElement.classList.add('reveal-ready')
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return
          entry.target.setAttribute('data-visible', '')
          io.unobserve(entry.target)
        }),
      { rootMargin: '0px 0px -10% 0px' },
    )
    items.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [pathname])

  return (
    <AuthProvider>
      <div className="bg-protocol relative isolate flex min-h-dvh flex-col">
        <div className="protocol-glow" aria-hidden="true" />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-40 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <Header />
        <FiberBanner />
        <main id="main" className="flex-1">
          <div key={pathname} className="animate-page-in">
            <Outlet />
          </div>
        </main>
        <Footer />
        <ScrollRestoration />
      </div>
    </AuthProvider>
  )
}
