/**
 * PM2 Ecosystem Configuration for SpendFlow (Example Agency Funds Tracker)
 * 
 * Usage on VPS:
 *   pm2 start ecosystem.config.cjs
 *   pm2 save
 */

module.exports = {
  apps: [
    {
      name: "spendflow-api",
      script: "scripts/api-server.mjs",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "500M",
      env: {
        NODE_ENV: "production",
        API_PORT: 4000
      }
    }
  ]
};
