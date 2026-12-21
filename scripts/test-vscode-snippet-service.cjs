const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { parse } = require("jsonc-parser");
const {
  createSnippetInDirectory,
  deleteSnippetInDirectory,
  parseSnippetFile,
  readSnippetInDirectory,
  scanSnippetDirectory,
  updateSnippetInDirectory,
} = require("../electron/services/vscode-snippet-service.cjs");

test("parses language and global snippets from JSONC files", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));

  await fs.writeFile(path.join(root, "cpp.json"), `{
    // Language snippets can include comments.
    "Fast IO": {
      "prefix": ["fastio", "io"],
      "body": ["ios::sync_with_stdio(false);", "cin.tie(nullptr);", "$0"],
      "description": "Keep https:// links inside strings intact",
    },
    "Union Find": {
      "prefix": "dsu",
      "body": "int find(int x) { return parent[x] == x ? x : parent[x] = find(parent[x]); }",
    },
  }`);
  await fs.writeFile(path.join(root, "algorithms.code-snippets"), `{
    "Binary Search": {
      "prefix": ["lower", "bs"],
      "scope": "cpp, c",
      "body": ["int pos = lower_bound(a.begin(), a.end(), $1) - a.begin();", "$0"],
      "description": "Find the first value that is not less than the target",
    },
    "Typed Scope": {
      "prefix": "scope",
      "scope": ["rust", "cpp"],
      "body": "let value = $1;",
    },
    "Global Note": { "prefix": "note", "body": "\${TM_FILENAME}" },
  }`);

  const result = await scanSnippetDirectory(root);
  assert.equal(result.exists, true);
  assert.equal(result.fileCount, 2);
  assert.equal(result.total, 5);
  assert.equal(result.errors.length, 0);

  const fastIo = result.snippets.find((snippet) => snippet.name === "Fast IO");
  assert.deepEqual(fastIo.prefixes, ["fastio", "io"]);
  assert.deepEqual(fastIo.scopes, []);
  assert.deepEqual(fastIo.languages, ["C++"]);
  assert.equal(fastIo.description, "Keep https:// links inside strings intact");
  assert.equal(fastIo.body, "ios::sync_with_stdio(false);\ncin.tie(nullptr);\n$0");

  const binarySearch = result.snippets.find((snippet) => snippet.name === "Binary Search");
  assert.deepEqual(binarySearch.scopes, ["cpp", "c"]);
  assert.deepEqual(binarySearch.languages, ["C++", "C"]);
  assert.match(binarySearch.body, /\$1/);

  const typedScope = result.snippets.find((snippet) => snippet.name === "Typed Scope");
  assert.deepEqual(typedScope.scopes, ["rust", "cpp"]);
  assert.deepEqual(typedScope.languages, ["Rust", "C++"]);

  const globalNote = result.snippets.find((snippet) => snippet.name === "Global Note");
  assert.deepEqual(globalNote.languages, []);
  assert.equal(globalNote.body, "${TM_FILENAME}");

  assert.deepEqual(globalNote.prefixes, ["note"]);
});

test("reports a malformed snippet file and keeps valid files available", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.writeFile(path.join(root, "broken.code-snippets"), '{ "Broken": { "prefix": "x", ');
  await fs.writeFile(path.join(root, "python.json"), '{ "Print": { "prefix": "p", "body": "print($1)" } }');

  const result = await scanSnippetDirectory(root);
  assert.equal(result.total, 1);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /JSONC parse error/);
  assert.equal(result.snippets[0].name, "Print");
});

test("supports snippets without prefixes and ignores unsupported body shapes", () => {
  const snippets = parseSnippetFile(`\uFEFF{
    "Valid": { "prefix": "v", "body": ["one", "two"] },
    "File Template": { "isFileTemplate": true, "body": "\${1:filename}" },
    "Invalid Body": { "prefix": "bad", "body": ["ok", 1] },
  }`, "cpp.json");

  assert.equal(snippets.length, 2);
  assert.equal(snippets.find((snippet) => snippet.name === "Valid").body, "one\ntwo");
  const fileTemplate = snippets.find((snippet) => snippet.name === "File Template");
  assert.deepEqual(fileTemplate.prefixes, []);
  assert.equal(fileTemplate.isFileTemplate, true);
  assert.equal(fileTemplate.body, "${1:filename}");
});

