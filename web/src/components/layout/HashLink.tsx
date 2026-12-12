import type { MouseEvent, ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { scrollToSection } from '../../lib/scroll'

type Props = { id: string; className?: string; children: ReactNode; onNavigate?: () => void }

// A link to a section of the home page that scrolls smoothly instead of jumping.
export function HashLink({ id, className, children, onNavigate }: Props) {
  const { pathname } = useLocation()
  const navigate = useNavigate()

  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    onNavigate?.()
    if (pathname !== '/' || !document.getElementById(id)) {
      navigate('/', { state: { scrollTo: id } })
      return
    }
    // Wait for the menu to close first, or the page shifts up mid-scroll and we overshoot.
    requestAnimationFrame(() => requestAnimationFrame(() => scrollToSection(id)))
  }

  return (
    <a href={`/#${id}`} className={className} onClick={onClick}>
      {children}
    </a>
  )
}
