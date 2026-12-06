// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

const { putFile, refresh, startUploadAction } = vi.hoisted(() => ({
  putFile: vi.fn(),
  refresh: vi.fn(),
  startUploadAction: vi.fn(),
}))

vi.mock("../actions", () => ({ startUploadAction }))
vi.mock("../put-file", () => ({ putFile }))
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }))

import { DOCX_TYPE, PDF_TYPE } from "../limits"
import { FileUploader } from "./file-uploader"

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const ID = "11111111-1111-4111-8111-111111111111"

function file(name: string, bytes: number, type = "") {
  const f = new File(["x"], name, { type })
  Object.defineProperty(f, "size", { value: bytes })
  return f
}

function pick(f: File) {
  const input = document.querySelector("input[type=file]") as HTMLInputElement
  fireEvent.change(input, { target: { files: [f] } })
}

function setup(finalize = vi.fn().mockResolvedValue({ ok: true })) {
  render(<FileUploader purpose="report" finalize={finalize} />)
  return finalize
}

describe("FileUploader", () => {
  it("states its limits and the phone Drive hint", () => {
    setup()

    expect(screen.getByRole("button", { name: "Choose file" })).toBeVisible()
    expect(screen.getByText("PDF or Word · up to 10 MB")).toBeVisible()
    expect(
      screen.getByText(
        "Saved in Google Drive? Tap Choose file → Browse → Drive."
      )
    ).toBeInTheDocument()
  })

  it("refuses a wrong type on the client, without a request", () => {
    setup()
    pick(file("photo.jpg", 1000, "image/jpeg"))

    expect(screen.getByRole("alert")).toHaveTextContent(
      "That's a .jpg — please upload a .pdf or .docx."
    )
    expect(startUploadAction).not.toHaveBeenCalled()
  })

  it("refuses a too-big file on the client, without a request", () => {
    setup()
    pick(file("big.pdf", 14 * 1024 * 1024, PDF_TYPE))

    expect(screen.getByRole("alert")).toHaveTextContent(
      "That file is 14 MB — the limit is 10 MB. Download it as a PDF, or shrink its pictures."
    )
    expect(startUploadAction).not.toHaveBeenCalled()
  })

  it("rounds a size just over the limit up to one decimal", () => {
    setup()
    pick(file("big.pdf", Math.round(10.04 * 1024 * 1024), PDF_TYPE))

    expect(screen.getByRole("alert")).toHaveTextContent(
      "That file is 10.1 MB — the limit is 10 MB."
    )
  })

  it("clears the input after a refusal, so the same file can be picked again", () => {
    setup()
    // jsdom always reads a file input's value as "", so watch the writes.
    const input = document.querySelector("input[type=file]") as HTMLInputElement
    const native = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )!
    const writes: string[] = []
    Object.defineProperty(input, "value", {
      configurable: true,
      get: () => native.get!.call(input),
      set: (value: string) => {
        writes.push(value)
        native.set!.call(input, value)
      },
    })

    pick(file("photo.jpg", 1000, "image/jpeg"))

    expect(writes).toContain("")
  })

  it("uploads, shows progress, finalizes and refreshes", async () => {
    const finalize = setup()
    startUploadAction.mockResolvedValue({
      ok: true,
      data: { uploadId: ID, signedUrl: "https://s/sign" },
    })
    let report: (percent: number) => void = () => {}
    let finish: (outcome: string) => void = () => {}
    putFile.mockImplementation(
      (_url: string, _file: File, _type: string, onProgress: typeof report) => {
        report = onProgress
        return new Promise((resolve) => {
          finish = resolve
        })
      }
    )

    pick(file("report.pdf", 3355443, PDF_TYPE))

    expect(await screen.findByText("report.pdf · 3.2 MB")).toBeVisible()
    await waitFor(() => expect(putFile).toHaveBeenCalled())
    expect(startUploadAction).toHaveBeenCalledWith({
      purpose: "report",
      fileName: "report.pdf",
      size: 3355443,
      type: PDF_TYPE,
    })
    expect(putFile.mock.calls[0]?.[0]).toBe("https://s/sign")
    expect(putFile.mock.calls[0]?.[2]).toBe(PDF_TYPE)

    report(42)
    const bar = await screen.findByRole("progressbar")
    expect(bar).toHaveAttribute("aria-valuenow", "42")
    expect(screen.getByText("Uploading… 42%")).toBeVisible()

    finish("ok")
    await waitFor(() => expect(finalize).toHaveBeenCalledWith(ID))
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  })

  it("declares a Word file by its extension, whatever the browser says", async () => {
    setup()
    startUploadAction.mockResolvedValue({
      ok: false,
      code: "files.budget_full",
    })

    pick(file("report.DOCX", 1000, ""))

    await waitFor(() =>
      expect(startUploadAction).toHaveBeenCalledWith(
        expect.objectContaining({ type: DOCX_TYPE })
      )
    )
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Uploads are paused — storage is full. Tell the Editorial Board."
    )
    expect(putFile).not.toHaveBeenCalled()
  })

  it("says the upload stopped when the connection drops, and never finalizes", async () => {
    const finalize = setup()
    startUploadAction.mockResolvedValue({
      ok: true,
      data: { uploadId: ID, signedUrl: "https://s/sign" },
    })
    putFile.mockResolvedValue("stopped")

    pick(file("report.pdf", 1000, PDF_TYPE))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Upload stopped — check your connection and try again. Your last file is still saved."
    )
    expect(finalize).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it("shows a refused finalize's copy and does not refresh", async () => {
    const finalize = setup(
      vi.fn().mockResolvedValue({ ok: false, code: "files.unsafe_docx" })
    )
    startUploadAction.mockResolvedValue({
      ok: true,
      data: { uploadId: ID, signedUrl: "https://s/sign" },
    })
    putFile.mockResolvedValue("ok")

    pick(file("report.docx", 1000))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This Word file can't be checked safely. Save it as a PDF and upload that instead."
    )
    expect(finalize).toHaveBeenCalledOnce()
    expect(refresh).not.toHaveBeenCalled()
  })

  it("shows the generic copy for a failed PUT or a thrown action", async () => {
    setup()
    startUploadAction.mockResolvedValue({
      ok: true,
      data: { uploadId: ID, signedUrl: "https://s/sign" },
    })
    putFile.mockResolvedValue("failed")
    pick(file("report.pdf", 1000, PDF_TYPE))
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't upload — try again."
    )

    startUploadAction.mockRejectedValue(new Error("network"))
    pick(file("report.pdf", 1000, PDF_TYPE))
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Couldn't upload — try again."
      )
    )
  })
})

