const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("playwright-core");

const projectRoot = path.resolve(__dirname, "..");
const outputRoot = path.join(projectRoot, "output", "playwright", `template-category-management-${Date.now()}`);
const userDataRoot = path.join(outputRoot, `user-data-${Date.now()}`);
const libraryRoot = path.join(outputRoot, "library");
const snippetRoot = path.join(outputRoot, "vscode-snippets");
const snippetFile = path.join(snippetRoot, "cpp.json");
const readSnippets = () => JSON.parse(fs.readFileSync(snippetFile, "utf8"));
const writeSnippets = (snippets) => fs.writeFileSync(snippetFile, JSON.stringify(snippets, null, 2));
fs.mkdirSync(userDataRoot, { recursive: true });
fs.mkdirSync(libraryRoot, { recursive: true });
fs.mkdirSync(snippetRoot, { recursive: true });
fs.writeFileSync(path.join(userDataRoot, "study.json"), JSON.stringify({ settings: { language: "zh-CN", reduceMotion: true, autoSync: false, autoBackup: false } }));
writeSnippets({
  "Lazy Preview": {
    prefix: "lazy-demo",
    body: ["int main() {", "  return 0;", "}"],
    description: "Verify lazy syntax highlighting",
  },
  Sibling: { prefix: "sibling", body: ["int sibling;"] },
});
fs.writeFileSync(path.join(userDataRoot, "vscode-snippet-library.json"), JSON.stringify({ root: snippetRoot }));
fs.writeFileSync(path.join(libraryRoot, "graph.cpp"), "int main() { return 0; }\n");
fs.writeFileSync(path.join(libraryRoot, "other.cpp"), "int main() { return 1; }\n");

const categoryId = "custom-123e4567-e89b-12d3-a456-426614174000";
const otherCategoryId = "custom-123e4567-e89b-12d3-a456-426614174001";
const profileKey = libraryRoot.replace(/\\/g, "/").toLowerCase();
const otherRoot = path.join(outputRoot, "other-library");
const otherProfileKey = otherRoot.replace(/\\/g, "/").toLowerCase();
fs.writeFileSync(path.join(userDataRoot, "template-library.json"), JSON.stringify({
  root: libraryRoot,
  customCategories: [
    { id: categoryId, label: "Graph Kit", description: "Graphs", tone: "violet", custom: true },
    { id: otherCategoryId, label: "Math Kit", description: "Math", tone: "sky", custom: true },
  ],
  overrides: { "graph.cpp": categoryId, "other.cpp": otherCategoryId },
  summaries: {},
  profiles: {
    [profileKey]: {
      root: libraryRoot,
      customCategories: [
        { id: categoryId, label: "Graph Kit", description: "Graphs", tone: "violet", custom: true },
        { id: otherCategoryId, label: "Math Kit", description: "Math", tone: "sky", custom: true },
      ],
      overrides: { "graph.cpp": categoryId, "other.cpp": otherCategoryId },
      summaries: {},
    },
    [otherProfileKey]: {
      root: otherRoot,
      customCategories: [{ id: categoryId, label: "Other Root", description: "Keep", tone: "rose", custom: true }],
      overrides: { "untouched.cpp": categoryId },
      summaries: {},
    },
  },
}, null, 2));

let app;
async function closeApp() {
  if (app) {
    const currentApp = app;
    app = null;
    const appProcess = currentApp.process();
    const page = await currentApp.firstWindow().catch(() => null);
    page?.on("dialog", (dialog) => dialog.accept().catch(() => undefined));
    const closeTask = currentApp.close().catch(() => undefined);
    await Promise.race([closeTask, new Promise((resolve) => setTimeout(resolve, 3000))]);
    if (appProcess.exitCode === null) appProcess.kill();
    await closeTask;
  }
}

async function checkKeywordPixels(keyword) {
  const png = await keyword.screenshot();
  const brightest = await app.evaluate(({ nativeImage }, dataUrl) => {
    const bitmap = nativeImage.createFromDataURL(dataUrl).toBitmap();
    let peak = 0;
    for (let i = 0; i < bitmap.length; i += 4) {
      peak = Math.max(peak, Math.min(bitmap[i], bitmap[i + 1], bitmap[i + 2]));
    }
    return peak;
  }, `data:image/png;base64,${png.toString("base64")}`);
  assert.ok(brightest > 175, `Rendered keyword is too dark, brightest pixel has a minimum RGB channel of ${brightest}`);
  return brightest;
}

