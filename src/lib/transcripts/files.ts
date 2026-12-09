/** File upload validation and text extraction. Extension, magic bytes, size and encoding are all checked. */
import { AppError } from "../errors";
import type { SourceFormat } from "./parse";

const EXTENSIONS: Record<string, SourceFormat> = {
  txt: "txt", vtt: "vtt", srt: "srt", json: "json", csv: "csv", html: "html", htm: "html", rtf: "rtf", docx: "docx", pdf: "pdf",
};

export const ACCEPTED_EXTENSIONS = Object.keys(EXTENSIONS).map((e) => `.${e}`);
const MAX_UNZIPPED = 12_000_000;
const MAX_PDF_PAGES = 60;

export function detectFormat(filename: string): SourceFormat {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const format = EXTENSIONS[ext];
  if (!format || !filename.includes(".")) throw new AppError("unsupported_media", `Unsupported file type. Accepted: ${ACCEPTED_EXTENSIONS.join(", ")}.`);
  return format;
}

const startsWith = (bytes: Uint8Array, sig: string) => [...sig].every((c, i) => bytes[i] === c.charCodeAt(0));

function decodeText(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (text.includes("\u0000")) throw new Error("binary");
    return text;
  } catch {
    throw new AppError("unsupported_media", "The file is not valid UTF-8 text.");
  }
}

async function assertSafeZip(bytes: Uint8Array): Promise<void> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(bytes).catch(() => {
    throw new AppError("unsupported_media", "The DOCX file is corrupted.");
  });
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    total += (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
  }
  if (total > MAX_UNZIPPED) throw new AppError("payload_too_large", "The DOCX file expands to an unsafe size.");
  if (!zip.files["word/document.xml"]) throw new AppError("unsupported_media", "This is not a Word document.");
}

export async function extractFile(
  filename: string,
  bytes: Uint8Array,
  maxBytes: number,
): Promise<{ format: SourceFormat; text: string }> {
  if (!bytes.length) throw new AppError("bad_request", "The file is empty.");
  if (bytes.length > maxBytes) throw new AppError("payload_too_large", `Files are limited to ${Math.round(maxBytes / 1e6)} MB.`);
  const format = detectFormat(filename);

  if (format === "pdf") {
    if (!startsWith(bytes, "%PDF-")) throw new AppError("unsupported_media", "The file content is not a PDF.");
    try {
      const { getDocumentProxy, extractText } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      if (pdf.numPages > MAX_PDF_PAGES) throw new AppError("payload_too_large", `PDF files are limited to ${MAX_PDF_PAGES} pages.`);
      const { text } = await extractText(pdf, { mergePages: false });
      const joined = text.join("\n").trim();
      if (!joined) throw new AppError("bad_request", "The PDF has no extractable text (scanned images are not supported).");
      return { format, text: joined };
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw new AppError("unsupported_media", "The PDF could not be read. It may be corrupted or password protected.");
    }
  }

  if (format === "docx") {
    if (!startsWith(bytes, "PK")) throw new AppError("unsupported_media", "The file content is not a DOCX document.");
    await assertSafeZip(bytes);
    const mammoth = await import("mammoth");
    const result = await (mammoth.default ?? mammoth).extractRawText({ buffer: Buffer.from(bytes) });
    // mammoth separates paragraphs with a blank line; collapse so continuation lines stay with their speaker.
    return { format, text: result.value.replace(/\n\n/g, "\n") };
  }

  const text = decodeText(bytes);
  if (format === "rtf" && !text.startsWith("{\\rtf")) throw new AppError("unsupported_media", "The file content is not RTF.");
  return { format, text };
}
