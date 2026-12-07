import { isApiConfigurationError, resolveApiRequestUrl } from "./env";
import type {
  ApiEnvelope,
  ApiErrorDetail,
  ApiErrorPayload,
  PaginatedApiEnvelope,
  PaginationMeta,
} from "../types/api";

export type HttpMethod = "GET" | "POST" | "PATCH" | "DELETE";

export interface ApiRequestOptions {
  accessToken?: string | null;
  query?: Record<string, string | number | boolean | undefined | null>;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorDetail[];
  readonly requestId?: string;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
    requestId?: string;
  }) {
    super(params.message);
    this.name = "ApiClientError";
    this.status = params.status;
    this.code = params.code;
    this.details = params.details;
    this.requestId = params.requestId;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }
}

const STATUS_FALLBACK_MESSAGES: Record<number, { code: string; message: string }> = {
  400: {
    code: "BAD_REQUEST",
    message: "Please check your submitted input and try again.",
  },
  401: {
    code: "UNAUTHORIZED",
    message: "Your session has expired or is invalid. Please sign in again.",
  },
  403: {
    code: "FORBIDDEN",
    message: "You do not have permission to perform this action.",
  },
  404: {
    code: "NOT_FOUND",
    message: "The requested resource was not found.",
  },
  409: {
    code: "CONFLICT",
    message: "This action conflicts with existing data.",
  },
  500: {
    code: "INTERNAL_SERVER_ERROR",
    message: "A server error occurred. Please try again shortly.",
  },
};

function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  return resolveApiRequestUrl(path, query);
}

function isApiErrorBody(value: unknown): value is { error: ApiErrorPayload } {
  if (typeof value !== "object" || value === null || !("error" in value)) {
    return false;
  }
  const err = (value as { error?: unknown }).error;
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    "message" in err &&
    typeof (err as ApiErrorPayload).code === "string" &&
    typeof (err as ApiErrorPayload).message === "string"
  );
}

async function safeParseJson(response: Response): Promise<unknown> {
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return null;
  }
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function performRequest<TResponse>(
  method: HttpMethod,
  path: string,
  options: ApiRequestOptions = {}
): Promise<TResponse> {
  const url = buildUrl(path, options.query);
  const headers = new Headers(options.headers);

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  if (options.accessToken) {
    headers.set("Authorization", `Bearer ${options.accessToken}`);
  }

  let serializedBody: string | undefined;
  if (options.body !== undefined) {
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    serializedBody = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: serializedBody,
      signal: options.signal,
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new ApiClientError({
      status: 0,
      code: "NETWORK_ERROR",
      message:
        "Unable to connect to StoreSide services right now. Please try again in a moment.",
    });
  }

  const parsed = await safeParseJson(response);

  if (!response.ok) {
    const fallback = STATUS_FALLBACK_MESSAGES[response.status] ?? {
      code: "HTTP_ERROR",
      message: `Request failed with status ${response.status}`,
    };

    if (isApiErrorBody(parsed)) {
      throw new ApiClientError({
        status: response.status,
        code: parsed.error.code || fallback.code,
        message: parsed.error.message || fallback.message,
        details: parsed.error.details,
        requestId: parsed.error.requestId,
      });
    }

    throw new ApiClientError({
      status: response.status,
      code: fallback.code,
      message: fallback.message,
      requestId: response.headers.get("x-request-id") ?? undefined,
    });
  }

  if (parsed === null) {
    throw new ApiClientError({
      status: response.status,
      code: "INVALID_RESPONSE",
      message: "Expected JSON response from StoreSide API.",
    });
  }

  return parsed as TResponse;
}

/**
 * Unwraps the NestJS `{ data }` response envelope.
 */
async function requestData<T>(
  method: HttpMethod,
  path: string,
  options?: ApiRequestOptions
): Promise<T> {
  const envelope = await performRequest<ApiEnvelope<T>>(method, path, options);
  return envelope.data;
}

/**
 * Unwraps the NestJS `{ data, meta }` paginated response envelope.
 */
async function requestPaginated<T>(
  path: string,
  options?: ApiRequestOptions
): Promise<{ items: T[]; meta: PaginationMeta }> {
  const envelope = await performRequest<PaginatedApiEnvelope<T>>(
    "GET",
    path,
    options
  );
  return {
    items: envelope.data,
    meta: envelope.meta,
  };
}

type RequestBodyArg<TBody> = TBody extends { accessToken: unknown } ? never : TBody;

export const apiClient = {
  get: <T>(path: string, options?: ApiRequestOptions) =>
    requestData<T>("GET", path, options),
  getPaginated: <T>(path: string, options?: ApiRequestOptions) =>
    requestPaginated<T>(path, options),
  post: <T, TBody = unknown>(
    path: string,
    body?: RequestBodyArg<TBody>,
    options?: Omit<ApiRequestOptions, "body">
  ) => requestData<T>("POST", path, { ...options, body }),
  patch: <T, TBody = unknown>(
    path: string,
    body?: RequestBodyArg<TBody>,
    options?: Omit<ApiRequestOptions, "body">
  ) => requestData<T>("PATCH", path, { ...options, body }),
  delete: <T>(path: string, options?: ApiRequestOptions) =>
    requestData<T>("DELETE", path, options),
};

const loggedConfigErrors = new Set<string>();

function logConfigErrorOnce(message: string): void {
  if (loggedConfigErrors.has(message)) {
    return;
  }
  loggedConfigErrors.add(message);
  if (typeof console !== "undefined") {
    console.error("[StoreSide Configuration]", message);
  }
}

/**
 * Returns a customer-safe error message for public storefront and shopper UI surfaces.
 * Technical environment configuration details are logged to diagnostics rather than shown to shoppers.
 */
export function getApiErrorMessage(
  error: unknown,
  fallback = "Something went wrong. Please try again."
): string {
  if (isApiConfigurationError(error)) {
    logConfigErrorOnce(error.adminMessage);
    return error.customerMessage;
  }
  if (error instanceof ApiClientError) {
    if (error.details && error.details.length > 0) {
      return error.details.map((d) => `${d.field}: ${d.issue}`).join(" · ");
    }
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

/**
 * Returns detailed actionable diagnostics (including missing Vercel/API env guidance)
 * intended for Merchant Dashboard and Platform Admin operators.
 */
export function getAdminApiErrorMessage(
  error: unknown,
  fallback = "Unable to complete admin request. Please try again."
): string {
  if (isApiConfigurationError(error)) {
    return error.adminMessage;
  }
  return getApiErrorMessage(error, fallback);
}
