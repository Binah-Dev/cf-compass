const MATH_TOKEN = /\$([^$\n]+)\$/g;
const SUPERSCRIPT = new Map([..."⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻"].map((char, index) => [char, "0123456789+-"[index]]));
const SUBSCRIPT = new Map([..."₀₁₂₃₄₅₆₇₈₉ᵢⱼₖₙₘ"].map((char, index) => [char, ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "i", "j", "k", "n", "m"][index]]));
const BARE_LATEX_COMMAND = /\\(?:frac|dfrac|tfrac|sqrt|sum|prod|min|max|gcd|log|ln|binom|left|right)(?=[_{(\s]|$)/;

function translateScript(characters, alphabet) {
  return [...characters].map((char) => alphabet.get(char)).join("");
}

export function normalizeLatexBody(value) {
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
    .replace(/([A-Za-z0-9}])([₀₁₂₃₄₅₆₇₈₉ᵢⱼₖₙₘ]+)/g, (_, base, digits) => `${base}_{${translateScript(digits, SUBSCRIPT)}}`)
    .replace(/([A-Za-z0-9}])([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g, (_, base, digits) => `${base}^{${translateScript(digits, SUPERSCRIPT)}}`)
    .replace(/\^(?!\{)([+-]?\d+)/g, "^{$1}")
    .replace(/(?<!\\)\b(log|ln|min|max|gcd)\b/g, "\\$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function protectDelimitedMath(value, marker = "\uE000") {
  const tokens = [];
  const text = String(value || "")
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, math) => `$${math.trim()}$`)
    .replace(/\\\((.*?)\\\)/g, (_, math) => `$${math.trim()}$`)
    .replace(MATH_TOKEN, (match) => `${marker}${tokens.push(match) - 1}\uE001`);
  const tokenPattern = new RegExp(`${marker}(\\d+)\\uE001`, "g");
  return { text, restore: (result) => String(result).replace(tokenPattern, (_, index) => tokens[Number(index)] || "") };
}

// A bare LaTeX fragment is accepted only when every brace is balanced. This
// deliberately leaves incomplete pasted formulas untouched instead of guessing.
function wrapBareLatex(value) {
  let result = "";
  for (let cursor = 0; cursor < value.length;) {
    if (value[cursor] !== "\\" || !BARE_LATEX_COMMAND.test(value.slice(cursor))) {
      result += value[cursor++];
      continue;
    }
    let end = cursor;
    let depth = 0;
    let sawBrace = false;
    while (end < value.length) {
      const char = value[end];
      if (char === "{") { depth += 1; sawBrace = true; }
      if (char === "}") { depth -= 1; if (depth < 0) break; }
      const next = value[end + 1];
      if (sawBrace && depth === 0 && (next === undefined || /[，。；、!?！？\n]/.test(next))) { end += 1; break; }
      if (/\n/.test(char) || end - cursor > 500) break;
      end += 1;
    }
    const fragment = value.slice(cursor, end);
    if (sawBrace && depth === 0 && fragment.length > 1) {
      result += `$${normalizeLatexBody(fragment.trim())}$`;
      cursor = end;
    } else {
      result += value[cursor++];
    }
  }
  return result;
}

function protectMalformedLatex(value) {
  const tokens = [];
  const text = String(value).replace(/\\(?:frac|dfrac|tfrac|sqrt|sum|prod|binom)\b[^，。；!?！？\n]*/g, (fragment) => {
    const depth = [...fragment].reduce((count, char) => count + (char === "{" ? 1 : char === "}" ? -1 : 0), 0);
    return depth === 0 ? fragment : `\uE003${tokens.push(fragment) - 1}\uE001`;
  });
  return { text, restore: (result) => String(result).replace(/\uE003(\d+)\uE001/g, (_, index) => tokens[Number(index)] || "") };
}

function protectComplexity(value) {
  const tokens = [];
  const text = String(value).replace(/\bO\s*\(([^)\n]+)\)/g, (_, body) => `\uE004${tokens.push(`$O(${normalizeLatexBody(body)})$`) - 1}\uE001`);
  return { text, restore: (result) => String(result).replace(/\uE004(\d+)\uE001/g, (_, index) => tokens[Number(index)] || "") };
}

export function looksLikeMath(value) {
  const text = String(value || "").trim();
  if (!text || /[。！？；]/.test(text)) return false;
  const count = (text.match(/[A-Za-z0-9_^[\]{}()+\-*/<>=≤≥≠×⁰¹²³⁴⁵⁶⁷⁸⁹₀₁₂₃₄₅₆₇₈₉]/g) || []).length;
  return count >= 3 && count / text.length >= 0.55 && /(?:<=|>=|[≤≥=<>^_⁰¹²³⁴⁵⁶⁷⁸⁹]|O\s*\()/.test(text);
}

export function normalizeTemplateMathNotation(value) {
  const protectedMath = protectDelimitedMath(value);
  const protectedMalformed = protectMalformedLatex(protectedMath.text);
  const protectedComplexityMath = protectComplexity(protectedMalformed.text);
  const protectedBareLatex = protectDelimitedMath(wrapBareLatex(protectedComplexityMath.text), "\uE002");
  let result = protectedBareLatex.text
    .replace(/(?<![A-Za-z0-9_$])([A-Za-z][A-Za-z0-9]*_(?:\{[^}\n]+\}|[A-Za-z0-9]+))(?![A-Za-z0-9_$])/g, (_, math) => `$${normalizeLatexBody(math)}$`)
    .replace(/([A-Za-z0-9]+)([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g, (_, base, power) => `$${base}^{${translateScript(power, SUPERSCRIPT)}}$`)
    .replace(/([A-Za-z])([₀₁₂₃₄₅₆₇₈₉ᵢⱼₖₙₘ]+)/g, (_, base, subscript) => `$${base}_{${translateScript(subscript, SUBSCRIPT)}}$`)
    .replace(/(?<![$\w])([A-Za-z0-9]+\^[+-]?\d+)(?![$\w])/g, (_, math) => `$${normalizeLatexBody(math)}$`)
    .replace(/(?:[+-]?\d+(?:,\d{3})*|[A-Za-z][A-Za-z0-9_]*(?:\[[^\]\n]+\])?)\s*(?:<=|>=|≤|≥|<|>)\s*(?:[+-]?\d+(?:,\d{3})*(?:\.\d+)?|[A-Za-z][A-Za-z0-9_]*(?:\[[^\]\n]+\])?)(?:\s*(?:<=|>=|≤|≥|<|>)\s*(?:[+-]?\d+(?:,\d{3})*(?:\.\d+)?(?:\s*\*\s*10\^?\d+)?|[A-Za-z][A-Za-z0-9_]*(?:\([^）)\n]+\))?))?/g,
      (math) => `$${normalizeLatexBody(math)}$`);
  result = protectedMath.restore(protectedMalformed.restore(protectedComplexityMath.restore(protectedBareLatex.restore(result))));
  return result.replace(MATH_TOKEN, (_, math) => `$${normalizeLatexBody(math)}$`).replace(/ {2,}/g, " ").trim();
}
