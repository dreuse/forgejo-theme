import assert from "node:assert/strict";
import { after, test } from "node:test";
import { api, browser, open, URL } from "./browser.mjs";
import { findProblems } from "./problems.mjs";

const PROJECT = "/olga/planning/projects/4";
const TITLES = [
  "Electronic signature for new contracts", "Home page in Spanish",
  "Résumé reminder by message for people in the field who do not open the portal during the week", "Search in old <b>payslips</b>",
  "Password change in the app", "Export for the accounting team", "Register of dependents",
];
const FIRST_TITLE = TITLES[0];
const DAY = 86400000;
const titles = (page) => page.locator(".anvil-issue a").allTextContents();
const statusOf = (page, title) => page.getByRole("combobox", { name: `Status: ${title}` });
const chosen = (select) => select.evaluate((node) => node.selectedOptions[0].text);

after(() => browser.close());

test("the board, the table and the roadmap each have their own address", async () => {
  const page = await open(PROJECT, { user: "olga" });
  const views = page.getByRole("navigation", { name: "Views" });
  const current = () => views.locator("[aria-current]").innerText();
  assert.equal(await current(), "Board");
  assert.equal(await page.locator(".issue-card").count(), TITLES.length);
  for (const [name, address, shown] of [["Table", "?view=table", ".anvil-table"], ["Roadmap", "?view=roadmap", ".anvil-roadmap"], ["Board", "", "#project-board"]]) {
    await views.getByRole("link", { name }).click();
    await page.waitForURL(URL + PROJECT + address);
    assert.equal(await current(), name);
    for (const part of [".anvil-table", ".anvil-roadmap", "#project-board"]) assert.equal(await page.locator(part).isVisible(), part === shown, part);
  }
  assert.deepEqual(page.errors, []);
});

test("other themes keep Forgejo's own board", async () => {
  const page = await open(`${PROJECT}?view=table`, { user: "bruno" });
  assert.equal(await page.locator(".anvil-views, .anvil-table").count(), 0);
  assert.equal(await page.locator(".issue-card").count(), TITLES.length);
});

test("the table lists every item in the order of the board", async () => {
  const page = await open(`${PROJECT}?view=table`, { user: "olga" });
  assert.deepEqual(await titles(page), TITLES);
  assert.equal(await page.locator(".anvil-issue b").count(), 0);
  const row = page.locator("tbody tr", { hasText: TITLES[0] });
  assert.equal(await chosen(row.locator("select")), "Backlog");
  assert.match(await row.innerText(), /portal/);
  assert.equal(await row.locator('img[title="gabi (Gabi Weber)"]').count(), 1);
  assert.equal(await page.locator("tbody tr", { hasText: TITLES[5] }).getByRole("link", { name: "First version" }).count(), 1);
  assert.deepEqual(await page.locator("td .anvil-late").evaluateAll((all) => all.map((node) => node.closest("tr").querySelector(".anvil-issue a").textContent)), [TITLES[4]]);
});

test("linked pull requests are named in the table", async () => {
  const page = await open("/acme/payroll-api/projects/1?view=table", { user: "marina" });
  const link = page.getByRole("link", { name: "#8", exact: true });
  await link.click();
  await page.waitForURL("**/acme/payroll-api/pulls/8");
});

test("a heading sorts the table both ways and leaves empty cells last", async () => {
  const page = await open(`${PROJECT}?view=table&group=none`, { user: "olga" });
  const head = page.getByRole("columnheader", { name: "Due date" });
  const soon = [TITLES[4], TITLES[6], TITLES[0], TITLES[2], TITLES[3]];
  await head.getByRole("button").click();
  assert.equal(await head.getAttribute("aria-sort"), "ascending");
  assert.deepEqual(await titles(page), [...soon, TITLES[1], TITLES[5]]);
  await head.getByRole("button").click();
  assert.equal(await head.getAttribute("aria-sort"), "descending");
  assert.deepEqual(await titles(page), [...soon.toReversed(), TITLES[1], TITLES[5]]);
  await page.getByRole("columnheader", { name: "Title" }).getByRole("button").click();
  assert.equal(await page.locator("th[aria-sort]").count(), 1);
  assert.equal((await titles(page))[0], TITLES[0]);
});

