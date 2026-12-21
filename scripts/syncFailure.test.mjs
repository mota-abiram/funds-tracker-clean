import test from "node:test";
import assert from "node:assert/strict";
import { adsErrorMessage, explainGoogleError, recordSyncFailure } from "./syncFailure.mjs";

const fake = (existing) => {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || "GET", body: opts.body && JSON.parse(opts.body) });
    return { ok: true, json: async () => existing };
  };
  return { calls, fetchImpl };
};
const args = { url: "u", key: "k", clientId: "c1", platform: "google", today: "2026-12-10", now: "n", syncInfo: { status: "failed" } };

test("with earlier figures, only the reason is written", async () => {
  const { calls, fetchImpl } = fake([{ id: "s1", sync_info: null }]);
  await recordSyncFailure({ ...args, fetchImpl });
  assert.equal(calls[1].method, "PATCH");
  assert.deepEqual(calls[1].body, { sync_info: { status: "failed", neverSynced: false } });
});

test("never synced: a row is created with unknown (null) funds, not 0", async () => {
  const { calls, fetchImpl } = fake([]);
  await recordSyncFailure({ ...args, fetchImpl });
  assert.equal(calls[1].method, "POST");
  assert.equal(calls[1].body.available_funds, null);
  assert.equal(calls[1].body.sync_info.neverSynced, true);
});

test("repeat failure keeps the never-synced mark", async () => {
  const { calls, fetchImpl } = fake([{ id: "s1", sync_info: { neverSynced: true } }]);
  await recordSyncFailure({ ...args, fetchImpl });
  assert.equal(calls[1].body.sync_info.neverSynced, true);
});

test("Google errors are readable", () => {
  assert.equal(adsErrorMessage({ errors: [{ message: "a" }, { message: "b" }] }), "a; b");
  assert.match(explainGoogleError("User doesn't have permission to access customer.", "766"), /not linked.*766/);
  assert.match(explainGoogleError("it is not yet enabled or has been deactivated.", "766"), /deactivated/);
});
