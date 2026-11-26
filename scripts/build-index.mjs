// Builds index.json from providers/*.json and blocklist.json (README "Signing").
// Usage: node scripts/build-index.mjs [days valid, default 180]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const days = Number(process.argv[2] ?? 180);
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const entries = readdirSync("providers")
  .filter((file) => file.endsWith(".json"))
  .sort()
  .map((file) => {
    const entry = read(`providers/${file}`);
    if (`${entry.id}.json` !== file) throw new Error(`${file}: id is ${entry.id}`);
    for (const version of entry.versions) {
      if (!/^[0-9a-f]{40}$/.test(version.commit)) throw new Error(`${file}: bad commit`);
    }
    return entry;
  });
const now = new Date();
const index = {
  schema: 1,
  generated_at: now.toISOString(),
  expires: new Date(now.getTime() + days * 86_400_000).toISOString(),
  entries,
  blocklist: read("blocklist.json").entries,
};
writeFileSync("index.json", `${JSON.stringify(index, null, 2)}\n`);
console.log(`index.json: ${entries.length} entries, ${index.blocklist.length} blocked`);
