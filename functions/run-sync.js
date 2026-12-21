
const admin = require("firebase-admin");
const path = require("path");
// Initialize using default credentials from the environment
admin.initializeApp();

// Load the compiled javascript instead of typescript to avoid ts-node issues
const metaSync = require("./lib/metaSync");

async function main() {
  console.log("Starting manual Meta Sync...");
  const res = await metaSync.runMetaSync();
  console.log("Finished:", res);
  process.exit(0);
}
main().catch(err => {
  console.error(err);
  process.exit(1);
});

