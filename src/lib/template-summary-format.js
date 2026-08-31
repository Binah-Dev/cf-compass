const HEADING_ALIASES = new Map([
  ["题意", "题目大意"], ["题目", "题目大意"], ["题目描述", "题目大意"],
  ["问题描述", "题目大意"], ["描述", "题目大意"], ["题目大意", "题目大意"],
  ["输入", "输入"], ["输入格式", "输入"], ["输出", "输出"], ["输出格式", "输出"],
  ["约束", "数据范围"], ["限制", "数据范围"], ["关键约束", "数据范围"],
  ["数据范围", "数据范围"], ["数据规模", "数据范围"],
  ["样例", "样例"], ["示例", "样例"], ["输入样例", "样例输入"],
  ["样例输入", "样例输入"], ["输出样例", "样例输出"], ["样例输出", "样例输出"],
  ["思路", "核心思路"], ["题解", "核心思路"], ["解法", "核心思路"],
  ["核心思路", "核心思路"], ["适用场景", "适用场景"], ["应用场景", "适用场景"],
  ["复杂度", "复杂度"], ["时间复杂度", "复杂度"], ["空间复杂度", "复杂度"],
  ["注意", "补充说明"], ["注意事项", "补充说明"], ["易错点", "补充说明"],
  ["备注", "补充说明"], ["说明", "补充说明"], ["补充说明", "补充说明"],
  ["problem", "题目大意"], ["description", "题目大意"], ["problem statement", "题目大意"],
  ["input", "输入"], ["input format", "输入"], ["output", "输出"], ["output format", "输出"],
  ["constraints", "数据范围"], ["constraint", "数据范围"], ["limits", "数据范围"],
  ["example", "样例"], ["examples", "样例"], ["sample", "样例"],
  ["sample input", "样例输入"], ["sample output", "样例输出"],
  ["note", "补充说明"], ["notes", "补充说明"],
]);

export const TEMPLATE_SUMMARY_ORDER = [
  "题目大意", "输入", "输出", "数据范围", "样例", "样例输入", "样例输出",
  "核心思路", "适用场景", "复杂度", "补充说明",
];
export const TEMPLATE_SUMMARY_MAX_LENGTH = 20000;

