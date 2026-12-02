import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const port = Number(env.FRONTEND_PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid FRONTEND_PORT");
  return {
    plugins: [react()],
    server: { host: env.FRONTEND_HOST || "127.0.0.1", port, strictPort: true },
  };
});
