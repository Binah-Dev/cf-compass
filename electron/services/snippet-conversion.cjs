const MAX_SNIPPET_LENGTH = 100_000;
const MAX_NESTING_DEPTH = 64;

function assertBodyLength(body) {
  const value = String(body ?? "");
  if (value.length > MAX_SNIPPET_LENGTH) {
    throw new RangeError(`模板正文不能超过 ${MAX_SNIPPET_LENGTH} 个字符`);
  }
  return value;
}

function previewValue(value) {
  const safeValue = value.length <= 100 ? value : `${value.slice(0, 97)}…`;
  return JSON.stringify(safeValue);
}

function escapeSnippetBody(body) {
  return assertBodyLength(body).replace(/[\\$]/g, "\\$&");
}

function findExpressionEnd(source, start) {
  let depth = 1;
  for (let index = start + 2; index < source.length; index += 1) {
    const character = source[index];
    if (character === "\\") {
      index += 1;
      continue;
    }
    if (character === "$" && source[index + 1] === "{") {
      depth += 1;
      if (depth > MAX_NESTING_DEPTH) return -1;
      index += 1;
      continue;
    }
    if (character === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function parseChoiceList(source) {
  const choices = [];
  let choice = "";
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === "\\" && index + 1 < source.length) {
      const escaped = source[index + 1];
      if (["\\", ",", "|", "}"].includes(escaped)) {
        choice += escaped;
        index += 1;
        continue;
      }
      choice += character;
      continue;
    }
    if (character === ",") {
      choices.push(choice);
      choice = "";
    } else {
      choice += character;
    }
  }
  choices.push(choice);
  return choices;
}

function expandSnippetBody(body) {
  const source = assertBodyLength(body);
  const warnings = new Set();
  const tabStops = new Map();
  let expandedTooLarge = false;

  function warning(message) {
    warnings.add(message);
  }

  function append(output, value) {
    if (expandedTooLarge) return output;
    if (output.length + value.length > MAX_SNIPPET_LENGTH) {
      expandedTooLarge = true;
      return output;
    }
    return output + value;
  }

  function expandText(text, depth = 0) {
    if (depth > MAX_NESTING_DEPTH) {
      warning("片段默认值的嵌套层数过多，超出的表达式已保留原文，请检查后再复制。");
      return text;
    }

    let output = "";
    for (let index = 0; index < text.length;) {
      if (expandedTooLarge) break;
      const character = text[index];
      if (character === "\\" && index + 1 < text.length) {
        const escaped = text[index + 1];
        if (["\\", "$", "}"].includes(escaped)) {
          output = append(output, escaped);
          index += 2;
          continue;
        }
        output = append(output, character);
        index += 1;
        continue;
      }

      if (character !== "$") {
        output = append(output, character);
        index += 1;
        continue;
      }

      if (text[index + 1] === "{") {
        const end = findExpressionEnd(text, index);
        if (end < 0) {
          warning("发现无法解析的 VS Code 模板表达式，已原样保留。请检查后再复制。");
          output = append(output, text.slice(index));
          break;
        }
        const raw = text.slice(index, end + 1);
        const expression = text.slice(index + 2, end);
        const expanded = expandExpression(expression, raw, depth + 1);
        output = append(output, expanded);
        index = end + 1;
        continue;
      }

      const digits = text.slice(index + 1).match(/^\d+/)?.[0];
      if (digits) {
        const next = index + digits.length + 1;
        output = append(output, resolveTabStop(digits, "", false));
        index = next;
        continue;
      }

      const variableName = text.slice(index + 1).match(/^[A-Za-z_][A-Za-z0-9_]*/)?.[0];
      if (variableName) {
        const raw = "$" + variableName;
        output = append(output, expandExpression(variableName, raw, depth + 1));
        index += raw.length;
        continue;
      }

      output = append(output, character);
      index += 1;
    }
    return output;
  }

  function resolveTabStop(number, value, declaresValue) {
    if (!tabStops.has(number)) {
      const initialValue = declaresValue ? value : "";
      tabStops.set(number, initialValue);
      warning(`VS Code 占位符 $${number} 在源码中替换为默认值 ${previewValue(initialValue)}，请确认并补齐需要的内容。`);
    } else if (declaresValue) {
      warning(`重复占位符 $${number} 沿用首次出现的默认值 ${previewValue(tabStops.get(number))}，后续默认值已忽略。`);
    }
    return tabStops.get(number);
  }

  function expandExpression(expression, raw, depth) {
    const tabStop = expression.match(/^(\d+)([\s\S]*)$/);
    if (tabStop) {
      const [, number, suffix] = tabStop;
      if (!suffix) return resolveTabStop(number, "", false);

      if (suffix.startsWith(":")) {
        const defaultValue = expandText(suffix.slice(1), depth);
        return resolveTabStop(number, defaultValue, true);
      }

      if (suffix.startsWith("|") && suffix.endsWith("|")) {
        const choices = parseChoiceList(suffix.slice(1, -1));
        if (!choices.length) {
          warning("发现空的 VS Code 选项列表，已保留原表达式。请检查后再复制。");
          return raw;
        }
        warning(`VS Code 选项列表默认采用第一项 ${previewValue(choices[0])} 作为源码初始值，请确认是否符合预期。`);
        return resolveTabStop(number, choices[0], true);
      }

      if (suffix.startsWith("/")) {
        warning("VS Code 输入停靠位包含正则转换，源码预览保留了原表达式，请手动核对或编辑。");
        return raw;
      }

      warning("发现无法解析的 VS Code 模板表达式，已原样保留。请检查后再复制。");
      return raw;
    }

    const variable = expression.match(/^([A-Za-z_][A-Za-z0-9_]*)([\s\S]*)$/);
    if (!variable) {
      warning("发现无法解析的 VS Code 模板表达式，已原样保留。请检查后再复制。");
      return raw;
    }

    const [, name, suffix] = variable;
    if (!suffix) {
      warning(`变量 ${name} 的值取决于 VS Code 环境，源码预览保留了原表达式，请手动核对或编辑。`);
      return raw;
    }

    if (suffix.startsWith(":")) {
      const defaultValue = expandText(suffix.slice(1), depth);
      warning(`变量 ${name} 的值取决于 VS Code 环境，源码预览采用默认值 ${previewValue(defaultValue)}，请手动核对。`);
      return defaultValue;
    }

    if (suffix.startsWith("/")) {
      warning(`变量 ${name} 包含正则转换，源码预览保留了原表达式，请手动核对或编辑。`);
      return raw;
    }

    warning("发现无法解析的 VS Code 模板表达式，已原样保留。请检查后再复制。");
    return raw;
  }

  let expanded = expandText(source);
  if (expandedTooLarge || expanded.length > MAX_SNIPPET_LENGTH) {
    warning("模板展开后超过源码模板的长度限制，已显示原始模板内容。请精简后再复制。");
    expanded = source;
  }

  return { body: expanded, warnings: [...warnings] };
}

module.exports = { escapeSnippetBody, expandSnippetBody };
