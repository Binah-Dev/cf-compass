const fs = require("node:fs");
const path = require("node:path");
const { _electron: electron } = require("playwright-core");

const projectRoot = path.resolve(__dirname, "..");
const sourceConfig = path.resolve(process.argv[2] || "");
if (!process.argv[2] || !fs.existsSync(sourceConfig)) throw new Error("Expected a template-library.json path");
const outputRoot = path.join(projectRoot, "output", "playwright", "local-template-visual");
const userDataRoot = path.join(outputRoot, `user-data-${Date.now()}`);
fs.mkdirSync(userDataRoot, { recursive: true });
fs.copyFileSync(sourceConfig, path.join(userDataRoot, "template-library.json"));

let app;
(async () => {
  app = await electron.launch({
    executablePath: path.join(projectRoot, "node_modules", "electron", "dist", "electron.exe"),
    args: ["--disable-gpu", projectRoot],
    cwd: projectRoot,
    env: { ...process.env, CF_COMPASS_USER_DATA: userDataRoot },
  });
  const page = await app.firstWindow();
  await page.setViewportSize({ width: 1440, height: 940 });
  await page.getByRole("button", { name: "模板库", exact: true }).click();
  await page.waitForSelector(".template-library-page");
  const results = [];
  for (const query of ["换根dp", "二分图的最大匹配", "二分 + 哈希"]) {
    const search = page.getByPlaceholder("搜索名称、题目大意、路径或算法分类");
    await search.fill(query);
    await page.waitForTimeout(300);
    let buttons = page.locator("[data-template-summary-open]");
    if (!await buttons.count()) {
      const category = page.locator("[data-template-category]").filter({ hasText: query }).first();
      if (await category.count()) await category.click();
    }
    buttons = page.locator("[data-template-summary-open]");
    await buttons.first().waitFor({ timeout: 8000 });
    await buttons.first().click();
    const reader = page.locator(".template-summary-dialog__reader");
    await reader.waitFor();
    const result = {
      query,
      readerLength: (await reader.innerText()).length,
      katexNodes: await reader.locator(".katex").count(),
      katexErrors: await reader.locator(".katex-error").count(),
    };
    await reader.screenshot({ path: path.join(outputRoot, `${results.length + 1}-${query.replace(/[^\p{L}\p{N}]+/gu, "-")}.png`) });
    results.push(result);
    await page.getByRole("button", { name: "关闭题目大意" }).click();
  }
  console.log(JSON.stringify({ status: "ok", isolatedUserData: true, results }, null, 2));
  await app.close();
})().catch(async (error) => {
  console.error(error);
  if (app) await app.close().catch(() => undefined);
  process.exitCode = 1;
});
