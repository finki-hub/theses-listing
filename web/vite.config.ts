import type { SectionId } from './src/features/mentors/section.ts';
import { localizeHtml, sectionPages } from './src/lib/page-metadata.ts';
import tailwindcss from "@tailwindcss/vite";
import { writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import solid from "@solidjs/vite-plugin";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// The dev server localizes the single page it serves.
const devMetadata: Plugin = {
  apply: "serve",
  name: "localized-metadata",
  transformIndexHtml: (html) => localizeHtml(html),
};

// The build writes one page per section, each with its own metadata, from
// the index.html template. Cloudflare Pages serves 404.html with a 404
// status for unknown paths instead of falling back to index.html with a 200.
const sectionPagesPlugin: Plugin = {
  apply: "build",
  name: "section-pages",
  // The emitted index.html still holds the placeholders, so fail the build
  // rather than ship them if it cannot be localized.
  writeBundle(options, bundle) {
    const index = bundle["index.html"];
    if (index?.type !== "asset" || !options.dir) {
      this.error("section-pages: index.html is missing from the bundle");
    }
    const template = String(index.source);
    const pages: Array<[string, string]> = [
      ...Object.entries(sectionPages).map(([section, file]): [string, string] => [
        file,
        localizeHtml(template, "mk", section as SectionId),
      ]),
      [
        "404.html",
        localizeHtml(template).replace(
          "<head>",
          '<head>\n    <meta name="robots" content="noindex" />',
        ),
      ],
    ];
    for (const [file, html] of pages) {
      if (html.includes("__LOCALIZED_")) {
        this.error(`section-pages: ${file} has unreplaced placeholders`);
      }
      writeFileSync(join(options.dir, file), html);
    }
  },
};

export default defineConfig({
  plugins: [tailwindcss(), solid(), devMetadata, sectionPagesPlugin],
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
});