const SAMPLE_SECTIONS = new Set(["样例", "样例输入", "样例输出"]);
const MATH_TOKEN = /\$([^$\n]+)\$/g;
const STRUCTURED_PROSE_LINE = /^(?:第(?:[一二三四五六七八九十百]+|\d+)行|接下来\s*\S*\s*行|步骤\s*\d+|操作\s*\d+)\s*[：:]?/;
const INLINE_HEADING_PATTERN = [
  ...HEADING_ALIASES.keys(),
]
  .sort((left, right) => right.length - left.length)
  .map((heading) => heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
  .join("|");
const INLINE_HEADING = new RegExp(`(${INLINE_HEADING_PATTERN})\\s*([：:])`, "gi");

function resolveHeading(value) {
  const candidate = cleanHeading(value);
  return HEADING_ALIASES.get(candidate) || HEADING_ALIASES.get(candidate.toLocaleLowerCase("en-US"));
}

function cleanHeading(value) {
  return String(value || "")
    .replace(/^#{1,4}\s*/, "")
    .replace(/^\*\*|\*\*$/g, "")
    .replace(/^[【\[]|[】\]]$/g, "")
    .replace(/[：:]$/, "")
    .trim();
}

function matchHeading(line) {
  const text = String(line || "").trim();
  const bracket = text.match(/^[【\[]([^】\]]+)[】\]]\s*[：:]?\s*(.*)$/);
  if (bracket) {
    const heading = resolveHeading(bracket[1]);
    return heading ? { heading, content: bracket[2].trim() } : null;
  }
  const labeled = text.match(/^(?:#{1,4}\s*)?(?:\*\*)?([^：:]{1,24})(?:\*\*)?\s*[：:]\s*(.*)$/);
  if (labeled) {
    const heading = resolveHeading(labeled[1]);
    return heading ? { heading, content: labeled[2].trim() } : null;
  }
  const heading = resolveHeading(text);
  return heading ? { heading, content: "" } : null;
}

function splitInlineHeadings(line) {
  const text = String(line || "");
  const markdownPrefixLength = text.match(/^#{1,4}\s*/)?.[0].length || 0;
  return text
    .replace(INLINE_HEADING, (match, heading, colon, offset) => (
      offset <= markdownPrefixLength ? match : `\n${heading}${colon}`
    ))
    .split("\n");
}

function protectMath(value) {
  const tokens = [];
  const text = String(value || "")
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, math) => `$${math.trim()}$`)
    .replace(/\\\((.*?)\\\)/g, (_, math) => `$${math.trim()}$`)
    .replace(MATH_TOKEN, (match) => {
      const index = tokens.push(match) - 1;
      return `\uE000${index}\uE001`;
    });
  return {
    text,
    restore: (result) => String(result).replace(/\uE000(\d+)\uE001/g, (_, index) => tokens[Number(index)] || ""),
  };
}

function normalizeLatexBody(value) {
  return String(value || "")
    .trim()
    .replace(/≤/g, "\\le ")
    .replace(/≥/g, "\\ge ")
    .replace(/≠/g, "\\ne ")
    .replace(/×/g, "\\times ")
    .replace(/\s*(<=|>=|!=)\s*/g, (_, operator) => ` ${operator === "<=" ? "\\le" : operator === ">=" ? "\\ge" : "\\ne"} `)
    .replace(/\s*([=<>+−-])\s*/g, " $1 ")
    .replace(/\s*\*\s*/g, " \\times ")
    .replace(/\b(\d+)\s*[eE]\s*\+?(\d+)\b/g, "$1 \\times 10^{$2}")
    .replace(/([A-Za-z])([₀₁₂₃₄₅₆₇₈₉]+)/g, (_, base, digits) => {
      const plain = [...digits].map((digit) => "₀₁₂₃₄₅₆₇₈₉".indexOf(digit)).join("");
      return `${base}_{${plain}}`;
    })
    .replace(/(\d+)([⁰¹²³⁴⁵⁶⁷⁸⁹]+)/g, (_, base, digits) => {
      const plain = [...digits].map((digit) => "⁰¹²³⁴⁵⁶⁷⁸⁹".indexOf(digit)).join("");
      return `${base}^{${plain}}`;
    })
    .replace(/\s{2,}/g, " ")
    .trim();
}

function looksLikeMath(value) {
  const text = String(value || "").trim();
  if (!text || /[。！？；]/.test(text)) return false;
  const mathCharacters = (text.match(/[A-Za-z0-9_^[\]{}()+\-*/<>=≤≥≠×]/g) || []).length;
  return mathCharacters >= 3 && mathCharacters / text.length >= 0.55 && /(?:<=|>=|[≤≥=<>^_]|O\s*\()/.test(text);
}

export function normalizeTemplateMathNotation(value) {
  const protectedMath = protectMath(value);
  let result = protectedMath.text
    .replace(/\bO\s*\(([^)\n]+)\)/g, (_, body) => `$O(${normalizeLatexBody(body).replace(/\blog\b/g, "\\log")})$`)
    .replace(/(?<![A-Za-z0-9_$])([A-Za-z][A-Za-z0-9]*_(?:\{[^}\n]+\}|[A-Za-z0-9]+))(?![A-Za-z0-9_$])/g, (_, math) => `$${normalizeLatexBody(math)}$`)
    .replace(/(?:[+-]?\d+|[A-Za-z][A-Za-z0-9_]*(?:\[[^\]\n]+\])?)\s*(?:<=|>=|≤|≥|<|>)\s*(?:[+-]?\d+(?:\.\d+)?|[A-Za-z][A-Za-z0-9_]*(?:\[[^\]\n]+\])?)(?:\s*(?:<=|>=|≤|≥|<|>)\s*(?:[+-]?\d+(?:\.\d+)?(?:\s*\*\s*10\^?\d+)?|[A-Za-z][A-Za-z0-9_]*))?/g,
      (math) => `$${normalizeLatexBody(math)}$`);
  result = protectedMath.restore(result);
  return result.replace(MATH_TOKEN, (_, math) => `$${normalizeLatexBody(math)}$`).replace(/ {2,}/g, " ").trim();
}

