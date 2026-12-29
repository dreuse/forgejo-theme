import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open, submitSignIn, URL } from "./browser.mjs";

after(() => browser.close());

const tab = (page, name) => page.getByRole("button", { name });
const rows = (page) => page.locator("#anvil-work li");
const title = (page, name) => page.getByRole("heading", { level: 1, name, exact: true }).waitFor();

test("shows what waits for the person, with counts", async () => {
  const page = await open("/", { user: "marina" });
  await title(page, "Home");
  await tab(page, /^To review 2$/).waitFor();
  assert.equal(await rows(page).count(), 2);
  await tab(page, /^Assigned 4$/).click();
  await page.getByText("Tax report is empty when there are no terminations").first().waitFor();
  assert.equal(await tab(page, /^Assigned/).getAttribute("aria-pressed"), "true");
  assert.deepEqual(page.errors, []);
});

test("a long list is shown five at a time, without growing", async () => {
  const page = await open("/", { user: "ana" });
  await tab(page, /^To review 1$/).waitFor();
  const pages = page.getByRole("navigation", { name: "Pages of the list" });
  assert.equal(await pages.isVisible(), false);
  await tab(page, /^Assigned 13$/).click();
  const seen = new Set();
  const read = async (range, count) => {
    await pages.getByText(range, { exact: true }).waitFor();
    const links = await page.locator("#anvil-work li a").evaluateAll((nodes) => nodes.map((node) => node.href));
    assert.equal(links.length, count);
    for (const link of links) seen.add(link);
  };
  const [previous, next] = ["Previous page", "Next page"].map((name) => pages.getByRole("button", { name }));
  await read("1–5 of 13", 5);
  assert.equal(await previous.isDisabled(), true);
  const { height } = await page.locator("#anvil-work").boundingBox();
  await next.click();
  await read("6–10 of 13", 5);
  await next.press("Enter");
  await read("11–13 of 13", 3);
  assert.equal(seen.size, 13);
  assert.ok((await page.locator("#anvil-work").boundingBox()).height >= height);
  assert.equal(await next.isDisabled(), true);
  assert.equal(await previous.evaluate((node) => node === document.activeElement), true);
  await tab(page, /^To review/).click();
  assert.equal(await pages.isVisible(), false);
  await tab(page, /^Assigned/).click();
  await read("11–13 of 13", 3);
});

test("two quick clicks turn two pages", async () => {
  const page = await open("/", { user: "ana" });
  await tab(page, /^Assigned 13$/).click();
  await page.getByRole("button", { name: "Next page" }).dblclick();
  await page.getByText("11–13 of 13").waitFor();
  assert.equal(await rows(page).count(), 3);
});

const state = (page, path) => page.locator(`#anvil-work li:has(a[href$="${path}"]) .anvil-verdict`);
const settled = async (page, request, count = 1) => {
  await page.waitForFunction(([part, least]) => performance.getEntriesByType("resource").filter(({ name }) => name.includes(part)).length >= least, [request, count]);
  await page.evaluate(() => new Promise((done) => setTimeout(done, 100)));
};

test("a pull request says in a word what holds it back", async () => {
  const page = await open("/", { user: "olga" });
  await tab(page, /^Yours/).click();
  await state(page, "/labs/tools/pulls/4").getByText("Changes requested", { exact: true }).waitFor();
  await state(page, "/labs/tools/pulls/3").getByText("Conflicts", { exact: true }).waitFor();
  assert.deepEqual(await page.locator(".anvil-verdict").evaluateAll((nodes) => nodes.filter((node) => {
    const [box, before] = [node, node.previousElementSibling].map((each) => each.getBoundingClientRect());
    return box.left < before.right || box.height > 22 || node.scrollWidth > node.clientWidth;
  }).length), 0);
  assert.equal(await page.locator(".anvil-tabs [data-waiting]", { hasText: "Yours" }).count(), 1);
  const calm = await open("/", { user: "marina" });
  await tab(calm, /^To review 2$/).waitFor();
  await settled(calm, "/pulls?type=review_requested");
  assert.equal(await calm.locator(".anvil-verdict").count(), 0);
  assert.equal(await calm.locator(".anvil-tabs [data-waiting]", { hasText: "Yours" }).count(), 0);
  assert.deepEqual([...page.errors, ...calm.errors], []);
});

