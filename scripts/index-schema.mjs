// The checks the server applies to index.json before it uses it, so a typo fails here, before
// signing, and not on every server (AU-8-4). Mirrors `indexSchema` in the server repository,
// `server/src/installs/registry.ts`; change both together.

export const KINDS = ["provider", "theme", "consumer"];
export const SEVERITIES = ["hidden", "block", "critical"];
/** The server refuses a larger index.json (`INDEX_CAP`). */
export const INDEX_CAP = 2_000_000;
/** `build-index.mjs` warns when the index expires sooner than this. */
export const EXPIRY_WARN_DAYS = 30;
const DAY_MS = 86_400_000;

const COMMIT = /^[0-9a-f]{40}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const ID = /^[a-z0-9_]{2,40}$/;
const PATH = /^[a-z0-9][a-z0-9_/-]{0,120}$/;
// zod's `z.iso.datetime()`: UTC with a `Z`, seconds, optional fraction, no offset, a real date.
const DATETIME = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z$/;

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isString = (value) => typeof value === "string";

/** Length in code points, as zod counts `min`/`max`. */
function stringIn(value, min, max) {
  if (!isString(value)) return false;
  const length = [...value].length;
  return length >= min && length <= max;
}

function isHttpsUrl(value) {
  if (!isString(value)) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function isDatetime(value) {
  const match = isString(value) ? DATETIME.exec(value) : null;
  if (match === null) return false;
  const [year, month, day] = match.slice(1, 4).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Problems with one verified entry (`providers/<id>.json`), each prefixed with `where`. */
export function entryErrors(entry, where) {
  if (!isObject(entry)) return [`${where}: not an object`];
  const errors = [];
  const fail = (message) => errors.push(`${where}: ${message}`);
  if (!isString(entry.id) || !ID.test(entry.id)) fail("id must match [a-z0-9_]{2,40}");
  if (!KINDS.includes(entry.kind)) fail(`kind must be one of ${KINDS.join(", ")}`);
  if (!stringIn(entry.name, 1, 100)) fail("name must be 1 to 100 characters");
  if (!isHttpsUrl(entry.repository)) fail("repository must be an https URL");
  if (!isString(entry.path) || !PATH.test(entry.path)) {
    fail("path must match [a-z0-9][a-z0-9_/-]{0,120}");
  }
  if (!Array.isArray(entry.versions) || entry.versions.length === 0) {
    fail("versions must be a non-empty list, newest first");
    return errors;
  }
  entry.versions.forEach((version, i) => {
    const at = `versions[${i}]`;
    if (!isObject(version)) return fail(`${at} is not an object`);
    if (!stringIn(version.version, 1, 40)) fail(`${at}.version must be 1 to 40 characters`);
    if (!isString(version.commit) || !COMMIT.test(version.commit)) {
      fail(`${at}.commit must be a full 40-character commit SHA`);
    }
    if (!isString(version.reviewed)) fail(`${at}.reviewed must be a string`);
    // The reviewed files' hashes (AU-8-2): servers refuse verified code without them.
    const hashes = version.sha256;
    if (hashes === undefined) {
      if (entry.kind !== "theme") fail(`${at}.sha256 is needed for a ${entry.kind}`);
    } else if (
      !isObject(hashes) ||
      !isString(hashes.manifest) ||
      !SHA256.test(hashes.manifest) ||
      !isString(hashes.code) ||
      !SHA256.test(hashes.code)
    ) {
      fail(`${at}.sha256 must be { manifest, code }, each a 64-character hex SHA-256`);
    }
  });
  return errors;
}

/** Problems with one blocklist entry, each prefixed with `where`. */
export function blockErrors(block, where) {
  if (!isObject(block)) return [`${where}: not an object`];
  const errors = [];
  const fail = (message) => errors.push(`${where}: ${message}`);
  for (const key of ["repo", "id", "digest"]) {
    if (block[key] !== undefined && !isString(block[key])) fail(`${key} must be a string`);
  }
  // Not a server check: an entry without a target matches nothing, so it is a typo.
  if (block.repo === undefined && block.id === undefined && block.digest === undefined) {
    fail("needs repo, id or digest");
  }
  const versions = block.versions;
  if (
    versions !== undefined &&
    versions !== "*" &&
    !(Array.isArray(versions) && versions.every(isString))
  ) {
    fail('versions must be "*" or a list of strings');
  }
  if (!SEVERITIES.includes(block.severity)) {
    fail(`severity must be one of ${SEVERITIES.join(", ")}`);
  }
  if (!isString(block.reason)) fail("reason must be a string");
  return errors;
}

/** Every problem the server would reject `index.json` for; empty when it is valid. */
export function indexErrors(index, bytes) {
  if (!isObject(index)) return ["index: not an object"];
  const errors = [];
  if (bytes > INDEX_CAP) errors.push(`index: ${bytes} bytes, the server reads at most ${INDEX_CAP}`);
  if (index.schema !== 1) errors.push("index: schema must be 1");
  if (!isDatetime(index.generated_at)) errors.push("index: generated_at must be an ISO UTC time");
  if (!isDatetime(index.expires)) errors.push("index: expires must be an ISO UTC time");
  if (Array.isArray(index.entries)) {
    const seen = new Set();
    index.entries.forEach((entry, i) => {
      const where = `entries[${i}]${isObject(entry) && isString(entry.id) ? ` (${entry.id})` : ""}`;
      errors.push(...entryErrors(entry, where));
      if (isObject(entry) && seen.has(entry.id)) errors.push(`${where}: duplicate id`);
      if (isObject(entry)) seen.add(entry.id);
    });
  } else {
    errors.push("index: entries must be a list");
  }
  if (Array.isArray(index.blocklist)) {
    index.blocklist.forEach((block, i) => errors.push(...blockErrors(block, `blocklist[${i}]`)));
  } else {
    errors.push("index: blocklist must be a list");
  }
  return errors;
}

/** A warning when `expires` is less than EXPIRY_WARN_DAYS after `now`, else null. */
export function expiryWarning(expires, now) {
  const left = Date.parse(expires) - now.getTime();
  if (left >= EXPIRY_WARN_DAYS * DAY_MS) return null;
  if (left <= 0) return `the index expired on ${expires}; sign a new one`;
  return `the index expires on ${expires}, in ${Math.ceil(left / DAY_MS)} days; sign a new one`;
}
