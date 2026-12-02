import { useState } from "react";
import { API_BASE } from "./api";

export default function Diagnostics() {
  const [metrics, setMetrics] = useState({
    instance: "Not checked",
    hostname: "Not checked",
    health: "Not checked",
    readiness: "Not checked",
    duration: "—",
  });
  const [output, setOutput] = useState("Run a check to inspect the response.");
  const [busy, setBusy] = useState(false);
  async function check(path: string) {
    setBusy(true);
    const start = performance.now();
    try {
      const response = await fetch(`${API_BASE}${path}`, {
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.json();
      setMetrics((previous) => ({
        ...previous,
        instance:
          response.headers.get("X-Instance-ID") ||
          body.instance_id ||
          previous.instance,
        hostname: body.hostname || previous.hostname,
        health:
          path === "/health"
            ? response.ok
              ? "Healthy"
              : `HTTP ${response.status}`
            : previous.health,
        readiness:
          path === "/ready"
            ? response.ok
              ? "Ready"
              : `Not ready (${response.status})`
            : previous.readiness,
        duration: `${Math.round(performance.now() - start)} ms`,
      }));
      setOutput(`HTTP ${response.status}\n${JSON.stringify(body, null, 2)}`);
    } catch (error) {
      setOutput(error instanceof Error ? error.message : "Request failed");
      setMetrics((previous) => ({
        ...previous,
        duration: `${Math.round(performance.now() - start)} ms`,
        ...(path === "/health" ? { health: "Unreachable" } : {}),
        ...(path === "/ready" ? { readiness: "Unreachable" } : {}),
      }));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="diagnostics" aria-labelledby="diagnostic-title">
      <div className="section-heading">
        <div>
          <span className="eyebrow">LOCAL DEVELOPMENT</span>
          <h2 id="diagnostic-title">Observe your infrastructure</h2>
        </div>
        <span className="pill">Lab tools</span>
      </div>
      <p>
        Each value is from its most recent check; different requests may reach
        different instances.
      </p>
      <dl className="metrics">
        {Object.entries(metrics).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="actions">
        {[
          ["/health", "Check health"],
          ["/ready", "Check readiness"],
          ["/info", "Inspect instance"],
          ["/request-info", "Inspect request"],
          ["/slow?delay=5000", "Test 5s delay"],
          ["/error?status=500", "Test 500 error"],
        ].map(([path, label]) => (
          <button key={path} disabled={busy} onClick={() => void check(path)}>
            {label}
          </button>
        ))}
      </div>
      <pre aria-live="polite">{busy ? "Waiting for response…" : output}</pre>
      <small>
        Forwarded headers are untrusted observations. A 500 response from the
        error test is expected.
      </small>
    </section>
  );
}