test("limits the total bytes read from a snippet folder", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));

  const body = "x".repeat(2_000_000);
  for (let index = 0; index < 17; index += 1) {
    const name = `snippet-${String(index).padStart(2, "0")}.code-snippets`;
    await fs.writeFile(path.join(root, name), JSON.stringify({ Snippet: { body } }));
  }

  const result = await scanSnippetDirectory(root);
  assert.equal(result.total, 16);
  assert.equal(result.truncated, true);
  assert.match(result.errors[0], /32 MB total read limit/);
});

test("checks the opened file size before reading if it grows after the path stat", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const fileName = "cpp.json";
  const filePath = path.join(root, fileName);
  await fs.writeFile(filePath, JSON.stringify({ Template: { body: "small" } }));

  const originalLstat = fs.lstat;
  const originalOpen = fs.open;
  const originalWriteFile = fs.writeFile;
  const originalReadFile = fs.readFile;
  let fileGrew = false;
  let bytesRead = 0;
  context.mock.method(fs, "lstat", async (target, ...args) => {
    const stats = await originalLstat(target, ...args);
    if (target === filePath && !fileGrew) {
      fileGrew = true;
      await originalWriteFile(filePath, Buffer.alloc(2 * 1024 * 1024 + 1, 0x20));
    }
    return stats;
  });
  context.mock.method(fs, "readFile", async (target, ...args) => {
    const bytes = await originalReadFile(target, ...args);
    if (target === filePath) bytesRead += bytes.length;
    return bytes;
  });
  context.mock.method(fs, "open", async (target, ...args) => {
    const handle = await originalOpen(target, ...args);
    return {
      stat: (...statArgs) => handle.stat(...statArgs),
      read: async (...readArgs) => {
        const result = await handle.read(...readArgs);
        bytesRead += result.bytesRead;
        return result;
      },
      close: (...closeArgs) => handle.close(...closeArgs),
    };
  });

  await assert.rejects(
    readSnippetInDirectory(root, { fileName, name: "Template" }),
    (error) => error.code === "ERR_SNIPPET_READ_LIMIT" && error.fileSize > 2 * 1024 * 1024,
  );
  assert.equal(fileGrew, true);
  assert.equal(bytesRead, 0);
});

test("uses actual file sizes to enforce the aggregate read limit after a file grows", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));

  const body = "x".repeat(2_000_000);
  for (let index = 0; index < 16; index += 1) {
    const name = `snippet-${String(index).padStart(2, "0")}.code-snippets`;
    await fs.writeFile(path.join(root, name), JSON.stringify({ Snippet: { body } }));
  }
  const changingFile = path.join(root, "snippet-16.code-snippets");
  await fs.writeFile(changingFile, JSON.stringify({ Snippet: { body: "y".repeat(1_400_000) } }));

  const originalStat = fs.stat;
  const originalLstat = fs.lstat;
  const originalOpen = fs.open;
  const originalAppendFile = fs.appendFile;
  let fileGrew = false;
  let bytesRead = 0;
  const growAfterStat = async (stat, target, ...args) => {
    const stats = await stat(target, ...args);
    if (target === changingFile && !fileGrew) {
      fileGrew = true;
      await originalAppendFile(changingFile, "z".repeat(300_000));
    }
    return stats;
  };
  context.mock.method(fs, "stat", (...args) => growAfterStat(originalStat, ...args));
  context.mock.method(fs, "lstat", (...args) => growAfterStat(originalLstat, ...args));
  context.mock.method(fs, "open", async (target, ...args) => {
    const handle = await originalOpen(target, ...args);
    return {
      stat: (...statArgs) => handle.stat(...statArgs),
      read: async (...readArgs) => {
        const result = await handle.read(...readArgs);
        bytesRead += result.bytesRead;
        return result;
      },
      close: (...closeArgs) => handle.close(...closeArgs),
    };
  });

  const result = await scanSnippetDirectory(root);
  assert.equal(fileGrew, true);
  assert.equal(result.total, 16);
  assert.equal(result.truncated, true);
  assert.match(result.errors.at(-1), /32 MB total read limit/);
  assert.ok(bytesRead <= 32 * 1024 * 1024, `Read ${bytesRead} bytes beyond the configured total limit`);
});

