import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, request, summarize, type Task } from "./api";
afterEach(() => vi.unstubAllGlobals());
describe("API client", () => {
  it("handles an empty successful delete response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
    );
    expect(await request("/tasks/1", { method: "DELETE" })).toBeUndefined();
  });
  it("preserves safe API error messages and status", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { error: { message: "Task not found" } },
            { status: 404 },
          ),
        ),
    );
    await expect(request("/tasks/42")).rejects.toEqual(
      new ApiError("Task not found", 404),
    );
  });
  it("counts all statuses including an empty list", () => {
    expect(summarize([])).toEqual({
      total: 0,
      pending: 0,
      in_progress: 0,
      completed: 0,
    });
    expect(
      summarize(
        ["pending", "completed", "completed", "in_progress"].map(
          (status) => ({ status }) as Task,
        ),
      ),
    ).toEqual({ total: 4, pending: 1, in_progress: 1, completed: 2 });
  });
});
