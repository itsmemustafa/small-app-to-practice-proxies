export function readConfig(env: NodeJS.ProcessEnv = process.env) {
  const port = Number(env.PORT ?? 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be an integer from 1 to 65535");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const instanceId = env.INSTANCE_ID || "backend-a";
  if (!/^[a-zA-Z0-9._-]{1,80}$/.test(instanceId))
    throw new Error(
      "INSTANCE_ID must contain 1-80 letters, digits, dots, underscores or hyphens",
    );
  return {
    port,
    host: env.HOST || "127.0.0.1",
    instanceId,
    appName: env.APP_NAME || "task-api",
    databaseUrl: env.DATABASE_URL,
    labEnabled:
      env.NODE_ENV === "development" && env.ENABLE_LAB_ENDPOINTS === "true",
    corsOrigins: (
      env.CORS_ORIGINS ?? "http://127.0.0.1:3000,http://localhost:3000"
    )
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}
export type Config = ReturnType<typeof readConfig>;
