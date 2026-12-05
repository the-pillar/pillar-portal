import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import {
  docx,
  docxWithExternalLink,
  docxWithMacros,
  jpeg,
  pdf,
  pdfWithoutEof,
  zipOf,
} from "./__fixtures__/documents"
import { DOCX_TYPE, PDF_TYPE } from "./limits"
import { validateDocument } from "./validate"
import { MAX_ZIP_ENTRIES } from "./zip"

const NOT_DOCUMENT = { ok: false, code: "files.not_document" }
const UNSAFE = { ok: false, code: "files.unsafe_docx" }

function fixture(name: string): Buffer {
  return readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url))
}

// Sets the claimed uncompressed size to 0 in the central directory entries
// whose name starts with `prefix`.
function zeroClaimedSizes(archive: Buffer, prefix: string) {
  let at = 0
  while (
    (at = archive.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), at)) >= 0
  ) {
    const length = archive.readUInt16LE(at + 28)
    if (
      archive.toString("utf8", at + 46, at + 46 + length).startsWith(prefix)
    ) {
      archive.writeUInt32LE(0, at + 24)
    }
    at += 4
  }
}

describe("validateDocument", () => {
  it("accepts files exported by LibreOffice", () => {
    expect(validateDocument(fixture("real.pdf"), PDF_TYPE)).toEqual({
      ok: true,
      mime: PDF_TYPE,
    })
    expect(validateDocument(fixture("real.docx"), DOCX_TYPE)).toEqual({
      ok: true,
      mime: DOCX_TYPE,
    })
  })

  it("accepts a real PDF and a real DOCX", () => {
    expect(validateDocument(pdf(), PDF_TYPE)).toEqual({
      ok: true,
      mime: PDF_TYPE,
    })
    expect(validateDocument(docx(), DOCX_TYPE)).toEqual({
      ok: true,
      mime: DOCX_TYPE,
    })
  })

  it("accepts a stored (uncompressed) DOCX part", () => {
    expect(
      validateDocument(
        docx([{ name: "word/media/a.png", data: "x", stored: true }]),
        DOCX_TYPE
      )
    ).toEqual({ ok: true, mime: DOCX_TYPE })
  })

  it("refuses a renamed JPEG as either type", () => {
    expect(validateDocument(jpeg(), PDF_TYPE)).toEqual(NOT_DOCUMENT)
    expect(validateDocument(jpeg(), DOCX_TYPE)).toEqual(NOT_DOCUMENT)
  })

  it("refuses a PDF without %%EOF near the end", () => {
    expect(validateDocument(pdfWithoutEof(), PDF_TYPE)).toEqual(NOT_DOCUMENT)
  })

  it("refuses a %%EOF further than 1 KB from the end", () => {
    const padded = Buffer.concat([pdf(), Buffer.alloc(2048, 0x20)])
    expect(validateDocument(padded, PDF_TYPE)).toEqual(NOT_DOCUMENT)
  })

  it("refuses content that is the other type", () => {
    expect(validateDocument(docx(), PDF_TYPE)).toEqual(NOT_DOCUMENT)
    expect(validateDocument(pdf(), DOCX_TYPE)).toEqual(NOT_DOCUMENT)
  })

  it("refuses an unknown declared type, an empty file and an oversize one", () => {
    expect(validateDocument(pdf(), "image/jpeg")).toEqual(NOT_DOCUMENT)
    expect(validateDocument(new Uint8Array(), PDF_TYPE)).toEqual(NOT_DOCUMENT)
    const big = Buffer.concat([pdf(), Buffer.alloc(10 * 1024 * 1024)])
    expect(validateDocument(big, PDF_TYPE)).toEqual(NOT_DOCUMENT)
  })

  it("refuses a DOCX with a VBA project as unsafe", () => {
    expect(validateDocument(docxWithMacros(), DOCX_TYPE)).toEqual(UNSAFE)
  })

  it("refuses a DOCX with an external relationship as unsafe", () => {
    expect(validateDocument(docxWithExternalLink(), DOCX_TYPE)).toEqual(UNSAFE)
  })

  it("refuses a ZIP that isn't a Word document", () => {
    expect(
      validateDocument(zipOf([{ name: "a.txt", data: "hi" }]), DOCX_TYPE)
    ).toEqual(NOT_DOCUMENT)
  })

  it("refuses a package whose main part has another content type", () => {
    const macroType = docx([
      {
        name: "[Content_Types].xml",
        data: `<Types><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>`,
      },
    ])
    expect(validateDocument(macroType, DOCX_TYPE)).toEqual(NOT_DOCUMENT)
  })

  it("refuses a truncated ZIP", () => {
    const whole = docx()
    expect(
      validateDocument(whole.subarray(0, whole.length - 30), DOCX_TYPE)
    ).toEqual(NOT_DOCUMENT)
  })

  it("treats an encrypted entry as unsafe", () => {
    expect(
      validateDocument(
        docx([{ name: "word/secret.xml", data: "x", encrypted: true }]),
        DOCX_TYPE
      )
    ).toEqual(UNSAFE)
  })

  it("treats an unknown compression method as unsafe", () => {
    expect(
      validateDocument(
        docx([{ name: "[Content_Types].xml", data: "x", method: 14 }]),
        DOCX_TYPE
      )
    ).toEqual(UNSAFE)
  })

  it("treats too many entries as unsafe", () => {
    const entries = Array.from({ length: MAX_ZIP_ENTRIES + 1 }, (_, i) => ({
      name: `p${i}.txt`,
      data: "x",
      stored: true,
    }))
    expect(validateDocument(docx(entries), DOCX_TYPE)).toEqual(UNSAFE)
  })

  it("treats a part that inflates past its cap as unsafe", () => {
    // 3 MB of zeros deflates to a few KB: a decompression bomb for a rels part.
    const bomb = docx([
      {
        name: "word/_rels/document.xml.rels",
        data: Buffer.alloc(3 * 1024 * 1024, 0x20),
      },
    ])
    expect(bomb.length).toBeLessThan(100 * 1024)
    expect(validateDocument(bomb, DOCX_TYPE)).toEqual(UNSAFE)
  })

  describe("external relationships", () => {
    const REL =
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    const withRel = (attrs: string) =>
      docx([
        {
          name: "word/_rels/document.xml.rels",
          data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" ${attrs}/></Relationships>`,
        },
      ])

    it("accepts a Word hyperlink", () => {
      expect(
        validateDocument(
          withRel(
            `Type="${REL}/hyperlink" Target="https://example.com/proof" TargetMode="External"`
          ),
          DOCX_TYPE
        )
      ).toEqual({ ok: true, mime: DOCX_TYPE })
    })

    it("accepts a hyperlink whose type is written with a character reference", () => {
      expect(
        validateDocument(
          withRel(
            `Type="${REL}/hyper&#108;ink" Target="https://example.com" TargetMode="External"`
          ),
          DOCX_TYPE
        )
      ).toEqual({ ok: true, mime: DOCX_TYPE })
    })

    it.each(["image", "oleObject", "frame", "subDocument", "attachedTemplate"])(
      "refuses an external %s",
      (kind) => {
        expect(
          validateDocument(
            withRel(
              `Type="${REL}/${kind}" Target="https://example.com/x" TargetMode="External"`
            ),
            DOCX_TYPE
          )
        ).toEqual(UNSAFE)
      }
    )

    it("refuses an entity-encoded External, in any case", () => {
      for (const mode of ["&#69;xternal", "&#x45;XTERNAL", "E&#x78;ternal"]) {
        expect(
          validateDocument(
            withRel(
              `Type="${REL}/attachedTemplate" Target="https://e.com/t" TargetMode="${mode}"`
            ),
            DOCX_TYPE
          )
        ).toEqual(UNSAFE)
      }
    })

    it("does not let a lookalike hyperlink type through", () => {
      expect(
        validateDocument(
          withRel(
            `Type="${REL}/attachedTemplate/hyperlink" Target="https://e.com" TargetMode="External"`
          ),
          DOCX_TYPE
        )
      ).toEqual(UNSAFE)
    })

    it("refuses an external relationship written with a namespace prefix", () => {
      const prefixed = docx([
        {
          name: "word/_rels/document.xml.rels",
          data: `<r:Relationships xmlns:r="http://schemas.openxmlformats.org/package/2006/relationships"><r:Relationship Id="rId9" Type="${REL}/attachedTemplate" Target="https://e.com/t" TargetMode="External"/></r:Relationships>`,
        },
      ])
      expect(validateDocument(prefixed, DOCX_TYPE)).toEqual(UNSAFE)
    })

    it("reads single-quoted attributes and a > inside a value", () => {
      expect(
        validateDocument(
          withRel(
            `Target='https://e.com/?a>b' Type='${REL}/image' TargetMode='External'`
          ),
          DOCX_TYPE
        )
      ).toEqual(UNSAFE)
    })

    it("accepts an internal relationship", () => {
      expect(
        validateDocument(
          withRel(`Type="${REL}/image" Target="media/a.png"`),
          DOCX_TYPE
        )
      ).toEqual({ ok: true, mime: DOCX_TYPE })
    })
  })

  describe("size caps", () => {
    it("treats a stored part larger than the cap as unsafe", () => {
      const big = docx([
        {
          name: "word/_rels/document.xml.rels",
          data: Buffer.alloc(2 * 1024 * 1024, 0x20),
          stored: true,
        },
      ])
      expect(validateDocument(big, DOCX_TYPE)).toEqual(UNSAFE)
    })

    it("treats a stored part whose header claims size 0 as unsafe", () => {
      const lying = docx([
        {
          name: "word/_rels/document.xml.rels",
          data: Buffer.alloc(2 * 1024 * 1024, 0x20),
          stored: true,
        },
      ])
      zeroClaimedSizes(lying, "word/_rels/")
      expect(validateDocument(lying, DOCX_TYPE)).toEqual(UNSAFE)
    })

    it("counts the bytes read, not the sizes claimed, against the rels total", () => {
      // Five 900 KB parts (under the per-part cap) total over 4 MB, though
      // every header claims size 0.
      const parts = Array.from({ length: 5 }, (_, i) => ({
        name: `word/_rels/p${i}.xml.rels`,
        data: Buffer.alloc(900 * 1024, 0x20),
        stored: true,
      }))
      const archive = docx(parts)
      zeroClaimedSizes(archive, "word/_rels/p")
      expect(validateDocument(archive, DOCX_TYPE)).toEqual(UNSAFE)
    })
  })
})
