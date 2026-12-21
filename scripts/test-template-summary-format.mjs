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
assert.match(formatted, /\$1 \\le n \\le 2 \\times 10\^\{5\}\$/);
assert.match(formatted, /\$0 \\le a_i \\le 10\^\{9\}\$/);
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

for (const notation of ["10⁸", "10^8", "$10^8$"]) {
  assert.equal(normalizeTemplateMathNotation(notation), "$10^{8}$", `${notation} 应归一为同一公式`);
}
assert.equal(normalizeTemplateMathNotation("答案不超过 10⁸。"), "答案不超过 $10^{8}$。");
assert.equal(normalizeTemplateMathNotation("访问 aᵢ 与 a_i"), "访问 $a_{i}$ 与 $a_i$");

const bareFraction = normalizeTemplateMathNotation(String.raw`计算 \frac{n(n-1)}{2}，然后输出。`);
assert.match(bareFraction, /\$\\frac\{n\(n - 1\)\}\{2\}\$/);
const bareSum = normalizeTemplateMathNotation(String.raw`求 \sum_{i=1}^{n} a_i。`);
assert.match(bareSum, /\$\\sum_\{i = 1\}\^\{n\} a_i\$/);
const malformedLatex = String.raw`公式可能残缺 \frac{a_i +`;
assert.equal(normalizeTemplateMathNotation(malformedLatex), malformedLatex, "残缺 LaTeX 不应被猜测或吞掉");

const chineseSequence = optimizeTemplateSummaryFormat("题意：有三种操作。第一种：加入元素；第二种：删除元素；第三种：查询答案。");
assert.match(chineseSequence, /有三种操作。\n1\. 加入元素\n2\. 删除元素\n3\. 查询答案。/);
const inputLines = optimizeTemplateSummaryFormat("输入：第一行输入 n；第二行输入 n 个整数。");
assert.doesNotMatch(inputLines, /1\. 输入 n/);
assert.equal(optimizeTemplateSummaryFormat(chineseSequence), chineseSequence);

const localCorpusRegressions = [
  "复杂度：DFS 增广最坏 O(n_1m)，空间 O(n1+n2+m)。",
  "输出：无法到达时\n−1",
  "数据范围：1 ≤ n ≤ 1,000,000；1 ≤ m ≤ 50,000",
  "题意：求最大的 k，满足 0 ≤ k ≤ min(r1-l1+1, r2-l2+1)。",
  "题意：满足 0 ≤ k ≤ min(r1-l1+1, r2-l2+1) 输入格式\n第一行输入 n q",
];
for (const source of localCorpusRegressions) {
  const normalized = optimizeTemplateSummaryFormat(source);
  assert.equal(optimizeTemplateSummaryFormat(normalized), normalized, `真实题意反例必须收敛：${source}`);
  assert.doesNotMatch(normalized, /\$O\(\$/, "复杂度公式不能嵌套美元符号");
}
assert.match(optimizeTemplateSummaryFormat(localCorpusRegressions[2]), /\$1 \\le n \\le 1,000,000\$/);
assert.match(optimizeTemplateSummaryFormat(localCorpusRegressions[3]), /\$0 \\le k \\le \\min\(r1 - l1 \+ 1, r2 - l2 \+ 1\)\$/);
assert.match(optimizeTemplateSummaryFormat(localCorpusRegressions[4]), /【输入】\n第一行输入 n q/);

const equivalentPowers = ["10⁰", "10¹", "10²", "10³", "10⁴", "10⁵", "10⁶", "10⁷", "10⁸", "10⁹"];
for (let exponent = 0; exponent < equivalentPowers.length; exponent += 1) {
  const expected = `$10^{${exponent}}$`;
  for (const notation of [equivalentPowers[exponent], `10^${exponent}`, `$10^{${exponent}}$`]) {
    assert.equal(normalizeTemplateMathNotation(notation), expected);
  }
}
for (const relation of ["1<n", "1<=n", "n>=1", "n≠0"]) {
  const normalized = normalizeTemplateMathNotation(relation);
  assert.match(normalized, /1|n/);
  if (relation.includes("<")) assert.match(normalized, /\\le|</, "不得反转小于关系");
  if (relation.includes(">")) assert.match(normalized, /\\ge|>/, "不得反转大于关系");
}

const largePower = optimizeTemplateSummaryFormat("数据范围：1 <= n <= 10^18");
assert.match(largePower, /10\^\{18\}/);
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
assert.match(singleLineFormatted, /【数据范围】\n• \$1 \\le n \\le 10\^\{5\}\$/);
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

const adversarialCases = [
  "## Description:\n求 $\\sum_{i=1}^{n} a_i$。\n## Constraints:\n-10^9 <= a_i <= 10^9",
  "题目：计算区间 [l,r]。输入：l r 输出：答案 数据范围：-10^18<=l<=r<=10^18",
  "Problem Statement: Matrix sum Input Format: n m Output Format: answer Limits: 1<=n,m<=2000",
  "题意：OCR 断行的题目\n描\n述仍应保持内容完整。\n备注：公式可能残缺 $a_i +",
  "样例输入：\n1  2  3\n0007\nhello world\n样例输出：\n42",
  String.raw`题意：计算 $\frac{a_{i,j}+b_{i,j}}{\sqrt{x^2+y^2}}$。复杂度：$O(n\log^2 n)$。`,
];

for (const source of adversarialCases) {
  const once = optimizeTemplateSummaryFormat(source);
  assert.ok(once.length > 0);
  assert.equal(optimizeTemplateSummaryFormat(once), once, `异常输入必须稳定：${source.slice(0, 30)}`);
  assert.doesNotMatch(once, /undefined|null|NaN/);
}

let seed = 20260831;
const random = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x100000000;
};
const titles = ["题目描述", "Problem", "Description"];
const inputs = ["输入", "输入格式", "Input", "Input Format"];
const outputs = ["输出", "输出格式", "Output", "Output Format"];
const limits = ["数据范围", "约束", "Constraints", "Limits"];
const pick = (items) => items[Math.floor(random() * items.length)];

for (let index = 0; index < 200; index += 1) {
  const separator = random() > 0.5 ? " " : "\n";
  const n = 10 ** (3 + Math.floor(random() * 6));
  const source = `${pick(titles)}: 第 ${index + 1} 个随机题面。${separator}${pick(inputs)}: 第一行 n${separator}${pick(outputs)}: 输出答案${separator}${pick(limits)}: 1<=n<=${n}`;
  const once = optimizeTemplateSummaryFormat(source);
  assert.match(once, /【题目大意】/);
  assert.match(once, /【输入】/);
  assert.match(once, /【输出】/);
  assert.match(once, /【数据范围】/);
  assert.equal(optimizeTemplateSummaryFormat(once), once, `第 ${index + 1} 个随机题面不满足幂等性`);
}

console.log("template summary format tests passed");
