const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("playwright-core");
const { makeFixture } = require("./fixtures/contest-sessions.cjs");

const projectRoot = path.resolve(__dirname, "..");
const qaRoot = path.join(projectRoot, ".qa-output");
const outputRoot = path.join(qaRoot, "template-backup-" + Date.now());
const userDataRoot = path.join(outputRoot, "profile");
const originalRoot = path.join(outputRoot, "templates-original");
const otherRoot = path.join(outputRoot, "templates-other");
const exportPath = path.join(outputRoot, "manual-export.json");
const fixture = makeFixture();
const categoryId = "custom-123e4567-e89b-12d3-a456-426614174000";
let app;

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

function profileKey(root) {
  return root.replace(/\\/g, "/").toLowerCase();
}

function configFor(root, categoryLabel, relativePath) {
  const key = profileKey(root);
  const category = { id: categoryId, label: categoryLabel, description: "Backup fixture", tone: "sky", custom: true };
  const profile = {
    root,
    customCategories: [category],
    overrides: { [relativePath]: categoryId },
    summaries: { [relativePath]: "summary-" + categoryLabel },
  };
  return { ...profile, profiles: { [key]: profile } };
}

async function main() {
  fs.mkdirSync(userDataRoot, { recursive: true });
  fs.mkdirSync(originalRoot, { recursive: true });
  fs.mkdirSync(otherRoot, { recursive: true });
  fs.writeFileSync(path.join(originalRoot, "graph.cpp"), "int original;\n");
  fs.writeFileSync(path.join(otherRoot, "other.cpp"), "int other;\n");
  Object.assign(fixture.study.settings, {
    language: "zh-CN", autoSync: false, autoBackup: false, wallpaperEnabled: false, reduceMotion: true,
  });
  writeJson(path.join(userDataRoot, "cache.json"), fixture.cache);
  writeJson(path.join(userDataRoot, "study.json"), fixture.study);
  writeJson(path.join(userDataRoot, "favorites.json"), []);
  writeJson(path.join(userDataRoot, "study-plan.json"), { version: 1, items: [] });
  writeJson(path.join(userDataRoot, "template-library.json"), configFor(originalRoot, "Original Graphs", "graph.cpp"));
  writeJson(path.join(userDataRoot, "vscode-snippet-library.json"), { root: originalRoot });

  app = await electron.launch({
    executablePath: path.join(projectRoot, "node_modules", "electron", "dist", "electron.exe"),
    args: ["--disable-gpu", projectRoot],
    cwd: projectRoot,
    env: { ...process.env, CF_COMPASS_USER_DATA: userDataRoot, VITE_DEV_SERVER_URL: "" },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.locator(".app-shell").waitFor();

  const initial = await page.evaluate(() => window.cfBridge.getTemplateLibrary());
  assert.equal(initial.root, originalRoot);
  assert.equal(initial.items[0].summary, "summary-Original Graphs");
  await assert.rejects(
    page.evaluate((root) => window.cfBridge.setTemplateCategory("graph.cpp", "unclassified", root), otherRoot),
    /目录已更改/,
  );
  await assert.rejects(
    page.evaluate((root) => window.cfBridge.setTemplateSummary("graph.cpp", "wrong root", root), otherRoot),
    /目录已更改/,
  );

  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, exportPath);
  const exported = await page.evaluate(({ cache, study }) =>
    window.cfBridge.exportData({ cache, favorites: [], study }),
  { cache: fixture.cache, study: fixture.study });
  assert.equal(exported.canceled, false);
  const bundle = JSON.parse(fs.readFileSync(exportPath, "utf8"));
  assert.equal(bundle.data.templateLibrary.root, originalRoot);
  assert.equal(bundle.data.templateLibrary.profiles[profileKey(originalRoot)].customCategories[0].label, "Original Graphs");
  assert.equal(bundle.data.vscodeSnippetLibrary.root, originalRoot);

  const backupDirectory = path.join(userDataRoot, "backups");
  fs.mkdirSync(backupDirectory, { recursive: true });
  const manualBackupPath = path.join(backupDirectory, "CF-Compass-backup-manual.json");
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, manualBackupPath);
  await page.evaluate(({ cache, study }) =>
    window.cfBridge.exportData({ cache, favorites: [], study }),
  { cache: fixture.cache, study: fixture.study });
  const automaticFixture = { ...bundle, reason: "sync" };
  for (let index = 1; index <= 14; index += 1) {
    const name = "cf-compass-backup-2026-01-" + String(index).padStart(2, "0") + ".json";
    const backupPath = path.join(backupDirectory, name);
    fs.writeFileSync(backupPath, JSON.stringify(automaticFixture));
    const oldDate = new Date("2026-01-" + String(index).padStart(2, "0") + "T00:00:00.000Z");
    fs.utimesSync(backupPath, oldDate, oldDate);
  }

  writeJson(path.join(userDataRoot, "template-library.json"), configFor(otherRoot, "Other Graphs", "other.cpp"));
  writeJson(path.join(userDataRoot, "vscode-snippet-library.json"), { root: otherRoot });
  const changed = await page.evaluate(() => window.cfBridge.getTemplateLibrary());
  assert.equal(changed.root, otherRoot);

  await app.evaluate(({ dialog }, target) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [target] });
    dialog.showMessageBox = async () => ({ response: 1 });
  }, exportPath);
  const imported = await page.evaluate(() => window.cfBridge.importData());
  assert.equal(imported.canceled, false);

  const restored = await page.evaluate(() => window.cfBridge.getTemplateLibrary());
  assert.equal(restored.root, originalRoot);
  assert.equal(restored.items.find((item) => item.relativePath === "graph.cpp").summary, "summary-Original Graphs");
  const restoredVsCode = await page.evaluate(() => window.cfBridge.getVsCodeSnippetLibrary());
  assert.equal(restoredVsCode.root, originalRoot);
  const restoredConfig = JSON.parse(fs.readFileSync(path.join(userDataRoot, "template-library.json"), "utf8"));
  assert.equal(restoredConfig.profiles[profileKey(originalRoot)].customCategories[0].label, "Original Graphs");
  const automaticBackups = fs.readdirSync(path.join(userDataRoot, "backups"))
    .filter((name) => name.startsWith("cf-compass-backup-"))
    .map((name) => JSON.parse(fs.readFileSync(path.join(userDataRoot, "backups", name), "utf8")));
  assert.ok(automaticBackups.some((backup) => backup.reason === "before-import"));
  assert.ok(fs.existsSync(manualBackupPath), "Automatic retention must preserve the manual export in the backup folder");

  const largeRoot = path.join(outputRoot, "large-template-library");
  fs.mkdirSync(largeRoot, { recursive: true });
  for (let index = 0; index < 2001; index += 1) {
    fs.writeFileSync(path.join(largeRoot, "template-" + String(index).padStart(4, "0") + ".cpp"), "");
  }
  writeJson(path.join(userDataRoot, "template-library.json"), configFor(largeRoot, "Large Library", "unused.cpp"));
  const truncated = await page.evaluate(() => window.cfBridge.getTemplateLibrary());
  assert.equal(truncated.summary.total, 2000);
  assert.equal(truncated.truncated, true);
  assert.ok(path.resolve(largeRoot).startsWith(path.resolve(outputRoot) + path.sep));
  fs.rmSync(largeRoot, { recursive: true, force: true });
  const missingRefresh = await page.evaluate(() => window.cfBridge.refreshTemplateLibrary());
  const missingRead = await page.evaluate(() => window.cfBridge.getTemplateLibrary());
  assert.equal(missingRefresh.exists, false);
  assert.equal(missingRead.exists, false, "A later cached read must not restore entries for a removed folder");
  console.log(JSON.stringify({ status: "ok", templateSettingsExported: true, templateSettingsImported: true, templateCacheInvalidated: true }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (app) await app.close().catch(() => undefined);
  const resolvedOutput = path.resolve(outputRoot);
  assert.ok(resolvedOutput.startsWith(path.resolve(qaRoot) + path.sep));
  fs.rmSync(resolvedOutput, { recursive: true, force: true });
});