describe("FileUploader as a replace button", () => {
  function replaceButton(
    props: Partial<React.ComponentProps<typeof FileUploader>> = {}
  ) {
    const finalize = vi.fn().mockResolvedValue({ ok: true })
    render(
      <FileUploader
        purpose="report"
        finalize={finalize}
        targetId="22222222-2222-4222-8222-222222222222"
        label="Replace file"
        variant="button"
        {...props}
      />
    )
    const input = document.querySelector("input[type=file]") as HTMLInputElement
    const click = vi.spyOn(input, "click")
    return { finalize, click }
  }

  it("is a labelled button with the limits and Drive hint but no dropzone, that opens the picker", async () => {
    const { click } = replaceButton()

    expect(screen.getByText("PDF or Word · up to 10 MB")).toBeVisible()
    expect(
      screen.getByText(
        "Saved in Google Drive? Tap Replace file → Browse → Drive."
      )
    ).toBeInTheDocument()
    expect(screen.queryByText(/Drop your file here/)).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: "Replace file" }))
    expect(click).toHaveBeenCalledOnce()
  })

  it("starts the upload for its target report", async () => {
    replaceButton()
    startUploadAction.mockResolvedValue({
      ok: false,
      code: "reports.stale",
    })

    pick(file("new.pdf", 1000, PDF_TYPE))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Your report changed since this page loaded — reload and try again."
    )
    expect(startUploadAction).toHaveBeenCalledWith({
      purpose: "report",
      fileName: "new.pdf",
      size: 1000,
      type: PDF_TYPE,
      targetId: "22222222-2222-4222-8222-222222222222",
    })
  })

  it("asks first when it has a confirmation: Cancel does nothing, Replace file opens the picker", async () => {
    const { click } = replaceButton({
      confirm: {
        title: "Replace your accepted report?",
        body: "It goes back to waiting for review.",
        action: "Replace file",
      },
    })

    fireEvent.click(screen.getByRole("button", { name: "Replace file" }))
    expect(click).not.toHaveBeenCalled()
    const dialog = await screen.findByRole("alertdialog")
    expect(dialog).toHaveTextContent("Replace your accepted report?")
    expect(dialog).toHaveTextContent("It goes back to waiting for review.")

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(click).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Replace file" }))
    const buttons = await screen.findAllByRole("button", {
      name: "Replace file",
    })
    fireEvent.click(buttons[buttons.length - 1])
    expect(click).toHaveBeenCalledOnce()
  })
})