function normalizeProse(lines) {
  const paragraphs = [];
  let paragraph = "";
  const flush = () => {
    if (paragraph.trim()) paragraphs.push(normalizeTemplateMathNotation(paragraph.trim()));
    paragraph = "";
  };
  for (const sourceLine of lines) {
    const line = String(sourceLine || "").replace(/[\u00a0\u3000]/g, " ").replace(/\t/g, " ").trim();
    if (!line) { flush(); continue; }
    if (/^(?:[-*•]\s+|\d+[)）.]\s*)/.test(line) || STRUCTURED_PROSE_LINE.test(line) || looksLikeMath(line)) {
      flush();
      const item = line.replace(/^[-*•]\s+/, "• ").replace(/^(\d+)[)）]\s*/, "$1. ");
      paragraphs.push(normalizeTemplateMathNotation(item));
      continue;
    }
    paragraph = paragraph ? `${paragraph}${/[A-Za-z0-9)]$/.test(paragraph.at(-1)) && /^[A-Za-z0-9($]/.test(line) ? " " : ""}${line}` : line;
  }
  flush();
  return paragraphs.join("\n");
}

function normalizeConstraints(lines) {
  return lines
    .flatMap((line) => String(line || "").split(/\n|[；;]/))
    .map((line) => line.trim().replace(/^(?:[-*•]\s+)/, ""))
    .filter(Boolean)
    .map((line) => {
      if (looksLikeMath(line)) return `• $${normalizeLatexBody(line.replace(/^\$|\$$/g, ""))}$`;
      return `• ${normalizeTemplateMathNotation(line)}`;
    })
    .join("\n");
}

export function parseTemplateSummary(value) {
  const source = String(value || "").replace(/\r\n?/g, "\n").trim();
  if (!source) return [];
  const sections = [];
  let active = null;
  for (const sourceLine of source.split("\n")) {
    for (const line of splitInlineHeadings(sourceLine)) {
      const matched = matchHeading(line);
      if (matched) {
        active = { heading: matched.heading, lines: matched.content ? [matched.content] : [] };
        sections.push(active);
      } else {
        if (!active) {
          active = { heading: "题目大意", lines: [] };
          sections.push(active);
        }
        active.lines.push(line);
      }
    }
  }
  return sections
    .map((section) => ({
      heading: section.heading,
      content: SAMPLE_SECTIONS.has(section.heading)
        ? section.lines.join("\n").trimEnd()
        : section.heading === "数据范围"
          ? normalizeConstraints(section.lines)
          : normalizeProse(section.lines),
      kind: SAMPLE_SECTIONS.has(section.heading) ? "code" : section.heading === "数据范围" ? "constraints" : "prose",
    }))
    .filter((section) => section.content);
}

export function optimizeTemplateSummaryFormat(value) {
  const source = String(value || "").replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!source) return "";
  const grouped = new Map(TEMPLATE_SUMMARY_ORDER.map((heading) => [heading, []]));
  for (const section of parseTemplateSummary(source)) grouped.get(section.heading)?.push(section.content);
  return TEMPLATE_SUMMARY_ORDER
    .map((heading) => {
      const content = grouped.get(heading).filter(Boolean).join("\n");
      return content ? `【${heading}】\n${content}` : "";
    })
    .filter(Boolean)
    .join("\n\n")
    .trim();
}
