import assert from "node:assert/strict";
import { after, test } from "node:test";
import { api, browser, open, URL } from "./browser.mjs";

after(() => browser.close());

const LISTS = ".page-content :is(.flex-list, .milestone-list)";
const box = (page) => page.locator('[role="main"] input[type="search"][name="q"]');
const rows = (page) => page.locator(`${LISTS} > *`).evaluateAll((nodes) => nodes.map((node) => node.querySelector(".flex-item-title, h3")?.textContent.replace(/\s+/g, " ").trim() ?? ""));
const links = (page) => page.locator('[role="main"] a[href*="q="]').evaluateAll((nodes) => nodes.map((node) => `${node.textContent.replace(/\s+/g, " ").trim()} ${node.search}`));
const type = async (page, text) => {
  await page.evaluate(() => (window.same = true));
  await box(page).fill("");
  await box(page).pressSequentially(text, { delay: 20 });
  await page.waitForURL((url) => url.searchParams.get("q") === text);
  await page.locator('[role="main"] [aria-busy="true"]').waitFor({ state: "detached" });
};

const PAGES = {
  "/explore/repos": "pay", "/explore/users": "ma", "/explore/organizations": "la", "/acme": "pay", "/marina?tab=stars": "pay",
  "/issues?type=your_repositories": "payroll", "/pulls?type=your_repositories": "zzzz", "/milestones": "new",
  "/acme/payroll-api/issues": "payroll", "/acme/payroll-api/milestones": "new", "/acme/payroll-api/projects": "zzzz", "/acme/-/projects": "zzzz",
  "/labs/-/packages": "zzzz",
};
for (const [path, text] of Object.entries(PAGES)) {
  test(`${path} shows what "${text}" finds while it is typed`, async () => {
    const page = await open(path, { user: "marina" });
    const before = await rows(page);
    await type(page, text);
    const found = [await rows(page), await links(page)];
    assert.notDeepEqual(found[0], before);
    assert.equal(await page.evaluate(() => window.same), true, "the page was loaded again");
    assert.equal(await box(page).evaluate((node) => node === document.activeElement && node.value), text);
    await page.reload();
    assert.deepEqual(found, [await rows(page), await links(page)]);
    await type(page, "");
    assert.deepEqual(await rows(page), before);
    assert.deepEqual(page.errors, []);
  });
}

test("repositories found while typing keep their pictures and activity", async () => {
  const page = await open("/explore/repos", { user: "marina" });
  await page.locator(".anvil-activity svg").first().waitFor();
  await type(page, "payroll");
  const count = await page.locator(".flex-list > .flex-item").count();
  assert.ok(count > 0);
  assert.equal(await page.locator(".flex-item-leading .anvil-tile").count(), count);
  await page.locator(".flex-list .anvil-activity svg").first().waitFor();
});

test("a late answer never replaces a newer one", async () => {
  const page = await open("/explore/repos", { user: "marina" });
  await page.route(/[?&]q=pay(&|$)/, async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue().catch(() => {});
  });
  await box(page).fill("pay");
  await page.waitForTimeout(500);
  await type(page, "infra");
  const found = await rows(page);
  await page.waitForTimeout(1500);
  assert.deepEqual(await rows(page), found);
  assert.match(page.url(), /q=infra/);
});

test("a failed search keeps the list and says so", async () => {
  const page = await open("/explore/repos", { user: "marina" });
  const before = await rows(page);
  await page.route(/[?&]q=pay/, (route) => route.abort());
  await box(page).fill("pay");
  const message = page.getByText("Did not load. Press Enter to try again.");
  await message.waitFor();
  assert.deepEqual(await rows(page), before);
  await page.unroute(/[?&]q=pay/);
  await type(page, "infra");
  assert.equal(await message.count(), 0);
});

test("leaving the search box does not load the page again", async () => {
  const page = await open("/explore/repos", { user: "marina" });
  await type(page, "pay");
  await box(page).blur();
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => window.same), true);
});

test("lists of several pages are searched too", async (context) => {
  const many = Array.from({ length: 45 }, (_, index) => `many-${index}`);
  await api("POST", "/orgs", { username: "crowd" });
  context.after(async () => {
    await Promise.all(many.map((name) => api("DELETE", `/repos/crowd/${name}`)));
    await api("DELETE", "/orgs/crowd");
  });
  for (const name of many) await api("POST", "/orgs/crowd/repos", { name, private: true });
  for (const name of many) await api("POST", "/repos/crowd/many-0/issues", { title: `Crowded ${name}` });
  const pages = (page) => page.locator(".page.buttons a[href]").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href")));
  for (const [path, texts] of Object.entries({
    "/explore/repos": ["many", "infra", "many-1", "zzzz"], "/crowd": ["many-1", "zzzz", "many"], "/explore/repos?q=infra": ["many"],
    "/crowd/many-0/issues": ["zzzz", "crowded"], "/issues?type=your_repositories": ["zzzz", "crowded"],
  })) {
    const page = await open(path, { user: "marina" });
    for (const text of texts) {
      await type(page, text);
      const found = [await rows(page), await links(page), await pages(page)];
      const fresh = await open(page.url().slice(URL.length), { user: "marina" });
      assert.deepEqual(found, [await rows(fresh), await links(fresh), await pages(fresh)], `${path} ${text}`);
    }
  }
});

