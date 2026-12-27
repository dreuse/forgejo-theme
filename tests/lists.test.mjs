import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open } from "./browser.mjs";

after(() => browser.close());

const tabs = (page) => page.locator(".anvil-tabs a").evaluateAll((nodes) => nodes.map((node) => node.innerText.replace(/\s+/g, " ").trim()));

test("the sidebar opens every open issue in your repositories, whoever wrote it", async () => {
  const page = await open("/", { user: "marina" });
  await page.locator("#navbar").getByRole("link", { name: "Issues", exact: true }).click();
  await page.waitForURL("**/issues?*");
  assert.equal(await page.locator("#issue-list .flex-item").count(), 7);
  assert.deepEqual(await tabs(page), ["In your repositories 7", "Assigned to you 3", "Created by you 1", "Mentioning you 0"]);
  assert.equal(await page.locator(".anvil-tabs [aria-current]").innerText(), "In your repositories\n7");
});

test("the sidebar opens every open pull request in your repositories", async () => {
  const page = await open("/", { user: "marina" });
  await page.locator("#navbar").getByRole("link", { name: "Pull requests", exact: true }).click();
  await page.waitForURL("**/pulls?*");
  assert.equal(await page.locator("#issue-list .flex-item").count(), 4);
  assert.deepEqual((await tabs(page)).map((text) => text.replace(/ \d+$/, "")), ["In your repositories", "Assigned to you", "Review requested", "Created by you", "Reviewed by you", "Mentioning you"]);
});

test("choosing a project keeps the tab you are on", async () => {
  const page = await open("/issues?type=your_repositories", { user: "marina" });
  const links = await page.locator('[data-test-tag="filter-project"] a').evaluateAll((nodes) => nodes.map((node) => new URL(node.href).searchParams.get("type")));
  assert.ok(links.length > 1);
  assert.deepEqual([...new Set(links)], ["your_repositories"]);
});

test("a repository in the milestone list shows only its own milestones", async () => {
  const page = await open("/milestones", { user: "olga" });
  const cards = page.locator(".milestone-card");
  const all = await cards.count();
  const current = page.locator(".flex-container-nav [aria-current]");
  assert.match(await current.innerText(), /In your repositories/);
  await page.locator(".flex-container-nav").getByRole("link", { name: /\/tools/ }).click();
  await page.waitForURL("**/milestones?*");
  assert.equal(await cards.count(), 1);
  assert.match(await current.innerText(), /^labs\/tools/);
  await page.locator(".flex-container-nav").getByRole("link", { name: /In your repositories/ }).click();
  await page.waitForURL((url) => !url.search.includes("repos="));
  assert.equal(await cards.count(), all);
});

for (const width of [1320, 1100, 390]) {
  test(`milestones line up whatever the length of their names at ${width} px`, async () => {
    const page = await open("/milestones", { user: "olga", width });
    const cards = await page.locator(".milestone-card").evaluateAll((nodes) => nodes.map((node) => {
      const box = (selector) => node.querySelector(selector).getBoundingClientRect();
      return { title: Math.round(box("h3").left), bar: Math.round(box("progress").left), clear: box("h3").right <= box("progress").left || box("h3").bottom <= box("progress").top };
    }));
    assert.ok(cards.length > 3);
    assert.equal(new Set(cards.map(({ title }) => title)).size, 1);
    assert.equal(new Set(cards.map(({ bar }) => bar)).size, 1);
    assert.ok(cards.every(({ clear }) => clear));
  });
}

for (const tab of ["repos", "users", "organizations"]) {
  test(`explore ${tab}: the first row keeps its distance and the buttons look alike`, async () => {
    const page = await open(`/explore/${tab}`, { user: "olga" });
    const { gap, border } = await page.evaluate(() => {
      const list = document.querySelector(".explore .flex-list");
      const first = list.querySelector(".flex-item-main");
      return { gap: first.getBoundingClientRect().top - list.getBoundingClientRect().top, border: [...document.querySelectorAll(".explore .filter.menu .ui.dropdown.item, .explore .list-header summary")].map((node) => getComputedStyle(node).borderTopWidth) };
    });
    assert.ok(gap >= 12, `${gap}`);
    assert.ok(border.length && border.every((width) => width === "1px"), border.join());
  });
}

test("explore, issues and milestones start at the same left edge", async () => {
  const edges = await Promise.all(["/issues", "/pulls", "/milestones", "/explore/repos", "/explore/users"].map(async (path) => {
    const page = await open(path, { user: "olga", width: 1600 });
    return page.evaluate(() => Math.round(document.querySelector(".page-content .anvil-tabs, .page-content .flex-container, .page-content.explore .flex-list").getBoundingClientRect().left));
  }));
  assert.equal(new Set(edges).size, 1, JSON.stringify(edges));
});

