import fs from "node:fs";
import path from "node:path";
import { optimizeTemplateSummaryFormat } from "../src/lib/template-summary-format.js";

const target = path.resolve(process.argv[2] || "");
if (!process.argv[2] || path.basename(target) !== "template-library.json") {
  throw new Error("Expected an explicit template-library.json path");
}

const original = fs.readFileSync(target, "utf8");
const config = JSON.parse(original);
let formattedEntries = 0;
let changedEntries = 0;

function formatSummaries(summaries) {
  for (const [key, value] of Object.entries(summaries || {})) {
    if (typeof value !== "string" || !value.trim()) continue;
    const formatted = optimizeTemplateSummaryFormat(value);
    formattedEntries += 1;
    if (formatted !== value) {
      summaries[key] = formatted;
      changedEntries += 1;
    }
  }
}

formatSummaries(config.summaries);
for (const profile of Object.values(config.profiles || {})) formatSummaries(profile?.summaries);
config.updatedAt = new Date().toISOString();

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const backup = `${target}.before-unified-format-${stamp}.bak`;
const temporary = `${target}.unified-format.tmp`;
fs.writeFileSync(temporary, `${JSON.stringify(config, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
fs.copyFileSync(target, backup, fs.constants.COPYFILE_EXCL);
try {
  fs.copyFileSync(temporary, target);
  fs.rmSync(temporary);
  const saved = JSON.parse(fs.readFileSync(target, "utf8"));
  if (!saved.root || JSON.stringify(saved).includes("undefined")) throw new Error("Post-write verification failed");
} catch (error) {
  fs.rmSync(temporary, { force: true });
  fs.copyFileSync(backup, target);
  throw error;
}
console.log(JSON.stringify({ target, backup, formattedEntries, changedEntries, verified: true }, null, 2));
