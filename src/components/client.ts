"use client";

export class ApiError extends Error {
  constructor(message: string, readonly code: string, readonly details?: unknown) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, options: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const method = options.method ?? (options.body !== undefined || options.form ? "POST" : "GET");
  const headers: Record<string, string> = { "x-sp-request": "1" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  let response: Response;
  try {
    response = await fetch(`/api/v1/${path}`, { method, headers, body: options.form ?? (options.body === undefined ? undefined : JSON.stringify(options.body)) });
  } catch {
    throw new ApiError("The server could not be reached. Check your connection and try again.", "network");
  }
  const payload = (await response.json().catch(() => null)) as { data?: T; error?: { message: string; code: string; details?: unknown } } | null;
  if (!response.ok || !payload) throw new ApiError(payload?.error?.message ?? "The request failed.", payload?.error?.code ?? "unknown", payload?.error?.details);
  return payload.data as T;
}

export function describeError(error: unknown): string {
  if (error instanceof ApiError && Array.isArray(error.details)) return `${error.message} ${error.details.join(" ")}`;
  return error instanceof Error ? error.message : "Something went wrong.";
}
