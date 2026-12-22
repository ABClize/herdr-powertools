import test from "node:test";
import assert from "node:assert/strict";
import { sampleNetwork } from "./network.js";

test("first read is unknown, then rates use elapsed time and count each active link once", () => {
  const sample = {};
  assert.equal(sampleNetwork(sample, "en0 1000 500,en1 100 200", 1000), null);
  assert.deepEqual(sampleNetwork(sample, "en1 2100 200,en0 3000 2500", 3000), { down: 2000, up: 1000 });
});

test("reset, replaced links, disconnect and stale samples require a new baseline", () => {
  const sample = {};
  sampleNetwork(sample, "eth0 400 500", 0);
  assert.equal(sampleNetwork(sample, "eth0 0 500", 10000), null);
  assert.equal(sampleNetwork(sample, "eth1 12000000 1000", 20000), null);
  assert.equal(sampleNetwork(sample, "", 30000), null);
  assert.equal(sampleNetwork(sample, "eth1 13000000 5000", 40000), null);
  assert.equal(sampleNetwork(sample, "eth1 14000000 6000", 450000), null);
  assert.deepEqual(sampleNetwork(sample, "eth1 14010000 6500", 460000), { down: 1000, up: 50 });
});
