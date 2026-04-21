import { createSupabaseAdmin } from "@/lib/supabase-admin";
import {
  validateEnv,
  getLocationId,
  getSoapClient,
  getVariantsBatch,
  countAllShopifyVariants,
  syncSingleVariant,
} from "@/lib/shopify-sync-core";

const SYNC_CLIENTE_ID = process.env.SHOPIFY_SYNC_CLIENTE_ID || null;

function getSyncClienteId() {
  if (!SYNC_CLIENTE_ID) {
    throw new Error("Variabile ambiente SHOPIFY_SYNC_CLIENTE_ID mancante");
  }

  return SYNC_CLIENTE_ID;
}

export async function createSyncJob({
  mode = "manual",
  batchSize = 50,
  payload = {},
} = {}) {
  validateEnv();

  const supabase = createSupabaseAdmin();
  const totalItems = await countAllShopifyVariants();
  const idCliente = getSyncClienteId();

  const { data, error } = await supabase
    .from("sync_jobs")
    .insert({
      id_cliente: idCliente,
      type: "shopify_inventory_sync",
      status: "pending",
      mode,
      total_items: totalItems,
      batch_size: batchSize,
      payload: {
        ...payload,
        id_cliente: idCliente,
      },
      results: [],
    })
    .select()
    .single();

  if (error) {
    throw new Error(`Errore creazione job: ${error.message}`);
  }

  return data;
}

export async function getLatestOpenSyncJob() {
  const supabase = createSupabaseAdmin();
  const idCliente = getSyncClienteId();

  let query = supabase
    .from("sync_jobs")
    .select("*")
    .eq("type", "shopify_inventory_sync")
    .in("status", ["pending", "running"]);

  if (idCliente) {
    query = query.eq("id_cliente", idCliente);
  } else {
    query = query.is("id_cliente", null);
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`Errore lettura job: ${error.message}`);
  }

  return data;
}

export async function getJobById(jobId) {
  const supabase = createSupabaseAdmin();

  const { data, error } = await supabase
    .from("sync_jobs")
    .select("*")
    .eq("id", jobId)
    .single();

  if (error) {
    throw new Error(`Errore lettura job: ${error.message}`);
  }

  return data;
}

export async function markJobRunning(jobId) {
  const supabase = createSupabaseAdmin();

  const { error } = await supabase
    .from("sync_jobs")
    .update({
      status: "running",
      started_at: new Date().toISOString(),
    })
    .eq("id", jobId);

  if (error) {
    throw new Error(`Errore aggiornamento job: ${error.message}`);
  }
}

export async function markJobFailed(jobId, message) {
  const supabase = createSupabaseAdmin();

  const { error } = await supabase
    .from("sync_jobs")
    .update({
      status: "failed",
      last_error: message,
      finished_at: new Date().toISOString(),
    })
    .eq("id", jobId);

  if (error) {
    throw new Error(`Errore aggiornamento job failed: ${error.message}`);
  }
}

export async function markJobCompleted(jobId) {
  const supabase = createSupabaseAdmin();

  const { error } = await supabase
    .from("sync_jobs")
    .update({
      status: "completed",
      finished_at: new Date().toISOString(),
    })
    .eq("id", jobId);

  if (error) {
    throw new Error(`Errore completamento job: ${error.message}`);
  }
}

export async function updateJobProgress(jobId, patch) {
  const supabase = createSupabaseAdmin();

  const { error } = await supabase
    .from("sync_jobs")
    .update(patch)
    .eq("id", jobId);

  if (error) {
    throw new Error(`Errore update job progress: ${error.message}`);
  }
}

export async function processJobBatch(jobId) {
  validateEnv();

  const job = await getJobById(jobId);

  if (!job) {
    throw new Error("Job non trovato");
  }

  if (job.status === "completed") {
    return {
      done: true,
      job,
      processedInThisBatch: 0,
      message: "Job già completato",
    };
  }

  if (job.status === "failed") {
    return {
      done: true,
      job,
      processedInThisBatch: 0,
      message: "Job già fallito",
    };
  }

  if (job.status === "pending") {
    await markJobRunning(jobId);
  }

  const locationId = getLocationId();
  const soapClient = await getSoapClient();

  const { variants, hasNextPage, endCursor } = await getVariantsBatch(
    job.current_cursor,
    job.batch_size || 50
  );

  const batchResults = [];

  let processedItems = job.processed_items || 0;
  let updatedItems = job.updated_items || 0;
  let skippedItems = job.skipped_items || 0;
  let errorItems = job.error_items || 0;

  for (const variant of variants) {
    const result = await syncSingleVariant(soapClient, variant, locationId);
    batchResults.push(result);

    processedItems += 1;

    if (result.status === "updated") updatedItems += 1;
    if (result.status === "skipped") skippedItems += 1;
    if (result.status === "error") errorItems += 1;
  }

  const mergedResults = [...(job.results || []), ...batchResults].slice(-500);

  const done = !hasNextPage;

  await updateJobProgress(jobId, {
    status: done ? "completed" : "running",
    processed_items: processedItems,
    updated_items: updatedItems,
    skipped_items: skippedItems,
    error_items: errorItems,
    current_cursor: done ? null : endCursor,
    results: mergedResults,
    finished_at: done ? new Date().toISOString() : null,
  });

  const freshJob = await getJobById(jobId);

  return {
    done,
    job: freshJob,
    processedInThisBatch: batchResults.length,
    hasNextPage,
    nextCursor: endCursor,
    batchResults,
  };
}