test("a status chosen in the table is where the board puts the item", async () => {
  const page = await open(`${PROJECT}?view=table`, { user: "olga" });
  const board = async () => {
    const other = await open(PROJECT, { user: "olga" });
    return other.locator(".project-column").evaluateAll((all) => all.map((column) => [...column.querySelectorAll(".anvil-issue > a")].map((title) => title.textContent)));
  };
  const before = await board();
  const select = statusOf(page, TITLES[4]);
  const move = async (name) => {
    const saved = page.waitForResponse((response) => response.url().endsWith("/move"));
    await select.selectOption({ label: name });
    assert.equal((await saved).status(), 200);
    await page.waitForFunction((node) => !node.disabled, await select.elementHandle());
  };
  await move("To do");
  assert.equal(await select.evaluate((node) => node === document.activeElement), true);
  assert.deepEqual((await board())[1], [TITLES[2], TITLES[3], TITLES[4]]);
  await move("In progress");
  await statusOf(page, TITLES[5]).selectOption({ label: "Done" });
  await page.waitForFunction((node) => !node.disabled, await statusOf(page, TITLES[5]).elementHandle());
  await statusOf(page, TITLES[5]).selectOption({ label: "In progress" });
  await page.waitForFunction((node) => !node.disabled, await statusOf(page, TITLES[5]).elementHandle());
  assert.deepEqual(await board(), before);
  assert.equal(await page.locator(".anvil-refused").isVisible(), false);
});

test("a status that could not be saved is put back and explained", async () => {
  const page = await open(`${PROJECT}?view=table`, { user: "olga" });
  await page.route("**/move", (route) => route.fulfill({ status: 500, body: "" }));
  await statusOf(page, TITLES[0]).selectOption({ label: "Done" });
  await page.getByRole("alert").getByText("Not saved").waitFor();
  assert.equal(await chosen(statusOf(page, TITLES[0])), "Backlog");
});

test("people who may only read see the status as text", async () => {
  const page = await open(`${PROJECT}?view=table`, { user: "carla" });
  assert.equal(await page.locator("tbody select").count(), 0);
  assert.match(await page.locator("tbody tr", { hasText: TITLES[0] }).innerText(), /Backlog/);
});

const TABLE = (project, fields) => `Text.\n\n<!-- github-boards -->\n\n| Board | Status | Fields |\n| --- | --- | --- |\n| Another one | Done | Week: Week 1 |\n| ${project} | Backlog | ${fields} |`;

async function projectWith(name, issues) {
  const page = await open("/olga/planning", { user: "olga" });
  const link = await page.evaluate(async (name) => {
    await fetch("/olga/planning/projects/new", { method: "POST", body: new URLSearchParams({ title: name, content: "", template_type: "basic_kanban", card_type: "text_only" }) });
    const list = new DOMParser().parseFromString(await (await fetch("/olga/planning/projects?sort=newest")).text(), "text/html");
    return [...list.querySelectorAll(".milestone-list a")].find((item) => item.textContent.trim() === name).getAttribute("href");
  }, name);
  for (const issue of issues) {
    const { id } = await api("POST", "/repos/olga/planning/issues", issue, "olga");
    await page.evaluate(([issue_ids, id]) => fetch("/olga/planning/issues/projects", { method: "POST", body: new URLSearchParams({ issue_ids, id }) }), [id, link.split("/").pop()]);
  }
  return { page, link };
}

const changed = (path, change) => (page) => page.route(`**${path}`, async (route) => {
  const response = await route.fetch();
  await route.fulfill({ response, body: change(await response.text()) });
});

