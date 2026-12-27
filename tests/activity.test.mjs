import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open } from "./browser.mjs";

after(() => browser.close());

const WEEK = 6048e5;
const sunday = Math.floor((Date.now() - 3 * 864e5) / WEEK) * WEEK + 3 * 864e5;
const weeks = (counts) => Object.fromEntries(counts.map(([ago, commits]) => [sunday - ago * WEEK, { week: sunday - ago * WEEK, additions: 1, deletions: 1, commits }]));
const graph = (page, name) => page.locator(`.flex-item:has(a.name[href="/acme/${name}"]) .anvil-activity`);

function served(answers, asked = []) {
  return (page) => page.route("**/activity/recent-commits/data", async (route) => {
    const name = new globalThis.URL(route.request().url()).pathname.split("/")[2];
    asked.push(name);
    const answer = (answers[name] ?? [{ status: 200, json: {} }]);
    await route.fulfill(answer.length > 1 ? answer.shift() : answer[0]);
  });
}

test("every repository shows its commits of the last year, and leads to them", async () => {
  const page = await open("/acme", { user: "marina", prepare: served({ "payroll-api": [{ status: 200, json: weeks([[0, 4], [10, 20], [51, 6], [70, 900]]) }] }) });
  const link = graph(page, "payroll-api");
  await link.locator("polyline").waitFor();
  assert.equal(await link.getAttribute("aria-label"), "30 commits in the last year");
  assert.equal(await link.getAttribute("href"), "/acme/payroll-api/activity/recent-commits");
  const points = await link.locator("polyline").evaluate((node) => [...node.points].map(({ x, y }) => [x, y]));
  assert.equal(points.length, 52);
  const heights = points.map(([, y]) => y);
  assert.equal(heights.indexOf(Math.min(...heights)), 41);
  assert.equal(heights[0] < heights[1] && heights[51] < heights[50], true);
  assert.deepEqual(page.errors, []);
});

test("a few commits stay a small bump", async () => {
  const page = await open("/acme", { user: "marina", prepare: served({ infra: [{ status: 200, json: weeks([[5, 1]]) }] }) });
  await graph(page, "infra").locator("polyline").waitFor();
  const [top, bottom] = await graph(page, "infra").locator("polyline").evaluate((node) => { const all = [...node.points].map(({ y }) => y); return [Math.min(...all), Math.max(...all)]; });
  assert.ok(bottom - top > 0 && bottom - top < 6, `${bottom - top}`);
});

test("it waits while the server prepares the numbers, and never moves the row", async () => {
  const page = await open("/acme", { user: "marina", prepare: served({ infra: [{ status: 202 }, { status: 200, json: weeks([[1, 12]]) }] }) });
  await graph(page, "infra").waitFor({ state: "attached" });
  const before = await page.locator('.flex-item:has(a.name[href="/acme/infra"])').boundingBox();
  await graph(page, "infra").locator("polyline").waitFor();
  assert.deepEqual(await page.locator('.flex-item:has(a.name[href="/acme/infra"])').boundingBox(), before);
});

test("no more than two repositories are prepared at once", async () => {
  let running = 0;
  let most = 0;
  const page = await open("/acme", { user: "marina", prepare: (p) => p.route("**/activity/recent-commits/data", async (route) => {
    most = Math.max(most, ++running);
    await new Promise((done) => setTimeout(done, 100));
    running--;
    await route.fulfill({ json: weeks([[1, 3]]) });
  }) });
  await page.waitForFunction(() => document.querySelectorAll(".anvil-activity polyline").length === 6);
  assert.equal(most, 2);
});

test("a second visit asks only for repositories that changed since yesterday", async () => {
  const asked = [];
  const page = await open("/acme", { user: "marina", prepare: served({ infra: [{ status: 200, json: weeks([[1, 3]]) }] }, asked) });
  const settled = () => page.waitForFunction(() => Object.keys(JSON.parse(localStorage[Object.keys(localStorage).find((key) => key.startsWith("anvil-activity"))] ?? "{}")).length === 6);
  await settled();
  assert.equal(asked.length, 6);
  await page.reload();
  await graph(page, "infra").locator("polyline").waitFor();
  assert.equal(asked.length, 6);
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("anvil-activity"));
    const known = JSON.parse(localStorage[key]);
    known["acme/infra"].updated = "2020-01-01T00:00:00Z";
    known["acme/time-clock"].updated = "2020-01-01T00:00:00Z";
    known["acme/infra"].asked -= 2 * 864e5;
    localStorage[key] = JSON.stringify(known);
  });
  await page.reload();
  await page.waitForTimeout(500);
  assert.deepEqual(asked.slice(6), ["infra"]);
});

test("a repository without commits or with an error keeps an empty place", async () => {
  const page = await open("/acme", { user: "marina", prepare: served({ infra: [{ status: 404 }], "time-clock": [{ status: 500 }], "payroll-api": [{ status: 200, json: weeks([[1, 3]]) }] }) });
  await graph(page, "payroll-api").locator("polyline").waitFor();
  for (const name of ["infra", "time-clock"]) {
    assert.equal(await graph(page, name).locator("polyline").count(), 0);
    assert.equal(await graph(page, name).isVisible(), false);
  }
  assert.deepEqual(page.errors, []);
});

test("phones leave the graph out and do not ask for it", async () => {
  const asked = [];
  const page = await open("/acme", { user: "marina", width: 390, prepare: served({}, asked) });
  await page.locator(".flex-list .anvil-tile").first().waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.locator(".anvil-activity:visible").count(), 0);
  assert.deepEqual(asked, []);
});
