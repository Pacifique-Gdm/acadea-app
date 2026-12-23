import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { validateFirebaseEnvironment } from "./src/config/environment";

const buildId = process.env.VERCEL_GIT_COMMIT_SHA?.trim() || process.env.VERCEL_DEPLOYMENT_ID?.trim() || String(Date.now());
/** Numéro de version affiché aux utilisateurs (package.json), recopié dans /version.json à chaque construction. */
const appVersion = String(JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")).version ?? "");
const ocrAssets = [
  ["tesseract.js/dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-lstm.wasm", "tesseract-core-lstm.wasm"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-simd-lstm.wasm", "tesseract-core-simd-lstm.wasm"],
  ["tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"],
  ["tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm", "tesseract-core-relaxedsimd-lstm.wasm"],
  ["@tesseract.js-data/fra/4.0.0_best_int/fra.traineddata.gz", "fra.traineddata.gz"],
] as const;

function ocrMiddleware(request: { url?: string }, response: { setHeader: (key: string, value: string) => void; end: (data: Buffer) => void }, next: () => void) {
  const asset = ocrAssets.find(([, name]) => request.url?.split("?")[0] === `/ocr/${name}`);
  if (!asset) return next();
  const extension = asset[1].endsWith(".wasm") ? "application/wasm" : asset[1].endsWith(".gz") ? "application/gzip" : "text/javascript";
  response.setHeader("Content-Type", extension);
  response.end(readFileSync(resolve(process.cwd(), "node_modules", asset[0])));
}

export default defineConfig(({ mode }) => {
  const canonicalMode = mode === "production" ? "production" : mode === "staging" ? "staging" : "development";
  const canonicalPath = resolve(process.cwd(), `.env.${canonicalMode}`);
  const canonical = existsSync(canonicalPath) ? parse(readFileSync(canonicalPath)) : {};
  const loaded = loadEnv(mode, process.cwd(), "");
  const environment = { ...loaded, ...canonical, ...process.env };
  const localEmulator = mode === "test" && process.env.VITE_LOCAL_EMULATORS === "true";
  if (mode === "test") Object.assign(environment, {
    VITE_APP_ENV: "staging",
    VITE_FIREBASE_API_KEY: "test-public-api-key",
    VITE_FIREBASE_AUTH_DOMAIN: `${localEmulator ? "demo-acadea" : "acadea-staging"}.firebaseapp.com`,
    VITE_FIREBASE_PROJECT_ID: localEmulator ? "demo-acadea" : "acadea-staging",
    VITE_FIREBASE_STORAGE_BUCKET: `${localEmulator ? "demo-acadea" : "acadea-staging"}.firebasestorage.app`,
    VITE_FIREBASE_MESSAGING_SENDER_ID: "123",
    VITE_FIREBASE_APP_ID: "1:123:web:test",
  });
  const firebaseValues = {
    appEnv: environment.VITE_APP_ENV,
    localEmulator,
    apiKey: environment.VITE_FIREBASE_API_KEY,
    authDomain: environment.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: environment.VITE_FIREBASE_PROJECT_ID,
    storageBucket: environment.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: environment.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: environment.VITE_FIREBASE_APP_ID,
  };

  validateFirebaseEnvironment(firebaseValues);

  const viteDefines = Object.fromEntries(Object.entries(environment)
    .filter(([key]) => key.startsWith("VITE_"))
    .map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)]));

  return {
  plugins: [
    react(),
    {
      name: "acadea-local-calendar-ocr-assets",
      configureServer(server) { server.middlewares.use(ocrMiddleware); },
      configurePreviewServer(server) { server.middlewares.use(ocrMiddleware); },
      generateBundle() {
        for (const [source, name] of ocrAssets) this.emitFile({ type: "asset", fileName: `ocr/${name}`, source: readFileSync(resolve(process.cwd(), "node_modules", source)) });
      },
    },
    {
      name: "acadea-build-version",
      generateBundle(_options, bundle) {
        this.emitFile({
          type: "asset",
          fileName: "offline-assets.json",
          source: JSON.stringify({ version: buildId, assets: Object.keys(bundle)
            .filter((path) => path.startsWith("assets/") && (path.endsWith(".js") || path.endsWith(".css")))
            .map((path) => `/${path}`) }),
        });
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify(
            {
              // « version » reste l'identifiant de la construction (commit) : les vérifications de mise en ligne le comparent.
              version: buildId,
              appVersion,
              generatedAt: new Date().toISOString(),
            },
            null,
            2,
          ),
        });
      },
    },
  ],
  define: {
    ...viteDefines,
    __ACADEA_BUILD_ID__: JSON.stringify(buildId),
    // Petit lot « Version » : numéro affiché sous « Déconnexion », tenu par la procédure de mise en production.
    __ACADEA_APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")).version),
  },
  optimizeDeps: {
    exclude: ["jspdf"],
  },
  // Gain 5 « Alléger Acadéa » (23/12/2026) : Firebase et React, qui ne changent presque jamais, sont mis dans
  // leurs propres fichiers. Après une nouvelle version d'Acadéa, le téléphone garde ces fichiers et ne retélécharge
  // que le code d'Acadéa. Les parties de Firebase déjà chargées à la demande (messagerie push) restent à la demande.
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          const path = id.replace(/\\/g, "/");
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(path)) return "bibliotheque-react";
          if (/\/node_modules\/(re2js|firebase\/(app|auth|firestore|functions|storage)|@firebase\/(app|auth|component|firestore|functions|logger|storage|util|webchannel-wrapper))\//.test(path)) return "bibliotheque-firebase";
          return undefined;
        },
      },
    },
  },
  };
});
