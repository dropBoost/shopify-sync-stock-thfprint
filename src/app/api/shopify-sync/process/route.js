import { NextResponse } from "next/server";
import { processJobBatch } from "@/lib/shopify-sync-job";

export async function POST(request) {
  try {
    const body = await request.json();
    const jobId = body?.jobId;

    if (!jobId) {
      return NextResponse.json(
        {
          success: false,
          error: "jobId mancante",
        },
        { status: 400 }
      );
    }

    const result = await processJobBatch(jobId);

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Errore processazione batch",
      },
      { status: 500 }
    );
  }
}