test("a pull request is approved only when nobody else has to look at it", async () => {
  const page = await open("/", {
    user: "marina",
    prepare: (p) => p.route("**/pulls?**", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replaceAll('class="waiting ', 'class="') });
    }),
  });
  await state(page, "/acme/payroll-api/pulls/8").getByText("Approved", { exact: true }).waitFor();
  assert.equal(await state(page, "/acme/payroll-api/pulls/8").evaluate((node) => node.previousElementSibling.textContent), "payroll-api #8");
  assert.equal(await state(page, "/acme/payroll-web/pulls/1").count(), 0);
});

test("the state is also found in repositories outside your own, and on an organization's home", async () => {
  const page = await open("/", { user: "marina" });
  await tab(page, /^All open/).click();
  await state(page, "/labs/tools/pulls/3").getByText("Conflicts").waitFor();
  const other = await open("/org/labs/dashboard", { user: "olga" });
  await tab(other, /^Yours/).click();
  await state(other, "/labs/tools/pulls/4").getByText("Changes requested").waitFor();
  assert.equal(await other.locator(".anvil-tabs [data-waiting]", { hasText: "Yours" }).count(), 1);
});

test("the list still works when the states do not load", async () => {
  const page = await open("/", { user: "olga", prepare: (p) => p.route("**/pulls?**", (route) => route.fulfill({ status: 500, body: "" })) });
  await tab(page, /^Yours/).click();
  await page.locator('#anvil-work li a[href$="/labs/tools/pulls/4"]').waitFor();
  await settled(page, "/pulls?type=created_by");
  assert.equal(await page.getByRole("alert").count(), 0);
  assert.deepEqual(page.errors, []);
});

const milestones = (page) => page.getByRole("region", { name: "Your milestones" });

for (const [day, due] of [["2027-01-02", "Due Jan 8"], ["2027-01-08", "Due today"], ["2027-01-09", "1 day late"], ["2027-01-13", "5 days late"]]) {
  test(`a milestone you work on says when it is due, ${day}`, async () => {
    const page = await open("/", { user: "marina", prepare: (p) => p.clock.setFixedTime(new Date(`${day}T12:00:00`)) });
    const row = milestones(page).getByRole("listitem");
    await row.first().waitFor();
    assert.deepEqual(await row.locator("a").allTextContents(), ["December closing"]);
    assert.match(await row.innerText(), /payroll-api/);
    assert.match(await row.innerText(), /\d+% done, \d+ of \d+ open (is|are) yours/);
    await row.getByText(due, { exact: true }).waitFor();
    await page.locator("#anvil-repos li").nth(5).waitFor();
    const { scrollHeight, lastRow } = await milestones(page).evaluate((node) => ({ scrollHeight: node.scrollHeight, lastRow: node.querySelector("h2").offsetHeight + node.querySelector("ul").offsetHeight }));
    assert.equal(scrollHeight, lastRow);
    await row.getByRole("link").click();
    await page.waitForURL("**/acme/payroll-api/milestone/*");
  });
}

const withMilestones = (all) => (p) => p.route("**/issues/search?**limit=50**", (route) => {
  const address = new globalThis.URL(route.request().url()).searchParams;
  const page = Number(address.get("page"));
  const items = address.has("assigned") ? all.flatMap(([title, due_on, state = "open", mine = 2], id) => Array.from({ length: mine }, (_, at) => ({ id: id * 1000 + at, number: at, repository: { name: "tools", full_name: "labs/tools" }, milestone: { id, title, due_on, state, open_issues: 80, closed_issues: 240 } }))) : [];
  return route.fulfill({ json: items.slice((page - 1) * 50, page * 50), headers: { "x-total-count": String(items.length) } });
});
const day = (days) => `${new Date(Date.now() + days * 864e5).toISOString().slice(0, 10)}T23:59:59-03:00`;
const shownMilestones = (page) => milestones(page).locator("li a:visible").allTextContents();

