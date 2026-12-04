import { extractText, getDocumentProxy } from "unpdf";

export const MAX_SCRIPT_PDF_BYTES = 10 * 1024 * 1024;

export async function validateScriptPdf(file: File): Promise<string | null> {
  if (!file.name.toLowerCase().endsWith(".pdf")) {
    return "Please upload a PDF file (.pdf).";
  }
  if (file.type && file.type.toLowerCase() !== "application/pdf") {
    return "Please upload a PDF file; other file types are not supported.";
  }
  if (file.size === 0) {
    return "The uploaded PDF is empty.";
  }
  if (file.size > MAX_SCRIPT_PDF_BYTES) {
    return "PDF files must be 10 MB or smaller.";
  }

  const header = await file.slice(0, 1024).text();
  if (!header.includes("%PDF-")) {
    return "The uploaded file is not a valid PDF.";
  }
  return null;
}

export async function extractScriptFromPdf(
  file: File,
  label: string
): Promise<string> {
  const document = await getDocumentProxy(
    new Uint8Array(await file.arrayBuffer())
  );
  const { text } = await extractText(document, { mergePages: true });
  const script = text.trim();
  if (!script) {
    throw new Error(
      `No selectable text was found in the ${label} PDF. Please upload a text-based PDF.`
    );
  }
  return script;
}
