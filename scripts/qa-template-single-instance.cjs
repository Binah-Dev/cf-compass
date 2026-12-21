const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { _electron: electron } = require("playwright-core");

const projectRoot = path.resolve(__dirname, "..");
const outputRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cf-compass-single-instance-"));
const resolvedTemp = path.resolve(os.tmpdir());
assert.ok(outputRoot.startsWith(resolvedTemp + path.sep));
const userDataRoot = path.join(outputRoot, "profile");
const executablePath = path.join(projectRoot, "node_modules", "electron", "dist", "electron.exe");
const launchEnv = { ...process.env, CF_COMPASS_USER_DATA: userDataRoot, VITE_DEV_SERVER_URL: "" };
let app;
let secondProcess;

function waitForExit(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Second Electron instance did not exit")), timeoutMs);
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

async function main() {
  fs.mkdirSync(userDataRoot, { recursive: true });
  app = await electron.launch({
    executablePath,
    args: ["--disable-gpu", projectRoot],
    cwd: projectRoot,
    env: launchEnv,
  });
  const firstWindow = await app.firstWindow();
  await firstWindow.locator(".app-shell").waitFor();

  secondProcess = spawn(executablePath, ["--disable-gpu", projectRoot], {
    cwd: projectRoot,
    env: launchEnv,
    stdio: "ignore",
  });
  const result = await waitForExit(secondProcess, 10000);
  assert.equal(result.code, 0);
  assert.equal(app.process().exitCode, null, "The second instance must not close the running application");
  assert.equal(await firstWindow.locator(".app-shell").isVisible(), true);
  console.log(JSON.stringify({ status: "ok", secondInstanceExited: true, firstInstanceStayedOpen: true }));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(async () => {
  if (secondProcess && secondProcess.exitCode === null) secondProcess.kill();
  if (app) await app.close().catch(() => undefined);
  const resolvedOutput = path.resolve(outputRoot);
  assert.ok(resolvedOutput.startsWith(resolvedTemp + path.sep));
  fs.rmSync(resolvedOutput, { recursive: true, force: true });
});
