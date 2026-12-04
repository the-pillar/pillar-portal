import { describe, expect, it, vi } from "vitest"

import { sweepStaging } from "./sweep"

const NOW = Date.parse("2026-12-05T00:00:00Z")
const HOUR = 3_600_000

function object(name: string, ageHours: number) {
  return {
    id: name,
    name,
    created_at: new Date(NOW - ageHours * HOUR).toISOString(),
  }
}

function admin({
  pages,
  swept = { data: 3, error: null },
  removeError = null,
}: {
  pages: unknown[][]
  swept?: unknown
  removeError?: unknown
}) {
  const list = vi.fn(async (_path: string, options: { offset: number }) => ({
    data: pages[options.offset / 100] ?? [],
    error: null,
  }))
  const remove = vi.fn(async () => ({ data: [], error: removeError }))
  const rpc = vi.fn(async () => swept)
  const client = { storage: { from: () => ({ list, remove }) }, rpc }
  return { client: client as never, list, remove, rpc }
}

describe("sweepStaging", () => {
  it("deletes staging objects older than 24 hours and the old intents", async () => {
    const { client, list, remove, rpc } = admin({
      pages: [[object("a", 30), object("b", 25), object("c", 2)]],
    })

    expect(await sweepStaging(client, NOW)).toEqual({
      stagingDeleted: 2,
      intentsDeleted: 3,
    })
    expect(list).toHaveBeenCalledWith("staging", expect.any(Object))
    expect(remove).toHaveBeenCalledWith(["staging/a", "staging/b"])
    expect(rpc).toHaveBeenCalledWith("sweep_upload_intents")
  })

  it("keeps an object just under 24 hours and skips folders", async () => {
    const { client, remove } = admin({
      pages: [
        [{ id: null, name: "folder", created_at: null }, object("a", 23)],
      ],
    })

    expect(await sweepStaging(client, NOW)).toEqual({
      stagingDeleted: 0,
      intentsDeleted: 3,
    })
    expect(remove).not.toHaveBeenCalled()
  })

  it("pages through a full page of stale objects", async () => {
    const first = Array.from({ length: 100 }, (_, i) => object(`a${i}`, 48))
    const second = [object("z", 48), object("fresh", 1)]
    const { client, list, remove } = admin({ pages: [first, second] })

    expect(await sweepStaging(client, NOW)).toMatchObject({
      stagingDeleted: 101,
    })
    expect(list).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenCalledTimes(2)
  })

  it("throws when Storage or the count fails", async () => {
    await expect(
      sweepStaging(
        admin({ pages: [[object("a", 30)]], removeError: new Error("x") })
          .client,
        NOW
      )
    ).rejects.toThrow()
    await expect(
      sweepStaging(
        admin({ pages: [[]], swept: { data: null, error: new Error("y") } })
          .client,
        NOW
      )
    ).rejects.toThrow()
    await expect(
      sweepStaging(
        admin({ pages: [[]], swept: { data: "n", error: null } }).client,
        NOW
      )
    ).rejects.toThrow("expected a count")
  })
})
