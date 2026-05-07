import { defineConfig, loadEnv, type Plugin } from "vite";
import { fetchAccessToken } from "hume";

function json(res: import("node:http").ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

function humeTokenPlugin(mode: string): Plugin {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    name: "hume-token-endpoint",
    configureServer(server) {
      server.middlewares.use("/api/hume-token", async (req, res) => {
        if (req.method !== "GET") {
          json(res, 405, { error: "Method not allowed" });
          return;
        }

        const apiKey = env.HUME_API_KEY || process.env.HUME_API_KEY;
        const secretKey = env.HUME_SECRET_KEY || process.env.HUME_SECRET_KEY;

        if (!apiKey || !secretKey) {
          json(res, 400, {
            error: "Missing HUME_API_KEY or HUME_SECRET_KEY in your local .env file.",
          });
          return;
        }

        try {
          const accessToken = await fetchAccessToken({ apiKey, secretKey });
          json(res, 200, { accessToken });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Unknown Hume auth error";
          json(res, 500, { error: message });
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [humeTokenPlugin(mode)],
  server: {
    port: 5173,
  },
}));