async function typeDuringSave(editor, saveButton) {
  // Hold only the fixture's atomic replacement until the next keystroke has reached React.
  const gate = await app.evaluateHandle((_, target) => {
    const files = process.getBuiltinModule("fs/promises");
    const rename = files.rename;
    const pause = Promise.withResolvers();
    files.rename = async (from, to) => {
      if (to === target) await pause.promise;
      return rename(from, to);
    };
    return () => {
      files.rename = rename;
      pause.resolve();
    };
  }, snippetFile);
  try {
    await editor.press("Control+s");
    await saveButton.waitFor();
    await editor.press("End");
    await editor.press(";");
  } finally {
    await gate.evaluate((release) => release());
    await gate.dispose();
  }
}

async function countLibraryScans() {
  const counter = await app.evaluateHandle((_, roots) => {
    const files = process.getBuiltinModule("fs/promises");
    const readdir = files.readdir;
    const scans = [0, 0];
    files.readdir = async (directory, ...args) => {
      const index = roots.indexOf(directory);
      if (index >= 0) scans[index] += 1;
      return readdir(directory, ...args);
    };
    return () => {
      files.readdir = readdir;
      return scans;
    };
  }, [libraryRoot, snippetRoot]);
  return async () => {
    const scans = await counter.evaluate((finish) => finish());
    await counter.dispose();
    return scans;
  };
}

async function checkDirectoryChanges(page) {
  const candidate = path.join(outputRoot, "candidate");
  fs.mkdirSync(candidate);
  await app.evaluate(({ dialog }, target) => {
    const original = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = original;
      return { canceled: false, filePaths: [target] };
    };
    const files = process.getBuiltinModule("fs/promises");
    const stat = files.stat;
    files.stat = async (directory, ...args) => {
      if (directory !== target) return stat(directory, ...args);
      files.stat = stat;
      throw Object.assign(new Error("QA folder unavailable"), { code: "EACCES" });
    };
  }, candidate);
  await page.getByRole("button", { name: "更改目录", exact: true }).click();
  await page.getByText(/QA folder unavailable/).first().waitFor();
  const config = JSON.parse(fs.readFileSync(path.join(userDataRoot, "vscode-snippet-library.json"), "utf8"));
  assert.equal(config.root, snippetRoot);
  await assert.rejects(page.evaluate((root) => window.cfBridge.createVsCodeTemplate({
    root, name: "Stale", prefix: "stale", body: "test",
  }), candidate), /目录已更改/);
  await page.getByRole("button", { name: "新建模板", exact: true }).click();
  const form = page.locator("form.vscode-template-dialog");
  assert.equal(await form.locator(".vscode-template-dialog__destination code").innerText(), snippetRoot);
  await form.locator("input").nth(0).fill("Check directory");
  await form.locator("input").nth(1).fill("check");
  await form.locator("textarea").fill("int check;");
  await form.locator("[type=submit]").click();
  await form.waitFor({ state: "detached" });
  const saved = JSON.parse(fs.readFileSync(path.join(snippetRoot, "cf-compass.code-snippets"), "utf8"));
  assert.deepEqual(saved["Check directory"].body, ["int check;"]);
  assert.deepEqual(fs.readdirSync(candidate), []);
}

async function checkRefreshIsolation(page) {
  const source = { source: "algorithm", root: libraryRoot, relativePath: "graph.cpp" };
  const original = await page.evaluate((item) => window.cfBridge.readManagedTemplate(item), source);
  const blocker = await app.evaluateHandle((_, roots) => {
    const files = process.getBuiltinModule("fs/promises");
    const readdir = files.readdir;
    let inaccessible = roots.snippetRoot;
    files.readdir = async (directory, ...args) => {
      if (directory === inaccessible) throw new Error("QA scan unavailable");
      return readdir(directory, ...args);
    };
    return {
      blockSource() { inaccessible = roots.libraryRoot; },
      release() { files.readdir = readdir; },
    };
  }, { snippetRoot, libraryRoot });
  const save = (doc, body) => page.evaluate(({ doc, body }) => window.cfBridge.saveManagedTemplate({
    ...doc, input: { body },
  }), { doc, body });
  try {
    const first = await save(original, "int saved;");
    assert.equal(first.library.root, libraryRoot);
    assert.ok(!first.refreshWarning);
    await blocker.evaluate((control) => control.blockSource());
    const second = await save({ ...source, revision: first.saved.revision }, original.body);
    assert.match(second.refreshWarning, /文件已更新/);
    assert.equal(fs.readFileSync(path.join(libraryRoot, source.relativePath), "utf8"), original.body);
  } finally {
    await blocker.evaluate((control) => control.release());
    await blocker.dispose();
  }
}

