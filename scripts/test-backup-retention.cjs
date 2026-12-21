const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { isAutomaticBackupName, listBackupFiles, pruneAutomaticBackups } = require("../electron/services/backup-retention.cjs");

function backupDocument(reason) {
  return JSON.stringify({
    format: "cf-compass-backup",
    version: 1,
    createdAt: "2026-12-19T00:00:00.000Z",
    reason,
    data: { cache: { version: 2 } },
  }, null, 2);
}

async function makeBackup(directory, name, contents, modifiedAt) {
  const filePath = path.join(directory, name);
  await fs.writeFile(filePath, contents, "utf8");
  const date = new Date(modifiedAt);
  await fs.utimes(filePath, date, date);
  return filePath;
}

test("automatic backup names match daily and forced backup formats", () => {
  assert.equal(isAutomaticBackupName("cf-compass-backup-2026-12-19.json"), true);
  assert.equal(isAutomaticBackupName("cf-compass-backup-2026-12-19-2026-12-19T09-18-25-123Z.json"), true);
  assert.equal(isAutomaticBackupName("CF-Compass-backup-2026-12-19.json"), false);
  assert.equal(isAutomaticBackupName("my-backup-2026-12-19.json"), false);
});

test("retention removes old automatic backups and preserves manual exports and ordinary JSON", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-backup-retention-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));

  const oldAutomatic = "cf-compass-backup-2026-12-10.json";
  const newAutomatic = "cf-compass-backup-2026-12-19.json";
  const forcedAutomatic = "cf-compass-backup-2026-12-19-2026-12-19T09-18-25-123Z.json";
  const manualDefaultName = "CF-Compass-backup-2026-12-09.json";
  const manualWithAutomaticName = "cf-compass-backup-2026-12-08.json";
  const ordinaryJson = "cf-compass-backup-2026-12-07.json";

  await makeBackup(directory, oldAutomatic, backupDocument("sync"), "2026-12-10T00:00:00.000Z");
  await makeBackup(directory, newAutomatic, backupDocument("study-update"), "2026-12-19T00:00:00.000Z");
  await makeBackup(directory, forcedAutomatic, backupDocument("before-import"), "2026-12-19T01:00:00.000Z");
  await makeBackup(directory, manualDefaultName, backupDocument("manual-export"), "2026-12-01T00:00:00.000Z");
  await makeBackup(directory, manualWithAutomaticName, backupDocument("manual-export"), "2026-12-02T00:00:00.000Z");
  await makeBackup(directory, ordinaryJson, JSON.stringify({ note: "keep me" }), "2026-12-03T00:00:00.000Z");

  const listed = await listBackupFiles(directory);
  assert.equal(listed.length, 6);

  const deleted = await pruneAutomaticBackups(directory, 2);
  assert.deepEqual(deleted, [oldAutomatic]);

  assert.equal(await fs.access(path.join(directory, oldAutomatic)).then(() => false, () => true), true);
  for (const name of [newAutomatic, forcedAutomatic, manualDefaultName, manualWithAutomaticName, ordinaryJson]) {
    await fs.access(path.join(directory, name));
  }
});

test("malformed or incomplete files with an automatic-looking name are not pruned", async (context) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "cf-compass-backup-retention-"));
  context.after(() => fs.rm(directory, { recursive: true, force: true }));

  const malformed = "cf-compass-backup-2026-12-01.json";
  await makeBackup(directory, malformed, JSON.stringify({ format: "cf-compass-backup", version: 1 }), "2026-12-01T00:00:00.000Z");

  assert.deepEqual(await pruneAutomaticBackups(directory, 0), []);
  await fs.access(path.join(directory, malformed));
});
