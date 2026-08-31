const fs = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("playwright-core");

const executablePath = process.argv[2];
if (!executablePath || !fs.existsSync(executablePath)) throw new Error("Expected installed CF Compass executable path");
const outputRoot = path.resolve(__dirname, "..", "output", "playwright", "installed-template-summary");
fs.mkdirSync(outputRoot, { recursive: true });

let app;
(async () => {
  app = await electron.launch({ executablePath, args: ["--disable-gpu"] });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.getByRole("button", { name: "模板库", exact: true }).click();
  await page.getByPlaceholder("搜索名称、题目大意、路径或算法分类").fill("二分 + 哈希");
  let buttons = page.locator("[data-template-summary-open]");
  if (!await buttons.count()) {
    const category = page.locator("[data-template-category]").filter({ hasText: "二分 + 哈希" }).first();
    if (await category.count()) await category.click();
  }
  buttons = page.locator("[data-template-summary-open]");
  await buttons.first().waitFor({ timeout: 10000 });
  await buttons.first().click();
  const reader = page.locator(".template-summary-dialog__reader");
  await reader.waitFor();
  const result = {
    executablePath,
    title: await page.title(),
    unifiedReader: await page.getByText("统一题意阅读模式", { exact: true }).count() === 1,
    katexNodes: await reader.locator(".katex").count(),
    katexErrors: await reader.locator(".katex-error").count(),
    readerLength: (await reader.innerText()).length,
  };
  await reader.screenshot({ path: path.join(outputRoot, "installed-4.0.1-template-summary.png") });
  console.log(JSON.stringify(result, null, 2));
  await app.close();
})().catch(async (error) => {
  console.error(error);
  if (app) await app.close().catch(() => undefined);
  process.exitCode = 1;
});
