import assert from "node:assert/strict";
import test, { afterEach } from "node:test";
import {
  apiClient,
  ApiClientError,
  getAdminApiErrorMessage,
  getApiErrorMessage,
} from "../src/lib/api-client";
import {
  ApiConfigurationError,
  getApiBaseUrl,
  getPublicEnv,
  resolveApiRequestUrl,
} from "../src/lib/env";

const ENV_KEYS = [
  "NODE_ENV",
  "NEXT_PUBLIC_API_URL",
  "NEXT_PUBLIC_API_REWRITE_CONFIGURED",
  "BACKEND_API_ORIGIN",
  "NEXT_PUBLIC_VERCEL_ENV",
  "NEXT_PUBLIC_VERCEL_URL",
  "NEXT_PUBLIC_SITE_URL",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "VERCEL",
  "VERCEL_ENV",
  "VERCEL_URL",
  "VERCEL_BRANCH_URL",
  "VERCEL_PROJECT_PRODUCTION_URL",
] as const;

const originalEnv: Record<string, string | undefined> = Object.fromEntries(
  ENV_KEYS.map((key) => [key, process.env[key]])
);
const originalWindow = (globalThis as { window?: unknown }).window;
const originalFetch = globalThis.fetch;

function resetTestGlobals(): void {
  const mutableEnv = process.env as Record<string, string | undefined>;
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) {
      delete mutableEnv[key];
    } else {
      mutableEnv[key] = originalEnv[key];
    }
  }
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
  globalThis.fetch = originalFetch;
}

function clearApiEnv(): void {
  const mutableEnv = process.env as Record<string, string | undefined>;
  for (const key of ENV_KEYS) {
    delete mutableEnv[key];
  }
}

function setBrowserHost(hostname: string): void {
  (globalThis as { window?: unknown }).window = {
    location: { hostname },
  };
}

afterEach(() => {
  resetTestGlobals();
});

test("uses local localhost:4000 API URL during local browser development", () => {
  clearApiEnv();
  (process.env as Record<string, string | undefined>).NODE_ENV = "development";
  setBrowserHost("localhost");

  assert.equal(getApiBaseUrl(), "http://localhost:4000/api/v1");
  assert.equal(
    resolveApiRequestUrl("/storefront/products", { page: 2, q: "mug" }),
    "http://localhost:4000/api/v1/storefront/products?page=2&q=mug"
  );
});

test("rejects localhost API overrides in a deployed browser", () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.NEXT_PUBLIC_API_URL = "http://localhost:4000/api/v1";
  setBrowserHost("storeside.vercel.app");

  assert.throws(
    () => getApiBaseUrl(),
    (err: unknown) =>
      err instanceof ApiConfigurationError &&
      /NEXT_PUBLIC_API_URL must use a deployed API URL/.test(err.message)
  );
});

test("fails with actionable admin config error and customer-safe copy when deployed browser has no API URL or rewrite", () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.VERCEL = "1";
  mutableEnv.VERCEL_ENV = "preview";
  mutableEnv.NEXT_PUBLIC_VERCEL_ENV = "preview";
  mutableEnv.VERCEL_URL = "storeside-git-dev-preview.vercel.app";

  setBrowserHost("storeside-git-dev-preview.vercel.app");
  let capturedError: unknown;
  try {
    getApiBaseUrl();
  } catch (err) {
    capturedError = err;
  }

  assert(capturedError instanceof ApiConfigurationError);
  assert.match(
    getAdminApiErrorMessage(capturedError),
    /Missing required public environment variable: NEXT_PUBLIC_API_URL/
  );
  assert.doesNotMatch(
    getApiErrorMessage(capturedError),
    /NEXT_PUBLIC_API_URL/
  );

  // Reject relative /api/v1 when no backend rewrite proxy is configured
  mutableEnv.NEXT_PUBLIC_API_URL = "/api/v1";
  assert.throws(
    () => getApiBaseUrl(),
    /requires BACKEND_API_ORIGIN to be configured/
  );

  delete (globalThis as { window?: unknown }).window;
  mutableEnv.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  mutableEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  assert.equal(getPublicEnv().apiUrl, "/api/v1");
});

