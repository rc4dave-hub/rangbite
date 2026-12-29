import { fileURLToPath, URL } from "node:url";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/** Vite nests the html next to its source path. The WebView loads /www/index.html. */
function hoistIndex(): Plugin {
  return {
    name: "rangbite-hoist-index",
    apply: "build",
    closeBundle() {
      const outDir = fileURLToPath(new URL("./android/app/src/main/assets/www", import.meta.url));
      const nested = join(outDir, "android-shell/index.html");
      const html = readFileSync(nested, "utf8").replaceAll("../assets/", "./assets/");
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, "index.html"), html);
      rmSync(dirname(nested), { recursive: true, force: true });
    },
  };
}

/** Static shell packed into the Android WebView. Not the live preview build. */
export default defineConfig({
  publicDir: false,
  base: "./",
  plugins: [tailwindcss(), react(), hoistIndex()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: {
    outDir: "android/app/src/main/assets/www",
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      input: fileURLToPath(new URL("./android-shell/index.html", import.meta.url)),
    },
  },
});
