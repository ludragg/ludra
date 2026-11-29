import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig, type Plugin } from "vite";
import { createLocalGameScanner } from "./scripts/local-game-scanner.mjs";

function reloadLiveState(): Plugin {
  const live = /\/src\/(stores|services)\//;
  return {
    name: "ludra:reload-live-state",
    hotUpdate({ file }) {
      if (live.test(file)) {
        this.environment.hot.send({ type: "full-reload" });
        return [];
      }
    },
  };
}

function localGameDetector(): Plugin {
  const scanner = createLocalGameScanner();
  let cacheAt = 0;
  let cached: unknown[] = [];
  let inflight: Promise<unknown[]> | null = null;

  const refresh = () => {
    inflight ??= scanner
      .scan()
      .then((list) => {
        cached = list;
        cacheAt = Date.now();
        return list;
      })
      .catch(() => cached)
      .finally(() => {
        inflight = null;
      });
    return inflight;
  };

  return {
    name: "ludra:local-game-detector",
    configureServer(server) {
      void refresh();

      server.httpServer?.once("close", () => {
        scanner.dispose();
      });

      server.middlewares.use("/__ludra/game-icon", (req, res, next) => {
        if (req.method !== "GET") {
          next();
          return;
        }
        const host = req.headers.host ?? "";
        if (!/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host)) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const parsed = new URL(req.url ?? "", "http://localhost");
        const key = parsed.searchParams.get("key") ?? "";
        const icon = scanner.getIconByKey(key);
        if (!icon) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.setHeader("Content-Type", icon.mime);
        res.setHeader("Cache-Control", "public, max-age=3600");
        res.end(icon.buffer);
      });

      server.middlewares.use("/__ludra/running-processes", (req, res, next) => {
        if (req.method !== "GET") {
          next();
          return;
        }
        const host = req.headers.host ?? "";
        if (!/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host)) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const forceFresh = (req.url ?? "").includes("fresh=1");
        const now = Date.now();
        const work = !forceFresh && now - cacheAt < 1200 && cached.length > 0 ? Promise.resolve(cached) : refresh();

        void work.then((processes) => {
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify({ processes }));
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [svelte(), reloadLiveState(), localGameDetector()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  clearScreen: false,
  server: {
    port: 6767,
    strictPort: true,
  },
  build: {
    target: "es2022",
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        toast: fileURLToPath(new URL("./toast.html", import.meta.url)),
        tray: fileURLToPath(new URL("./tray.html", import.meta.url)),
      },
    },
  },
});
