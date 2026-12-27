import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { browser, open } from "./browser.mjs";

after(() => browser.close());

const REPO = "/acme/payroll-api";
const SVG = 'url("data:image/svg+xml';
const PLACES = {
  "the file list": [REPO, "#repo-files-table a", [".editorconfig", "README.md", "build.gradle.kts", "rodar.sh"], " > svg"],
  "a list with other kinds of files": ["/labs/tools", "#repo-files-table a", [".gitignore", "dados.csv", "grande.zip", "guia.md", "logo.png", "main.go", "oculto.js"], " > svg"],
  "the tree of changed files": [`${REPO}/pulls/8/files`, "#diff-file-tree [title]", ["decimo-terceiro.md", "CalculoDecimoTerceiro.java"], " > .octicon-file"],
  "the heading of a changed file": [`${REPO}/pulls/8/files`, ".diff-file-header .file-link", ["docs/decimo-terceiro.md", "CalculoDecimoTerceiro.java"], "::before"],
  "the file finder": [`${REPO}/find/branch/main`, "#repo-find-file-table a", ["README.md", "folha.sql", "rodar.sh"], " > svg"],
  "code search": [`${REPO}/search?q=folha`, ".repo-search-result .file-link", ["README.md", "folha.sql"], "::before"],
  "the page of a file": [`${REPO}/src/branch/main/rodar.sh`, ".repo-path .active.section", ["rodar.sh"], "::before"],
  "a review comment": [`${REPO}/pulls/8`, ".file-comment", ["CalculoDecimoTerceiro.java"], "::before"],
  "the files of a release": ["/labs/tools/releases", ".attachment a[download]", ["ferramentas.tar.gz"], " > svg"],
};

const pictures = (page, links, names, part) => page.evaluate(([links, names, part]) => names.map((name) => {
  for (const closed of document.querySelectorAll("details:not([open])")) closed.open = true;
  const link = [...document.querySelectorAll(links)].find((node) => (node.title || node.textContent.trim()).endsWith(name));
  const [child, pseudo] = part.split("::");
  const node = child ? link.querySelector(`:scope${child}`) : link;
  const { maskImage, width, height } = getComputedStyle(node, pseudo && `::${pseudo}`);
  const plain = document.body.appendChild(document.createElement("i"));
  plain.style.maskImage = "var(--anvil-file-icon)";
  return { name, maskImage, width, height, plain: getComputedStyle(plain).maskImage };
}), [links, names, part]);

for (const [place, [path, links, names, part]] of Object.entries(PLACES)) {
  test(`${place} shows an icon for each kind of file`, async () => {
    const page = await open(path, { user: path.startsWith("/labs") ? "olga" : "marina" });
    await page.locator(links).first().waitFor({ state: "attached" });
    const shown = await pictures(page, links, names, part);
    for (const { name, maskImage, width, height, plain } of shown) {
      assert.ok(maskImage.startsWith(SVG), `${name}: ${maskImage.slice(0, 60)}`);
      assert.notEqual(maskImage, plain, `${name} has the plain icon`);
      assert.ok(width === height && ["16px", "17px"].includes(width), `${name}: ${width} ${height}`);
    }
    assert.equal(new Set(shown.map((icon) => icon.maskImage)).size, names.length, "the icons differ");
    assert.deepEqual(page.errors, []);
  });
}

test("files and folders share one color, which follows light and dark", async () => {
  const [light, dark] = await Promise.all([false, true].map(async (dark) => {
    const page = await open(REPO, { user: "marina", dark });
    return page.evaluate(() => {
      const file = getComputedStyle(document.querySelector("#repo-files-table .octicon-file"));
      const folder = getComputedStyle(document.querySelector("#repo-files-table .octicon-file-directory-fill"));
      return { file: file.backgroundColor, folder: folder.color };
    });
  }));
  assert.equal(light.file, light.folder);
  assert.equal(dark.file, dark.folder);
  assert.notEqual(light.file, dark.file);
});

test("the icons fit in the object that carries them to Forgejo", () => {
  const size = readFileSync(new URL("../css/anvil-files.css", import.meta.url)).length;
  assert.ok(size < 300_000, `${size} bytes`);
});
