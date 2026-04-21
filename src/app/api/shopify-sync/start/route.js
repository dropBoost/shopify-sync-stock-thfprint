import { NextResponse } from "next/server";
import { createSyncJob, getLatestOpenSyncJob } from "@/lib/shopify-sync-job";

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const batchSize = Number(body?.batchSize || 50);

    const openJob = await getLatestOpenSyncJob();

    if (openJob) {
      return NextResponse.json({
        success: true,
        reused: true,
        job: openJob,
      });
    }

    const job = await createSyncJob({
      mode: "manual",
      batchSize,
    });

    return NextResponse.json({
      success: true,
      reused: false,
      job,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Errore avvio job",
      },
      { status: 500 }
    );
  }
}