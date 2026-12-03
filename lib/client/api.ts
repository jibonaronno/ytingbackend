export class ApiError extends Error {
  status: number;
  /** Seconds from the `Retry-After` header, when present. */
  retryAfter?: number;

  constructor(status: number, message: string, retryAfter?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export interface ApiFetchOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
}

const GENERIC_ERROR = "Something went wrong. Please try again.";
const NETWORK_ERROR = "Could not reach the server. Check your connection and try again.";

let refreshInFlight: Promise<boolean> | null = null;

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) {
    return undefined;
  }

  const seconds = Number(header);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds);
  }

  const date = Date.parse(header);

  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

function isAbortError(error: unknown) {
  return error instanceof DOMException && error.name === "AbortError";
}

async function send(path: string, options: ApiFetchOptions): Promise<Response> {
  const hasBody = options.body !== undefined;

  try {
    return await fetch(path, {
      body: hasBody ? JSON.stringify(options.body) : undefined,
      credentials: "same-origin",
      headers: hasBody ? { Accept: "application/json", "Content-Type": "application/json" } : { Accept: "application/json" },
      method: options.method ?? (hasBody ? "POST" : "GET"),
      signal: options.signal,
    });
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }

    throw new ApiError(0, NETWORK_ERROR);
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => "");

  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function errorFromResponse(response: Response, body: unknown) {
  const message =
    typeof body === "object" && body !== null && typeof (body as { error?: unknown }).error === "string"
      ? (body as { error: string }).error
      : GENERIC_ERROR;

  return new ApiError(response.status, message, parseRetryAfter(response.headers.get("Retry-After")));
}

/** Concurrent callers share one refresh request. Resolves to whether the session was refreshed. */
function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = send("/api/auth/refresh-token", { method: "POST" })
      .then((response) => response.ok)
      .catch(() => false)
      .finally(() => {
        refreshInFlight = null;
      });
  }

  return refreshInFlight;
}

/**
 * Same-origin JSON request using the session cookies. Throws `ApiError` on failure.
 * A 401 outside `/api/auth/*` triggers one cookie refresh and one retry.
 */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  let response = await send(path, options);

  if (response.status === 401 && !path.startsWith("/api/auth/")) {
    if (await refreshSession()) {
      response = await send(path, options);
    }
  }

  const body = await readJson(response);

  if (!response.ok) {
    throw errorFromResponse(response, body);
  }

  return body as T;
}

function formatWait(seconds: number) {
  if (seconds < 60) {
    return `${seconds} second${seconds === 1 ? "" : "s"}`;
  }

  const minutes = Math.ceil(seconds / 60);

  return `${minutes} minute${minutes === 1 ? "" : "s"}`;
}

/** User-facing text for an error thrown by `apiFetch` (or anything else). */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 429) {
      return error.retryAfter !== undefined && error.retryAfter > 0
        ? `Too many attempts. Please try again in ${formatWait(error.retryAfter)}.`
        : "Too many attempts. Please wait a moment and try again.";
    }

    if (error.status >= 500 && error.message === GENERIC_ERROR) {
      return "The server had a problem. Please try again in a moment.";
    }

    return error.message || GENERIC_ERROR;
  }

  if (isAbortError(error)) {
    return "The request was cancelled.";
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return GENERIC_ERROR;
}
