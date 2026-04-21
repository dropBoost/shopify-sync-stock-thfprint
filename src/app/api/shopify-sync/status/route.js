import { NextResponse } from "next/server";
import { getJobById, getLatestOpenSyncJob } from "@/lib/shopify-sync-job";
import { createSupabaseAdmin } from "@/lib/supabase-admin";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const jobId = searchParams.get("jobId");

    if (jobId) {
      const job = await getJobById(jobId);

      return NextResponse.json({
        success: true,
        job,
      });
    }

    const openJob = await getLatestOpenSyncJob();

    if (openJob) {
      return NextResponse.json({
        success: true,
        job: openJob,
      });
    }

    const supabase = createSupabaseAdmin();

    const { data, error } = await supabase
      .from("sync_jobs")
      .select("*")
      .eq("type", "shopify_inventory_sync")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) {
      throw new Error(error.message);
    }

    return NextResponse.json({
      success: true,
      job: data,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: error.message || "Errore lettura stato job",
      },
      { status: 500 }
    );
  }
}