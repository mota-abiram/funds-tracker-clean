import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import crypto from "crypto";

// Load root and local .env files for Vite server middleware
const rootDir = path.resolve(__dirname, "..");
for (const envFile of [path.join(rootDir, ".env"), path.join(rootDir, "functions", ".env"), path.join(__dirname, ".env")]) {
  if (fs.existsSync(envFile) && typeof (process as any).loadEnvFile === "function") {
    try {
      (process as any).loadEnvFile(envFile);
    } catch {}
  }
}

function subresourceIntegrityPlugin() {
  return {
    name: "subresource-integrity-generator",
    apply: "build" as const,
    closeBundle() {
      const distDir = path.resolve(__dirname, "dist");
      const indexPath = path.join(distDir, "index.html");
      if (!fs.existsSync(indexPath)) return;

      let html = fs.readFileSync(indexPath, "utf8");
      html = html.replace(
        /<(script|link)([^>]+)(src|href)="(\/assets\/[^"]+)"([^>]*)>/g,
        (fullTag, tagType, pre, attrName, assetUrl, post) => {
          // Remove any existing integrity attribute
          let cleanedTag = fullTag.replace(/\s*integrity="[^"]*"/g, "");
          const relativeAsset = assetUrl.replace(/^\//, "");
          const filePath = path.join(distDir, relativeAsset);
          if (!fs.existsSync(filePath)) return cleanedTag;

          const fileContent = fs.readFileSync(filePath);
          const hash = crypto.createHash("sha384").update(fileContent).digest("base64");
          const integrityAttr = `integrity="sha384-${hash}"`;

          // Reconstruct tag cleanly with exact computed SHA-384
          let tag = cleanedTag.replace(
            new RegExp(`(${attrName}="${assetUrl}")`),
            `$1 ${integrityAttr}`
          );
          if (!tag.includes("crossorigin")) {
            tag = tag.replace(/>$/, ' crossorigin="anonymous">');
          }
          return tag;
        }
      );

      fs.writeFileSync(indexPath, html);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: "local-sync-trigger",
      configureServer(server) {
        server.middlewares.use("/api/plan", async (req, res) => {
          if (req.method !== "POST") {
            res.statusCode = 405;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Method not allowed" }));
            return;
          }
          try {
            const raw = await new Promise<string>((resolve, reject) => {
              let b = "";
              req.on("data", (c) => (b += c));
              req.on("end", () => resolve(b));
              req.on("error", reject);
            });
            const body = JSON.parse(raw || "{}");
            const plannerMod = await import(path.join(rootDir, "scripts", "keywordPlanner.mjs"));
            const { status, data } = await plannerMod.handlePlanRequest(body);
            res.statusCode = status;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(data));
          } catch (err: any) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: err?.message || "Internal server error" }));
          }
        });

        server.middlewares.use("/api/trigger-sync", (req, res) => {
          if (req.method !== "POST") {
            res.statusCode = 405;
            res.end(JSON.stringify({ error: "Method not allowed" }));
            return;
          }

          console.log("\n⚡ [Vite Dev Server] Manual Sync Requested from Dashboard UI!");
          const scriptPath = path.join(rootDir, "scripts", "sync-all-supabase.mjs");

          const child = spawn("node", [scriptPath], {
            cwd: rootDir,
            stdio: "inherit",
            env: process.env,
          });

          child.on("close", (code) => {
            res.setHeader("Content-Type", "application/json");
            if (code === 0) {
              console.log("✅ [Vite Dev Server] Manual Sync completed successfully!");
              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, code }));
            } else {
              console.warn(`⚠️ [Vite Dev Server] Sync exited with code ${code}`);
              res.statusCode = 200;
              res.end(JSON.stringify({ success: true, code, warning: true }));
            }
          });

          child.on("error", (err) => {
            console.error("❌ [Vite Dev Server] Error running sync:", err);
            res.setHeader("Content-Type", "application/json");
            res.statusCode = 500;
            res.end(JSON.stringify({ success: false, error: err.message }));
          });
        });
      },
    },
  ],
  server: {
    port: 3000,
    open: true,
    proxy: {
      // Local API server (npm run api) for payments, thresholds and client deletion
      "/api/v1": { target: "http://localhost:4000", changeOrigin: true },
      "/api/zeptomail": {
        target: "https://api.zeptomail.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/zeptomail/, ""),
      },
    },
  },
});