test("creates a VS Code template without removing existing JSONC comments", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const targetPath = path.join(root, "cf-compass.code-snippets");
  const original = `\uFEFF{
    // Keep templates already managed by the user.
    "Existing": { "prefix": "old", "body": ["old"] },
  }`;
  await fs.writeFile(targetPath, original);

  const savedPath = await createSnippetInDirectory(root, {
    name: "Binary Search",
    prefix: "bs",
    scope: "cpp, python",
    description: "Lower bound helper",
    body: "auto position = lower_bound(values.begin(), values.end(), $1);\n$0",
  });

  assert.equal(savedPath, targetPath);
  const source = await fs.readFile(targetPath, "utf8");
  assert.ok(source.startsWith("\uFEFF"));
  assert.match(source, /Keep templates already managed by the user/);

  const result = await scanSnippetDirectory(root);
  const created = result.snippets.find((snippet) => snippet.name === "Binary Search");
  assert.deepEqual(created.prefixes, ["bs"]);
  assert.deepEqual(created.scopes, ["cpp", "python"]);
  assert.equal(created.description, "Lower bound helper");
  assert.equal(created.body, "auto position = lower_bound(values.begin(), values.end(), $1);\n$0");
  assert.deepEqual(created.languageIds, ["cpp", "python"]);

  await assert.rejects(
    createSnippetInDirectory(root, { name: "Binary Search", prefix: "new", body: "new" }),
    /已存在名为/,
  );
  await assert.rejects(
    createSnippetInDirectory(root, { name: "__proto__", prefix: "proto", body: "body" }),
    /无法用作模板名称/,
  );
  assert.equal(await fs.readFile(targetPath, "utf8"), source);
});

test("creates the default VS Code template directory when saving the first template", async (context) => {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(parent, { recursive: true, force: true }));
  const root = path.join(parent, "Code", "User", "snippets");

  const savedPath = await createSnippetInDirectory(root, {
    name: "C++ Starter",
    prefix: "cpp",
    scope: "cpp",
    body: "#include <bits/stdc++.h>\nusing namespace std;\n$0",
  });

  assert.equal(savedPath, path.join(root, "cf-compass.code-snippets"));
  const result = await scanSnippetDirectory(root);
  assert.equal(result.total, 1);
  assert.equal(result.snippets[0].prefixes[0], "cpp");
  assert.equal(result.snippets[0].body, "#include <bits/stdc++.h>\nusing namespace std;\n$0");
});

test("creation and reading agree on the revision, and external body edits block deletion", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));

  const created = await createSnippetInDirectory(root, {
    name: "Move Target",
    prefixes: ["move"],
    body: "literal $1 text",
    includeRevision: true,
  });
  const snapshot = await readSnippetInDirectory(root, { fileName: path.basename(created.filePath), name: "Move Target" });
  assert.equal(created.revision, snapshot.revision);

  const source = await fs.readFile(created.filePath, "utf8");
  await fs.writeFile(created.filePath, source.replace("literal $1 text", "external edit"));
  await assert.rejects(
    deleteSnippetInDirectory(root, { fileName: path.basename(created.filePath), name: "Move Target", revision: created.revision }),
    /已发生变化/,
  );
  assert.match(await fs.readFile(created.filePath, "utf8"), /external edit/);
});