const BOXES = {
  "/issues?type=your_repositories": "#issue-list", "/milestones": ".milestone-list", "/notifications": "#notification_table",
  "/explore/repos": ".flex-list", "/explore/users": ".flex-list", "/explore/organizations": ".flex-list",
  "/marina": ".flex-list", "/acme": ".flex-list",
  "/acme/payroll-api/milestones": ".milestone-list", "/acme/payroll-api/projects": ".milestone-list", "/acme/integrations/actions": ".run-list",
  "/labs/-/packages": "div:has(> .flex-list)",
  "/acme/payroll-api/pulls/8/files": "#diff-file-tree", "/acme/payroll-api/pulls/8/files?style=unified": ".comment-code-cloud",
};
for (const [path, box] of Object.entries(BOXES)) {
  test(`${box} on ${path} has a border that its content does not touch`, async () => {
    for (const width of [1320, 390]) {
      const page = await open(path, { user: "marina", width });
      if (width === 390 && box === "#diff-file-tree") continue;
      const list = page.locator(`.page-content ${box}`).first();
      await list.waitFor();
      const { sides, gaps } = await list.evaluate((node) => {
        const { left, right } = node.getBoundingClientRect();
        const inside = [...node.querySelectorAll("a, span, relative-time, .anvil-tile")].map((child) => child.getBoundingClientRect()).filter(({ width }) => width > 0);
        const { borderLeftWidth, borderRightWidth, borderBottomWidth } = getComputedStyle(node);
        return { sides: [borderLeftWidth, borderRightWidth, borderBottomWidth], gaps: [Math.min(...inside.map((child) => child.left)) - left, right - Math.max(...inside.map((child) => child.right))] };
      });
      assert.deepEqual(sides, ["1px", "1px", "1px"], `${width}px`);
      assert.ok(gaps.every((gap) => gap >= 8), `${width}px: ${gaps}`);
    }
  });
}

for (const width of [1920, 1370, 1240, 1024, 820, 390]) {
  test(`a long commit title keeps the file list in its column, ${width}px`, async () => {
    const page = await open("/acme/integrations/src/branch/receipt", { user: "marina", width });
    const { column, table, readme, dates, title, more } = await page.evaluate(() => {
      const box = (selector) => document.querySelector(selector).getBoundingClientRect();
      return {
        column: box(".code-search").right, table: box("#repo-files-table").right, readme: box("#readme").right,
        dates: Math.max(...[...document.querySelectorAll("#repo-files-table td.age")].map((cell) => cell.getBoundingClientRect().right)),
        title: box(".latest-commit .message-wrapper").width, more: box(".latest-commit .ellipsis-button").right - box(".latest-commit .commit-summary").right,
      };
    });
    assert.ok(Math.abs(table - column) <= 1, `the table ends at ${table}, its column at ${column}`);
    assert.ok(Math.abs(table - readme) <= 1, `the table ends at ${table}, the README at ${readme}`);
    assert.ok(dates <= table, `${dates}`);
    assert.ok(title >= (width < 768 ? 40 : 180), `the title is ${title}px wide`);
    assert.ok(more <= 0, `the button for the full message is cut by ${more}px`);
  });
}

for (const path of ["", "/receipt.md"]) {
  test(`the full commit message opens below its title, ${path || "file list"}`, async () => {
    const page = await open(`/acme/integrations/src/branch/receipt${path}`, { user: "marina", width: 1370 });
    await page.locator(".latest-commit .ellipsis-button").click();
    const title = await page.locator(".latest-commit .message-wrapper").boundingBox();
    const body = await page.locator(".latest-commit .commit-body").boundingBox();
    assert.ok(body.y >= title.y + title.height && Math.abs(body.x - title.x) <= 1, JSON.stringify({ title, body }));
  });
}

test("the open tab of a long row is in view on a phone", async () => {
  const page = await open("/pulls?type=mentioned", { user: "marina", width: 390 });
  const tab = await page.locator(".anvil-tabs [aria-current]").boundingBox();
  assert.ok(tab.x >= 0 && tab.x + tab.width <= 390, JSON.stringify(tab));
  assert.equal(await page.evaluate(() => scrollY), 0);
});

test("a notification gives its title the width of the phone", async () => {
  const page = await open("/notifications", { user: "marina", width: 390 });
  const { width } = await page.locator(".notifications-link").first().boundingBox();
  assert.ok(width >= 220, `${width}`);
});

test("commits fit on a phone with message, author and actions", async () => {
  const page = await open("/acme/payroll-api/commits/branch/main", { user: "marina", width: 390 });
  const table = page.locator(".commit-table");
  assert.ok(await table.evaluate((node) => node.scrollWidth <= node.clientWidth));
  const { width } = await page.locator("#commits-table .message").nth(1).boundingBox();
  assert.ok(width >= 220, `${width}`);
  for (const part of [".author", "relative-time", "[data-clipboard-text]"]) assert.ok(await page.locator(`#commits-table tbody tr`).first().locator(part).first().isVisible());
});