test("issues found while typing can be selected", async () => {
  const page = await open("/acme/payroll-api/issues", { user: "marina" });
  await page.locator(".issue-checkbox").first().check();
  await type(page, "payroll");
  const actions = page.locator("#issue-actions");
  assert.equal(await actions.isVisible(), false);
  await page.locator(".issue-checkbox").first().check();
  assert.equal(await actions.isVisible(), true);
  await page.locator(".issue-checkbox").first().uncheck();
  assert.equal(await actions.isVisible(), false);
  await page.locator(".issue-checkbox-all").check();
  const boxes = await page.locator(".issue-checkbox").evaluateAll((nodes) => nodes.map((node) => node.checked));
  assert.ok(boxes.length && boxes.every(Boolean));
  assert.equal(await actions.isVisible(), true);
});

test("a milestone found while typing can be deleted, and only that one", async () => {
  const page = await open("/acme/payroll-api/milestones", { user: "marina" });
  await type(page, "new");
  const button = page.locator(".milestone-card .delete-button");
  const id = await button.getAttribute("data-id");
  let sent;
  await page.route("**/milestones/delete", async (route) => {
    sent = route.request().postData();
    await route.abort();
  });
  await button.click();
  await page.locator("#delete-milestone .ok, #delete-milestone .primary, #delete-milestone .red").first().click();
  await page.waitForTimeout(500);
  assert.match(sent, new RegExp(`name="id"\\s+${id}\\s|^id=${id}$`));
});

test("the checks of a pull request found while typing lead to it", async () => {
  const page = await open("/pulls?type=your_repositories", { user: "marina" });
  const title = page.locator("#issue-list .flex-item:has([data-tippy='commit-statuses']) .issue-title").first();
  const word = (await title.innerText()).split(" ").find((part) => /^[a-z]{5,}$/i.test(part)).toLowerCase();
  const href = await title.getAttribute("href");
  await type(page, word);
  const row = page.locator("#issue-list .flex-item", { has: page.locator(`.issue-title[href="${href}"]`) });
  assert.equal(await row.getByRole("link", { name: "Checks" }).evaluate((node) => node.pathname), href);
});

test("an unfinished word explains why no issue is found", async () => {
  const page = await open("/issues?type=your_repositories", { user: "marina" });
  await type(page, "payro");
  assert.ok(await page.getByText("Issues and pull requests only match whole words.").isVisible());
});

test("code and commits are still searched with Enter", async () => {
  const page = await open("/acme/payroll-api/commits/branch/main", { user: "marina" });
  await box(page).fill("pay");
  await page.waitForTimeout(800);
  assert.equal(page.url(), `${URL}/acme/payroll-api/commits/branch/main`);
});

test("an address with two slashes never searches another site", async () => {
  const page = await open("//acme/-/projects", { user: "marina" });
  let asked = false;
  await page.route("http://acme/**", (route) => {
    asked = true;
    return route.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "text/html", body: "" });
  });
  await box(page).fill("zzzz");
  await page.waitForURL((url) => url.searchParams.get("q") === "zzzz", { timeout: 3000 }).catch(() => {});
  assert.equal(asked, false);
  assert.deepEqual(await rows(page), []);
});

for (const path of ["/issues?type=your_repositories", "/milestones", "/acme/payroll-api/issues", "/explore/repos"]) {
  test(`nothing covers the message about a failed search on ${path}`, async () => {
    const page = await open(path, { user: "marina" });
    await page.route(/[?&]q=corr/, (route) => route.abort());
    await box(page).fill("corr");
    const message = page.getByText("Did not load. Press Enter to try again.");
    await message.waitFor();
    const covered = await message.evaluate((node) => {
      const { left, right, top, bottom } = node.getBoundingClientRect();
      const points = Array.from({ length: 100 }, (_, index) => [left + 6 + ((right - left - 12) * index) / 100, index % 2 ? top + 5 : bottom - 5]);
      return points.filter(([x, y]) => document.elementFromPoint(x, y) !== node).length;
    });
    assert.equal(covered, 0);
  });
}