(async () => {
  app = await electron.launch({
    executablePath: process.env.CF_COMPASS_QA_EXECUTABLE || path.join(projectRoot, "node_modules", "electron", "dist", "electron.exe"),
    args: process.env.CF_COMPASS_QA_EXECUTABLE ? ["--disable-gpu"] : ["--disable-gpu", projectRoot],
    cwd: projectRoot,
    env: { ...process.env, CF_COMPASS_USER_DATA: userDataRoot, VITE_DEV_SERVER_URL: "" },
  });

  const page = await app.firstWindow();
  async function handleSummaryClose(action, dismiss = true) {
    const dialogHandled = page.waitForEvent("dialog").then(async (dialog) => {
      assert.match(dialog.message(), /有未保存修改/);
      if (dismiss) await dialog.dismiss();
      else await dialog.accept();
    });
    await action();
    await dialogHandled;
  }
  const requestedResources = [];
  page.on("request", (request) => requestedResources.push(request.url()));
  await page.getByRole("button", { name: "模板库", exact: true }).click();
  await page.waitForSelector(".template-library-page");
  await page.getByRole("button", { name: "打开模板分类 Graph Kit" }).click();
  const graphCard = page.locator("[data-template-card]").filter({ hasText: "graph.cpp" }).first();
  await graphCard.getByRole("button", { name: "添加 graph 的题目大意", exact: true }).click();
  const summaryInput = page.locator("[data-template-summary-input]");
  await summaryInput.fill("Unsaved summary draft");
  await handleSummaryClose(() => summaryInput.press("Escape"));
  assert.equal(await summaryInput.inputValue(), "Unsaved summary draft");
  await handleSummaryClose(() => page.getByRole("button", { name: "关闭题目大意", exact: true }).click());
  assert.equal(await summaryInput.inputValue(), "Unsaved summary draft");
  const summaryBackdrop = page.locator(".template-summary-backdrop").last();
  await handleSummaryClose(() => summaryBackdrop.evaluate((element) => element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))));
  assert.equal(await summaryInput.inputValue(), "Unsaved summary draft");
  await handleSummaryClose(() => summaryInput.press("Escape"), false);
  await summaryInput.waitFor({ state: "detached" });
  await graphCard.getByRole("button", { name: "添加 graph 的题目大意", exact: true }).click();
  await summaryInput.waitFor();
  assert.equal(await summaryInput.inputValue(), "");
  await summaryInput.fill("Saved summary draft");
  const summarySaveGate = await app.evaluateHandle((_, targetRoot) => {
    const files = process.getBuiltinModule("fs/promises");
    const paths = process.getBuiltinModule("path");
    const original = files.rename;
    let releaseScan;
    let resolveEntered;
    const gate = new Promise((resolve) => { releaseScan = resolve; });
    const entered = new Promise((resolve) => { resolveEntered = resolve; });
    let intercepted = false;
    const targetFile = paths.join(targetRoot, "template-library.json");
    files.rename = async (from, to) => {
      if (!intercepted && paths.resolve(to) === paths.resolve(targetFile)) {
        intercepted = true;
        files.rename = original;
        resolveEntered();
        await gate;
      }
      return original(from, to);
    };
    return { wait: () => entered, release: () => { files.rename = original; releaseScan(); } };
  }, userDataRoot);
  await page.locator("[data-template-summary-save]").click();
  await summarySaveGate.evaluate((gate) => gate.wait());
  assert.equal(await summaryInput.isDisabled(), true, "Summary input must be locked while its save is pending");
  assert.equal(await page.getByRole("button", { name: "关闭题目大意", exact: true }).isDisabled(), true);
  await summarySaveGate.evaluate((gate) => gate.release());
  await page.locator(".template-summary-dialog__reader").waitFor();
  assert.match(await page.locator(".template-summary-dialog__reader").innerText(), /Saved summary draft/);
  await page.keyboard.press("Escape");
  await page.locator(".template-summary-dialog").waitFor({ state: "detached" });
  await page.getByRole("button", { name: "返回分类列表", exact: true }).click();
  await page.getByRole("button", { name: "编辑 Graph Kit" }).click();
  await page.getByLabel("模板库简介").fill("Graph algorithms and traversal");
  await page.getByRole("button", { name: "保存修改" }).click();
  await page.getByText("Graph algorithms and traversal", { exact: true }).waitFor();

  const updatedConfig = JSON.parse(fs.readFileSync(path.join(userDataRoot, "template-library.json"), "utf8"));
  assert.equal(updatedConfig.profiles[profileKey].customCategories[0].id, categoryId);
  assert.equal(updatedConfig.profiles[profileKey].customCategories[0].description, "Graph algorithms and traversal");
  assert.equal(updatedConfig.profiles[otherProfileKey].customCategories[0].label, "Other Root");
  assert.equal(updatedConfig.profiles[otherProfileKey].overrides["untouched.cpp"], categoryId);

  await page.getByRole("button", { name: "删除 Graph Kit" }).click();
  await page.getByRole("alertdialog", { name: "删除自定义模板库" }).getByRole("button", { name: "确认删除" }).click();
  try {
    await page.locator("[data-template-category]").filter({ hasText: "待整理" }).waitFor();
  } catch (error) {
    console.error("Template page after delete:", (await page.locator(".template-library-page").innerText()).slice(0, 1600));
    throw error;
  }
  const deletedConfig = JSON.parse(fs.readFileSync(path.join(userDataRoot, "template-library.json"), "utf8"));
  assert.equal(fs.existsSync(path.join(libraryRoot, "graph.cpp")), true);
  assert.equal(deletedConfig.profiles[profileKey].customCategories.some((category) => category.id === categoryId), false);
  assert.equal(deletedConfig.profiles[profileKey].overrides["graph.cpp"], "unclassified");
  assert.equal(deletedConfig.profiles[profileKey].overrides["other.cpp"], otherCategoryId);
  assert.equal(deletedConfig.profiles[otherProfileKey].customCategories[0].label, "Other Root");

  await page.locator(".template-source-switch button").filter({ hasText: "VS Code 模板" }).click();
  await page.getByRole("heading", { name: "Lazy Preview" }).waitFor();
  assert.ok(!requestedResources.some((url) => url.includes("TemplateManagerDialog-")));
  const highlighterLoadedBeforeExpand = requestedResources.some((url) => url.includes("HighlightedTemplateCode-"));
  assert.equal(highlighterLoadedBeforeExpand, false);
  await page.locator(".vscode-template-card").filter({ hasText: "Lazy Preview" }).getByText("查看代码", { exact: true }).click();
  await page.locator(".template-code-preview .token.keyword").first().waitFor();
  const highlighterLoadedAfterExpand = requestedResources.some((url) => url.includes("HighlightedTemplateCode-"));
  assert.equal(highlighterLoadedAfterExpand, true);

  await page.locator(".template-overview__actions").getByRole("button", { name: "管理模板" }).click();
  const manager = page.locator(".template-manager");
  const button = (name) => manager.getByRole("button", { name, exact: true });
  const card = (title) => manager.locator(".template-manager__item").filter({ hasText: title });
  const waitForBody = (body) => page.waitForFunction((expected) => document.querySelector(".template-manager__code-input")?.value === expected, body);
  await manager.waitFor();
  assert.ok(requestedResources.some((url) => url.includes("TemplateManagerDialog-")));
  assert.equal(await page.locator(".template-manager__item-check").count(), 0);
  const keyword = manager.locator(".template-manager__code-highlight .token.keyword").first();
  const managerKeywordColor = await keyword.evaluate((element) => getComputedStyle(element).color);
  const renderedKeywordBrightness = await checkKeywordPixels(keyword);
  await page.screenshot({ path: path.join(outputRoot, "manager-highlighted-editor.png") });
  const managerCodeInput = page.locator(".template-manager__code-input");
  const managerCodeHighlight = page.locator(".template-manager__code-highlight code");
  await managerCodeInput.fill("int target = 7;");
  await managerCodeInput.evaluate((input) => input.blur());
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".template-manager__code-highlight")).visibility === "visible");

  const caretClickPoint = await managerCodeHighlight.evaluate((code) => {
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    let remainingOffset = 7;
    while (node && remainingOffset > node.textContent.length) {
      remainingOffset -= node.textContent.length;
      node = walker.nextNode();
    }
    if (!node) throw new Error("The visible g character should exist in the highlighted code");
    const range = document.createRange();
    range.setStart(node, remainingOffset);
    range.setEnd(node, remainingOffset + 1);
    const characterBounds = range.getBoundingClientRect();
    return {
      x: characterBounds.left + Math.min(0.5, characterBounds.width / 4),
      y: characterBounds.top + characterBounds.height / 2,
    };
  });
  await page.mouse.click(caretClickPoint.x, caretClickPoint.y);
  const focusedEditorState = await managerCodeInput.evaluate((input) => ({
    selectionStart: input.selectionStart,
    selectionEnd: input.selectionEnd,
    color: getComputedStyle(input).color,
    highlightVisibility: getComputedStyle(input.closest(".template-manager__code-editor").querySelector(".template-manager__code-highlight")).visibility,
  }));
  assert.equal(focusedEditorState.selectionStart, 7, "Clicking the visible g should place the caret before it");
  assert.equal(focusedEditorState.selectionEnd, 7);
  assert.notEqual(focusedEditorState.color, "rgba(0, 0, 0, 0)");
  assert.equal(focusedEditorState.highlightVisibility, "hidden");
  await page.screenshot({ path: path.join(outputRoot, "manager-editor-focused.png") });

  await managerCodeInput.press("Delete");
  assert.equal(await managerCodeInput.inputValue(), "int taret = 7;");
  assert.equal(await managerCodeInput.evaluate((input) => input.selectionStart), 7);
  await managerCodeInput.press("x");
  assert.equal(await managerCodeInput.inputValue(), "int tarxet = 7;");
  assert.equal(await managerCodeInput.evaluate((input) => input.selectionStart), 8);
  assert.equal(await managerCodeHighlight.textContent(), "int tarxet = 7;");
  assert.equal(await managerCodeInput.evaluate((input) => getComputedStyle(input.closest(".template-manager__code-editor").querySelector(".template-manager__code-highlight")).visibility), "hidden");

  const previewCard = card("Lazy Preview");
  const siblingCard = card("Sibling");
  const previewDirty = previewCard.getByText("有未保存修改", { exact: true });
  await previewDirty.waitFor();
  await button("关闭模板管理器").click();
  const closePrompt = page.locator(".template-manager__confirm--close");
  await closePrompt.waitFor({ state: "visible" });
  const closePromptText = await closePrompt.innerText();
  assert.match(closePromptText, /Lazy Preview/);
  assert.match(closePromptText, /有未保存修改/);
  const closePromptBox = await closePrompt.boundingBox();
  const viewport = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  assert.ok(closePromptBox && closePromptBox.y >= 0 && closePromptBox.y + closePromptBox.height <= viewport.height, "Unsaved prompt must remain fully visible in the window");
  await page.screenshot({ path: path.join(outputRoot, "manager-unsaved-prompt.png") });
  await closePrompt.getByRole("button", { name: "继续编辑" }).click();

  const initialCode = "int target = 7";
  const savedCode = `${initialCode};`;
  await managerCodeInput.fill(initialCode);
  await typeDuringSave(managerCodeInput, button("正在保存"));
  await button("保存修改").waitFor();
  assert.deepEqual(readSnippets()["Lazy Preview"].body, [initialCode]);
  assert.equal(await managerCodeInput.inputValue(), savedCode);
  assert.ok(await previewDirty.isVisible(), "Edits made during save should still be marked as unsaved");

  await siblingCard.click();
  await waitForBody("int sibling;");
  await managerCodeInput.fill("int renamed;");
  const nameInput = manager.getByLabel("模板名称", { exact: true });
  await nameInput.fill("Lazy Preview");
  await button("保存修改").click();
  await manager.getByText(/已存在名为/).first().waitFor();
  assert.equal(await managerCodeInput.inputValue(), "int renamed;");
  await nameInput.fill("Sibling");
  await button("保存修改").click();
  await siblingCard.getByText("有未保存修改").waitFor({ state: "detached" });
  assert.deepEqual(readSnippets().Sibling.body, ["int renamed;"]);

  await previewCard.click();
  await waitForBody(savedCode);
  await page.waitForFunction(() => {
    const saveButton = [...document.querySelectorAll(".template-manager__footer button")]
      .find((candidate) => candidate.textContent.includes("保存修改"));
    return saveButton && !saveButton.disabled;
  });
  assert.ok(await button("保存修改").isEnabled(), "Saving another entry in cpp.json must not invalidate this draft");
  await managerCodeInput.press("Control+s");
  await previewDirty.waitFor({ state: "detached" });
  assert.deepEqual(readSnippets()["Lazy Preview"].body, [savedCode]);
  assert.deepEqual(readSnippets().Sibling.body, ["int renamed;"]);
  await waitForBody(savedCode);
  assert.ok(await button("保存修改").isDisabled());
  await managerCodeInput.evaluate((input) => input.blur());
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".template-manager__code-highlight")).visibility === "visible");
  assert.equal(await managerCodeHighlight.textContent(), savedCode);

  await managerCodeInput.fill("int unsaved;");
  const reloadPrompt = page.getByRole("alertdialog");
  await button("重新载入模板").click();
  await reloadPrompt.getByRole("button", { name: "继续编辑" }).click();
  assert.equal(await managerCodeInput.inputValue(), "int unsaved;");
  assert.ok(await previewDirty.isVisible());
  await button("重新载入模板").click();
  await reloadPrompt.getByRole("button", { name: "丢弃并重新载入" }).click();
  await waitForBody(savedCode);
  assert.equal(await previewDirty.count(), 0);
  await button("批量处理").click();
  const batchCards = page.locator(".template-manager__item-row .template-manager__item");
  assert.equal(await batchCards.count(), 4);
  const listTopBeforeSelection = (await page.locator(".template-manager__item-row").first().boundingBox()).y;
  await batchCards.nth(0).click();
  await page.waitForFunction(() => document.querySelector(".template-manager__record-heading h3")?.textContent?.includes("graph"));
  assert.equal(await batchCards.nth(0).getAttribute("aria-pressed"), "true");
  await batchCards.nth(1).click();
  await page.waitForFunction(() => document.querySelector(".template-manager__record-heading h3")?.textContent?.includes("other"));
  await batchCards.nth(1).click();
  await page.waitForFunction(() => document.querySelector(".template-manager__record-heading h3")?.textContent?.includes("graph"));
  assert.equal(await batchCards.nth(1).getAttribute("aria-pressed"), "false");
  await batchCards.nth(1).click();
  await page.waitForFunction(() => document.querySelector(".template-manager__record-heading h3")?.textContent?.includes("other"));
  const listTopAfterSelection = (await page.locator(".template-manager__item-row").first().boundingBox()).y;
  assert.ok(Math.abs(listTopAfterSelection - listTopBeforeSelection) < 1, "Selecting templates must not shift the list down");
  await page.getByText("2 个已选", { exact: true }).waitFor();
  assert.equal(await page.locator(".template-manager__batch-selected-item").count(), 0);
  await page.screenshot({ path: path.join(outputRoot, "manager-batch-mode.png") });
  const finishCopyCount = await countLibraryScans();
  await page.getByRole("button", { name: "复制到另一来源" }).click();
  await page.getByText("批量复制完成，成功 2 个模板", { exact: true }).waitFor();
  const copyScans = await finishCopyCount();
  assert.deepEqual(copyScans, [0, 1]);
  assert.equal(fs.existsSync(path.join(libraryRoot, "graph.cpp")), true);
  assert.equal(fs.existsSync(path.join(libraryRoot, "other.cpp")), true);

  await page.locator(".template-manager__filter select").selectOption("vscode");
  await previewCard.click();
  await waitForBody(savedCode);
  await siblingCard.click();
  await waitForBody("int renamed;");
  await button("删除所选").click();
  const deletePrompt = page.getByRole("alertdialog", { name: "确认批量删除模板" });
  await deletePrompt.waitFor();
  const changedSnippets = readSnippets();
  changedSnippets.Sibling.body = ["int external;"];
  writeSnippets(changedSnippets);
  const finishDeleteCount = await countLibraryScans();
  await deletePrompt.getByRole("button", { name: "确认删除" }).click();
  await previewCard.waitFor({ state: "detached" });
  await manager.getByText("1 个已选", { exact: true }).waitFor();
  assert.equal(await siblingCard.getAttribute("aria-pressed"), "true");
  const deleteScans = await finishDeleteCount();
  assert.deepEqual(deleteScans, [0, 1]);
  const snippetDocument = readSnippets();
  assert.equal(Object.hasOwn(snippetDocument, "Lazy Preview"), false);
  assert.deepEqual(snippetDocument.Sibling, changedSnippets.Sibling);
  assert.equal(fs.existsSync(path.join(libraryRoot, "graph.cpp")), true);
  await siblingCard.click();
  await waitForBody("int external;");
  await managerCodeInput.fill("int route_draft;");
  await page.getByRole("button", { name: "训练分析", exact: true }).click();
  const routePrompt = page.locator("#template-route-warning");
  await routePrompt.waitFor();
  assert.match(await routePrompt.innerText(), /模板有未保存修改/);
  await page.getByRole("button", { name: "继续编辑", exact: true }).click();
  assert.equal(await managerCodeInput.inputValue(), "int route_draft;");
  await page.getByRole("button", { name: "训练分析", exact: true }).click();
  await routePrompt.waitFor();
  await page.getByRole("button", { name: "离开并丢弃", exact: true }).click();
  await manager.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "模板库", exact: true }).click();
  await page.locator(".template-library-page").waitFor();
  await page.locator(".template-overview__actions").getByRole("button", { name: "管理模板" }).click();
  await manager.waitFor();
  await card("Sibling").click();
  await waitForBody("int external;");
  await button("关闭模板管理器").click();

  const language = page.locator(".template-language-filter select");
  const refresh = page.getByRole("button", { name: "刷新模板", exact: true });
  const globalFile = path.join(snippetRoot, "global.code-snippets");
  fs.writeFileSync(globalFile, JSON.stringify({ AllLanguages: { body: "global" } }));
  fs.writeFileSync(path.join(snippetRoot, "python.json"), JSON.stringify({ PythonOnly: { body: "print(1)" } }));
  await refresh.click();
  await language.selectOption("global");
  await page.getByRole("heading", { name: "AllLanguages" }).waitFor();
  fs.writeFileSync(globalFile, "{}");
  await refresh.click();
  await page.getByRole("heading", { name: "PythonOnly" }).waitFor();
  assert.equal(await language.inputValue(), "all");
  await language.selectOption("Python");
  await page.getByRole("button", { name: "管理模板", exact: true }).click();
  await card("PythonOnly").click();
  await waitForBody("print(1)");
  await button("删除").click();
  await button("确认删除").click();
  await card("PythonOnly").waitFor({ state: "detached" });
  await button("关闭模板管理器").click();
  await page.getByRole("heading", { name: "Sibling" }).waitFor();
  assert.equal(await language.inputValue(), "all");
  await checkDirectoryChanges(page);
  await checkRefreshIsolation(page);

  await page.screenshot({ path: path.join(outputRoot, "category-management.png") });
  console.log(JSON.stringify({
    status: "ok",
    editDescription: true,
    deleteCategory: true,
    sourcePreserved: true,
    profileIsolation: true,
    highlighterLoadsOnExpand: true,
    batchModeKeepsTheListStable: true,
    batchCardsToggleSelection: true,
    batchDetailFollowsLatestSelectionAndRestoresPrevious: true,
    batchCopyPreservesSources: true,
    batchDeleteConfirmed: true,
    batchDeleteRetainsExternallyModifiedSelection: true,
    managerEditorHasSyntaxHighlighting: true,
    managerEditorKeepsCaretAlignedOnDelete: true,
    managerEditorUsesBrightTextWhileFocused: true,
    unsavedTemplateIsMarkedInList: true,
    unsavedPromptIsNamedAndVisible: true,
    controlSSavesTemplate: true,
    savePreservesLaterKeystrokes: true,
    sameFileDraftsSaveIndependently: true,
    duplicateNameCanBeCorrected: true,
    reloadConfirmsDiscard: true,
    routeNavigationConfirmsManagerDraftDiscard: true,
    summaryEscapeXAndBackdropConfirmDiscard: true,
    summarySaveLocksEditingAndClose: true,
    managerLoadedOnDemand: true,
    invalidLanguageFilterClears: true,
    snippetFolderMatchesSaveDestination: true,
    refreshFailureIsSeparateFromWrites: true,
    copyScans, deleteScans,
    renderedKeywordBrightness,
    managerKeywordColor,
  }, null, 2));
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(closeApp);