test("uses same-origin /api/v1 in deployed browser when Next.js rewrite proxy is configured", () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.VERCEL = "1";
  mutableEnv.VERCEL_ENV = "preview";
  mutableEnv.NEXT_PUBLIC_VERCEL_ENV = "preview";
  mutableEnv.VERCEL_URL = "storeside-git-dev-preview.vercel.app";
  mutableEnv.NEXT_PUBLIC_API_REWRITE_CONFIGURED = "true";

  setBrowserHost("storeside-git-dev-preview.vercel.app");
  assert.equal(getApiBaseUrl(), "/api/v1");
  assert.equal(resolveApiRequestUrl("/cart"), "/api/v1/cart");

  delete (globalThis as { window?: unknown }).window;
  assert.equal(
    getApiBaseUrl(),
    "https://storeside-git-dev-preview.vercel.app/api/v1"
  );
  assert.equal(
    resolveApiRequestUrl("/storefront/stores", { limit: 10 }),
    "https://storeside-git-dev-preview.vercel.app/api/v1/storefront/stores?limit=10"
  );
});

test("never produces relative URL or localhost on server in production without rewrite", () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.NEXT_PUBLIC_API_URL = "/api/v1";
  mutableEnv.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  mutableEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";

  delete (globalThis as { window?: unknown }).window;

  assert.throws(
    () => getApiBaseUrl(),
    /Cannot resolve an absolute server-side API URL/
  );

  // Build / middleware helper remains safe without server fetch origin
  const pubEnv = getPublicEnv();
  assert.equal(pubEnv.apiUrl, "/api/v1");

  // Once rewrite proxy + host are confirmed, server can resolve origin cleanly
  mutableEnv.NEXT_PUBLIC_API_REWRITE_CONFIGURED = "true";
  mutableEnv.VERCEL_PROJECT_PRODUCTION_URL = "shop.storeside.app";
  assert.equal(getApiBaseUrl(), "https://shop.storeside.app/api/v1");
});

test("apiClient preserves auth headers, cart token, request ID, and error parsing on relative /api/v1 URLs", async () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.NEXT_PUBLIC_VERCEL_ENV = "production";
  mutableEnv.NEXT_PUBLIC_API_URL = "/api/v1";
  mutableEnv.NEXT_PUBLIC_API_REWRITE_CONFIGURED = "true";
  setBrowserHost("shop.storeside.app");

  const captured: Array<{ url: string; headers: Headers }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const headers = new Headers(init?.headers);
    captured.push({ url, headers });

    if (url.includes("/cart")) {
      return new Response(
        JSON.stringify({ data: { id: "cart-1", items: [] } }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({
        error: {
          code: "FORBIDDEN",
          message: "Store membership required",
          requestId: "req_test_123",
        },
      }),
      { status: 403, headers: { "content-type": "application/json" } }
    );
  }) as typeof fetch;

  const data = await apiClient.get<{ id: string }>("/cart", {
    accessToken: "jwt-token-abc",
    headers: { "x-cart-token": "guest-cart-xyz", "x-request-id": "req-1" },
  });

  assert.deepEqual(data, { id: "cart-1", items: [] });
  assert.equal(captured[0]?.url, "/api/v1/cart");
  assert.equal(captured[0]?.headers.get("authorization"), "Bearer jwt-token-abc");
  assert.equal(captured[0]?.headers.get("x-cart-token"), "guest-cart-xyz");
  assert.equal(captured[0]?.headers.get("x-request-id"), "req-1");

  await assert.rejects(
    () => apiClient.get("/stores/store-1/orders"),
    (err: unknown) => {
      assert(err instanceof ApiClientError);
      assert.equal(err.status, 403);
      assert.equal(err.code, "FORBIDDEN");
      assert.equal(err.requestId, "req_test_123");
      return true;
    }
  );
});

