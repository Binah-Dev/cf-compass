import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readFile, rm, stat, lstat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { normalizeAppDirPermissions } from "./prepare-appimage-launcher.mjs";
import { checkSquashfsPermissions } from "./verify-appimage.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = async (file) => (await stat(file)).mode & 0o7777;

// Excerpt of `unsquashfs -lln` for the published CF-Compass-4.4.1-x86_64.AppImage,
// which the AppImage catalog's Firejail launch rejected with
// "/run/firejail/appimage/AppRun: Permission denied".
const publishedV441 = `drwx------ 0/0                     570 2026-11-09 19:54 squashfs-root
lrwxrwxrwx 0/0                      53 2026-11-09 19:54 squashfs-root/.DirIcon -> usr/share/icons/hicolor/1538x1538/apps/cf-compass.png
-rwxr-xr-x 0/0                    2584 2026-11-09 19:54 squashfs-root/AppRun
-rwxr-xr-x 0/0               221097208 2026-11-09 19:54 squashfs-root/cf-compass
-rw-r--r-- 0/0                     294 2026-11-09 19:54 squashfs-root/cf-compass.desktop
-rwxr-xr-x 0/0                   15232 2026-11-09 19:54 squashfs-root/chrome-sandbox
drwx------ 0/0                     808 2026-11-09 19:54 squashfs-root/locales
-rw-r--r-- 0/0                  556772 2026-11-09 19:54 squashfs-root/locales/en-US.pak
drwx------ 0/0                      53 2026-11-09 19:54 squashfs-root/resources
-rw-r--r-- 0/0                33873865 2026-11-09 19:54 squashfs-root/resources/app.asar
drwx------ 0/0                      39 2026-11-09 19:54 squashfs-root/usr
drwx------ 0/0                     152 2026-11-09 19:54 squashfs-root/usr/lib
-rw-r--r-- 0/0                   52128 2026-11-09 19:54 squashfs-root/usr/lib/libappindicator.so.1
drwxr-xr-x 0/0                      56 2026-11-09 19:54 squashfs-root/usr/share/metainfo
`;
const fixed = publishedV441.replaceAll("drwx------", "drwxr-xr-x");

test("payload audit rejects the published v4.4.1 directory modes and accepts normalized ones", () => {
  assert.throws(() => checkSquashfsPermissions(publishedV441), (error) => {
    assert.ok(error.message.includes("SquashFS root directory must be enterable by every user"), error.message);
    return true;
  });
  const nestedOnly = publishedV441.replace(/^drwx------/, "drwxr-xr-x");
  assert.throws(() => checkSquashfsPermissions(nestedOnly), (error) => {
    for (const name of ["squashfs-root/locales:", "squashfs-root/resources:", "squashfs-root/usr:", "squashfs-root/usr/lib:"]) {
      assert.ok(error.message.includes(`${name} directory not enterable by other users`), `${name} ${error.message}`);
    }
    assert.ok(!error.message.includes("squashfs-root/usr/share/metainfo:"));
    return true;
  });
  assert.deepEqual(checkSquashfsPermissions(fixed), { entries: 14 });
  assert.deepEqual(checkSquashfsPermissions(`Parallel unsquashfs: Using 4 processors\r\n${fixed.replaceAll("\n", "\r\n")}`), { entries: 14 });
});

