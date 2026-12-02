import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import wails from "@wailsio/runtime/plugins/vite";

// https://vitejs.dev/config/
export default defineConfig({
  server: {
    host: "127.0.0.1",
    port: Number(process.env.WAILS_VITE_PORT) || 9245,
    strictPort: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/src/locales/") && id.endsWith(".json")) return "app-locales";
          if (!id.includes("node_modules")) return;
          if (id.includes("pdfjs-dist")) return "vendor-pdfjs";
          if (id.includes("marked")) return "vendor-markdown";
          if (id.includes("@tanstack")) return "vendor-tanstack";
          if (id.includes("vue-i18n") || id.includes("@intlify")) return "vendor-i18n";
          if (id.includes("vue") || id.includes("pinia")) return "vendor-vue";
          return "vendor-misc";
        },
      },
    },
  },
  plugins: [vue(), wails("./bindings")],
});