test("reads and updates a VS Code template while preserving JSONC and unknown fields", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const fileName = "algorithms.code-snippets";
  const targetPath = path.join(root, fileName);
  await fs.writeFile(targetPath, `\uFEFF{
    // Keep the hand-written note during edits.
    "Template": {
      "prefix": ["old", "alias"],
      "body": ["old body"],
      "description": "old description",
      "scope": "cpp",
      "isFileTemplate": true,
      "customMetadata": { "owner": "me" },
    },
    "Other": { "body": "untouched" },
  }`);

  const original = await readSnippetInDirectory(root, { fileName, name: "Template" });
  assert.equal(original.fileName, fileName);
  assert.deepEqual(original.prefixes, ["old", "alias"]);
  assert.equal(original.revision.length, 64);

  assert.equal(await updateSnippetInDirectory(root, {
    fileName, name: original.name, revision: original.revision,
  }, {
    name: "Renamed Template",
    prefixes: ["new", "new alias"],
    scope: "python, cpp",
    description: "updated description",
    body: "line one\n$0",
  }), targetPath);

  const updatedSource = await fs.readFile(targetPath, "utf8");
  assert.ok(updatedSource.startsWith("\uFEFF"));
  assert.match(updatedSource, /Keep the hand-written note during edits/);
  const updated = await readSnippetInDirectory(root, { fileName, name: "Renamed Template" });
  assert.deepEqual(updated.prefixes, ["new", "new alias"]);
  assert.deepEqual(updated.scopes, ["python", "cpp"]);
  assert.equal(updated.description, "updated description");
  assert.equal(updated.body, "line one\n$0");
  const document = parse(updatedSource.replace(/^\uFEFF/, ""));
  assert.equal(document["Renamed Template"].isFileTemplate, true);
  assert.deepEqual(document["Renamed Template"].customMetadata, { owner: "me" });
  assert.equal(document.Other.body, "untouched");

  const withoutPrefix = await readSnippetInDirectory(root, { fileName, name: "Other" });
  await updateSnippetInDirectory(root, {
    fileName, name: withoutPrefix.name, revision: withoutPrefix.revision,
  }, { prefixes: [] });
  const noPrefixAfterEdit = await readSnippetInDirectory(root, { fileName, name: "Other" });
  assert.deepEqual(noPrefixAfterEdit.prefixes, []);
});

test("rejects stale, ambiguous, and out-of-folder snippet mutations without changing the source", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const fileName = "cpp.json";
  const targetPath = path.join(root, fileName);
  const original = `{
    "Template": { "body": ["original"], "custom": 7 },
    "Other": { "body": ["keep"] },
  }`;
  await fs.writeFile(targetPath, original);
  const entry = await readSnippetInDirectory(root, { fileName, name: "Template" });

  await fs.writeFile(targetPath, original.replace('"custom": 7', '"custom": 8'));
  const externallyChanged = await fs.readFile(targetPath, "utf8");
  await assert.rejects(
    updateSnippetInDirectory(root, { fileName, name: entry.name, revision: entry.revision }, { body: "edited" }),
    /文件已发生变化/,
  );
  await assert.rejects(
    deleteSnippetInDirectory(root, { fileName, name: entry.name, revision: entry.revision }),
    /文件已发生变化/,
  );
  await assert.rejects(
    readSnippetInDirectory(root, { fileName: "..\\outside\\cpp.json", name: "Template" }),
    /路径无效/,
  );
  assert.equal(await fs.readFile(targetPath, "utf8"), externallyChanged);

  await fs.writeFile(targetPath, `{"Template":{"body":"one"},"Template":{"body":"two"}}`);
  const duplicateSource = await fs.readFile(targetPath, "utf8");
  await assert.rejects(
    readSnippetInDirectory(root, { fileName, name: "Template" }),
    /重复键/,
  );
  assert.equal(await fs.readFile(targetPath, "utf8"), duplicateSource);
});

test("sibling changes keep drafts valid and multiple deletes can use the original scan", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const fileName = "cpp.json";
  const filePath = path.join(root, fileName);
  await fs.writeFile(filePath, `\uFEFF{
    "A": { "body": "alpha", "custom": true },
    "B": { "body": "beta" },
    "C": { "body": "gamma" },
    "D": { "body": "delta" },
  }`);
  const [a, b, c, d] = (await scanSnippetDirectory(root)).snippets;
  await fs.appendFile(filePath, "\n// external note\n");
  await updateSnippetInDirectory(root, b, { body: "saved B" });
  assert.equal((await readSnippetInDirectory(root, a)).revision, a.revision);
  const saved = await updateSnippetInDirectory(root, a, { name: "Renamed", body: "saved A", returnSnippet: true });
  const updated = await readSnippetInDirectory(root, { fileName, name: "Renamed" });
  assert.deepEqual(saved, updated);
  assert.deepEqual(await updateSnippetInDirectory(root, updated, { returnSnippet: true }), saved);
  await assert.rejects(deleteSnippetInDirectory(root, a), /模板不存在/);
  await assert.rejects(deleteSnippetInDirectory(root, b), /文件已发生变化/);
  await deleteSnippetInDirectory(root, c);
  await deleteSnippetInDirectory(root, d);
  const source = await fs.readFile(filePath, "utf8");
  assert.ok(source.startsWith("\uFEFF"));
  assert.match(source, /external note/);
  assert.deepEqual(parse(source.slice(1)), { Renamed: { body: ["saved A"], custom: true }, B: { body: ["saved B"] } });
});

