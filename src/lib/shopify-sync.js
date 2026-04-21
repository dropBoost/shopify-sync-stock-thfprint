import soap from "soap";
import crypto from "crypto";

const SHOP = process.env.SHOPIFY_SHOP;
const TOKEN = process.env.SHOPIFY_TOKEN;
const API_VERSION = process.env.SHOPIFY_API_VERSION || "2026-04";
const SHOPIFY_LOCATION_ID = process.env.SHOPIFY_LOCATION_ID;

const SOAP_WSDL_URL = process.env.SOAP_WSDL_URL;
const SOAP_ENDPOINT =
  process.env.SOAP_ENDPOINT || "http://2.228.28.20:9876/CRMService/FWCRMService.svc";
const SOAP_PREFIX = process.env.SOAP_PREFIX;
const SOAP_SECURITY_KEY = process.env.SOAP_SECURITY_KEY;
const SOAP_DEP = Number(process.env.SOAP_DEP || 1);
const SOAP_YEAR = Number(process.env.SOAP_YEAR || new Date().getFullYear());
const LIMIT = Number(process.env.SYNC_LIMIT || 0);

let soapClientInstance = null;

function validateEnv() {
  if (!SHOP) throw new Error("Variabile ambiente SHOPIFY_SHOP mancante");
  if (!TOKEN) throw new Error("Variabile ambiente SHOPIFY_TOKEN mancante");
  if (!SHOPIFY_LOCATION_ID) {
    throw new Error("Variabile ambiente SHOPIFY_LOCATION_ID mancante");
  }
  if (!SOAP_WSDL_URL) throw new Error("Variabile ambiente SOAP_WSDL_URL mancante");
  if (!SOAP_PREFIX) throw new Error("Variabile ambiente SOAP_PREFIX mancante");
  if (!SOAP_SECURITY_KEY) {
    throw new Error("Variabile ambiente SOAP_SECURITY_KEY mancante");
  }
}

function getLocationId() {
  return SHOPIFY_LOCATION_ID.trim();
}

async function shopifyGraphQL(query, variables = {}) {
  const url = `https://${SHOP}/admin/api/${API_VERSION}/graphql.json`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": TOKEN,
    },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });

  const json = await response.json();

  if (!response.ok) {
    throw new Error(`Errore HTTP Shopify ${response.status}: ${JSON.stringify(json)}`);
  }

  if (json.errors) {
    throw new Error(`Errore GraphQL Shopify: ${JSON.stringify(json.errors)}`);
  }

  return json.data;
}

async function getSoapClient() {
  if (soapClientInstance) {
    return soapClientInstance;
  }

  const client = await soap.createClientAsync(SOAP_WSDL_URL);

  if (typeof client.setEndpoint === "function") {
    client.setEndpoint(SOAP_ENDPOINT);
  }

  soapClientInstance = client;
  return soapClientInstance;
}

async function getNetAvailabilityFromSoap(client, sku) {
  const params = {
    CKY_ART: sku,
    CKY_DEP: SOAP_DEP,
    NGB_ANNO: SOAP_YEAR,
    Prefix: SOAP_PREFIX,
    SecurityKey: SOAP_SECURITY_KEY,
  };

  const [result] = await client.GetInfoArtP_NMP_INVAsync(params);
  const rawValue = result?.GetInfoArtP_NMP_INVResult;

  if (rawValue === undefined || rawValue === null || rawValue === "") {
    return 0;
  }

  const quantity = Number(rawValue);

  if (Number.isNaN(quantity)) {
    throw new Error(`Disponibilità non numerica per SKU ${sku}: ${rawValue}`);
  }

  return quantity;
}

