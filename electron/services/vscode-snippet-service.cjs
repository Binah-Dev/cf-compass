const fs = require("node:fs/promises");
const path = require("node:path");
const { isUtf8 } = require("node:buffer");
const { createHash, randomUUID } = require("node:crypto");
const { applyEdits, getNodeValue, modify, parseTree, printParseErrorCode } = require("jsonc-parser");

const SUPPORTED_EXTENSIONS = new Set([".json", ".code-snippets"]);
const OUTPUT_FILE_NAME = "cf-compass.code-snippets";
const MAX_FILES = 500;
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const MAX_SNIPPET_NAME_LENGTH = 100;
const MAX_PREFIX_LENGTH = 100;
const MAX_SCOPE_COUNT = 20;
const MAX_SCOPE_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_BODY_LENGTH = 100_000;
const FORMATTING_OPTIONS = { insertSpaces: true, tabSize: 2, eol: "\n", insertFinalNewline: true };

const LANGUAGE_LABELS = {
  c: "C",
  cpp: "C++",
  csharp: "C#",
  go: "Go",
  java: "Java",
  javascript: "JavaScript",
  javascriptreact: "JavaScript React",
  kotlin: "Kotlin",
  python: "Python",
  rust: "Rust",
  typescript: "TypeScript",
  typescriptreact: "TypeScript React",
};

function stringList(value) {
  if (typeof value === "string") return value.trim() ? [value] : [];
  if (!Array.isArray(value)) return [];
  return value.filter((item) => typeof item === "string" && item.trim());
}

function languageLabel(languageId) {
  return LANGUAGE_LABELS[languageId] || languageId;
}

function parseSnippetDocument(source) {
  const errors = [];
  const tree = parseTree(source, errors, { allowTrailingComma: true });
  if (errors.length) {
    const detail = printParseErrorCode(errors[0].error);
    throw new Error(`JSONC parse error: ${detail}`);
  }
  if (tree?.type !== "object") {
    throw new Error("Snippet file must contain a JSON object");
  }
  checkUniqueKeys(tree);
  return { tree, document: getNodeValue(tree) };
}

// Include fields the editor does not display, but keep sibling edits independent.
function snippetRevision(fileName, name, definition) {
  return createHash("sha256").update(JSON.stringify([fileName, name, definition])).digest("hex");
}

function snippetFromDefinition(fileName, name, definition) {
  if (!definition || typeof definition !== "object" || Array.isArray(definition)) return null;
  const body = typeof definition.body === "string"
    ? definition.body
    : Array.isArray(definition.body) && definition.body.every((line) => typeof line === "string")
      ? definition.body.join("\n")
      : null;
  if (!name.trim() || body === null) return null;
  const extension = path.extname(fileName).toLowerCase();
  const scopes = stringList(definition.scope)
    .flatMap((scope) => scope.split(","))
    .map((scope) => scope.trim())
    .filter(Boolean);
  const languageIds = extension === ".json" ? [fileName.slice(0, -extension.length).toLowerCase()] : scopes;
  return {
    id: JSON.stringify([fileName, name]),
    name,
    fileName,
    revision: snippetRevision(fileName, name, definition),
    prefixes: stringList(definition.prefix),
    isFileTemplate: definition.isFileTemplate === true,
    scopes,
    languageIds,
    languages: languageIds.map(languageLabel),
    description: typeof definition.description === "string" ? definition.description : "",
    body,
  };
}

function parseSnippetFile(source, fileName) {
  if (!SUPPORTED_EXTENSIONS.has(path.extname(fileName).toLowerCase())) return [];
  const { document } = parseSnippetDocument(source.replace(/^\uFEFF/, ""));
  return Object.entries(document)
    .map(([name, definition]) => snippetFromDefinition(fileName, name, definition))
    .filter(Boolean);
}

function resolveSnippetRoot(rootPath) {
  const requestedRoot = String(rootPath || "").trim();
  if (!path.isAbsolute(requestedRoot)) throw new Error("VS Code 模板目录无效");
  return path.resolve(requestedRoot);
}