test("the roadmap draws each item from its opening to its due date", async () => {
  const path = `${PROJECT}?view=roadmap&group=none`;
  const opened = new Date(Date.now() - 50 * DAY).toISOString().slice(0, 10);
  const page = await open(path, { user: "olga", prepare: changed(path, (text) => text.replaceAll(/("(?:\d{4}-\d\d-\d\d)?"\s*,\s*)"\d{4}-\d\d-\d\d"/g, `$1"${opened}"`)) });
  assert.deepEqual(await titles(page), [TITLES[4], TITLES[6], TITLES[0], TITLES[2], TITLES[5], TITLES[3], TITLES[1]]);
  const bars = await page.evaluate(() => {
    const today = document.querySelector(".anvil-lines i").getBoundingClientRect().left;
    return [...document.querySelectorAll(".anvil-roadmap li[data-issue]")].map((item) => {
      const box = item.querySelector(".anvil-bar")?.getBoundingClientRect();
      return { from: box && Math.round((box.left - today) / 24 + 0.5), to: box && Math.round((box.right - today) / 24 - 0.5), late: item.matches(".anvil-late") };
    });
  });
  assert.deepEqual(bars.map(({ to }) => to), [-9, -3, 12, 40, 60, 75, undefined]);
  assert.deepEqual(bars.map(({ from }) => from), [-50, -50, -50, -50, -50, -50, undefined]);
  assert.deepEqual(bars.map(({ late }) => late), [true, false, false, false, false, false, false]);
});

test("a milestone without a due date does not stretch the roadmap", async () => {
  const { id } = await api("POST", "/repos/olga/planning/milestones", { title: `Someday ${Date.now()}` }, "olga");
  const { page, link } = await projectWith(`Undated ${Date.now()}`, [{ title: "whenever", milestone: id }, { title: "soon", due_date: new Date(Date.now() + 5 * DAY).toISOString() }]);
  await page.goto(`${URL}${link}?view=roadmap`);
  assert.deepEqual(await titles(page), ["soon", "whenever"]);
  assert.equal(await page.locator(".anvil-bar").count(), 1);
  assert.ok(Number(await page.locator(".anvil-roadmap").evaluate((node) => node.style.getPropertyValue("--days"))) < 200);
  assert.deepEqual(page.errors, []);
});

test("fields written in the issues can be shown, grouped, listed and shared by address", async () => {
  const name = `Fields | ${Date.now()}`;
  const written = name.replace("|", "\\|");
  const { page, link } = await projectWith(name, [
    { title: "one", body: TABLE(written, "Hours: 9 · Priority: P2 · Week: Week 9") }, { title: "two", body: TABLE(written, "Hours: 10 · Priority: P1 · Week: Week 10") },
    { title: "three", body: TABLE(written, "Priority: P1 · Week: Week 10") }, { title: "four <!-- github-boards -->", body: "No table" },
  ]);
  await page.goto(URL + link);
  assert.deepEqual(await page.locator(".issue-card").first().locator(".anvil-chip").allTextContents(), ["P2", "Week 9"]);
  await page.getByRole("button", { name: "View" }).click();
  await page.getByRole("combobox", { name: "Side list" }).selectOption("Week");
  const list = page.locator(".anvil-list button");
  assert.deepEqual(await list.allInnerTexts().then((all) => all.map((text) => text.replace(/\s+/g, " "))), ["Week 10 2", "Week 9 1", "No Week 1"]);
  await page.keyboard.press("Escape");
  await list.first().click();
  assert.deepEqual(await page.locator(".anvil-issue a:visible").allTextContents(), ["two", "three"]);
  await page.getByRole("link", { name: "Table" }).click();
  await page.getByRole("button", { name: "View" }).click();
  await page.getByRole("combobox", { name: "Group by" }).selectOption("Priority");
  await page.getByRole("checkbox", { name: "Hours" }).check();
  await list.first().evaluate((node) => node.click());
  const groups = (from) => from.locator(".anvil-group").allInnerTexts().then((all) => all.map((text) => text.replace(/\s+/g, " ").trim()));
  assert.deepEqual(await groups(page), ["P1 2", "P2 1", "No Priority 1"]);
  await page.keyboard.press("Escape");
  await page.getByRole("columnheader", { name: "Hours" }).getByRole("button").click();
  const other = await open(page.url().replace(URL, ""), { user: "carla" });
  assert.deepEqual(await groups(other), ["P1 2", "P2 1", "No Priority 1"]);
  assert.equal(await other.getByRole("columnheader", { name: "Hours" }).getAttribute("aria-sort"), "ascending");
  await page.goto(URL + link);
  assert.match(page.url(), /group=\.Priority/);
  assert.deepEqual([...page.errors, ...other.errors], []);
});

