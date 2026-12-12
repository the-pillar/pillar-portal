"use client"

import { useId, useState } from "react"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * The semester card's "Semester settings": a disclosure button with
 * `aria-expanded` around 6.1's two forms (`children`). Collapsed unless
 * `defaultOpen` (no window set yet); the forms stay mounted while collapsed,
 * so a half-typed value survives.
 */
export function SemesterSettings({
  defaultOpen,
  children,
}: {
  defaultOpen: boolean
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const panelId = useId()
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 text-sm font-semibold text-navy focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        Semester settings
        <ChevronDown
          aria-hidden
          className={cn("size-4 transition-transform", open && "rotate-180")}
        />
      </button>
      <div
        id={panelId}
        hidden={!open}
        className="mt-2 grid w-full gap-8 border-t border-border pt-4 md:grid-cols-2"
      >
        {children}
      </div>
    </>
  )
}
