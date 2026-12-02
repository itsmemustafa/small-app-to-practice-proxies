import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createApp } from "../src/app.js";
import { readConfig } from "../src/config.js";
import type { Database } from "../src/db.js";

// Real HTTP handlers with a small injected database double, not PostgreSQL integration tests.
const config = readConfig({
  DATABASE_URL: "postgresql://unused/test",
  NODE_ENV: "development",
  ENABLE_LAB_ENDPOINTS: "true",
});
async function serve(
  db: Database,
  run: (base: string) => Promise<void>,
  options = config,
) {
  const server = createApp(options, db, () => {}).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}
const empty: Database = { query: async () => ({ rows: [] }) };
test("task create, read, filter, patch and delete use parameters and HTTP contracts", async () => {
  const calls: { sql: string; values?: unknown[] }[] = [];
  const task = {
    id: 1,
    title: "learn ' SQL",
    description: "",
    status: "pending",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  await serve(
    {
      query: async (sql, values) => {
        calls.push({ sql, values });
        return { rows: [task] };
      },
    },
    async (base) => {
      let response = await fetch(`${base}/api/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: task.title }),
      });
      assert.equal(response.status, 201);
      assert.equal(response.headers.get("location"), "/api/tasks/1");
      assert.deepEqual(calls.at(-1)?.values, [task.title, "", "pending"]);
      assert(!calls.at(-1)?.sql.includes(task.title));
      assert.equal((await response.json()).task.id, 1);
      response = await fetch(`${base}/api/tasks/1`);
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1)?.values, [1]);
      response = await fetch(`${base}/api/tasks?status=pending`);
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1)?.values, ["pending"]);
      response = await fetch(`${base}/api/tasks/1`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "completed" }),
      });
      assert.equal(response.status, 200);
      assert.deepEqual(calls.at(-1)?.values, ["completed", 1]);
      assert.match(calls.at(-1)!.sql, /updated_at = NOW\(\)/);
      response = await fetch(`${base}/api/tasks/1`, { method: "DELETE" });
      assert.equal(response.status, 204);
      assert.equal(await response.text(), "");
    },
  );
});
test("invalid bodies, IDs, filters and JSON are rejected before querying", async () => {
  await serve(
    {
      query: async () => {
        assert.fail("Invalid input must not reach database");
      },
    },
    async (base) => {
      for (const body of [
        {},
        { title: " " },
        { title: "a".repeat(201) },
        { title: "ok", status: "bad" },
        { title: "ok", description: null },
        { title: "ok", extra: true },
        [],
      ]) {
        const response = await fetch(`${base}/api/tasks`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        assert.equal(response.status, 400);
      }
      assert.equal(
        (
          await fetch(`${base}/api/tasks/1`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await fetch(`${base}/api/tasks`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{",
          })
        ).status,
        400,
      );
      for (const path of [
        "/tasks/0",
        "/tasks/1oops",
        "/tasks/2147483648",
        "/tasks?status=nope",
      ])
        assert.equal((await fetch(`${base}/api${path}`)).status, 400);
    },
  );
});
test("missing tasks return consistent JSON 404 responses", async () => {
  await serve(empty, async (base) => {
    for (const method of ["GET", "PATCH", "DELETE"]) {
      const response = await fetch(`${base}/api/tasks/9`, {
        method,
        ...(method === "PATCH"
          ? {
              headers: { "Content-Type": "application/json" },
              body: '{"title":"Updated"}',
            }
          : {}),
      });
      assert.equal(response.status, 404);
      assert.equal((await response.json()).error.message, "Task not found");
    }
  });
});
test("liveness is independent of database; readiness reports dependency failure safely", async () => {
  await serve(
    {
      query: async () => {
        throw new Error("secret password must not leak");
      },
    },
    async (base) => {
      const health = await fetch(`${base}/api/health`);
      assert.equal(health.status, 200);
      assert.equal(health.headers.get("x-instance-id"), "backend-a");
      const body = await health.json();
      assert.equal(body.status, "ok");
      assert.equal(typeof body.uptime, "number");
      const ready = await fetch(`${base}/api/ready`);
      assert.equal(ready.status, 503);
      assert(!(await ready.text()).includes("secret"));
      const tasks = await fetch(`${base}/api/tasks`);
      assert.equal(tasks.status, 500);
      assert(!(await tasks.text()).includes("secret"));
    },
  );
  await serve(empty, async (base) => {
    assert.equal((await fetch(`${base}/api/ready`)).status, 200);
  });
});
test("diagnostics expose selected information and bounded fault simulation", async () => {
  await serve(empty, async (base) => {
    const info = await (await fetch(`${base}/api/info`)).json();
    assert.equal(info.instance_id, "backend-a");
    assert.equal(typeof info.hostname, "string");
    const response = await fetch(`${base}/api/request-info?token=secret`, {
      headers: {
        Authorization: "Bearer secret",
        Cookie: "secret",
        "X-Forwarded-For": "203.0.113.1",
      },
    });
    const body = await response.json();
    assert.equal(body.x_forwarded_for, "203.0.113.1");
    assert.equal(body.forwarded_headers_trusted, false);
    assert(!JSON.stringify(body).includes("secret"));
    for (const delay of ["-1", "10001", "abc", "1.2"])
      assert.equal(
        (await fetch(`${base}/api/slow?delay=${delay}`)).status,
        400,
      );
    const start = performance.now();
    assert.equal((await fetch(`${base}/api/slow?delay=30`)).status, 200);
    assert(performance.now() - start >= 25);
    for (const status of [400, 404, 500, 503])
      assert.equal(
        (await fetch(`${base}/api/error?status=${status}`)).status,
        status,
      );
    assert.equal((await fetch(`${base}/api/error?status=401`)).status, 400);
  });
});
test("all diagnostic endpoints are disabled by default and outside development", async () => {
  for (const env of [
    {},
    { NODE_ENV: "production", ENABLE_LAB_ENDPOINTS: "true" },
    { NODE_ENV: "development" },
  ]) {
    await serve(
      empty,
      async (base) => {
        for (const path of [
          "health",
          "ready",
          "info",
          "request-info",
          "slow",
          "error",
        ])
          assert.equal((await fetch(`${base}/api/${path}`)).status, 404);
      },
      readConfig({ DATABASE_URL: "postgresql://unused/test", ...env }),
    );
  }
});
test("CORS permits explicit origins and exposes instance header", async () => {
  await serve(empty, async (base) => {
    const response = await fetch(`${base}/api/tasks`, {
      method: "OPTIONS",
      headers: {
        Origin: "http://127.0.0.1:3000",
        "Access-Control-Request-Method": "POST",
      },
    });
    assert.equal(response.status, 204);
    assert.equal(
      response.headers.get("access-control-allow-origin"),
      "http://127.0.0.1:3000",
    );
    assert.equal(
      response.headers.get("access-control-expose-headers"),
      "X-Instance-ID",
    );
    const rejected = await fetch(`${base}/api/tasks`, {
      headers: { Origin: "https://unlisted.example" },
    });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get("access-control-allow-origin"), null);
  });
});
