/** Browser-side JSON client for /api/v1 with the standard error shape. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
    readonly retryAfter?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function api<T = unknown>(
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: "same-origin",
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK",
      "You appear to be offline. Check your connection and try again.",
    );
  }
  const data = (await res.json().catch(() => ({}))) as {
    error?: { code: string; message: string; fields?: Record<string, string> };
  };
  if (!res.ok) {
    const e = data.error;
    throw new ApiError(
      res.status,
      e?.code ?? "INTERNAL",
      e?.message ?? "Something went wrong. Please try again.",
      e?.fields,
      Number(res.headers.get("Retry-After")) || undefined,
    );
  }
  return data as T;
}
