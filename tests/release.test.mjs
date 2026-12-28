import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { test } from "node:test";

const CONTAINER = "forgejo-theme-preview";
const original = (path) => execFileSync("docker", ["exec", CONTAINER, "forgejo", "embedded", "view", path], { encoding: "utf8" });
const folder = () => mkdtempSync(join(tmpdir(), "forgejo-theme-"));
const templates = readdirSync("templates", { recursive: true }).filter((path) => path.endsWith(".tmpl"));

const body = (path) => original(path).trim().split("\n");
for (const [path, stock] of [
  ["templates/user/dashboard/dashboard.tmpl", (lines) => lines.slice(1, -1)],
  ["templates/user/dashboard/issues.tmpl", (lines) => lines.slice(1, -1)],
  ["templates/user/dashboard/milestones.tmpl", (lines) => lines.slice(1, -1)],
  ["templates/repo/actions/list_inner.tmpl", (lines) => lines],
  ["templates/user/notification/notification.tmpl", (lines) => lines.slice(1, -1)],
  ["templates/user/notification/notification_div.tmpl", (lines) => lines],
]) {
  test(`other themes get Forgejo's own ${path}, word for word`, () => {
    const wanted = stock(body(path)).join("\n");
    assert.ok(readFileSync(path, "utf8").includes(`\n{{else}}\n${wanted}\n{{end}}\n`), "Forgejo changed this page: copy the new version into the else branch");
  });
}

for (const path of ["templates/repo/issue/view_content.tmpl", "templates/org/home.tmpl", "templates/explore/repo_list.tmpl", "templates/projects/view.tmpl"]) {
  test(`${path} only adds lines to Forgejo's own`, () => {
    const kept = readFileSync(path, "utf8").split("\n").filter((line) => !line.includes("anvil"));
    assert.equal(kept.join("\n").trim(), original(path).trim(), "Forgejo changed this page: add our lines to the new version");
  });
}

test("the stylesheet links are still the ones Forgejo writes", () => {
  assert.equal(readFileSync("templates/base/head_style.tmpl", "utf8").trim(), original("templates/base/head_style.tmpl").trim());
});

test("the hooks we fill are still empty in Forgejo", () => {
  for (const hook of ["extra_links", "footer"]) assert.equal(original(`templates/custom/${hook}.tmpl`).trim(), "");
});

test("the preview runs the pinned image", () => {
  const running = execFileSync("docker", ["inspect", "--format", "{{.Config.Image}}", CONTAINER], { encoding: "utf8" });
  assert.equal(running.trim(), readFileSync("preview/image", "utf8").trim());
});

test("a release copies every file and notices later edits", () => {
  const target = folder();
  assert.notEqual(spawnSync("./release.sh", [target]).status, 0, "refuses a folder that is not the Forgejo deployment");
  writeFileSync(join(target, "forgejo.env"), "");
  execFileSync("./release.sh", [target]);
  const theme = join(target, "theme");
  const check = () => spawnSync("shasum", ["-a", "256", "-c", "SHA256SUMS"], { cwd: theme }).status;
  const files = [...readdirSync("css").map((file) => join("css", file)), ...templates.map((file) => join("templates", file))];
  const revision = readFileSync(join(theme, "REVISION"), "utf8").trim();
  const versioned = (file) => /theme-anvil|head_style/.test(file);
  for (const file of files.filter((name) => !versioned(name))) assert.deepEqual(readFileSync(join(theme, basename(file))), readFileSync(file));
  for (const name of ["auto", "light", "dark"]) {
    const imports = readFileSync(join(theme, `theme-anvil-${name}.css`), "utf8").match(/@import "[^"]+"/g);
    assert.ok(imports.length >= 3 && imports.every((line) => line.endsWith(`.css?v=${revision}"`)), imports.join());
  }
  assert.match(readFileSync(join(theme, "head_style.tmpl"), "utf8"), new RegExp(`theme-.*\\.css\\?v={{AssetVersion}}-${revision}">`));
  assert.equal(readdirSync(theme).length, files.length + 4);
  assert.deepEqual(readFileSync(join(theme, "IMAGE")), readFileSync("preview/image"));
  const version = execFileSync("docker", ["exec", CONTAINER, "forgejo", "--version"], { encoding: "utf8" }).split(" ")[2];
  assert.match(version, /^\d+\.\d+\.\d+/);
  assert.equal(readFileSync(join(theme, "version.env"), "utf8"), `THEME_FORGEJO=${version}\n`);
  assert.equal(check(), 0);
  appendFileSync(join(theme, "anvil.css"), "\n");
  assert.notEqual(check(), 0);
});

test("a release reads its target from the folder it is run in", () => {
  const cwd = folder();
  mkdirSync(join(cwd, "deployment"));
  writeFileSync(join(cwd, "deployment", "forgejo.env"), "");
  execFileSync(resolve("release.sh"), ["deployment"], { cwd });
  assert.ok(existsSync(join(cwd, "deployment/theme/SHA256SUMS")));
  const wrong = spawnSync(resolve("release.sh"), ["missing"], { cwd, encoding: "utf8" });
  assert.match(wrong.stderr, /missing is not the Forgejo deployment folder/);
});

test("a wrong port leaves the running preview alone", () => {
  const bin = folder();
  writeFileSync(join(bin, "docker"), `#!/bin/sh\ntouch "${bin}/called"\n`, { mode: 0o755 });
  const { status, stderr } = spawnSync("./preview/run.sh", { env: { PATH: `${bin}:/usr/bin:/bin`, PORT: "33x0" }, encoding: "utf8" });
  assert.notEqual(status, 0);
  assert.match(stderr, /PORT/);
  assert.equal(existsSync(join(bin, "called")), false);
});
