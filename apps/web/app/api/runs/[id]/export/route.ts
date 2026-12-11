import { NextResponse } from "next/server";
import { buildExportData } from "@/lib/export/build-export-data";
import { exportFilename } from "@/lib/export/format-helpers";
import { renderDocx } from "@/lib/export/render-docx";
import { renderPdf } from "@/lib/export/render-pdf";
import {
  authErrorResponse,
  requireRunAccess,
  requireUserId,
} from "@/lib/auth/access";

const FORMATS = new Set(["pdf", "docx"]);

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await requireUserId();
    const { id } = await params;
    await requireRunAccess(userId, id);
    const format = new URL(request.url).searchParams
      .get("format")
      ?.toLowerCase();

    if (!format || !FORMATS.has(format)) {
      return NextResponse.json(
        { error: "Invalid format. Use ?format=pdf or ?format=docx" },
        { status: 400 },
      );
    }

    const data = await buildExportData(id);

    if (!data) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    if (data.run.status !== "completed") {
      return NextResponse.json(
        { error: "Only completed audits can be exported" },
        { status: 400 },
      );
    }

    const filename = exportFilename(data);

    if (format === "pdf") {
      const buffer = await renderPdf(data);
      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${filename}.pdf"`,
        },
      });
    }

    const buffer = await renderDocx(data);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}.docx"`,
      },
    });
  } catch (error) {
    return authErrorResponse(error);
  }
}
