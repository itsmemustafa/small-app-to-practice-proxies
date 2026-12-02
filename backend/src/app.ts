import express, { type ErrorRequestHandler } from "express";
import { hostname } from "node:os";
import type { Config } from "./config.js";
import type { Database } from "./db.js";

export type Logger = (event: Record<string, unknown>) => void;
export function createLogger(instanceId: string): Logger {
  return (event) =>
    console.log(
      JSON.stringify({
        ...event,
        timestamp: new Date().toISOString(),
        instance_id: instanceId,
      }),
    );
}
class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const statuses = ["pending", "in_progress", "completed"];
function taskInput(body: unknown, partial: boolean): Record<string, string> {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new HttpError(400, "Expected a JSON object");
  const input = body as Record<string, unknown>;
  const keys = Object.keys(input);
  if (keys.some((k) => !["title", "description", "status"].includes(k)))
    throw new HttpError(400, "Unknown task field");
  if (partial && keys.length === 0)
    throw new HttpError(400, "Provide at least one task field");
  const result: Record<string, string> = {};
  if (!partial || "title" in input) {
    if (
      typeof input.title !== "string" ||
      !input.title.trim() ||
      input.title.trim().length > 200
    )
      throw new HttpError(400, "Title must contain 1-200 characters");
    result.title = input.title.trim();
  }
  if ("description" in input) {
    if (
      typeof input.description !== "string" ||
      input.description.length > 5000
    )
      throw new HttpError(
        400,
        "Description must be a string of at most 5000 characters",
      );
    result.description = input.description;
  }
  if ("status" in input) {
    if (typeof input.status !== "string" || !statuses.includes(input.status))
      throw new HttpError(400, "Invalid task status");
    result.status = input.status;
  }
  return result;
}
function integer(
  value: unknown,
  min: number,
  max: number,
  name: string,
): number {
  if (typeof value !== "string" || !/^\d+$/.test(value))
    throw new HttpError(
      400,
      `${name} must be an integer from ${min} to ${max}`,
    );
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max)
    throw new HttpError(
      400,
      `${name} must be an integer from ${min} to ${max}`,
    );
  return number;
}
export function createApp(
  config: Config,
  db: Database,
  log: Logger = createLogger(config.instanceId),
) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use((req, res, next) => {
    const start = performance.now();
    res.setHeader("X-Instance-ID", config.instanceId);
    res.setHeader("Cache-Control", "no-store");
    res.on("finish", () =>
      log({
        event: "request",
        method: req.method,
        path: req.path,
        status: res.statusCode,
        duration_ms: Math.round(performance.now() - start),
      }),
    );
    const origin = req.get("origin");
    res.vary("Origin");
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader(
        "Access-Control-Allow-Methods",
        "GET,POST,PATCH,DELETE,OPTIONS",
      );
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");
      res.setHeader("Access-Control-Expose-Headers", "X-Instance-ID");
    } else if (origin) {
      next(new HttpError(403, "Origin is not allowed"));
      return;
    }
    if (req.method === "OPTIONS") {
      res.sendStatus(204);
      return;
    }
    next();
  });
  app.use(express.json({ limit: "16kb" }));
  const identity = () => ({
    instance_id: config.instanceId,
    pid: process.pid,
    uptime: process.uptime(),
  });
  if (config.labEnabled) {
    app.get("/api/health", (_req, res) => {
      res.json({
        status: "ok",
        instance_name: config.instanceId,
        ...identity(),
      });
    });
    app.get("/api/ready", async (_req, res) => {
      try {
        await db.query("SELECT 1");
        res.json({ status: "ready", ...identity() });
      } catch {
        log({ event: "database_error", operation: "readiness" });
        res
          .status(503)
          .json({
            error: { message: "Database unavailable" },
            status: "not_ready",
            ...identity(),
          });
      }
    });
    app.get("/api/info", (_req, res) => {
      res.json({
        app_name: config.appName,
        ...identity(),
        port: config.port,
        hostname: hostname(),
        timestamp: new Date().toISOString(),
      });
    });
    app.get("/api/request-info", (req, res) => {
      // Never return arbitrary query strings: they can contain credentials.
      const safeUrl = new URL(req.originalUrl, "http://local.invalid");
      for (const key of [...safeUrl.searchParams.keys()])
        safeUrl.searchParams.set(key, "[redacted]");
      res.json({
        ...identity(),
        method: req.method,
        original_url: safeUrl.pathname + safeUrl.search,
        host: req.get("host") ?? null,
        remote_address: req.socket.remoteAddress,
        x_real_ip: req.get("x-real-ip") ?? null,
        x_forwarded_for: req.get("x-forwarded-for") ?? null,
        x_forwarded_proto: req.get("x-forwarded-proto") ?? null,
        forwarded_headers_trusted: false,
      });
    });
    app.get("/api/slow", (req, res) => {
      const delay = integer(req.query.delay ?? "5000", 0, 10000, "delay");
      const timer = setTimeout(
        () => res.json({ ...identity(), delay_ms: delay }),
        delay,
      );
      res.on("close", () => clearTimeout(timer));
    });
    app.get("/api/error", (req, _res, next) => {
      const status = integer(req.query.status ?? "500", 400, 503, "status");
      if (![400, 404, 500, 503].includes(status))
        throw new HttpError(400, "Allowed status codes: 400, 404, 500, 503");
      next(new HttpError(status, "Intentional lab error"));
    });
  }
  app.get("/api/tasks", async (req, res) => {
    const status = req.query.status;
    if (
      status !== undefined &&
      (typeof status !== "string" || !statuses.includes(status))
    )
      throw new HttpError(400, "Invalid task status");
    const result = await db.query(
      "SELECT * FROM tasks" +
        (status ? " WHERE status = $1" : "") +
        " ORDER BY created_at DESC, id DESC",
      status ? [status] : [],
    );
    res.json({ tasks: result.rows });
  });
  app.get("/api/tasks/:id", async (req, res) => {
    const id = integer(req.params.id, 1, 2147483647, "id");
    const result = await db.query("SELECT * FROM tasks WHERE id = $1", [id]);
    if (!result.rows[0]) throw new HttpError(404, "Task not found");
    res.json({ task: result.rows[0] });
  });
  app.post("/api/tasks", async (req, res) => {
    const input = taskInput(req.body, false);
    const result = await db.query(
      "INSERT INTO tasks (title, description, status) VALUES ($1, $2, $3) RETURNING *",
      [input.title, input.description ?? "", input.status ?? "pending"],
    );
    res
      .status(201)
      .location(`/api/tasks/${result.rows[0].id}`)
      .json({ task: result.rows[0] });
  });
  app.patch("/api/tasks/:id", async (req, res) => {
    const id = integer(req.params.id, 1, 2147483647, "id");
    const input = taskInput(req.body, true);
    // Column names come only from the fixed allowlist in taskInput; values are parameters.
    const keys = Object.keys(input);
    const result = await db.query(
      `UPDATE tasks SET ${keys.map((key, index) => `${key} = $${index + 1}`).join(", ")}, updated_at = NOW() WHERE id = $${keys.length + 1} RETURNING *`,
      [...keys.map((key) => input[key]), id],
    );
    if (!result.rows[0]) throw new HttpError(404, "Task not found");
    res.json({ task: result.rows[0] });
  });
  app.delete("/api/tasks/:id", async (req, res) => {
    const id = integer(req.params.id, 1, 2147483647, "id");
    const result = await db.query(
      "DELETE FROM tasks WHERE id = $1 RETURNING id",
      [id],
    );
    if (!result.rows[0]) throw new HttpError(404, "Task not found");
    res.status(204).end();
  });
  app.use((_req, _res, next) => next(new HttpError(404, "Endpoint not found")));
  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    let status = 500;
    let message = "Request failed";
    if (error instanceof HttpError) {
      status = error.status;
      message = error.message;
    } else if (error?.type === "entity.parse.failed") {
      status = 400;
      message = "Invalid JSON";
    } else if (error?.type === "entity.too.large") {
      status = 413;
      message = "Request body too large";
    } else {
      log({ event: "database_or_application_error" });
    }
    res
      .status(status)
      .json({ error: { message }, instance_id: config.instanceId });
  };
  app.use(errorHandler);
  return app;
}
