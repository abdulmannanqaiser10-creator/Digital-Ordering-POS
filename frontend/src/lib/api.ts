export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const GENERIC_ERRORS = new Set(["unauthorized", "forbidden", "not found", "bad request", "invalid request", "error"]);

function messageFor(status: number, payload: { error?: unknown } | null) {
  const fromServer = typeof payload?.error === "string" ? payload.error.trim() : "";
  const usable = fromServer && !GENERIC_ERRORS.has(fromServer.toLowerCase()) ? fromServer : "";
  if (usable) return usable;
  if (status === 401) return "Your session has expired. Sign in again to load this data.";
  if (status === 403) return "You do not have permission to view this data.";
  if (status === 404) return "That record no longer exists.";
  if (status === 409) return "That value is already taken.";
  if (status === 429) return "Too many attempts. Please wait a moment and try again.";
  if (status >= 500) return "The server could not complete this request. Check that the database is reachable.";
  return `The request failed (HTTP ${status}).`;
}

/** Fetch + parse JSON, turning every failure mode into an ApiError with a usable message. */
export async function apiJson<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: { Accept: "application/json", ...(init?.headers as Record<string, string> | undefined) },
    });
  } catch {
    throw new ApiError("No connection to the server. Check your network and try again.", 0);
  }

  const text = await res.text();
  let payload: Record<string, unknown> | null = null;
  if (text) {
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    throw new ApiError(messageFor(res.status, payload as { error?: unknown } | null), res.status);
  }
  if (payload === null) {
    throw new ApiError("The server returned a response the app could not read.", res.status);
  }
  return payload as T;
}
