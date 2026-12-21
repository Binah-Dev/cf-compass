const fs = require("node:fs/promises");
const path = require("node:path");

const AUTOMATIC_BACKUP_NAME = /^cf-compass-backup-\d{4}-\d{2}-\d{2}(?:-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z)?\.json$/;
const BACKUP_HEADER_BYTES = 2048;

function isAutomaticBackupName(name) {
  return typeof name === "string" && AUTOMATIC_BACKUP_NAME.test(name);
}

async function isAutomaticBackupFile(filePath, name) {
  if (!isAutomaticBackupName(name)) return false;

  let handle;
  try {
    handle = await fs.open(filePath, "r");
    const buffer = Buffer.alloc(BACKUP_HEADER_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const header = buffer.subarray(0, bytesRead).toString("utf8");
    const format = header.match(/"format"\s*:\s*"([^"]+)"/)?.[1];
    const version = header.match(/"version"\s*:\s*(\d+)/)?.[1];
    const reason = header.match(/"reason"\s*:\s*"([^"]+)"/)?.[1];

    return format === "cf-compass-backup" && version === "1" && Boolean(reason) && reason !== "manual-export";
  } catch {
    return false;
  } finally {
    await handle?.close().catch(() => undefined);
  }
}

async function listBackupFiles(directory, { automaticOnly = false } = {}) {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch {
    return [];
  }

  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
    if (automaticOnly && !(await isAutomaticBackupFile(path.join(directory, entry.name), entry.name))) continue;

    try {
      const target = path.join(directory, entry.name);
      const stats = await fs.stat(target);
      files.push({
        name: entry.name,
        path: target,
        size: stats.size,
        createdAt: stats.mtime.toISOString(),
      });
    } catch {
      // A file may be removed while the backup list is being refreshed.
    }
  }

  return files.sort((first, second) => second.createdAt.localeCompare(first.createdAt));
}

async function pruneAutomaticBackups(directory, retention) {
  const count = Number.isFinite(Number(retention)) ? Math.max(0, Math.floor(Number(retention))) : 0;
  const files = await listBackupFiles(directory, { automaticOnly: true });
  const removable = files.slice(count);
  const results = await Promise.all(removable.map(async (file) => {
    try {
      await fs.unlink(file.path);
      return file.name;
    } catch {
      return null;
    }
  }));
  return results.filter(Boolean);
}

module.exports = {
  isAutomaticBackupName,
  listBackupFiles,
  pruneAutomaticBackups,
};
