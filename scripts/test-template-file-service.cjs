const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const {
  readAlgorithmTemplate,
  resolveAlgorithmTemplatePath,
  recoverStagedTemplateDeletes,
  updateAlgorithmTemplate,
  createAlgorithmTemplate,
  deleteAlgorithmTemplate,
} = require("../electron/services/template-file-service.cjs");

async function fixture(context) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-template-files-"));
  context.after(async () => {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(directory).startsWith("cf-compass-template-files-"));
    await fs.rm(directory, { recursive: true, force: true });
  });
  return directory;
}

test("creates a source file and refuses conflicting and invalid filenames", async (context) => {
  const directory = await fixture(context);
  const root = path.join(directory, "algorithms");
  const result = await createAlgorithmTemplate(root, { filename: "二分.cpp", body: "int main() {\n  return 0;\n}\n" });
  assert.equal(result.filename, "二分.cpp");
  assert.equal(result.name, "二分");
  assert.equal(result.relativePath, "二分.cpp");
  assert.equal(result.extension, ".cpp");
  assert.match(result.revision, /^[a-f\d]{64}$/);

  await assert.rejects(createAlgorithmTemplate(root, { filename: "二分.cpp", body: "replacement" }), /已存在/);
  assert.equal((await readAlgorithmTemplate(root, "二分.cpp")).body, result.body);
  for (const filename of ["../escape.cpp", "sub/file.cpp", "sub\\file.cpp", "CON.cpp", "NUL.py", "COM1.cpp", ".hidden.cpp", "bad?.cpp", "trailing.cpp ", "notes.txt"]) {
    await assert.rejects(createAlgorithmTemplate(root, { filename, body: "code" }), /文件名无效|不支持/);
  }
});

test("reads nested files and rejects paths outside the configured library", async (context) => {
  const directory = await fixture(context);
  const root = path.join(directory, "algorithms");
  await fs.mkdir(path.join(root, "nested"), { recursive: true });
  await fs.writeFile(path.join(root, "nested", "search.py"), "print(1)\n");
  assert.equal((await readAlgorithmTemplate(root, "nested\\search.py")).body, "print(1)\n");
  for (const relativePath of ["../outside.cpp", "nested/../search.py", "./nested/search.py", "/outside.cpp", "C:/outside.cpp", "nested//search.py"]) {
    await assert.rejects(readAlgorithmTemplate(root, relativePath), /路径不安全/);
  }
  await assert.rejects(readAlgorithmTemplate("relative-root", "file.cpp"), /目录无效/);
});

test("validates a template path without reading or applying the edit-size limit", async (context) => {
  const root = await fixture(context);
  const filePath = path.join(root, "large.cpp");
  await fs.writeFile(filePath, "x".repeat(2 * 1024 * 1024 + 1));

  const resolved = await resolveAlgorithmTemplatePath(root, "large.cpp");
  assert.equal(resolved.filePath, filePath);
  assert.equal(resolved.realFilePath, await fs.realpath(filePath));
  await assert.rejects(readAlgorithmTemplate(root, "large.cpp"), /2 MB/);
});

test("editing preserves UTF-8 BOM and CRLF and refuses stale revisions", async (context) => {
  const root = await fixture(context);
  const filePath = path.join(root, "template.cpp");
  await fs.writeFile(filePath, "\uFEFFint old;\r\n\r\n");
  const original = await readAlgorithmTemplate(root, "template.cpp");
  assert.equal(original.body, "int old;\n\n");
  const updated = await updateAlgorithmTemplate(root, original, { body: "int value;\nreturn 0;\n" });
  assert.equal(await fs.readFile(filePath, "utf8"), "\uFEFFint value;\r\nreturn 0;\r\n");
  assert.equal(updated.body, "int value;\nreturn 0;\n");
  assert.notEqual(updated.revision, original.revision);
  await assert.rejects(updateAlgorithmTemplate(root, original, { body: "stale" }), /已发生变化/);
  assert.equal((await readAlgorithmTemplate(root, "template.cpp")).revision, updated.revision);
  assert.deepEqual((await fs.readdir(root)).filter((name) => name.endsWith(".tmp")), []);
});

