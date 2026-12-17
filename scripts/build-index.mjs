// Builds index.json from providers/*.json and blocklist.json (README "Signing"), refusing anything
// the server would reject, before it is signed.
// Usage: node scripts/build-index.mjs [days valid, default 180]
//        node scripts/build-index.mjs --check   (checks the committed index.json, writes nothing)
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { entryErrors, expiryWarning, indexErrors } from "./index-schema.mjs";

const read = (file) => JSON.parse(readFileSync(file, "utf8"));

function fail(errors) {
  for (const error of errors) console.error(`error: ${error}`);
  console.error("index.json not written: fix the errors above.");
  process.exit(1);
}

function checkAndWarn(index, bytes) {
  const errors = indexErrors(index, bytes);
  if (errors.length > 0) fail(errors);
  const warning = expiryWarning(index.expires, new Date());
  if (warning !== null) console.warn(`warning: ${warning}`);
}

if (process.argv[2] === "--check") {
  const body = readFileSync("index.json");
  const index = JSON.parse(body.toString("utf8"));
  checkAndWarn(index, body.length);
  console.log(`index.json: valid, expires ${index.expires}`);
  process.exit(0);
}

const days = Number(process.argv[2] ?? 180);
if (!Number.isInteger(days) || days < 1) fail(["days valid must be a whole number above 0"]);

const errors = [];
const entries = readdirSync("providers")
  .filter((file) => file.endsWith(".json"))
  .sort()
  .map((file) => {
    const entry = read(`providers/${file}`);
    errors.push(...entryErrors(entry, `providers/${file}`));
    if (`${entry?.id}.json` !== file) errors.push(`providers/${file}: id is ${entry?.id}`);
    return entry;
  });
const blocklist = read("blocklist.json");
if (!Array.isArray(blocklist?.entries)) errors.push("blocklist.json: entries must be a list");
if (errors.length > 0) fail(errors);

const now = new Date();
const index = {
  schema: 1,
  generated_at: now.toISOString(),
  expires: new Date(now.getTime() + days * 86_400_000).toISOString(),
  entries,
  blocklist: blocklist.entries,
};
const body = `${JSON.stringify(index, null, 2)}\n`;
checkAndWarn(index, Buffer.byteLength(body));
writeFileSync("index.json", body);
console.log(
  `index.json: ${entries.length} entries, ${index.blocklist.length} blocked, expires ${index.expires}`,
);