test("uses BACKEND_API_ORIGIN on server while preserving same-domain /api/v1 in browser", () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.VERCEL = "1";
  mutableEnv.VERCEL_ENV = "preview";
  mutableEnv.NEXT_PUBLIC_VERCEL_ENV = "preview";
  mutableEnv.VERCEL_URL = "storeside-git-dev-preview.vercel.app";
  mutableEnv.BACKEND_API_ORIGIN = "https://storeside-api-xyz.a.run.app/api/v1";

  setBrowserHost("storeside-git-dev-preview.vercel.app");
  assert.equal(getApiBaseUrl(), "/api/v1");
  assert.equal(resolveApiRequestUrl("/storefront/products"), "/api/v1/storefront/products");

  delete (globalThis as { window?: unknown }).window;
  assert.equal(getApiBaseUrl(), "https://storeside-api-xyz.a.run.app/api/v1");
  assert.equal(
    resolveApiRequestUrl("/storefront/products"),
    "https://storeside-api-xyz.a.run.app/api/v1/storefront/products"
  );
});

test("ignores localhost BACKEND_API_ORIGIN override in production without VERCEL_URL or SITE_URL", () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.BACKEND_API_ORIGIN = "http://localhost:4000";
  delete (globalThis as { window?: unknown }).window;

  assert.throws(
    () => getApiBaseUrl(),
    /Cannot resolve an absolute server-side API URL/
  );
});

test("uses direct Cloud Run NEXT_PUBLIC_API_URL across browser and server when BACKEND_API_ORIGIN is unset", async () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.VERCEL = "1";
  mutableEnv.VERCEL_ENV = "production";
  mutableEnv.NEXT_PUBLIC_VERCEL_ENV = "production";
  mutableEnv.NEXT_PUBLIC_API_URL = "https://storeside-api.run.app/api/v1/";
  mutableEnv.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  mutableEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";

  // Browser context calls Cloud Run directly with normalized URL
  setBrowserHost("shop.storeside.app");
  assert.equal(getApiBaseUrl(), "https://storeside-api.run.app/api/v1");
  assert.equal(
    resolveApiRequestUrl("/checkout/preview"),
    "https://storeside-api.run.app/api/v1/checkout/preview"
  );
  assert.equal(
    getPublicEnv().apiUrl,
    "https://storeside-api.run.app/api/v1"
  );

  // Server context resolves direct Cloud Run URL without BACKEND_API_ORIGIN
  delete (globalThis as { window?: unknown }).window;
  assert.equal(getApiBaseUrl(), "https://storeside-api.run.app/api/v1");
  assert.equal(
    resolveApiRequestUrl("/storefront/products", { page: 1 }),
    "https://storeside-api.run.app/api/v1/storefront/products?page=1"
  );

  // Verify apiClient sends cross-origin Bearer auth without requesting credentials: "include"
  setBrowserHost("shop.storeside.app");
  let seenUrl = "";
  let seenInit: RequestInit | undefined;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    seenUrl = typeof input === "string" ? input : input.toString();
    seenInit = init;
    return new Response(JSON.stringify({ data: { ok: true } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;

  await apiClient.post("/checkout", { idempotencyKey: "k1" }, { accessToken: "jwt-123" });
  assert.equal(seenUrl, "https://storeside-api.run.app/api/v1/checkout");
  assert.equal(new Headers(seenInit?.headers).get("authorization"), "Bearer jwt-123");
  assert.notEqual(seenInit?.credentials, "include");
});

test("uses staging NEXT_PUBLIC_API_URL for Vercel Preview environments without BACKEND_API_ORIGIN", () => {
  clearApiEnv();
  const mutableEnv = process.env as Record<string, string | undefined>;
  mutableEnv.NODE_ENV = "production";
  mutableEnv.VERCEL = "1";
  mutableEnv.VERCEL_ENV = "preview";
  mutableEnv.NEXT_PUBLIC_VERCEL_ENV = "preview";
  mutableEnv.VERCEL_URL = "storeside-git-dev-team.vercel.app";
  mutableEnv.NEXT_PUBLIC_API_URL = "https://storeside-api-staging.run.app/api/v1";

  setBrowserHost("storeside-git-dev-team.vercel.app");
  assert.equal(
    resolveApiRequestUrl("/auth/me"),
    "https://storeside-api-staging.run.app/api/v1/auth/me"
  );

  delete (globalThis as { window?: unknown }).window;
  assert.equal(
    resolveApiRequestUrl("/storefront/stores"),
    "https://storeside-api-staging.run.app/api/v1/storefront/stores"
  );
});
