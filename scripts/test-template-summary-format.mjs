import assert from "node:assert/strict";
import {
  normalizeTemplateMathNotation,
  optimizeTemplateSummaryFormat,
  parseTemplateSummary,
} from "../src/lib/template-summary-format.js";

const messy = `题目描述：给定长度为 n 的数组 a_i，求其中元素之和。
输入格式：第一行输入 n，第二行输入 n 个整数。
输出：输出答案。
数据范围：1 <= n <= 2*10^5; 0 <= a_i <= 10^9
样例输入：
3
1 2 3
样例输出：
6`;

const formatted = optimizeTemplateSummaryFormat(messy);
assert.match(formatted, /^【题目大意】/);
assert.match(formatted, /【输入】[\s\S]*【输出】[\s\S]*【数据范围】/);
assert.match(formatted, /\$1 \\le n \\le 2 \\times 10\^5\$/);
assert.match(formatted, /\$0 \\le a_i \\le 10\^9\$/);
assert.match(formatted, /【样例输入】\n3\n1 2 3/);
assert.match(formatted, /【样例输出】\n6/);

const sections = parseTemplateSummary(formatted);
assert.deepEqual(sections.map((section) => section.heading), [
  "题目大意", "输入", "输出", "数据范围", "样例输入", "样例输出",
]);
assert.equal(sections.find((section) => section.heading === "样例输入")?.kind, "code");

const nestedLatex = String.raw`计算 $\frac{a_i+b_i}{\sqrt{x}}$，复杂度 O(n log n)。`;
const normalizedLatex = normalizeTemplateMathNotation(nestedLatex);
assert.match(normalizedLatex, /\$\\frac\{a_i \+ b_i\}\{\\sqrt\{x\}\}\$/);
assert.match(normalizedLatex, /\$O\(n \\log n\)\$/);

const largePower = optimizeTemplateSummaryFormat("数据范围：1 <= n <= 10^18");
assert.match(largePower, /10\^18/);
assert.doesNotMatch(largePower, /1,000,000,000/);

const sample = "1  2\n003\nhello world";
const preservedSample = optimizeTemplateSummaryFormat(`样例输入：\n${sample}`);
assert.equal(preservedSample, `【样例输入】\n${sample}`);

const longText = `题意：${"很长的题目描述。".repeat(300)}`;
assert.ok(optimizeTemplateSummaryFormat(longText).length > 1200, "统一排版不能静默截断长题意");

const singleLine = "Problem: Find the sum. Input: n and a_i Output: the sum Constraints: 1 <= n <= 10^5 Sample Input: 3 1 2 3 Sample Output: 6";
const singleLineFormatted = optimizeTemplateSummaryFormat(singleLine);
assert.match(singleLineFormatted, /^【题目大意】\nFind the sum\./);
assert.match(singleLineFormatted, /【输入】\nn and \$a_i\$/);
assert.match(singleLineFormatted, /【输出】\nthe sum/);
assert.match(singleLineFormatted, /【数据范围】\n• \$1 \\le n \\le 10\^5\$/);
assert.match(singleLineFormatted, /【样例输入】\n3 1 2 3/);
assert.match(singleLineFormatted, /【样例输出】\n6$/);

const duplicateSections = optimizeTemplateSummaryFormat("输入：第一行 n\n输入格式：第二行数组 a_i");
assert.equal((duplicateSections.match(/【输入】/g) || []).length, 1, "同类章节必须合并为一个标准章节");
assert.match(duplicateSections, /第一行 n\n第二行数组 \$a_i\$/);

const mixedSingleLine = optimizeTemplateSummaryFormat("题目描述：求和。 输入格式：输入 n。 输出格式：输出答案。 数据范围：1<=n<=1000");
assert.match(mixedSingleLine, /【题目大意】[\s\S]*【输入】[\s\S]*【输出】[\s\S]*【数据范围】/);

for (const formattedSummary of [formatted, singleLineFormatted, duplicateSections, mixedSingleLine]) {
  assert.equal(
    optimizeTemplateSummaryFormat(formattedSummary),
    formattedSummary,
    "统一排版必须满足重复执行结果不再变化",
  );
}

console.log("template summary format tests passed");