function snippetFilePath(root, fileName) {
  if (typeof fileName !== "string" || /[\\/:\0]/.test(fileName) || fileName !== path.basename(fileName)
    || !SUPPORTED_EXTENSIONS.has(path.extname(fileName).toLowerCase())) {
    throw new Error("VS Code 模板文件路径无效");
  }
  return path.join(root, fileName);
}

function checkUniqueKeys(node) {
  if (node.type === "object") {
    const keys = new Set();
    for (const property of node.children || []) {
      const key = property.children[0].value;
      if (keys.has(key)) throw new Error("VS Code 模板文件存在重复键，请在 VS Code 中整理后重试");
      keys.add(key);
    }
  }
  for (const child of node.children || []) checkUniqueKeys(child);
}

function sameFileIdentity(first, second) {
  return first.dev === second.dev && (!first.ino || !second.ino || first.ino === second.ino);
}

function createReadLimitError(fileSize, maximumBytes) {
  const message = maximumBytes === MAX_FILE_BYTES
    ? "VS Code 模板文件超过 2 MB，无法安全更新"
    : "Remaining files were skipped after reaching the 32 MB total read limit";
  const error = new Error(message);
  error.code = "ERR_SNIPPET_READ_LIMIT";
  error.fileSize = fileSize;
  error.limit = maximumBytes;
  return error;
}

async function readSnippetBytes(filePath, maximumBytes = MAX_FILE_BYTES, expectedStats = null) {
  const handle = await fs.open(filePath, "r");
  let bytesRead = 0;
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) throw new Error("VS Code 模板文件必须是普通文件");
    if (expectedStats && !sameFileIdentity(expectedStats, stats)) {
      throw new Error("VS Code 模板文件在读取期间发生变化，请刷新列表后重试");
    }
    if (stats.size > maximumBytes) throw createReadLimitError(stats.size, maximumBytes);

    const chunks = [];
    while (bytesRead < stats.size) {
      const length = Math.min(64 * 1024, stats.size - bytesRead);
      const chunk = Buffer.allocUnsafe(length);
      const result = await handle.read(chunk, 0, length, bytesRead);
      if (result.bytesRead === 0) break;
      chunks.push(chunk.subarray(0, result.bytesRead));
      bytesRead += result.bytesRead;
    }

    const finalStats = await handle.stat();
    if (finalStats.size !== stats.size || bytesRead !== stats.size) {
      const error = new Error("VS Code 模板文件在读取期间发生变化，请刷新列表后重试");
      error.bytesRead = bytesRead;
      throw error;
    }
    const bytes = Buffer.concat(chunks, bytesRead);
    if (!isUtf8(bytes)) {
      const error = new Error("VS Code 模板文件需要使用 UTF-8 编码，请转换后重试");
      error.bytesRead = bytesRead;
      throw error;
    }
    return { bytes, stats: finalStats };
  } catch (error) {
    if (typeof error?.bytesRead !== "number") error.bytesRead = bytesRead;
    throw error;
  } finally {
    try {
      await handle.close();
    } catch (error) {
      if (typeof error?.bytesRead !== "number") error.bytesRead = bytesRead;
      throw error;
    }
  }
}

async function readSnippetSnapshot(targetPath, allowMissing, maximumBytes = MAX_FILE_BYTES) {
  try {
    const pathStats = await fs.lstat(targetPath);
    if (pathStats.isSymbolicLink() || !pathStats.isFile()) throw new Error("VS Code 模板文件必须是普通文件");
    const snapshot = await readSnippetBytes(targetPath, maximumBytes, pathStats);
    return snapshot;
  } catch (error) {
    if (!allowMissing || error?.code !== "ENOENT") throw error;
    return { bytes: null, stats: null };
  }
}

async function readSnippetDocument(root, fileName, allowMissing = false) {
  const targetPath = snippetFilePath(root, fileName);
  const { bytes, stats } = await readSnippetSnapshot(targetPath, allowMissing);
  const text = bytes?.toString("utf8") ?? "{}\n";
  const hasBom = text.startsWith("\uFEFF");
  const source = hasBom ? text.slice(1) : text;
  return { targetPath, bytes, source, hasBom, stats, ...parseSnippetDocument(source) };
}

