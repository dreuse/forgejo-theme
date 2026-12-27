import assert from "node:assert/strict";
import { after, test } from "node:test";
import { URL, browser, open } from "./browser.mjs";

after(() => browser.close());

const box = (page, selector) => page.locator(selector).first().boundingBox();
const side = (page, title) => page.locator(".anvil-org section", { has: page.getByRole("heading", { name: title }) });

test("the header band reaches both edges of the page without a sideways scrollbar", async () => {
  for (const [path, width] of [["/labs", 1440], ["/labs", 390], ["/org/labs/members", 1440], ["/labs/-/projects", 1440], ["/org/labs/settings", 1440]]) {
    const page = await open(path, { user: "olga", width });
    const { edges, scroll } = await page.evaluate(() => {
      const band = document.querySelector(".page-content.organization > .ui.container");
      return { edges: getComputedStyle(band).borderImageOutset, scroll: document.documentElement.scrollWidth - innerWidth };
    });
    assert.match(edges, /px/, path);
    assert.ok(scroll <= 0, `${path} at ${width}px scrolls by ${scroll}px`);
  }
});

test("the front page has the large logo and the contact details, the other pages a small one", async () => {
  const [front, members] = await Promise.all(["/labs", "/org/labs/members"].map((path) => open(path, { user: "olga" })));
  assert.equal((await box(front, ".org-avatar")).width, 100);
  assert.equal(await front.getByText("Testes e ideias.").isVisible(), true);
  const band = await box(front, "#org-info");
  assert.ok(band.y >= 20, `the name starts ${band.y}px from the top`);
  const details = await front.locator("#org-info .meta > div").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
  assert.ok(details.length === 3 && new Set(details).size === 1, `${details}`);
  assert.equal((await box(members, ".org-avatar")).width, 32);
  assert.equal(await members.getByText("Testes e ideias.").isVisible(), false);
});

test("search, filters and the button for a new repository share one row", async () => {
  const page = await open("/labs", { user: "olga" });
  const button = await page.getByRole("main").getByRole("link", { name: "New repository" }).boundingBox();
  const search = await box(page, "#repo-search-form input[type=search]");
  assert.ok(Math.abs(button.y + button.height / 2 - search.y - search.height / 2) < 2, `${button.y} and ${search.y}`);
  assert.ok(button.x > search.x + search.width);
  assert.match(await page.getByRole("main").getByRole("link", { name: "New repository" }).getAttribute("href"), /\/repo\/create\?org=\d+$/);
});

for (const path of ["/labs?q=tools", "/explore/repos?q=tools"]) {
  test(`a repository shows its facts in one line below its description, ${path}`, async () => {
    const page = await open(path, { user: "olga" });
    const row = page.locator('.flex-item:has(a.name[href="/labs/tools"])');
    const issues = row.getByRole("link", { name: /^Issues: \d+$/ });
    assert.equal(await issues.getAttribute("href"), "/labs/tools/issues");
    assert.equal(await row.getByRole("link", { name: /^Pull requests: \d+$/ }).getAttribute("href"), "/labs/tools/pulls");
    const middle = async (locator) => {
      const { y, height } = await locator.boundingBox();
      return y + height / 2;
    };
    const line = [await middle(row.getByText("Go", { exact: true })), await middle(issues), await middle(row.locator("relative-time"))];
    assert.ok(Math.max(...line) - Math.min(...line) < 3, line.join());
    assert.ok(line[0] > await middle(row.getByText("Ferramentas internas.")) + 10);
  });
}

test("a repository without open issues or pull requests does not count them", async () => {
  const page = await open("/labs?q=empty", { user: "olga" });
  await page.locator('.flex-item:has(a.name[href="/labs/empty"])').waitFor();
  assert.equal(await page.getByRole("link", { name: /^(Issues|Pull requests): / }).count(), 0);
});

test("the side lists people, languages and topics, and each one leads somewhere", async () => {
  const page = await open("/labs", { user: "olga" });
  assert.equal(await side(page, "Members").getByRole("link").first().getAttribute("href"), "/org/labs/members");
  assert.ok(await side(page, "Members").locator("img").count() >= 1);
  const language = side(page, "Top languages").getByRole("link", { name: "Go" });
  await language.click();
  await page.waitForURL(`${URL}/labs?language=Go`);
  assert.deepEqual(await page.locator(".flex-list a.name").allTextContents(), ["tools"]);
  await side(page, "Top languages").getByRole("link", { name: "Go" }).click();
  await page.waitForURL(`${URL}/labs`);
  await side(page, "Topics").getByRole("link", { name: "folha" }).click();
  await page.waitForURL(`${URL}/labs?q=folha&topic=1`);
  assert.deepEqual(await page.locator(".flex-list a.name").allTextContents(), ["tools"]);
  assert.deepEqual(page.errors, []);
});

test("an organization without languages or topics shows only its people", async () => {
  const page = await open("/acme", { user: "marina", prepare: (p) => p.route("**/explore/repos?**", (route) => route.fulfill({ contentType: "text/html", body: "<div class=explore></div>" })) });
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith("anvil-pictures-at-")));
  assert.deepEqual(await page.locator(".anvil-org h2:visible").allTextContents().then((all) => all.map((text) => text.trim())), ["Members"]);
});

test("members stand in one frame", async () => {
  const page = await open("/org/labs/members", { user: "olga" });
  const style = await page.locator(".organization.members .list").evaluate((node) => getComputedStyle(node).borderTopWidth + getComputedStyle(node).borderTopLeftRadius);
  assert.equal(style, "1px6px");
});
