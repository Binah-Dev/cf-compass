import { optimizeTemplateSummaryFormat } from "../src/lib/template-summary-format.js";

let source = "";
for await (const chunk of process.stdin) source += chunk;
source = source.trim();
if (!source) throw new Error("No statement text received on stdin");

const formatted = optimizeTemplateSummaryFormat(source);
const collect = (value, pattern) => String(value).match(pattern) || [];
const sourceNumbers = collect(source, /\d+(?:[,.]\d+)*/g).sort();
const formattedNumbers = collect(formatted, /\d+(?:[,.]\d+)*/g).sort();
const relationCount = (value) => collect(value, /\\le|\\ge|\\ne|<=|>=|!=|≤|≥|≠|<|>/g).length;
console.log(JSON.stringify({
  sourceLength: source.length,
  formattedLength: formatted.length,
  stable: optimizeTemplateSummaryFormat(formatted) === formatted,
  numbersPreserved: JSON.stringify(sourceNumbers) === JSON.stringify(formattedNumbers),
  relationCountPreserved: relationCount(source) === relationCount(formatted),
  hasCanonicalSections: /^【题目大意】/.test(formatted),
  preview: formatted.replace(/\s+/g, " ").slice(0, 240),
}, null, 2));
