"use client"

import { useEffect } from "react"

const COUNT_PREFIX = /^\(\d+\) /

/**
 * While the tab is hidden and `count` is above 0, the page's title leads
 * with it: "(2) Admin home · The Pillar" (Story 8.22). While the tab is
 * visible, or at 0, the title is plain. The base title is whatever the title
 * is once this component's own "(n) " prefix is stripped, so a route change
 * that sets a new title is kept.
 */
export function HiddenTabCount({ count }: { count: number }) {
  useEffect(() => {
    function apply() {
      const base = document.title.replace(COUNT_PREFIX, "")
      const wanted = document.hidden && count > 0 ? `(${count}) ${base}` : base
      if (document.title !== wanted) document.title = wanted
    }
    apply()
    document.addEventListener("visibilitychange", apply)
    // A refresh can set the page's own title again while the tab is hidden.
    const observer = new MutationObserver(apply)
    const titleElement = document.querySelector("title")
    if (titleElement) {
      observer.observe(titleElement, {
        childList: true,
        characterData: true,
        subtree: true,
      })
    }
    return () => {
      observer.disconnect()
      document.removeEventListener("visibilitychange", apply)
      document.title = document.title.replace(COUNT_PREFIX, "")
    }
  }, [count])

  return null
}
