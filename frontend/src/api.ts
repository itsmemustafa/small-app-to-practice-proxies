export const API_BASE = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:4000/api"
).replace(/\/+$/, "");
export type Status = "pending" | "in_progress" | "completed";
export interface Task {
  id: number;
  title: string;
  description: string;
  status: Status;
  created_at: string;
  updated_at: string;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
export async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(15000),
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok)
    throw new ApiError(
      body?.error?.message || `HTTP ${response.status}`,
      response.status,
    );
  if (!body)
    throw new Error(
      "Expected JSON from the API. Check the API URL and proxy routing.",
    );
  return body as T;
}
export function summarize(tasks: Task[]) {
  return {
    total: tasks.length,
    pending: tasks.filter((t) => t.status === "pending").length,
    in_progress: tasks.filter((t) => t.status === "in_progress").length,
    completed: tasks.filter((t) => t.status === "completed").length,
  };
}