test("invalid UTF-8 never replaces text in neighboring snippets", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const fileName = "cf-compass.code-snippets";
  const target = path.join(root, fileName);
  await fs.writeFile(target, '{"A":{"body":"test"}}');
  const entry = await readSnippetInDirectory(root, { fileName, name: "A" });
  const raw = Buffer.concat([
    Buffer.from('{"A":{"body":"test"},"B":{"body":"'),
    Buffer.from([0xd6, 0xd0, 0xce, 0xc4]), // GBK-encoded 中文
    Buffer.from('"}}'),
  ]);
  await fs.writeFile(target, raw);
  const result = await scanSnippetDirectory(root);
  assert.equal(result.total, 0);
  assert.match(result.errors[0], /UTF-8/);
  await assert.rejects(readSnippetInDirectory(root, entry), /UTF-8/);
  await assert.rejects(updateSnippetInDirectory(root, entry, { body: "edited" }), /UTF-8/);
  await assert.rejects(deleteSnippetInDirectory(root, entry), /UTF-8/);
  await assert.rejects(createSnippetInDirectory(root, { name: "C", prefix: "c", body: "new" }), /UTF-8/);
  assert.deepEqual(await fs.readFile(target), raw);
});

test("a concurrent change to any file bytes during a save blocks replacement", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const fileName = "cpp.json";
  const filePath = path.join(root, fileName);
  const original = '{"A":{"body":"original"}}';
  await fs.writeFile(filePath, original);
  const entry = await readSnippetInDirectory(root, { fileName, name: "A" });
  const writeFile = fs.writeFile;
  context.mock.method(fs, "writeFile", async (target, ...args) => {
    await writeFile(target, ...args);
    if (target.endsWith(".tmp")) await fs.appendFile(filePath, "\n// external edit");
  });
  await assert.rejects(updateSnippetInDirectory(root, entry, { body: "edited" }), /保存期间发生变化/);
  assert.equal(await fs.readFile(filePath, "utf8"), `${original}\n// external edit`);
  assert.deepEqual(await fs.readdir(root), [fileName]);
});

test("deletes a VS Code template without removing neighboring entries or JSONC comments", async (context) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-snippets-"));
  context.after(() => fs.rm(root, { recursive: true, force: true }));
  const fileName = "python.json";
  const targetPath = path.join(root, fileName);
  await fs.writeFile(targetPath, `{
    // This comment belongs to the file.
    "Remove": { "body": ["remove"] },
    "Keep": { "body": ["keep"] },
  }`);
  const entry = await readSnippetInDirectory(root, { fileName, name: "Remove" });
  assert.equal(await deleteSnippetInDirectory(root, {
    fileName, name: entry.name, revision: entry.revision,
  }), targetPath);
  const source = await fs.readFile(targetPath, "utf8");
  assert.match(source, /This comment belongs to the file/);
  const result = await scanSnippetDirectory(root);
  assert.deepEqual(result.snippets.map((snippet) => snippet.name), ["Keep"]);

  await fs.writeFile(targetPath, `{
    "Only": { "body": ["remove"] },
  }`);
  const onlyEntry = await readSnippetInDirectory(root, { fileName, name: "Only" });
  await deleteSnippetInDirectory(root, {
    fileName, name: onlyEntry.name, revision: onlyEntry.revision,
  });
  assert.deepEqual((await scanSnippetDirectory(root)).snippets, []);
});