function validateName(value) {
  const name = String(value || "").trim();
  if (name === "__proto__") throw new Error("该名称无法用作模板名称，请换一个名称");
  if (!name || name.length > MAX_SNIPPET_NAME_LENGTH) {
    throw new Error(`模板名称不能为空，且不能超过 ${MAX_SNIPPET_NAME_LENGTH} 个字符`);
  }
  return name;
}

function validatePrefixes(input, required = false) {
  const suppliedPrefixes = Object.hasOwn(input, "prefixes")
    ? input.prefixes
    : [String(input.prefix || "").trim()].filter(Boolean);
  if (!Array.isArray(suppliedPrefixes) || suppliedPrefixes.some((prefix) => typeof prefix !== "string"
    || !prefix.trim() || prefix.trim().length > MAX_PREFIX_LENGTH) || (required && !suppliedPrefixes.length)) {
    throw new Error(`触发词不能为空，且不能超过 ${MAX_PREFIX_LENGTH} 个字符`);
  }
  return suppliedPrefixes.map((prefix) => prefix.trim());
}

function validateBody(value) {
  const body = String(value || "").replace(/\r\n/g, "\n");
  if (!body.trim() || body.length > MAX_BODY_LENGTH) {
    throw new Error("代码正文不能为空，且不能超过 100,000 个字符");
  }
  return body;
}

function validateDescription(value) {
  const description = String(value || "").trim();
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    throw new Error(`说明不能超过 ${MAX_DESCRIPTION_LENGTH} 个字符`);
  }
  return description;
}

function validateScopes(value) {
  const scopes = stringList(value)
    .flatMap((scope) => scope.split(","))
    .map((scope) => scope.trim())
    .filter(Boolean);
  if (scopes.length > MAX_SCOPE_COUNT || scopes.some((scope) => scope.length > MAX_SCOPE_LENGTH)) {
    throw new Error(`语言范围最多填写 ${MAX_SCOPE_COUNT} 项，每项不超过 ${MAX_SCOPE_LENGTH} 个字符`);
  }
  return scopes;
}