test("the filter finds words that can be seen, and fields by name", async () => {
  const name = `Filter ${Date.now()}`;
  const made = await Promise.all([["Needs review", "#d9730d"], ["bug", "#cf222e"]].map(([label, color]) => api("POST", "/repos/olga/planning/labels", { name: `${label} ${name.slice(-6)}`, color }, "olga")));
  const [review, bug] = made.map(({ id }) => id);
  const label = made[0].name;
  const { page, link } = await projectWith(name, [
    { title: "Vacation days", labels: [review], assignees: ["olga"], body: TABLE(name, "Priority: P1 · Squad: Squad A · Asked by: City hall · Hours: 4 · Ticket: T-1") },
    { title: "Payslip in English", labels: [review, bug], assignees: ["gabi"], body: TABLE(name, "Priority: P2 · Squad: Squad B · Asked by: Vacation office · Hours: 40 · Ticket: T-2") },
    { title: "Report: \"final\" version", labels: [bug], body: TABLE(name, "Priority: P1 · Squad: Squad B · Asked by: City hall · Hours: 7 · Ticket: T-3") },
  ]);
  const [one, two, three] = ["Vacation days", "Payslip in English", 'Report: "final" version'];
  await page.goto(`${URL}${link}?fields=.labels&fields=Squad`);
  const box = page.getByRole("combobox", { name: "Filter items" });
  for (const [text, expected] of [
    ["vacation", [one]], ["days vacation", [one]], ['"days vacation"', []], ["needs", [one, two]], ["squad b", [two, three]], ["city", []], ["gabi", []],
    ["report: final", [three]], ['"final" version', [three]], [`label:"${label}"`, [one, two]], [`-label:"${label}"`, [three]], ["label:needs", [one, two]], ["label:needs,bug", [one, two, three]],
    ["label:needs label:bug", [two]], ["assignee:gabi", [two]], ["assignee:weber", [two]], ["assignee:@me", [one]], ["no:assignee", [three]], ["-no:assignee", [one, two]],
    ["priority:p1 squad:b", [three]], ["squad:\"Squad B\" -priority:P1", [two]], ["hours:4", [one]], ["asked-by:vacation", [two]], ["is:closed", []], ["is:issue payslip", [two]],
    ["label:", [one, two, three]], ["label:nothing", []], ["unknown:payslip", []], ["", [one, two, three]],
  ]) {
    await box.fill(text);
    assert.deepEqual((await page.locator(".anvil-issue a:visible").allTextContents()).sort(), [...expected].sort(), text);
  }
  await page.getByRole("link", { name: "Roadmap" }).click();
  await box.fill("squad");
  assert.equal(await page.getByText("No items match these filters.").isVisible(), true);
  assert.deepEqual(page.errors, []);
});

