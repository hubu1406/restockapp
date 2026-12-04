import { NextRequest, NextResponse } from "next/server";
import { verifyShopifySessionToken } from "@/lib/shopify-session-token";
import { parseBarcodesFromPdfBuffer } from "@/lib/pdf-barcodes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authorizeRequest(req: NextRequest) {
  if (process.env.SHOPIFY_CLIENT_SECRET) {
    const authHeader = req.headers.get("authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();

    if (!token) {
      return {
        authorized: false,
        response: NextResponse.json(
          { error: "Unauthorized: Missing Shopify session token." },
          { status: 401 }
        ),
      };
    }

    const verification = verifyShopifySessionToken(token);
    if (!verification.valid) {
      return {
        authorized: false,
        response: NextResponse.json(
          { error: `Unauthorized: ${verification.error || "Invalid token"}` },
          { status: 401 }
        ),
      };
    }
  }
  return { authorized: true };
}

/**
 * POST /api/expected-restocks/parse-pdf
 * Accepts a PDF file upload (multipart/form-data) and extracts all valid EAN-13 / UPC-A barcodes.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = authorizeRequest(req);
    if (!auth.authorized) {
      return auth.response;
    }

    const formData = await req.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Please upload a PDF file." },
        { status: 400 }
      );
    }

    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      return NextResponse.json(
        { error: "Only .pdf files are supported." },
        { status: 400 }
      );
    }

    // 15 MB safety limit
    if (file.size > 15 * 1024 * 1024) {
      return NextResponse.json(
        { error: "PDF file is too large (max 15 MB)." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const { items, pageCount } = await parseBarcodesFromPdfBuffer(arrayBuffer);

    return NextResponse.json({
      ok: true,
      filename: file.name,
      pageCount,
      barcodeCount: items.length,
      items,
    });
  } catch (error) {
    console.error("[parse-pdf] Failed to parse PDF:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? `Failed to read PDF: ${error.message}`
            : "Failed to read PDF file.",
      },
      { status: 500 }
    );
  }
}
