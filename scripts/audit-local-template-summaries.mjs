import fs from "node:fs";
import { optimizeTemplateSummaryFormat } from "../src/lib/template-summary-format.js";

const configPath = process.argv[2];
if (!configPath) throw new Error("Usage: node scripts/audit-local-template-summaries.mjs <template-library.json>");

const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
const sources = new Map();
for (const [key, value] of Object.entries(config.summaries || {})) sources.set(key, value);
for (const [profileKey, profile] of Object.entries(config.profiles || {})) {
  for (const [key, value] of Object.entries(profile?.summaries || {})) sources.set(`${profileKey}:${key}`, value);
}

const numbers = (value) => String(value).match(/\d+(?:\.\d+)?/g) || [];
const relations = (value) => (String(value).match(/\\le|\\ge|\\ne|<=|>=|!=|≤|≥|≠|<|>/g) || [])
  .map((item) => ({ "\\le": "<=", "≤": "<=", "\\ge": ">=", "≥": ">=", "\\ne": "!=", "≠": "!=" }[item] || item));
const compact = (value) => String(value).replace(/\s+/g, " ").slice(0, 180);
const difference = (left, right) => {
  let index = 0;
  while (index < left.length && left[index] === right[index]) index += 1;
  return { index, first: left.slice(Math.max(0, index - 60), index + 100), second: right.slice(Math.max(0, index - 60), index + 100) };
};
const findings = [];

for (const [key, sourceValue] of sources) {
  if (typeof sourceValue !== "string" || !sourceValue.trim()) continue;
  const formatted = optimizeTemplateSummaryFormat(sourceValue);
  const formattedAgain = optimizeTemplateSummaryFormat(formatted);
  const stable = formattedAgain === formatted;
  const sourceNumbers = numbers(sourceValue).sort();
  const formattedNumbers = numbers(formatted).sort();
  const sourceRelations = relations(sourceValue);
  const formattedRelations = relations(formatted);
  findings.push({
    key,
    changed: formatted !== sourceValue,
    stable,
    numbersPreserved: JSON.stringify(sourceNumbers) === JSON.stringify(formattedNumbers),
    relationsPreserved: JSON.stringify(sourceRelations) === JSON.stringify(formattedRelations),
    before: compact(sourceValue),
    after: compact(formatted),
    afterAgain: compact(formattedAgain),
    difference: stable ? null : difference(formatted, formattedAgain),
  });
}

const suspicious = findings.filter((item) => !item.stable || !item.numbersPreserved || !item.relationsPreserved);
const changed = findings.filter((item) => item.changed);
console.log(JSON.stringify({
  total: findings.length,
  uniqueStatements: new Set(findings.map((item) => item.before)).size,
  changed: changed.length,
  stable: findings.filter((item) => item.stable).length,
  numbersPreserved: findings.filter((item) => item.numbersPreserved).length,
  relationCountsPreserved: findings.filter((item) => item.relationsPreserved).length,
  suspicious,
  examples: changed.slice(0, 8).map(({ key, before, after }) => ({ key, before, after })),
}, null, 2));

if (suspicious.length) process.exitCode = 1;
