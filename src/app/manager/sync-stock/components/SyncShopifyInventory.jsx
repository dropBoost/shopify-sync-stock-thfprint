"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Loader2,
  RefreshCcw,
  AlertCircle,
  CheckCircle2,
  CircleDashed,
  XCircle,
  Play,
} from "lucide-react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default function SyncShopifyInventory() {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [job, setJob] = useState(null);
  const [error, setError] = useState("");

  const progress = useMemo(() => {
    if (!job?.total_items) return 0;
    return Math.round((job.processed_items / job.total_items) * 100);
  }, [job]);

  async function loadStatus(showLoader = false) {
    if (showLoader) {
      setRefreshing(true);
    }

    try {
      const response = await fetch("/api/shopify-sync/status", {
        method: "GET",
        cache: "no-store",
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Errore caricamento stato");
      }

      setJob(data.job || null);
    } catch (err) {
      setError(err.message || "Errore caricamento stato");
    } finally {
      if (showLoader) {
        setRefreshing(false);
      }
    }
  }

  async function processLoop(jobId) {
    let finished = false;

    while (!finished) {
      const response = await fetch("/api/shopify-sync/process", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ jobId }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Errore processazione job");
      }

      setJob(data.job || null);
      finished = data.done;
    }
  }

  async function handleStart() {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/shopify-sync/start", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          batchSize: 50,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Errore avvio job");
      }

      setJob(data.job || null);

      if (data.job?.id) {
        await processLoop(data.job.id);
      }
    } catch (err) {
      setError(err.message || "Errore imprevisto");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStatus();
  }, []);

  function getStatusBadge(status) {
    if (status === "completed") {
      return (
        <Badge className="gap-1">
          <CheckCircle2 className="h-3.5 w-3.5" />
          Completato
        </Badge>
      );
    }

    if (status === "running") {
      return (
        <Badge variant="secondary" className="gap-1">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          In esecuzione
        </Badge>
      );
    }

    if (status === "pending") {
      return (
        <Badge variant="outline" className="gap-1">
          <CircleDashed className="h-3.5 w-3.5" />
          In attesa
        </Badge>
      );
    }

    if (status === "failed") {
      return (
        <Badge variant="destructive" className="gap-1">
          <XCircle className="h-3.5 w-3.5" />
          Fallito
        </Badge>
      );
    }

    return <Badge variant="outline">{status || "-"}</Badge>;
  }

  return (
    <div className="mx-auto w-full max-w-7xl p-6">
      <Card className="shadow-sm">
        <CardHeader className="space-y-3">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="space-y-1">
              <CardTitle className="text-2xl">Sync inventario Shopify da SOAP</CardTitle>
              <CardDescription>
                La sincronizzazione viene eseguita dal browser tramite chiamate batch sequenziali.
                Lascia questa pagina aperta fino al completamento.
              </CardDescription>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                onClick={() => loadStatus(true)}
                disabled={loading || refreshing}
              >
                {refreshing ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Aggiornamento...
                  </>
                ) : (
                  <>
                    <RefreshCcw className="mr-2 h-4 w-4" />
                    Aggiorna stato
                  </>
                )}
              </Button>

              <Button onClick={handleStart} disabled={loading || job?.status === "running"}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sincronizzazione...
                  </>
                ) : (
                  <>
                    <Play className="mr-2 h-4 w-4" />
                    Avvia sync
                  </>
                )}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {error ? (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertTitle>Errore</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {job ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Stato</CardDescription>
                  </CardHeader>
                  <CardContent>{getStatusBadge(job.status)}</CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Totale</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">{job.total_items}</div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Processati</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">{job.processed_items}</div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Aggiornati</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">{job.updated_items}</div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Saltati</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">{job.skipped_items}</div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="pb-2">
                    <CardDescription>Errori</CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="text-3xl font-bold">{job.error_items}</div>
                  </CardContent>
                </Card>
              </div>

              <div className="space-y-2">
                <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${progress}%` }}
                  />
                </div>

                <div className="flex flex-col gap-1 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between">
                  <p>
                    {job.processed_items} / {job.total_items} SKU processati
                  </p>
                  <p>{progress}% completato</p>
                </div>
              </div>

              {job.last_error ? (
                <Alert variant="destructive">
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Ultimo errore registrato</AlertTitle>
                  <AlertDescription>{job.last_error}</AlertDescription>
                </Alert>
              ) : null}

              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Ultimi risultati</CardTitle>
                  <CardDescription>
                    Vengono mostrati gli ultimi record salvati nel job.
                  </CardDescription>
                </CardHeader>

                <CardContent>
                  <div className="overflow-x-auto rounded-xl border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>SKU</TableHead>
                          <TableHead>Prodotto</TableHead>
                          <TableHead>Variante</TableHead>
                          <TableHead>Stato</TableHead>
                          <TableHead className="text-right">Qty attuale</TableHead>
                          <TableHead className="text-right">Qty SOAP</TableHead>
                          <TableHead>Errore</TableHead>
                        </TableRow>
                      </TableHeader>

                      <TableBody>
                        {job.results?.length ? (
                          job.results
                            .slice()
                            .reverse()
                            .map((row, index) => (
                              <TableRow key={`${row.sku}-${index}`}>
                                <TableCell className="whitespace-nowrap font-medium">
                                  {row.sku}
                                </TableCell>
                                <TableCell>{row.productTitle || "-"}</TableCell>
                                <TableCell>{row.variantTitle || "-"}</TableCell>
                                <TableCell>
                                  <Badge variant="outline">{row.status || "-"}</Badge>
                                </TableCell>
                                <TableCell className="text-right">
                                  {row.currentQty ?? "-"}
                                </TableCell>
                                <TableCell className="text-right">
                                  {row.soapQty ?? "-"}
                                </TableCell>
                                <TableCell className="max-w-[280px] text-sm text-muted-foreground">
                                  {row.error || "-"}
                                </TableCell>
                              </TableRow>
                            ))
                        ) : (
                          <TableRow>
                            <TableCell
                              colSpan={7}
                              className="py-8 text-center text-muted-foreground"
                            >
                              Nessun risultato disponibile.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
            <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
              Nessun job disponibile. Premi <span className="font-medium">“Avvia sync”</span> per
              creare il job.
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}