test("only milestones with work assigned to you or waiting for your review count", async () => {
  const page = await open("/", { user: "olga" });
  await settled(page, "limit=50", 2);
  const { items, opened } = await page.evaluate(async () => {
    const read = async (query) => (await fetch(`/issues/search?state=open&limit=50&${query}`)).json();
    const named = (all) => all.filter(({ milestone }) => milestone?.state === "open").map(({ milestone }) => milestone.title);
    return { items: named([...await read("assigned=true"), ...await read("type=pulls&review_requested=true")]), opened: named(await read("created=true")) };
  });
  assert.ok(opened.some((title) => !items.includes(title)));
  assert.deepEqual((await shownMilestones(page)).sort(), [...new Set(items)].sort());
});

test("late milestones come first, undated ones last, and three show at once", async () => {
  const all = [["No date", null], ["Far away", "9999-12-31T23:59:59Z"], ["Afterwards", day(20), "open", 60], ["Overdue", day(-9), "open", 1], ["Soon", day(3)], ["Closed", day(-2), "closed"]];
  const page = await open("/", { user: "marina", prepare: withMilestones(all) });
  await milestones(page).getByText("75% done, 60 of 80 open are yours").waitFor();
  await milestones(page).getByText("75% done, 1 of 80 open is yours").waitFor();
  assert.deepEqual(await shownMilestones(page), ["Overdue", "Soon", "Afterwards"]);
  await milestones(page).getByRole("button", { name: "Show more" }).click();
  assert.deepEqual(await shownMilestones(page), ["Overdue", "Soon", "Afterwards", "No date", "Far away"]);
  assert.equal(await milestones(page).getByText(/9999|Due/).count(), 2);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "No date");
});

test("a hidden milestone stays away until you bring it back", async () => {
  const page = await open("/", { user: "marina", prepare: withMilestones([["One", day(1)], ["Two", day(2)], ["Three", day(3)], ["Four", day(4)]]) });
  const button = (name) => milestones(page).getByRole("button", { name, exact: true });
  await button("Hide Two").click();
  assert.deepEqual(await shownMilestones(page), ["One", "Three", "Four"]);
  assert.equal(await button("Show more").isVisible(), false);
  await page.reload();
  await button("Hide One").click();
  await button("Hide Three").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  assert.deepEqual(await shownMilestones(page), []);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "4 hidden");
  await page.keyboard.press("Enter");
  await button("Show Two again").click();
  assert.deepEqual(await shownMilestones(page), ["Two", "One", "Three", "Four"]);
  await button("3 hidden").click();
  assert.deepEqual(await shownMilestones(page), ["Two"]);
  await page.evaluate(() => localStorage.setItem("anvil-hidden-milestones", "{"));
  await page.reload();
  await button("Hide Three").waitFor();
  assert.deepEqual(page.errors, []);
});

test("team activity shows five entries until you ask for more", async () => {
  const page = await open("/", { user: "marina" });
  const activity = page.getByRole("region", { name: "Team activity" });
  const entries = activity.locator("#activity-feed > .flex-item:visible");
  assert.equal(await entries.count(), 5);
  const headings = activity.locator("h3:visible");
  assert.ok(await headings.count() >= 1);
  assert.equal(await headings.last().evaluate((node) => node.nextElementSibling.checkVisibility()), true);
  await activity.getByRole("button", { name: "Show more" }).click();
  assert.ok(await entries.count() > 5);
  assert.equal(await activity.getByRole("button", { name: "Show more" }).count(), 0);
  assert.equal(await entries.nth(5).evaluate((node) => node.contains(document.activeElement)), true);
  await page.goto(`${URL}/?page=1`);
  assert.ok(await entries.count() > 5);
});

