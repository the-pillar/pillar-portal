import { crc32, deflateRawSync } from "node:zlib"

// Documents for the validator's tests, built in memory: a minimal PDF, and
// DOCX packages written by a small ZIP writer (stored or deflated entries, so
// a test can also ask for an encrypted flag or a lying size).

export type FixtureEntry = {
  name: string
  data: string | Buffer
  /** Store instead of deflate. */
  stored?: boolean
  /** Set the general-purpose flag bit 0 (encryption). */
  encrypted?: boolean
  /** Compression method written in the headers (default 8, or 0 if stored). */
  method?: number
}

export function zipOf(entries: FixtureEntry[]): Buffer {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const raw = Buffer.from(entry.data)
    const method = entry.method ?? (entry.stored ? 0 : 8)
    const body = method === 8 ? deflateRawSync(raw) : raw
    const name = Buffer.from(entry.name, "utf8")
    const flags = entry.encrypted ? 1 : 0
    const checksum = crc32(raw)

    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(checksum, 14)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(raw.length, 22)
    local.writeUInt16LE(name.length, 26)
    parts.push(local, name, body)

    const header = Buffer.alloc(46)
    header.writeUInt32LE(0x02014b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(20, 6)
    header.writeUInt16LE(flags, 8)
    header.writeUInt16LE(method, 10)
    header.writeUInt32LE(checksum, 16)
    header.writeUInt32LE(body.length, 20)
    header.writeUInt32LE(raw.length, 24)
    header.writeUInt16LE(name.length, 28)
    header.writeUInt32LE(offset, 42)
    central.push(header, name)

    offset += local.length + name.length + body.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, directory, end])
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`

const PACKAGE_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`

const DOCUMENT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Accomplishment report</w:t></w:r></w:p></w:body></w:document>`

/** A minimal, well-formed DOCX; `extra` adds or overrides parts. */
export function docx(extra: FixtureEntry[] = []): Buffer {
  const base: FixtureEntry[] = [
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "_rels/.rels", data: PACKAGE_RELS },
    { name: "word/document.xml", data: DOCUMENT },
  ]
  const overridden = new Set(extra.map((entry) => entry.name))
  return zipOf([...base.filter((e) => !overridden.has(e.name)), ...extra])
}

export function docxWithMacros(): Buffer {
  return docx([{ name: "word/vbaProject.bin", data: Buffer.from([1, 2, 3]) }])
}

export function docxWithExternalLink(): Buffer {
  return docx([
    {
      name: "word/_rels/document.xml.rels",
      data: `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate" Target="https://example.com/t.dotm" TargetMode="External"/></Relationships>`,
    },
  ])
}

/** A minimal one-page PDF. */
export function pdf(): Buffer {
  return Buffer.from(
    [
      "%PDF-1.4",
      "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
      "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
      "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >> endobj",
      "trailer << /Root 1 0 R >>",
      "%%EOF",
      "",
    ].join("\n")
  )
}

export function pdfWithoutEof(): Buffer {
  return Buffer.from(pdf().toString("latin1").replace("%%EOF", ""), "latin1")
}

/** The first bytes of a JPEG, what a renamed photo looks like. */
export function jpeg(): Buffer {
  return Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1,
  ])
}
