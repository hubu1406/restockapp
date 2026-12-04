import { extractText, getDocumentProxy } from "unpdf";

export interface ExtractedBarcodeItem {
  barcode: string;
  productNote: string;
}

/**
 * Validates EAN-13 (13 digits) and UPC-A (12 digits) barcodes using GS1 Modulo-10 check digit.
 * Prevents false positives from invoice numbers, phone numbers, or bank accounts.
 */
export function isValidGs1Barcode(code: string): boolean {
  if (!/^\d{12,13}$/.test(code)) return false;

  const digits = code.split("").map((d) => parseInt(d, 10));
  const checkDigit = digits[digits.length - 1];
  const payload = digits.slice(0, -1);

  let sum = 0;
  // Standard GS1 weighting from right to left (excluding check digit): 3, 1, 3, 1, ...
  for (let i = 0; i < payload.length; i++) {
    const fromRight = payload.length - 1 - i;
    const weight = fromRight % 2 === 0 ? 3 : 1;
    sum += payload[i] * weight;
  }

  const expectedCheck = (10 - (sum % 10)) % 10;
  return checkDigit === expectedCheck;
}

/**
 * Extracts all unique, valid EAN-13 / UPC-A barcodes and nearby product descriptions
 * from raw PDF text.
 */
export function extractBarcodesFromText(rawText: string): ExtractedBarcodeItem[] {
  const seen = new Map<string, ExtractedBarcodeItem>();
  // Split into lines or segments to capture nearby product descriptions
  const normalized = rawText.replace(/\r\n/g, "\n");
  const regex = /(?:^|[^\d])(\d{12,13})(?=[^\d]|$)/g;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(normalized)) !== null) {
    const barcode = match[1];
    if (!isValidGs1Barcode(barcode)) continue;
    if (seen.has(barcode)) continue;

    // Grab up to 80 chars after the barcode on the same line for a readable product note
    const afterStart = match.index + match[0].length;
    const afterSnippet = normalized
      .slice(afterStart, afterStart + 100)
      .split("\n")[0]
      .replace(/\$[\d,.]+/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 75);

    seen.set(barcode, {
      barcode,
      productNote: afterSnippet,
    });
  }

  return Array.from(seen.values());
}

/**
 * Parses a PDF buffer using unpdf (serverless-safe) and extracts valid product barcodes.
 */
export async function parseBarcodesFromPdfBuffer(
  buffer: ArrayBuffer | Uint8Array
): Promise<{
  items: ExtractedBarcodeItem[];
  pageCount: number;
}> {
  const data = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const pdf = await getDocumentProxy(data);
  const { totalPages, text } = await extractText(pdf, { mergePages: true });
  const mergedText = Array.isArray(text) ? text.join("\n") : String(text || "");
  const items = extractBarcodesFromText(mergedText);

  return {
    items,
    pageCount: totalPages || 1,
  };
}
