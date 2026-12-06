import { localizeHtml } from './src/lib/page-metadata.ts';
import tailwindcss from "@tailwindcss/vite";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import solid from "@solidjs/vite-plugin";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Cloudflare Pages serves 404.html with a 404 status for unknown paths
// instead of falling back to index.html with a 200.
const notFoundPage: Plugin = {
  apply: "build",
  name: "not-found-page",
  writeBundle: (options, bundle) => {
    const index = bundle["index.html"];
    if (index?.type !== "asset" || !options.dir) return;
    writeFileSync(
      join(options.dir, "404.html"),
      String(index.source).replace(
        "<head>",
        '<head>\n    <meta name="robots" content="noindex" />',
      ),
    );
  },
};

export default defineConfig({
  plugins: [tailwindcss(), solid(), { name: "localized-metadata", transformIndexHtml: (html) => localizeHtml(html) }, notFoundPage],
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
});