test("deleting checks revisions and leaves the source available when the remover fails", async (context) => {
  const root = await fixture(context);
  const original = await createAlgorithmTemplate(root, { filename: "template.rs", body: "fn main() {}\n" });
  await fs.writeFile(path.join(root, "template.rs"), "fn main() { println!(\"new\"); }\n");
  let calls = 0;
  await assert.rejects(deleteAlgorithmTemplate(root, original, { remove: async () => { calls += 1; } }), /已发生变化/);
  assert.equal(calls, 0);

  const current = await readAlgorithmTemplate(root, "template.rs");
  await assert.rejects(deleteAlgorithmTemplate(root, current, { remove: async () => { throw new Error("Recycle bin failed"); } }), /Recycle bin failed/);
  assert.equal((await readAlgorithmTemplate(root, "template.rs")).revision, current.revision);
  const removed = await deleteAlgorithmTemplate(root, current);
  assert.equal(removed.body, current.body);
  await assert.rejects(fs.stat(path.join(root, "template.rs")), { code: "ENOENT" });
});

test("deleting an earlier revision preserves a file recreated by an external editor", async (context) => {
  const root = await fixture(context);
  const original = await createAlgorithmTemplate(root, { filename: "template.cpp", body: "int old;\n" });
  const newerBody = "int newer;\n";

  await deleteAlgorithmTemplate(root, original, {
    remove: async (stagedPath) => {
      await fs.writeFile(original.filePath, newerBody, { flag: "wx" });
      await fs.unlink(stagedPath);
    },
  });

  assert.equal((await readAlgorithmTemplate(root, "template.cpp")).body, newerBody);
  assert.deepEqual((await fs.readdir(root)).filter((name) => name.startsWith(".cf-compass-delete-")), []);
});

test("rechecks the moved file before deletion when an external editor changes it", async (context) => {
  const root = await fixture(context);
  const original = await createAlgorithmTemplate(root, { filename: "template.cpp", body: "int old;\n" });
  const newerBody = "int newer;\n";
  const rename = fs.rename;
  let removeCalls = 0;
  fs.rename = async (sourcePath, targetPath) => {
    if (sourcePath === original.filePath) {
      await fs.writeFile(original.filePath, newerBody);
    }
    return rename(sourcePath, targetPath);
  };

  try {
    await assert.rejects(deleteAlgorithmTemplate(root, original, {
      remove: async () => { removeCalls += 1; },
    }), /已发生变化/);
  } finally {
    fs.rename = rename;
  }

  assert.equal(removeCalls, 0);
  assert.equal((await readAlgorithmTemplate(root, "template.cpp")).body, newerBody);
  assert.deepEqual((await fs.readdir(root)).filter((name) => name.startsWith(".cf-compass-delete-")), []);
});

test("recovers files left in an interrupted deletion staging directory", async (context) => {
  const root = await fixture(context);
  const nested = path.join(root, "nested");
  const stagingDirectory = path.join(nested, ".cf-compass-delete-interrupted");
  const originalPath = path.join(nested, "template.cpp");
  await fs.mkdir(stagingDirectory, { recursive: true });
  await fs.writeFile(path.join(stagingDirectory, "template.cpp"), "int recovered;\n");

  const recovered = await recoverStagedTemplateDeletes(root);

  assert.deepEqual(recovered, [originalPath]);
  assert.equal(await fs.readFile(originalPath, "utf8"), "int recovered;\n");
  await assert.rejects(fs.stat(stagingDirectory), { code: "ENOENT" });
});

