import { NextResponse } from "next/server";
import {
  createSyncJob,
  getLatestOpenSyncJob,
  processJobBatch,
} from "@/lib/shopify-sync-job";

export async function GET(request) {
  try {
    // opzionale: semplice protezione con secret
    const authHeader = request.headers.get("authorization");
    const cronSecret = process.env.CRON_SECRET;

    if (cronSecret) {
      if (authHeader !== `Bearer ${cronSecret}`) {
        return NextResponse.json(
          {
            success: false,
            error: "Non autorizzato",
          },
          { status: 401 }
        );
      }
    }

    let job = await getLatestOpenSyncJob();

    if (!job) {
      job = await createSyncJob({
        mode: "cron",
        batchSize: 50,
      });
    }

    const result = await processJobBatch(job.id);

    return NextResponse.json({
      success: true,
      jobId: job.id,
      done: result.done,
      processedInThisBatch: result.processedInThisBatch,
      status: result.job?.status,
      processedItems: result.job?.processed_items,
      totalItems: result.job?.total_items,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Errore cron sync",
      },
      { status: 500 }
    );
  }
}