test("shows titles as text, never as HTML", async () => {
  const page = await open("/", { user: "marina" });
  await tab(page, /^Assigned/).click();
  await page.locator("#anvil-work").getByText("<img src=x onerror=alert(1)> & <b>title with HTML</b>").waitFor();
  assert.equal(await page.locator('#anvil-work img[src="x"]').count(), 0);
});

test("lists repositories with their last build and filters them", async () => {
  const page = await open("/", { user: "marina" });
  const repos = page.locator("#anvil-repos li");
  await repos.filter({ hasText: "payroll-api" }).getByRole("img", { name: "Build failed" }).waitFor();
  await repos.filter({ hasText: "payroll-web" }).getByRole("img", { name: "Passed" }).waitFor();
  await repos.filter({ hasText: "time-clock" }).getByRole("img", { name: "Running" }).waitFor();
  assert.equal(await repos.filter({ hasText: "design-system" }).getByRole("img").count(), 0);
  await page.getByRole("searchbox", { name: "Find a repository" }).fill("design");
  await page.waitForFunction(() => document.querySelectorAll("#anvil-repos li").length === 1);
  await page.getByRole("searchbox", { name: "Find a repository" }).fill("nothing-like-this");
  await page.getByText("No repository matches").waitFor();
});

test("starred repositories come first, then the last updated ones", async () => {
  const page = await open("/", { user: "marina" });
  const heading = (name) => page.locator("#anvil-repos h3", { hasText: name });
  const names = (name) => heading(name).locator("+ ul li a").allTextContents();
  await heading("Starred").waitFor();
  assert.deepEqual((await names("Starred")).sort(), ["design-system", "payroll-api"]);
  const others = await names("Recently updated");
  assert.ok(others.length >= 4 && !others.includes("design-system") && !others.includes("payroll-api"), others.join());
  await page.getByRole("searchbox", { name: "Find a repository" }).fill("payroll");
  await page.waitForFunction(() => document.querySelectorAll("#anvil-repos li").length === 2);
  assert.equal(await page.locator("#anvil-repos h3:visible").count(), 0);
  await page.getByRole("searchbox", { name: "Find a repository" }).fill("");
  await page.locator("#anvil-repos").getByRole("link", { name: "Starred" }).click();
  await page.waitForURL(/\/marina\?tab=stars$/);
  const plain = await open("/", { user: "carla" });
  await plain.locator("#anvil-repos h3", { hasText: "Recently updated" }).waitFor();
  const starred = plain.locator("#anvil-repos h3", { hasText: "Starred" });
  assert.equal(await starred.isVisible(), false);
  const mark = (action) => plain.evaluate((path) => fetch(path, { method: "POST" }).then(({ status }) => status), `/olga/planning/action/${action}`);
  assert.equal(await mark("star"), 200);
  await plain.reload();
  await starred.waitFor();
  assert.deepEqual(await starred.locator("+ ul li a").allTextContents(), ["planning"]);
  await plain.goto(`${URL}/org/acme/dashboard`);
  await plain.locator("#anvil-repos li").nth(5).waitFor();
  assert.equal(await starred.isVisible(), false);
  assert.equal(await mark("unstar"), 200);
});

for (const [later, expected] of [[0, "today"], [1, "yesterday"], [10, null]]) {
  test(`groups team activity by day, ${later} days later`, async () => {
    const now = new Date(Date.now() + later * 864e5);
    const page = await open("/", { user: "marina", prepare: (p) => p.clock.setFixedTime(now) });
    const days = page.locator("#activity-feed h3");
    await days.first().waitFor();
    const date = await page.locator("#activity-feed time").first().getAttribute("datetime");
    const calendar = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "long" }).format(new Date(date));
    assert.deepEqual(await days.allTextContents(), [expected ?? calendar]);
  });
}

