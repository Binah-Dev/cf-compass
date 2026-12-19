const fs = require("node:fs/promises");
const path = require("node:path");
const { constants: fsConstants } = require("node:fs");
const { createHash, randomUUID } = require("node:crypto");

const SOURCE_EXTENSIONS = new Set([
  ".cpp", ".cc", ".cxx", ".c", ".h", ".hpp", ".py", ".java", ".rs", ".go", ".js", ".ts",
]);
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_BODY_LENGTH = 100_000;

function algorithmFileStamp(stats) {
  return `${stats.dev}:${stats.ino}:${stats.size}:${stats.mtimeMs}:${stats.ctimeMs}`;
}

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return Boolean(relative) && !path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`);
}

async function resolveRoot(rootValue) {
  if (typeof rootValue !== "string" || !path.isAbsolute(rootValue)) {
    throw new Error("算法源码目录无效");
  }
  const root = path.resolve(rootValue);
  const realRoot = await fs.realpath(root);
  if (!(await fs.stat(realRoot)).isDirectory()) throw new Error("算法源码路径不是文件夹");
  return { root, realRoot };
}

async function resolveTemplate(rootValue, relativePathValue) {
  if (typeof relativePathValue !== "string" || !relativePathValue || relativePathValue.includes("\0")) {
    throw new Error("算法源码路径无效");
  }
  const relativePath = relativePathValue.replace(/\\/g, "/");
  const segments = relativePath.split("/");
  if (path.isAbsolute(relativePath) || path.win32.isAbsolute(relativePath) || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("算法源码路径不安全");
  }
  const extension = path.extname(relativePath).toLowerCase();
  if (!SOURCE_EXTENSIONS.has(extension)) throw new Error("不支持该算法源码文件类型");
  const { root, realRoot } = await resolveRoot(rootValue);
  const filePath = path.resolve(root, ...segments);
  const realFilePath = path.resolve(realRoot, ...segments);
  if (!isWithin(root, filePath) || !isWithin(realRoot, realFilePath)) throw new Error("算法源码路径不安全");

  let currentPath = realRoot;
  for (const [index, segment] of segments.entries()) {
    currentPath = path.join(currentPath, segment);
    const stats = await fs.lstat(currentPath);
    if (stats.isSymbolicLink()) throw new Error("算法源码路径不能包含符号链接");
    if (index < segments.length - 1 && !stats.isDirectory()) throw new Error("算法源码上级路径不是文件夹");
    if (index === segments.length - 1 && !stats.isFile()) throw new Error("算法源码必须是普通文件");
  }
  const resolvedFilePath = await fs.realpath(realFilePath);
  if (!isWithin(realRoot, resolvedFilePath)) throw new Error("算法源码路径不安全");
  return { root, realRoot, relativePath, filePath, realFilePath, extension };
}

async function readSnapshot(root, relativePath) {
  const target = await resolveTemplate(root, relativePath);
  const handle = await fs.open(target.realFilePath, "r");
  let stats;
  let content;
  try {
    stats = await handle.stat();
    if (!stats.isFile()) throw new Error("算法源码必须是普通文件");
    if (stats.size > MAX_FILE_BYTES) throw new Error("算法源码超过 2 MB，无法在管理器中编辑");
    content = await handle.readFile();
    if (content.length > MAX_FILE_BYTES) throw new Error("算法源码超过 2 MB，无法在管理器中编辑");
  } finally {
    await handle.close();
  }
  await resolveTemplate(root, relativePath);
  const source = content.toString("utf8");
  if (!Buffer.from(source, "utf8").equals(content)) throw new Error("算法源码需要使用 UTF-8 编码才能在管理器中编辑");
  const hasBom = source.startsWith("\uFEFF");
  return {
    ...target,
    content,
    source,
    hasBom,
    crlf: source.includes("\r\n"),
    mode: stats.mode,
    fileStamp: algorithmFileStamp(stats),
    revision: createHash("sha256").update(content).digest("hex"),
    body: (hasBom ? source.slice(1) : source).replace(/\r\n/g, "\n"),
  };
}

function publicTemplate(snapshot) {
  const filename = path.basename(snapshot.filePath);
  return {
    relativePath: snapshot.relativePath,
    filePath: snapshot.filePath,
    filename,
    name: filename.slice(0, -snapshot.extension.length),
    body: snapshot.body,
    extension: snapshot.extension,
    revision: snapshot.revision,
    fileStamp: snapshot.fileStamp,
  };
}

function requireRevision(locator, snapshot) {
  if (typeof locator?.revision !== "string" || !/^[a-f\d]{64}$/.test(locator.revision) || locator.revision !== snapshot.revision) {
    throw new Error("算法源码已发生变化，请重新打开模板后重试");
  }
}

function normalizeBody(input) {
  if (typeof input?.body !== "string" || input.body.length > MAX_BODY_LENGTH) {
    throw new Error("代码正文不能超过 100,000 个字符");
  }
  return input.body.replace(/\r\n/g, "\n");
}

async function readAlgorithmTemplate(root, relativePath) {
  return publicTemplate(await readSnapshot(root, relativePath));
}

async function resolveAlgorithmTemplatePath(root, relativePath) {
  const target = await resolveTemplate(root, relativePath);
  return {
    relativePath: target.relativePath,
    filePath: target.filePath,
    realFilePath: target.realFilePath,
    extension: target.extension,
  };
}

async function updateAlgorithmTemplate(root, locator, input) {
  const body = normalizeBody(input);
  const original = await readSnapshot(root, locator?.relativePath);
  requireRevision(locator, original);
  const output = `${original.hasBom ? "\uFEFF" : ""}${original.crlf ? body.replace(/\n/g, "\r\n") : body}`;
  const temporaryPath = `${original.realFilePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporaryPath, output, { encoding: "utf8", flag: "wx", mode: original.mode });
    const current = await readSnapshot(root, locator.relativePath);
    requireRevision(locator, current);
    await fs.rename(temporaryPath, original.realFilePath);
  } finally {
    await fs.unlink(temporaryPath).catch(() => undefined);
  }
  // A later read could pick up another editor's changes as our own saved version.
  return publicTemplate({
    ...original,
    body,
    fileStamp: undefined,
    revision: createHash("sha256").update(output).digest("hex"),
  });
}