test("payload audit rejects unusable files, special bits and a missing launcher", () => {
  const cases = [
    [fixed.replace("-rw-r--r-- 0/0                     294", "-rw-r----- 0/0                     294"), /cf-compass\.desktop: file not readable by other users/],
    [fixed.replace("-rwxr-xr-x 0/0               221097208", "-rwxr--r-- 0/0               221097208"), /squashfs-root\/cf-compass: executable only for its owner/],
    [fixed.replace("-rwxr-xr-x 0/0                   15232", "-rwsr-xr-x 0/0                   15232"), /chrome-sandbox: setuid, setgid or sticky bit/],
    [fixed.replace("drwxr-xr-x 0/0                      53", "drwxrwxrwx 0/0                      53"), /resources: writable by other users/],
    [fixed.replace("-rwxr-xr-x 0/0                    2584", "-rwxr--r-- 0/0                    2584"), /AppRun must be a regular file executable by every user/],
    [fixed.replace(/^.*squashfs-root\/AppRun\n/m, ""), /AppRun must be a regular file executable by every user/],
    [fixed.replace(/^.*squashfs-root\n/m, ""), /SquashFS root directory must be enterable by every user/],
    [`${fixed}prw-r--r-- 0/0 0 2026-11-09 19:54 squashfs-root/pipe\n`, /pipe: unexpected special file/],
    ["", /No SquashFS entries/],
  ];
  for (const [listing, message] of cases) assert.throws(() => checkSquashfsPermissions(listing), message);
  assert.deepEqual(checkSquashfsPermissions(`${fixed}-rw-r--r-- 0/0 1 2026-11-09 19:54 squashfs-root/name with spaces.txt\n`), { entries: 15 });
});

test("AppDir normalization makes extracted 0700 trees usable by other users without following links", { skip: process.platform === "win32" }, async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "cf-compass-appdir-permissions-"));
  const appdir = path.join(directory, "squashfs-root");
  const outside = path.join(directory, "outside-secret");
  try {
    await mkdir(path.join(appdir, "usr", "lib"), { recursive: true });
    await writeFile(path.join(appdir, "AppRun"), "#!/bin/sh\n");
    await writeFile(path.join(appdir, "cf-compass"), "binary");
    await writeFile(path.join(appdir, "usr", "lib", "libexample.so"), "library");
    await writeFile(path.join(appdir, "helper"), "helper");
    await writeFile(outside, "outside");
    await symlink("usr/lib/libexample.so", path.join(appdir, "relative-link"));
    await symlink(outside, path.join(appdir, "outside-link"));
    // As left behind by --appimage-extract
    for (const dir of [appdir, path.join(appdir, "usr"), path.join(appdir, "usr", "lib")]) await chmod(dir, 0o700);
    await chmod(path.join(appdir, "AppRun"), 0o700);
    await chmod(path.join(appdir, "cf-compass"), 0o744);
    await chmod(path.join(appdir, "usr", "lib", "libexample.so"), 0o600);
    await chmod(path.join(appdir, "helper"), 0o4755);
    await chmod(outside, 0o600);

    assert.deepEqual(await normalizeAppDirPermissions(appdir), { directories: 3, executables: 3, files: 1, symlinks: 2 });
    for (const dir of [appdir, path.join(appdir, "usr"), path.join(appdir, "usr", "lib")]) assert.equal(await mode(dir), 0o755, dir);
    assert.equal(await mode(path.join(appdir, "AppRun")), 0o755);
    assert.equal(await mode(path.join(appdir, "cf-compass")), 0o755);
    assert.equal(await mode(path.join(appdir, "helper")), 0o755);
    assert.equal(await mode(path.join(appdir, "usr", "lib", "libexample.so")), 0o644);
    assert.equal(await mode(outside), 0o600, "A symbolic link target outside the AppDir must not change");
    assert.ok((await lstat(path.join(appdir, "outside-link"))).isSymbolicLink());
    await assert.rejects(normalizeAppDirPermissions(path.join(appdir, "relative-link")), /AppDir must be a real directory/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("repacking normalizes the AppDir before building and audits the stored payload afterwards", async () => {
  const script = await readFile(path.join(root, "scripts/repack-appimage.sh"), "utf8");
  const normalize = script.indexOf('prepare-appimage-launcher.mjs" --normalize-permissions "$appdir"');
  const build = script.indexOf('"${args[@]}" "$tmp/squashfs-root" "$output/$name"');
  const audit = script.indexOf('verify-appimage.mjs" --check-squashfs-permissions');
  const publish = script.indexOf('mv -f -- "$output/$name" "$appimage"');
  assert.ok(normalize > script.indexOf("appstreamcli validate"), "Normalize after every change to the AppDir");
  assert.ok(normalize > 0 && normalize < build, "Normalize before appimagetool");
  assert.ok(audit > build && audit < publish, "Audit the final payload before replacing the original");
  assert.match(script, /unsquashfs -lln -o "\$payload_offset"/);
});