async function saveSnippetDocument(snapshot, updatedSource) {
  const { targetPath, bytes, hasBom, stats } = snapshot;
  const output = `${hasBom ? "\uFEFF" : ""}${updatedSource}`;
  if (Buffer.byteLength(output, "utf8") > MAX_FILE_BYTES) {
    throw new Error("VS Code 模板文件保存后将超过 2 MB");
  }
  const temporaryPath = `${targetPath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, output, {
      encoding: "utf8", flag: "wx", ...(stats ? { mode: stats.mode & 0o777 } : {}),
    });
    // The final rename replaces the whole file, so compare all bytes, including comments and BOM.
    const current = await readSnippetSnapshot(targetPath, true);
    if (bytes ? !current.bytes?.equals(bytes) : current.bytes) {
      throw new Error("VS Code 模板文件在保存期间发生变化，请刷新列表后重试");
    }
    await fs.rename(temporaryPath, targetPath);
  } finally {
    await fs.unlink(temporaryPath).catch(() => undefined);
  }
  return targetPath;
}

async function createSnippetInDirectory(rootPath, input) {
  const root = resolveSnippetRoot(rootPath);
  const name = validateName(input?.name);
  const prefixes = validatePrefixes(input || {}, true);
  const description = validateDescription(input?.description);
  const body = validateBody(input?.body);
  const scopes = validateScopes(input?.scope);

  await fs.mkdir(root, { recursive: true });
  const rootStats = await fs.stat(root);
  if (!rootStats.isDirectory()) throw new Error("所选 VS Code 模板路径不是文件夹");
  const snapshot = await readSnippetDocument(root, OUTPUT_FILE_NAME, true);
  if (Object.hasOwn(snapshot.document, name)) {
    throw new Error(`已存在名为“${name}”的模板，请更换名称`);
  }
  const definition = {
    prefix: prefixes.length === 1 ? prefixes[0] : prefixes,
    body: body.split("\n"),
  };
  if (scopes.length) definition.scope = scopes.join(", ");
  if (description) definition.description = description;
  const updatedSource = applyEdits(snapshot.source, modify(snapshot.source, [name], definition, {
    formattingOptions: FORMATTING_OPTIONS,
  }));
  const filePath = await saveSnippetDocument(snapshot, updatedSource);
  return input?.includeRevision === true
    ? { filePath, revision: snippetRevision(OUTPUT_FILE_NAME, name, definition) }
    : filePath;
}

async function readSnippetEntry(rootPath, locator) {
  const root = resolveSnippetRoot(rootPath);
  const snapshot = await readSnippetDocument(root, locator?.fileName);
  const snippet = snippetFromDefinition(locator.fileName, locator.name, snapshot.document[locator.name]);
  if (!snippet) throw new Error("模板不存在，请刷新列表后重试");
  return { snapshot, snippet };
}

async function readSnippetInDirectory(rootPath, locator) {
  const { snippet } = await readSnippetEntry(rootPath, locator);
  return snippet;
}

async function readMutationSnapshot(rootPath, locator) {
  const { snapshot, snippet } = await readSnippetEntry(rootPath, locator);
  if (locator.revision !== snippet.revision) {
    throw new Error("VS Code 模板文件已发生变化，请刷新列表后重试");
  }
  return { snapshot, snippet };
}

async function updateSnippetInDirectory(rootPath, locator, input) {
  const { snapshot, snippet } = await readMutationSnapshot(rootPath, locator);
  const name = Object.hasOwn(input || {}, "name") ? validateName(input.name) : snippet.name;
  if (name !== snippet.name && Object.hasOwn(snapshot.document, name)) {
    throw new Error(`已存在名为“${name}”的模板，请更换名称`);
  }
  let source = snapshot.source;
  if (name !== snippet.name) {
    const nameNode = snapshot.tree.children.find((property) => property.children[0].value === snippet.name).children[0];
    source = applyEdits(source, [{ offset: nameNode.offset, length: nameNode.length, content: JSON.stringify(name) }]);
  }
  const changes = [];
  if (Object.hasOwn(input || {}, "prefixes") || Object.hasOwn(input || {}, "prefix")) {
    const prefixes = validatePrefixes(input);
    if (JSON.stringify(prefixes) !== JSON.stringify(snippet.prefixes)) {
      changes.push(["prefix", prefixes.length > 1 ? prefixes : prefixes[0]]);
    }
  }
  if (Object.hasOwn(input || {}, "body")) {
    const body = validateBody(input.body);
    if (body !== snippet.body) changes.push(["body", body.split("\n")]);
  }
  if (Object.hasOwn(input || {}, "description")) {
    const description = validateDescription(input.description);
    if (description !== snippet.description) changes.push(["description", description || undefined]);
  }
  if (Object.hasOwn(input || {}, "scope")) {
    const scopes = validateScopes(input.scope);
    if (JSON.stringify(scopes) !== JSON.stringify(snippet.scopes)) {
      changes.push(["scope", scopes.length ? scopes.join(", ") : undefined]);
    }
  }
  for (const [field, value] of changes) {
    source = applyEdits(source, modify(source, [name, field], value, { formattingOptions: FORMATTING_OPTIONS }));
  }
  const filePath = snapshot.targetPath;
  let saved = snippet;
  if (source !== snapshot.source) {
    if (input?.returnSnippet === true) {
      const { document } = parseSnippetDocument(source);
      saved = snippetFromDefinition(locator.fileName, name, document[name]);
    }
    await saveSnippetDocument(snapshot, source);
  }
  return input?.returnSnippet === true ? saved : filePath;
}

function findObjectComma(source, start, end) {
  let index = start;
  while (index < end) {
    if (source.startsWith("//", index)) {
      const lineEnd = source.indexOf("\n", index + 2);
      index = lineEnd < 0 || lineEnd >= end ? end : lineEnd + 1;
      continue;
    }
    if (source.startsWith("/*", index)) {
      const commentEnd = source.indexOf("*/", index + 2);
      index = commentEnd < 0 || commentEnd + 2 > end ? end : commentEnd + 2;
      continue;
    }
    if (source[index] === '"') {
      index += 1;
      while (index < end) {
        if (source[index] === "\\") index += 2;
        else if (source[index++] === '"') break;
      }
      continue;
    }
    if (source[index] === ",") return index;
    index += 1;
  }
  return -1;
}

async function deleteSnippetInDirectory(rootPath, locator) {
  const { snapshot, snippet } = await readMutationSnapshot(rootPath, locator);
  const properties = snapshot.tree.children;
  const propertyIndex = properties.findIndex((property) => property.children[0].value === snippet.name);
  const property = properties[propertyIndex];
  const keyNode = property.children[0];
  const valueNode = property.children[1];
  const propertyEnd = valueNode.offset + valueNode.length;
  const edits = [{ offset: keyNode.offset, length: propertyEnd - keyNode.offset, content: "" }];

  if (propertyIndex === 0 && properties.length > 1) {
    const nextProperty = properties[propertyIndex + 1];
    const nextStart = nextProperty.children[0].offset;
    const comma = findObjectComma(snapshot.source, propertyEnd, nextStart);
    if (comma < 0) throw new Error("无法安全删除该模板，请检查 VS Code 模板文件");
    edits.push({ offset: comma, length: 1, content: "" });
  } else if (propertyIndex > 0) {
    const previousValue = properties[propertyIndex - 1].children[1];
    const previousEnd = previousValue.offset + previousValue.length;
    const comma = findObjectComma(snapshot.source, previousEnd, keyNode.offset);
    if (comma < 0) throw new Error("无法安全删除该模板，请检查 VS Code 模板文件");
    edits.push({ offset: comma, length: 1, content: "" });
  } else {
    const objectEnd = snapshot.tree.offset + snapshot.tree.length - 1;
    const trailingComma = findObjectComma(snapshot.source, propertyEnd, objectEnd);
    if (trailingComma >= 0) edits.push({ offset: trailingComma, length: 1, content: "" });
  }

  return saveSnippetDocument(snapshot, applyEdits(snapshot.source, edits.sort((first, second) => first.offset - second.offset)));
}

async function scanSnippetDirectory(rootPath) {
  const root = path.resolve(rootPath);
  const rootStats = await fs.stat(root);
  if (!rootStats.isDirectory()) throw new Error("The selected path is not a folder");

  const entries = await fs.readdir(root, { withFileTypes: true });
  const files = entries
    .filter((entry) => entry.isFile() && SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase()))
    .sort((first, second) => first.name.localeCompare(second.name, "en"))
    .slice(0, MAX_FILES);
  const snippets = [];
  const errors = [];
  let totalBytes = 0;
  let sizeLimitReached = false;

  for (const entry of files) {
    const filePath = path.join(root, entry.name);
    const remainingBytes = MAX_TOTAL_BYTES - totalBytes;
    if (remainingBytes <= 0) {
      errors.push("Remaining files were skipped after reaching the 32 MB total read limit");
      sizeLimitReached = true;
      break;
    }
    const fileReadLimit = Math.min(MAX_FILE_BYTES, remainingBytes);
    try {
      const { bytes } = await readSnippetSnapshot(filePath, false, fileReadLimit);
      totalBytes += bytes.length;
      snippets.push(...parseSnippetFile(bytes.toString("utf8"), entry.name));
    } catch (error) {
      totalBytes += error?.bytesRead || 0;
      if (error?.code === "ERR_SNIPPET_READ_LIMIT") {
        if (error.fileSize > MAX_FILE_BYTES) {
          errors.push(`${entry.name}: file exceeds the 2 MB limit`);
          continue;
        }
        errors.push("Remaining files were skipped after reaching the 32 MB total read limit");
        sizeLimitReached = true;
        break;
      }
      errors.push(`${entry.name}: ${error.message || "could not be read"}`);
    }
  }

  snippets.sort((first, second) =>
    first.name.localeCompare(second.name, "en") || first.fileName.localeCompare(second.fileName, "en"),
  );

  return {
    root,
    exists: true,
    snippets,
    fileCount: files.length,
    total: snippets.length,
    errors,
    truncated: sizeLimitReached || entries.filter((entry) => entry.isFile() && SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())).length > MAX_FILES,
  };
}

module.exports = {
  createSnippetInDirectory,
  deleteSnippetInDirectory,
  parseSnippetFile,
  readSnippetInDirectory,
  scanSnippetDirectory,
  updateSnippetInDirectory,
};