test("a new account gets clear empty messages", async () => {
  const page = await open("/", { user: "eva" });
  await page.getByText("No pull request needs your review.").waitFor();
  await page.getByText("No activity yet").waitFor();
  const [work, activity] = await page.locator('#anvil-work .anvil-note, [aria-labelledby="anvil-activity"] > .anvil-note').evaluateAll((notes) => notes.map((note) => getComputedStyle(note).padding));
  assert.equal(activity, work);
  await tab(page, /^Assigned 0$/).waitFor();
  assert.equal(await page.locator(".anvil-tabs [data-waiting]").count(), 0);
});

const failing = (pattern, action) => (p) => p.route(pattern, action);

test("a failed list says so and can be retried", async () => {
  let broken = true;
  const page = await open("/", {
    user: "marina",
    prepare: failing("**/issues/search**", (route) => (broken ? route.fulfill({ status: 500, body: "" }) : route.continue())),
  });
  const alert = page.locator("#anvil-work").getByRole("alert");
  await alert.getByText("This list did not load.").waitFor();
  await page.locator("#anvil-repos li").first().waitFor();
  broken = false;
  await alert.getByRole("button", { name: "Try again" }).click();
  await tab(page, /^To review 2$/).waitFor();
});

test("one failed list is reported while the others still work", async () => {
  const page = await open("/", { user: "marina", prepare: failing("**/issues/search**review_requested**", (route) => route.abort()) });
  await page.locator("#anvil-work").getByRole("alert").waitFor();
  await tab(page, /^Assigned 4$/).click();
  await page.locator("#anvil-work").getByText("Review the manual").waitFor();
  await title(page, "Home");
});

test("one slow list does not hold back the others", async () => {
  const page = await open("/", { user: "marina", prepare: failing("**/issues/search**created=true**", () => {}) });
  await page.locator("#anvil-work").getByText("Vacation screen").waitFor();
  await tab(page, /^Assigned 4$/).click();
  await page.locator("#anvil-work").getByText("Review the manual").waitFor();
});

test("an expired session leads to sign-in and back to the same page", async () => {
  const page = await open("/org/acme/dashboard", { user: "marina" });
  await tab(page, /^Assigned 3$/).waitFor();
  await page.context().clearCookies();
  await page.getByRole("searchbox", { name: "Find a repository" }).fill("payroll");
  await page.waitForURL("**/user/login**");
  await submitSignIn(page, "marina");
  assert.equal(page.url(), `${URL}/org/acme/dashboard`);
});

test("repositories with the same name show who owns them", async () => {
  const page = await open("/", {
    user: "marina",
    prepare: (p) =>
      p.route("**/repo/search?**", async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        if (route.request().url().includes("starredBy")) return route.fulfill({ response });
        const [first, second] = body.data;
        second.repository.full_name = `ana/${first.repository.full_name.split("/")[1]}`;
        await route.fulfill({ response, json: body });
      }),
  });
  const names = page.locator("#anvil-repos li a");
  await names.nth(5).waitFor();
  const shown = await names.allTextContents();
  assert.equal(shown.filter((name) => name.includes("/")).length, 2);
  assert.ok(shown.some((name) => name.startsWith("ana/")));
});

test("an organization's home covers only that organization", async () => {
  const personal = await open("/", { user: "marina" });
  await personal.locator("#anvil-repos").getByText("notes", { exact: true }).waitFor();
  const page = await open("/org/acme/dashboard", { user: "marina" });
  await tab(page, /^Assigned 3$/).waitFor();
  await page.locator("#anvil-repos li").nth(5).waitFor();
  assert.deepEqual((await page.locator("#anvil-repos li a").allTextContents()).sort(), ["design-system", "infra", "integrations", "payroll-api", "payroll-web", "time-clock"]);
});

for (const [user, theme] of [["bruno", "forgejo-auto"], ["diego", "github-auto"]]) {
  test(`${theme} keeps Forgejo's own home and navigation`, async () => {
    const page = await open("/", { user });
    assert.equal(await page.locator("html").getAttribute("data-theme"), theme);
    assert.equal(await page.locator("#dashboard-repo-list").count(), 1);
    assert.equal(await page.locator('[id^="anvil"], [class*="anvil"]').count(), 0);
  });
}