async function getAllShopifyVariants() {
  let hasNextPage = true;
  let cursor = null;
  const variants = [];

  while (hasNextPage) {
    const query = `
      query GetVariants($cursor: String) {
        productVariants(first: 100, after: $cursor) {
          nodes {
            id
            sku
            title
            product {
              id
              title
            }
            inventoryItem {
              id
              sku
            }
          }
          pageInfo {
            hasNextPage
            endCursor
          }
        }
      }
    `;

    const data = await shopifyGraphQL(query, { cursor });
    const connection = data.productVariants;

    for (const variant of connection.nodes) {
      const sku = variant?.sku ? String(variant.sku).trim() : "";

      if (!sku) continue;
      if (!variant.inventoryItem?.id) continue;

      variants.push({
        variantId: variant.id,
        sku,
        productTitle: variant.product?.title || "",
        variantTitle: variant.title || "",
        inventoryItemId: variant.inventoryItem.id,
      });
    }

    hasNextPage = connection.pageInfo.hasNextPage;
    cursor = connection.pageInfo.endCursor;
  }

  return variants;
}

async function getCurrentAvailableQuantity(inventoryItemId, locationId) {
  const query = `
    query CurrentInventory($id: ID!) {
      inventoryItem(id: $id) {
        id
        inventoryLevels(first: 20) {
          nodes {
            location {
              id
              name
            }
            quantities(names: ["available"]) {
              name
              quantity
            }
          }
        }
      }
    }
  `;

  const data = await shopifyGraphQL(query, { id: inventoryItemId });
  const levels = data.inventoryItem?.inventoryLevels?.nodes || [];
  const level = levels.find((item) => item.location?.id === locationId);

  if (!level) {
    return null;
  }

  const available = level.quantities?.find((q) => q.name === "available");
  return available ? Number(available.quantity) : null;
}

async function setInventoryAbsolute(
  inventoryItemId,
  locationId,
  quantity,
  previousQuantity = null
) {
  const idempotencyKey = crypto.randomUUID();

  const mutation = `
    mutation InventorySet($input: InventorySetQuantitiesInput!) {
      inventorySetQuantities(input: $input) @idempotent(key: "${idempotencyKey}") {
        inventoryAdjustmentGroup {
          reason
          referenceDocumentUri
          changes {
            name
            delta
            quantityAfterChange
          }
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  `;

  const variables = {
    input: {
      name: "available",
      reason: "correction",
      referenceDocumentUri: "external://soap-erp/GetInfoArtP_NMP_INV",
      quantities: [
        {
          inventoryItemId,
          locationId,
          quantity,
          changeFromQuantity: previousQuantity,
        },
      ],
    },
  };

  const data = await shopifyGraphQL(mutation, variables);
  const payload = data.inventorySetQuantities;

  if (payload.userErrors?.length) {
    throw new Error(`Errore inventorySetQuantities: ${JSON.stringify(payload.userErrors)}`);
  }

  return payload;
}

async function syncSingleVariant(client, variant, locationId) {
  const { sku, inventoryItemId, productTitle, variantTitle } = variant;

  try {
    const soapQty = await getNetAvailabilityFromSoap(client, sku);
    const currentQty = await getCurrentAvailableQuantity(inventoryItemId, locationId);

    if (currentQty === soapQty) {
      return {
        sku,
        status: "skipped",
        soapQty,
        currentQty,
        productTitle,
        variantTitle,
        message: "Quantità già corretta",
      };
    }

    const updateResult = await setInventoryAbsolute(
      inventoryItemId,
      locationId,
      soapQty,
      currentQty
    );

    return {
      sku,
      status: "updated",
      soapQty,
      currentQty,
      productTitle,
      variantTitle,
      updateResult,
    };
  } catch (error) {
    return {
      sku,
      status: "error",
      productTitle,
      variantTitle,
      error: error.message,
    };
  }
}

export async function syncAllShopifySkus() {
  validateEnv();

  const locationId = getLocationId();
  const soapClient = await getSoapClient();

  let variants = await getAllShopifyVariants();

  if (LIMIT > 0) {
    variants = variants.slice(0, LIMIT);
  }

  const results = [];

  for (const variant of variants) {
    const result = await syncSingleVariant(soapClient, variant, locationId);
    results.push(result);
  }

  return {
    total: results.length,
    updated: results.filter((r) => r.status === "updated").length,
    skipped: results.filter((r) => r.status === "skipped").length,
    errors: results.filter((r) => r.status === "error").length,
    results,
  };
}