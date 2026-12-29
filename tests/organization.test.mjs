import assert from "node:assert/strict";
import { after, test } from "node:test";
import { URL, api, browser, open } from "./browser.mjs";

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
  assert.equal(await front.getByText("Tests and ideas.").isVisible(), true);
  const band = await box(front, "#org-info");
  assert.ok(band.y >= 20, `the name starts ${band.y}px from the top`);
  const details = await front.locator("#org-info .meta > div").evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top));
  assert.ok(details.length === 3 && new Set(details).size === 1, `${details}`);
  assert.equal((await box(members, ".org-avatar")).width, 32);
  assert.equal(await members.getByText("Tests and ideas.").isVisible(), false);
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
    assert.ok(line[0] > await middle(row.getByText("Internal tools.")) + 10);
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
  await side(page, "Topics").getByRole("link", { name: "payroll" }).click();
  await page.waitForURL(`${URL}/labs?q=payroll&topic=1`);
  assert.deepEqual(await page.locator(".flex-list a.name").allTextContents(), ["tools"]);
  assert.deepEqual(page.errors, []);
});

test("an organization without languages or topics shows only its people", async () => {
  const page = await open("/acme", { user: "marina", prepare: (p) => p.route("**/explore/repos?**", (route) => route.fulfill({ contentType: "text/html", body: "<div class=explore></div>" })) });
  await page.waitForFunction(() => Object.keys(localStorage).some((key) => key.startsWith("anvil-pictures-at-")));
  assert.deepEqual(await page.locator(".anvil-org h2:visible").allTextContents().then((all) => all.map((text) => text.trim())), ["Members"]);
});

const rows = (page) => page.locator(".anvil-row:visible");
const show = (page, name) => page.locator(".anvil-roster-bar").getByRole("button", { name }).click();

test("the members filter finds a person of the second page, and Remove there removes only that person", async () => {
  await api("POST", "/admin/users", { username: "zulu", full_name: "Zulú Leaving", email: "zulu@example.com", password: "preview-only-1", must_change_password: false });
  const team = (await api("GET", "/orgs/labs/teams", undefined, "olga")).find(({ name }) => name === "operators").id;
  await api("PUT", `/teams/${team}/members/zulu`, undefined, "olga");
  const before = (await api("GET", "/orgs/labs/members?limit=50", undefined, "olga")).map(({ login }) => login);
  try {
    const page = await open("/org/labs/members", { user: "olga" });
    assert.equal(await page.locator(".anvil-row", { hasText: "zulu" }).count(), 0);
    await page.getByLabel("Filter members").fill("zulu leaving");
    await rows(page).filter({ hasText: "zulu" }).waitFor();
    assert.equal(await rows(page).count(), 1);
    await rows(page).locator("summary").click();
    await rows(page).getByRole("button", { name: "Remove" }).click();
    const dialog = page.locator("#remove-organization-member");
    await dialog.getByText("Zulú Leaving").waitFor();
    await Promise.all([page.waitForEvent("load"), dialog.locator(".ok.button, .primary.button").click()]);
    const after = (await api("GET", "/orgs/labs/members?limit=50", undefined, "olga")).map(({ login }) => login);
    assert.deepEqual(after, before.filter((login) => login !== "zulu"));
  } finally {
    await api("DELETE", "/admin/users/zulu?purge=true");
  }
});

test("a member who is not an owner sees no two-factor state, no teams and no actions of other people", async () => {
  const page = await open("/org/labs/members", { user: "operator01" });
  assert.ok(await rows(page).count() > 1);
  assert.equal(await page.locator(".anvil-warn, [data-show='unprotected'], [data-is*='unprotected'], [data-team], select[data-filter]").count(), 0);
  assert.deepEqual(await page.locator(".anvil-row:has(details) .anvil-row-name > a").allTextContents(), ["operator01"]);
  const teams = await open("/org/labs/teams", { user: "operator01" });
  assert.deepEqual(await teams.locator(".anvil-row:has(details, .anvil-faces, .anvil-count) .anvil-row-name > a").allTextContents(), ["operators"]);
});

test("teams are found by the name of a member, by membership and by being empty", async () => {
  const page = await open("/org/labs/teams", { user: "olga" });
  const names = () => rows(page).locator(".anvil-row-name > a").allTextContents().then((all) => all.sort());
  await show(page, "Yours");
  const yours = await names();
  await show(page, "Empty");
  assert.ok((await names()).includes("archive"));
  assert.ok(!(await names()).some((name) => yours.includes(name) || name === "operators"));
  await show(page, "All");
  await page.getByLabel("Filter teams").fill("zoe ultima");
  assert.deepEqual(await names(), ["operators"]);
  assert.deepEqual(yours.includes("Owners"), true);
});
