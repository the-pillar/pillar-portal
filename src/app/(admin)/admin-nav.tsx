"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { cn } from "@/lib/utils"

export type AdminNavLink = {
  label: string
  href: string
  /** Current only on `href` itself, not on the pages under it. */
  exact?: boolean
}

// EXPERIENCE.md's order is Home · Tasks · Reports · Recruitment · Members.
// Tasks came first (spec-1-5-admin-task-creation.md), Members with Story 2.2
// and Home with Story 2.3; Reports (Story 6.1) sits between Tasks and Members and
// Recruitment will join it in Epic 7. Board (Story 8.21) goes back to the member views, so
// it sits after Home and is never current on an admin page. The sidebar and
// the tab row (admin-tabs.tsx) both list these.
export const ADMIN_NAV_LINKS: readonly AdminNavLink[] = [
  { label: "Home", href: "/admin", exact: true },
  { label: "Board", href: "/dashboard?view=board" },
  { label: "Tasks", href: "/admin/tasks" },
  { label: "Reports", href: "/admin/reports" },
  { label: "Members", href: "/admin/members" },
]

/** The `data-tour` name the onboarding tour finds a link by, if it has one. */
export function adminLinkTourName(link: AdminNavLink): string | undefined {
  if (link.href === "/admin/members") return "members"
  if (link.href === "/dashboard?view=board") return "board"
  return undefined
}

/**
 * Whether `link` is the current admin area: its own path, or (unless
 * `exact`) any path under it. Home is exact, since every admin path is under
 * `/admin`.
 */
export function isCurrentAdminLink(
  pathname: string,
  link: AdminNavLink
): boolean {
  if (pathname === link.href) return true
  return !link.exact && pathname.startsWith(`${link.href}/`)
}

/**
 * The admin sidebar's links (`lg` and up; below it, admin-tabs.tsx's row): a
 * white surface, the current area a navy pill. A
 * client component only for `usePathname`; it imports nothing from
 * @/features/members, so admin-shell.tsx (which does) can stay a Server
 * Component.
 */
export function AdminNavLinks() {
  const pathname = usePathname()

  return (
    <nav
      aria-label="Admin"
      className="flex flex-col gap-1 rounded-xl bg-white p-2"
    >
      {ADMIN_NAV_LINKS.map((link) => {
        const current = isCurrentAdminLink(pathname, link)
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={current ? "page" : undefined}
            data-tour={adminLinkTourName(link)}
            className={cn(
              "flex min-h-11 items-center rounded-md px-3 py-2 text-sm font-semibold text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              current && "bg-navy text-white hover:bg-navy"
            )}
          >
            {link.label}
          </Link>
        )
      })}
    </nav>
  )
}
