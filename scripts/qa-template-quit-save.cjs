const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright-core");

const projectRoot = path.resolve(__dirname, "..");
const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cf-compass-quit-save-"));
const resolvedTemp = path.resolve(os.tmpdir());
assert.ok(outputRoot.startsWith(resolvedTemp + path.sep));
const userDataRoot = path.join(outputRoot, "profile");
const snippetRoot = path.join(outputRoot, "snippets");
const snippetPath = path.join(snippetRoot, "cf-compass.code-snippets");
let app;
let gate;

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

async function main() {
  fs.mkdirSync(userDataRoot, { recursive: true });
  fs.mkdirSync(snippetRoot, { recursive: true });
  writeJson(path.join(userDataRoot, "study.json"), {
    version: 1,
    notes: {},
    reviews: {},
    contestQueue: [],
    settings: { language: "zh-CN", autoSync: false, autoBackup: false, wallpaperEnabled: false, reduceMotion: true },
  });
  writeJson(path.join(userDataRoot, "cache.json"), {
    version: 2,
    handle: "qa_fixture",
    user: { handle: "qa_fixture" },
    problems: [],
    submissions: [],
    ratingHistory: [],
  });
  writeJson(path.join(userDataRoot, "favorites.json"), []);
  writeJson(path.join(userDataRoot, "study-plan.json"), { version: 1, items: [] });
  writeJson(path.join(userDataRoot, "vscode-snippet-library.json"), { root: snippetRoot });
  writeJson(snippetPath, { "Save on Quit": { prefix: "sq", body: ["int old;"] } });

  app = await electron.launch({
    executablePath: path.join(projectRoot, "node_modules", "electron", "dist", "electron.exe"),
    args: ["--disable-gpu", projectRoot],
    cwd: projectRoot,
    env: { ...process.env, CF_COMPASS_USER_DATA: userDataRoot, VITE_DEV_SERVER_URL: "" },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.locator(".app-shell").waitFor();
  const document = await page.evaluate((root) => window.cfBridge.readManagedTemplate({
    source: "vscode", root, fileName: "cf-compass.code-snippets", name: "Save on Quit",
  }), snippetRoot);
  gate = await app.evaluateHandle((_, target) => {
    const files = process.getBuiltinModule("fs/promises");
    const originalRename = files.rename;
    let resolveEntered;
    let releaseRename;
    const entered = new Promise((resolve) => { resolveEntered = resolve; });
    const release = new Promise((resolve) => { releaseRename = resolve; });
    let intercepted = false;
    files.rename = async (from, to) => {
      if (!intercepted && to === target) {
        intercepted = true;
        files.rename = originalRename;
        resolveEntered();
        await release;
      }
      return originalRename(from, to);
    };
    return {
      wait: () => entered,
      release: () => { files.rename = originalRename; releaseRename(); },
    };
  }, snippetPath);
  await page.evaluate((template) => {
    window.pendingTemplateSave = window.cfBridge.saveManagedTemplate({
      ...template,
      input: { body: "int saved_before_quit;" },
    });
  }, document);
  await gate.evaluate((control) => control.wait());

  const closed = app.waitForEvent("close", { timeout: 10000 });
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(app.process().exitCode, null, "The app must wait for queued template mutations before exiting");
  await gate.evaluate((control) => control.release());
  await closed;
  app = null;

  const saved = JSON.parse(fs.readFileSync(snippetPath, "utf8"));
  assert.deepEqual(saved["Save on Quit"].body, ["int saved_before_quit;"]);
  console.log(JSON.stringify({ status: "ok", queuedTemplateSaveFinishedBeforeQuit: true }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (gate) await gate.evaluate((control) => control.release()).catch(() => undefined);
  if (app) {
    const appProcess = app.process();
    await Promise.race([
      app.close().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
    if (appProcess.exitCode === null) appProcess.kill();
  }
  const resolvedOutput = path.resolve(outputRoot);
  assert.ok(resolvedOutput.startsWith(resolvedTemp + path.sep));
  fs.rmSync(resolvedOutput, { recursive: true, force: true });
});
