// Run: node --test scripts/
import assert from "node:assert/strict";
import { test } from "node:test";
import { expiryWarning, indexErrors, INDEX_CAP } from "./index-schema.mjs";

const sha256 = { manifest: "a".repeat(64), code: "b".repeat(64) };
const entry = () => ({
  id: "example_de",
  kind: "provider",
  name: "Example Germany",
  repository: "https://github.com/example/op-example",
  path: "providers/example_de",
  owners: ["example"],
  versions: [
    { version: "1.0.0", commit: "0123456789abcdef0123456789abcdef01234567", reviewed: "2026-12-01", sha256 },
  ],
});
const block = () => ({
  repo: "github.com/example/op-bad",
  versions: "*",
  severity: "critical",
  reason: "Made-up reason.",
});
const index = (change = {}) => ({
  schema: 1,
  generated_at: "2026-12-17T10:00:00.000Z",
  expires: "2027-06-15T10:00:00.000Z",
  entries: [entry()],
  blocklist: [block()],
  ...change,
});

test("a valid index has no errors", () => {
  assert.deepEqual(indexErrors(index(), 100), []);
  assert.deepEqual(indexErrors(index({ entries: [], blocklist: [] }), 100), []);
});

test("each server rule is enforced on entries", () => {
  const cases = [
    [{ id: "Example" }, "id must match"],
    [{ kind: "plugin" }, "kind must be one of"],
    [{ name: "" }, "name must be 1 to 100"],
    [{ name: "😀".repeat(101) }, "name must be 1 to 100"],
    [{ repository: "http://github.com/example/op-example" }, "repository must be an https URL"],
    [{ repository: "not a url" }, "repository must be an https URL"],
    [{ path: "/providers" }, "path must match"],
    [{ versions: [] }, "versions must be a non-empty list"],
    [{ versions: [{ version: "1", commit: "abc", reviewed: "x", sha256 }] }, "commit must be a full"],
    [{ versions: [{ version: "1", commit: "0".repeat(40), sha256 }] }, "reviewed must be a string"],
    [{ versions: [{ version: "", commit: "0".repeat(40), reviewed: "x", sha256 }] }, ".version must be"],
    [{ versions: [{ version: "1", commit: "0".repeat(40), reviewed: "x" }] }, "sha256 is needed"],
    [
      { versions: [{ version: "1", commit: "0".repeat(40), reviewed: "x", sha256: { manifest: "x" } }] },
      "sha256 must be",
    ],
    [{ kind: "theme", versions: [{ version: "1", commit: "0".repeat(40), reviewed: "x" }] }, null],
  ];
  for (const [change, message] of cases) {
    const errors = indexErrors(index({ entries: [{ ...entry(), ...change }] }), 100);
    if (message === null) {
      assert.deepEqual(errors, [], JSON.stringify(change));
      continue;
    }
    assert.equal(errors.length, 1, JSON.stringify(change));
    assert.match(errors[0], new RegExp(message.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
});

test("duplicate ids are refused", () => {
  const errors = indexErrors(index({ entries: [entry(), entry()] }), 100);
  assert.deepEqual(errors, ["entries[1] (example_de): duplicate id"]);
});

test("each server rule is enforced on blocklist entries", () => {
  const cases = [
    [{ severity: "warn" }, "severity must be one of"],
    [{ reason: undefined }, "reason must be a string"],
    [{ versions: "all" }, 'versions must be "*"'],
    [{ versions: [1] }, 'versions must be "*"'],
    [{ repo: 5 }, "repo must be a string"],
    [{ repo: undefined }, "needs repo, id or digest"],
  ];
  for (const [change, message] of cases) {
    const errors = indexErrors(index({ blocklist: [{ ...block(), ...change }] }), 100);
    assert.equal(errors.length, 1, JSON.stringify(change));
    assert.ok(errors[0].includes(message), errors[0]);
  }
  const versionsOmitted = { ...block(), versions: undefined };
  assert.deepEqual(indexErrors(index({ blocklist: [versionsOmitted] }), 100), []);
});

test("index fields and size are checked", () => {
  assert.deepEqual(indexErrors(index({ schema: 2 }), 100), ["index: schema must be 1"]);
  assert.deepEqual(indexErrors(index({ expires: "2027-06-15" }), 100), [
    "index: expires must be an ISO UTC time",
  ]);
  assert.deepEqual(indexErrors(index({ generated_at: "2026-12-17T10:00:00+01:00" }), 100), [
    "index: generated_at must be an ISO UTC time",
  ]);
  assert.deepEqual(indexErrors(index({ expires: "2027-02-29T00:00:00Z" }), 100), [
    "index: expires must be an ISO UTC time",
  ]);
  assert.deepEqual(indexErrors(index({ expires: "2027-06-15T10:00Z" }), 100), [
    "index: expires must be an ISO UTC time",
  ]);
  const astral = { ...entry(), name: "😀".repeat(100) };
  assert.deepEqual(indexErrors(index({ entries: [astral] }), 100), []);
  assert.deepEqual(indexErrors(index({ blocklist: undefined }), 100), [
    "index: blocklist must be a list",
  ]);
  assert.equal(indexErrors(index(), INDEX_CAP + 1).length, 1);
});

test("expiry warns within 30 days, and after it", () => {
  const now = new Date("2027-01-01T00:00:00.000Z");
  assert.equal(expiryWarning("2027-03-01T00:00:00.000Z", now), null);
  assert.match(expiryWarning("2027-01-21T00:00:00.000Z", now), /in 20 days/);
  assert.match(expiryWarning("2026-12-31T00:00:00.000Z", now), /expired on/);
});