async function createAlgorithmTemplate(rootValue, input) {
  const filename = input?.filename;
  const invalidName = typeof filename !== "string" || !filename || filename.length > 240 || filename.startsWith(".") || /[<>:"/\\|?*\u0000-\u001f]/.test(filename) || /[.\s]$/.test(filename);
  if (invalidName || /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(filename)) {
    throw new Error("文件名无效，请使用不含路径和特殊字符的普通文件名");
  }
  if (!SOURCE_EXTENSIONS.has(path.extname(filename).toLowerCase())) throw new Error("不支持该算法源码文件类型");
  const body = normalizeBody(input);
  if (typeof rootValue !== "string" || !path.isAbsolute(rootValue)) throw new Error("算法源码目录无效");
  await fs.mkdir(rootValue, { recursive: true });
  const { realRoot } = await resolveRoot(rootValue);
  const filePath = path.join(realRoot, filename);
  try {
    await fs.writeFile(filePath, body, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (error?.code === "EEXIST") throw new Error(`已存在名为“${filename}”的算法源码，请更换文件名`);
    throw error;
  }
  return readAlgorithmTemplate(rootValue, filename);
}

async function moveStagedTemplateToRecovery(stagedPath, originalPath) {
  const extension = path.extname(originalPath);
  const filename = path.basename(originalPath, extension);
  const recoveryPath = path.join(
    path.dirname(originalPath),
    filename + ".cf-compass-recovered-" + randomUUID() + extension,
  );
  await fs.rename(stagedPath, recoveryPath);
  return recoveryPath;
}

async function restoreStagedTemplate(stagedPath, originalPath, mode = 0o666) {
  try {
    await fs.link(stagedPath, originalPath);
    await fs.unlink(stagedPath).catch(() => undefined);
    return null;
  } catch (linkError) {
    if (linkError?.code !== "EEXIST") {
      try {
        await fs.copyFile(stagedPath, originalPath, fsConstants.COPYFILE_EXCL);
        await fs.chmod(originalPath, mode & 0o777).catch(() => undefined);
        await fs.unlink(stagedPath).catch(() => undefined);
        return null;
      } catch (copyError) {
        if (copyError?.code !== "EEXIST") throw copyError;
      }
    }
    return moveStagedTemplateToRecovery(stagedPath, originalPath);
  }
}

async function deleteAlgorithmTemplate(root, locator, { remove = fs.unlink } = {}) {
  const original = await readSnapshot(root, locator?.relativePath);
  requireRevision(locator, original);
  const stagingDirectory = await fs.mkdtemp(
    path.join(path.dirname(original.realFilePath), ".cf-compass-delete-"),
  );
  const stagedPath = path.join(stagingDirectory, path.basename(original.realFilePath));
  let staged = false;
  try {
    await fs.rename(original.realFilePath, stagedPath);
    staged = true;
    const stagedSnapshot = await readSnapshot(stagingDirectory, path.basename(stagedPath));
    requireRevision(locator, stagedSnapshot);
    await remove(stagedSnapshot.realFilePath);
  } catch (error) {
    if (staged) {
      const stagedExists = await fs.access(stagedPath).then(() => true).catch(() => false);
      if (stagedExists) {
        const recoveryPath = await restoreStagedTemplate(stagedPath, original.realFilePath, original.mode);
        if (recoveryPath) {
          error.message = error.message + "。冲突版本已保存在 " + recoveryPath;
        }
      }
    }
    throw error;
  } finally {
    await fs.rmdir(stagingDirectory).catch(() => undefined);
  }
  return publicTemplate(original);
}

async function recoverStagedTemplateDeletes(rootValue) {
  let root;
  try {
    ({ realRoot: root } = await resolveRoot(rootValue));
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }

  const recoveredPaths = [];

  async function recoverStagingDirectory(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      const stagedPath = path.join(directory, entry.name);
      const stats = await fs.lstat(stagedPath);
      if (stats.isSymbolicLink() || !stats.isFile()) continue;
      const originalPath = path.join(path.dirname(directory), entry.name);
      if (!isWithin(root, originalPath)) continue;
      const recoveryPath = await restoreStagedTemplate(stagedPath, originalPath, stats.mode);
      recoveredPaths.push(recoveryPath || originalPath);
    }
    await fs.rmdir(directory).catch(() => undefined);
  }

  async function walk(directory) {
    const entries = await fs.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === "node_modules") continue;
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".") && !entry.name.startsWith(".cf-compass-delete-")) continue;
      const childPath = path.join(directory, entry.name);
      const stats = await fs.lstat(childPath).catch(() => null);
      if (!stats?.isDirectory() || stats.isSymbolicLink()) continue;
      const realPath = await fs.realpath(childPath).catch(() => "");
      if (!realPath || !isWithin(root, realPath)) continue;
      if (entry.name.startsWith(".cf-compass-delete-")) {
        await recoverStagingDirectory(realPath);
      } else {
        await walk(realPath);
      }
    }
  }

  await walk(root);
  return recoveredPaths;
}

module.exports = {
  algorithmFileStamp,
  resolveAlgorithmTemplatePath,
  recoverStagedTemplateDeletes,
  readAlgorithmTemplate,
  updateAlgorithmTemplate,
  createAlgorithmTemplate,
  deleteAlgorithmTemplate,
};
