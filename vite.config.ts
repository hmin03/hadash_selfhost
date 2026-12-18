import { resolve } from "node:path";
import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";

/** In dev, serve /admin and /d/<id> the same way the server does in production. */
function prettyRoutes(): Plugin {
  return {
    name: "hadash-pretty-routes",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? "";
        if (url === "/admin" || url.startsWith("/admin?")) req.url = "/admin.html";
        else if (/^\/d\/[A-Za-z0-9_-]+(\?.*)?$/.test(url)) req.url = "/display.html";
        next();
      });
    },
  };
}

export default defineConfig({
  root: resolve(__dirname, "web"),
  plugins: [preact(), prettyRoutes()],
  build: {
    outDir: resolve(__dirname, "dist/web"),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(__dirname, "web/index.html"),
        admin: resolve(__dirname, "web/admin.html"),
        display: resolve(__dirname, "web/display.html"),
      },
    },
  },
  server: {
    proxy: {
      "/api": { target: "http://localhost:8080", ws: true },
    },
  },
});
