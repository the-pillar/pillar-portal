// The review drawer's URL: `review=<report id>` beside the table's own
// filters. Opening pushes a history entry so Back closes the drawer (the
// filters stay); closing goes back when this page pushed it, else rewrites
// the entry. Written with the native history API, which Next.js folds into
// useSearchParams. Client only.

export const REVIEW_PARAM = "review"

type Params = { get(name: string): string | null }

/** The report the URL asks to review, or null. */
export function requestedReview(params: Params): string | null {
  const id = params.get(REVIEW_PARAM)
  return id !== null && id !== "" ? id : null
}

function withReview(id: string | null): string {
  const params = new URLSearchParams(window.location.search)
  if (id === null) params.delete(REVIEW_PARAM)
  else params.set(REVIEW_PARAM, id)
  const query = params.toString()
  return `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`
}

// Whether this page, not a link or a reload, pushed the drawer's entry.
let pushedHere = false

/** Opens the drawer: a new history entry. */
export function openReview(reportId: string) {
  pushedHere = true
  window.history.pushState(null, "", withReview(reportId))
}

/** Closes it: back when this page pushed it, else the same entry without it. */
export function closeReview() {
  if (pushedHere) {
    pushedHere = false
    window.history.back()
    return
  }
  window.history.replaceState(null, "", withReview(null))
}

/**
 * Closes the drawer only if the URL still names `reportId`: a save that
 * finishes after Back and another Review must not close the other report's
 * drawer.
 */
export function closeReviewIf(reportId: string) {
  const current = new URLSearchParams(window.location.search).get(REVIEW_PARAM)
  if (current === reportId) closeReview()
}

/** The entry was left (Back, Forward): nothing of ours remains to pop. */
export function noteReviewLeft() {
  pushedHere = false
}