test("choosing a suggestion leaves the other filters alone", async () => {
  const page = await open(PROJECT, { user: "olga" });
  const box = page.getByRole("combobox", { name: "Filter items" });
  for (const [text, option, expected] of [
    ["resume as| is:open", /^Assignee/, "resume assignee:| is:open"],
    ["|is:open", /^Assignee/, "assignee:| is:open"],
    ["resume ass|ignee:gabi", /^Assignee/, "resume assignee:|gabi"],
    ["assignee:|\"olga\" is:open", /gabi/, "assignee:gabi |is:open"],
    ["assignee:\"ol|ga\",gabi is:open", /olga/, "assignee:olga|,gabi is:open"],
    ["assignee:olga,ga| is:open", /gabi/, "assignee:olga,gabi |is:open"],
    ["assignee:\"ga| is:open", /gabi/, "assignee:gabi |is:open"],
    ["is:open -assignee:ga|", /gabi/, "is:open -assignee:gabi |"],
  ]) {
    await box.fill(text.replace("|", ""));
    await page.keyboard.press("Escape");
    await box.evaluate((node, at) => node.setSelectionRange(at, at), text.indexOf("|"));
    await page.keyboard.press("ArrowDown");
    await page.getByRole("option", { name: option }).click();
    assert.equal(await box.evaluate(({ value, selectionStart: at }) => `${value.slice(0, at)}|${value.slice(at)}`), expected, text);
  }
  assert.deepEqual(page.errors, []);
});

test("settings that make no sense are ignored", async () => {
  const page = await open(PROJECT, { user: "olga" });
  for (const [address, stored] of [["?view=toString"], ["?view=__proto__"], ["?view=board&zoom=toString&list=constructor"], ["", "5"], ["", '"x"'], ["", "{"], ["", '{"fields":[1],"zoom":{},"group":7}']]) {
    await page.evaluate(([key, value]) => (value ? localStorage.setItem(key, value) : localStorage.removeItem(key)), [`anvil-project-${PROJECT.split("/").pop()}`, stored]);
    await page.goto(URL + PROJECT + address);
    assert.equal(await page.locator(".issue-card:visible .anvil-issue").count(), 7, address || stored);
  }
  assert.deepEqual(page.errors, []);
});

test("thousands of items are drawn only where one looks, and all can be reached", async () => {
  const path = `${PROJECT}?view=table`;
  const page = await open(path, {
    user: "olga",
    prepare: changed(path, (text) => text.replace(/("rows": \[)(\[\s*\d+)([^]*?\],)(?=\[|0\])/, (_, start, id, rest) => start + Array.from({ length: 3000 }, (_, at) => `[${1000000 + at}${rest.replace(FIRST_TITLE, `Copy ${at}`)}`).join(""))),
  });
  for (const [view, scroller] of [["Table", ".anvil-table"], ["Roadmap", ".anvil-roadmap"], ["Board", ".cards"]]) {
    await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: view }).click();
    const place = page.locator(scroller).first();
    assert.ok((await place.locator(".anvil-issue").count()) < 100, view);
    const last = place.getByRole("link", { name: "Copy 2999", exact: true });
    for (let tries = 0; tries < 20 && !(await last.count()); tries++) await place.evaluate((node) => new Promise((next) => { node.scrollTop = node.scrollHeight; requestAnimationFrame(() => setTimeout(next)); }));
    assert.equal(await last.count(), 1, view);
  }
  assert.deepEqual(page.errors, []);
});

test("an empty project says so in every view", async () => {
  for (const view of ["table", "roadmap"]) {
    const page = await open(`/labs/-/projects/2?view=${view}`, { user: "olga" });
    assert.ok(await page.getByText("This project has no items yet.").isVisible());
    assert.deepEqual([...page.errors, ...(await page.evaluate(findProblems))], []);
  }
});

test("items of an organization project name their repository", async () => {
  const page = await open("/acme/-/projects/3?view=table", { user: "marina" });
  assert.match(await page.locator(".anvil-issue").first().innerText(), /payroll-api #4/);
});