test("preserves both the existing file and interrupted staged file on a recovery conflict", async (context) => {
  const root = await fixture(context);
  const stagingDirectory = path.join(root, ".cf-compass-delete-conflict");
  const originalPath = path.join(root, "template.cpp");
  await fs.mkdir(stagingDirectory);
  await fs.writeFile(originalPath, "int current;\n");
  await fs.writeFile(path.join(stagingDirectory, "template.cpp"), "int staged;\n");

  const [recoveredPath] = await recoverStagedTemplateDeletes(root);

  assert.equal(await fs.readFile(originalPath, "utf8"), "int current;\n");
  assert.match(path.basename(recoveredPath), /^template\.cf-compass-recovered-[a-f\d-]+\.cpp$/i);
  assert.equal(await fs.readFile(recoveredPath, "utf8"), "int staged;\n");
  await assert.rejects(fs.stat(stagingDirectory), { code: "ENOENT" });
});

test("skips symlinks while recovering interrupted deletions", async (context) => {
  const root = await fixture(context);
  const external = path.join(root, "outside.cpp");
  const stagingDirectory = path.join(root, ".cf-compass-delete-symlink");
  const stagedLink = path.join(stagingDirectory, "template.cpp");
  await fs.mkdir(stagingDirectory);
  await fs.writeFile(external, "int outside;\n");
  try {
    await fs.symlink(external, stagedLink, "file");
  } catch (error) {
    if (["EPERM", "EACCES", "ENOTSUP"].includes(error?.code)) return context.skip("Symbolic links are unavailable in this environment");
    throw error;
  }

  const recovered = await recoverStagedTemplateDeletes(root);

  assert.deepEqual(recovered, []);
  assert.equal(await fs.readFile(external, "utf8"), "int outside;\n");
  assert.equal((await fs.lstat(stagedLink)).isSymbolicLink(), true);
});

test("rejects symlinked files and ancestor directories while permitting a chosen symlink root", async (context) => {
  const directory = await fixture(context);
  const root = path.join(directory, "algorithms");
  const outside = path.join(directory, "outside");
  await fs.mkdir(root);
  await fs.mkdir(outside);
  await fs.writeFile(path.join(outside, "file.cpp"), "outside");
  try {
    await fs.symlink(outside, path.join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
  } catch (error) {
    if (["EPERM", "EACCES", "ENOTSUP"].includes(error?.code)) return context.skip("Symbolic links are unavailable in this environment");
    throw error;
  }
  await assert.rejects(readAlgorithmTemplate(root, "linked/file.cpp"), /符号链接/);
  await assert.rejects(resolveAlgorithmTemplatePath(root, "linked/file.cpp"), /符号链接/);
  const chosenRoot = path.join(directory, "chosen-root");
  await fs.symlink(outside, chosenRoot, process.platform === "win32" ? "junction" : "dir");
  assert.equal((await readAlgorithmTemplate(chosenRoot, "file.cpp")).body, "outside");

  try {
    await fs.symlink(path.join(outside, "file.cpp"), path.join(root, "file.cpp"), "file");
  } catch (error) {
    if (["EPERM", "EACCES", "ENOTSUP"].includes(error?.code)) return;
    throw error;
  }
  await assert.rejects(readAlgorithmTemplate(root, "file.cpp"), /符号链接/);
  await assert.rejects(resolveAlgorithmTemplatePath(root, "file.cpp"), /符号链接/);
});

test("refuses oversized edits and preserves source bytes for unsupported encodings", async (context) => {
  const root = await fixture(context);
  const original = await createAlgorithmTemplate(root, { filename: "template.java", body: "class Main {}" });
  await assert.rejects(updateAlgorithmTemplate(root, original, { body: "x".repeat(100_001) }), /100,000/);
  assert.equal((await readAlgorithmTemplate(root, "template.java")).revision, original.revision);
  const invalidBytes = Buffer.from([0xff, 0xfe, 0x63, 0x00]);
  await fs.writeFile(path.join(root, "legacy.cpp"), invalidBytes);
  await assert.rejects(readAlgorithmTemplate(root, "legacy.cpp"), /UTF-8/);
  assert.deepEqual(await fs.readFile(path.join(root, "legacy.cpp")), invalidBytes);
  await fs.writeFile(path.join(root, "large.cpp"), "x".repeat(2 * 1024 * 1024 + 1));
  await assert.rejects(readAlgorithmTemplate(root, "large.cpp"), /2 MB/);
});
