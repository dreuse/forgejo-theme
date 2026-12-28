import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open, URL } from "./browser.mjs";
import { findProblems } from "./problems.mjs";

const PROJECT = "/olga/planning/projects/4";
const FIRST = "Electronic signature for new contracts";
const LONG = "Résumé reminder by message for people in the field who do not open the portal during the week";

after(() => browser.close());

const columns = (page) => page.locator(".project-column").evaluateAll((all) => all.map((column) => [...column.querySelectorAll(".anvil-issue a")].map((link) => link.textContent)));
const shown = (page) => page.locator(".anvil-issue a:visible").allTextContents();
const card = (page, title) => page.locator(".issue-card", { has: page.getByRole("link", { name: title, exact: true }) });
const saved = (page, part) => page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith(part));
const answers = (page, wanted, part) => page.waitForEvent("requestfinished", (request) => request.resourceType() === "fetch" && request.url().endsWith(part) && !--wanted);
const kept = async (page) => {
  const other = await page.context().newPage();
  await other.goto(page.url().split("?")[0]);
  const all = await columns(other);
  await other.close();
  return all;
};

async function board(titles, view) {
  const page = await open("/olga/planning", { user: "olga", ...view });
  const address = await page.evaluate(async (names) => {
    const post = (path, fields) => fetch(path, { method: "POST", body: new URLSearchParams(fields) });
    const name = `Board ${Math.random()}`;
    await post("/olga/planning/projects/new", { title: name, content: "", template_type: "basic_kanban", card_type: "text_only" });
    const list = new DOMParser().parseFromString(await (await fetch("/olga/planning/projects?sort=newest")).text(), "text/html");
    const link = [...list.querySelectorAll(".milestone-list a")].find((item) => item.textContent.trim() === name).getAttribute("href");
    for (const title of names) await post("/olga/planning/issues/new", { title, project_id: link.split("/").pop() });
    return link;
  }, titles);
  await page.goto(URL + address);
  return page;
}

async function drag(page, title, column) {
  const from = await card(page, title).boundingBox();
  const to = await page.locator(".project-column .cards").nth(column).boundingBox();
  await page.mouse.move(from.x + 60, from.y + 50);
  await page.mouse.down();
  await page.mouse.move(from.x + 80, from.y + 60, { steps: 4 });
  await page.mouse.move(to.x + Math.min(60, to.width / 2), to.y + 40, { steps: 12 });
  await page.mouse.up();
}

async function choose(page, title, action) {
  await card(page, title).hover();
  await card(page, title).getByRole("button", { name: `Actions for ${title}` }).click();
  await page.locator("#anvil-item").getByRole("button", { name: action, exact: true }).click();
}

test("filters narrow the board, show how many are left and stay in the address", async () => {
  const page = await open(PROJECT, { user: "olga" });
  const filters = page.getByRole("search", { name: "Filter items" });
  await filters.getByRole("searchbox").fill("RESUME");
  assert.deepEqual(await shown(page), [LONG]);
  assert.match(await page.locator(".project-column-issue-count").nth(1).evaluate((node) => getComputedStyle(node, "::before").content), /1/);
  await filters.getByRole("searchbox").fill("#6");
  assert.deepEqual(await shown(page), ["Home page in Spanish"]);
  await filters.getByRole("button", { name: "Clear" }).click();
  assert.equal((await shown(page)).length, 7);
  await filters.getByRole("combobox", { name: "Assignee" }).selectOption("gabi");
  assert.deepEqual(await shown(page), [FIRST, "Register of dependents"]);
  await filters.getByRole("combobox", { name: "State" }).selectOption("open");
  assert.deepEqual(await shown(page), [FIRST]);
  await page.reload();
  assert.deepEqual(await shown(page), [FIRST]);
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Table" }).click();
  await page.waitForURL(/view=table.*people=gabi|people=gabi.*view=table/);
  assert.deepEqual(await shown(page), [FIRST]);
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Roadmap" }).click();
  await page.waitForURL(/view=roadmap/);
  assert.deepEqual(await shown(page), [FIRST]);
  await filters.getByRole("combobox", { name: "Assignee" }).selectOption({ label: "Nobody" });
  assert.equal((await shown(page)).length, 3);
  await filters.getByRole("searchbox").fill("nothing like it");
  assert.ok(await page.getByText("No items match these filters.").isVisible());
  assert.deepEqual(page.errors, []);
});

test("the menu of a card moves it, also with the keyboard alone", async () => {
  const page = await board(["alpha", "beta", "gamma"]);
  assert.deepEqual(await columns(page), [["alpha", "beta", "gamma"], [], [], []]);
  let answer = saved(page, "/move");
  await choose(page, "gamma", "Move to top");
  assert.equal((await answer).status(), 200);
  assert.deepEqual(await kept(page), [["gamma", "alpha", "beta"], [], [], []]);
  answer = saved(page, "/move");
  await choose(page, "gamma", "In progress");
  await answer;
  assert.deepEqual(await kept(page), [["alpha", "beta"], [], ["gamma"], []]);
  assert.deepEqual((await page.locator(".project-column-issue-count").allInnerTexts()).map((text) => text.trim()), ["2", "0", "1", "0"]);
  await card(page, "alpha").getByRole("button", { name: "Actions for alpha" }).focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#anvil-item").isVisible(), true);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  answer = saved(page, "/move");
  await page.keyboard.press("Enter");
  await answer;
  assert.deepEqual(await kept(page), [["beta", "alpha"], [], ["gamma"], []]);
  await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Actions for alpha");
  assert.deepEqual(page.errors, []);
});

test("a hidden card keeps its place when another one moves", async () => {
  const page = await board(["alpha", "beta", "gamma"]);
  await page.getByRole("searchbox", { name: "Filter items" }).fill("gamma");
  const answer = saved(page, "/move");
  await choose(page, "gamma", "Move to top");
  await answer;
  assert.deepEqual((await kept(page))[0], ["gamma", "alpha", "beta"]);
});

test("a move that could not be saved is undone and explained", async () => {
  const page = await board(["alpha", "beta"]);
  await page.route("**/move", (route) => route.fulfill({ status: 500, body: "" }));
  await choose(page, "alpha", "Done");
  await page.getByRole("alert").getByText("Not saved").waitFor();
  assert.deepEqual((await columns(page))[0], ["alpha", "beta"]);
});

test("two quick moves are saved in the order they were made", async () => {
  const page = await board(["alpha", "beta"]);
  await page.route("**/move", async (route) => {
    await page.waitForFunction(() => document.querySelectorAll(".project-column")[2].querySelector(".anvil-issue"));
    await route.continue();
  }, { times: 1 });
  const both = answers(page, 2, "/move");
  await choose(page, "alpha", "Done");
  await choose(page, "alpha", "In progress");
  await both;
  assert.deepEqual(await kept(page), [["beta"], [], ["alpha"], []]);
});

for (const [name, act] of [["the menu", (page) => choose(page, "alpha", "Done")], ["the mouse", (page) => drag(page, "alpha", 1)]]) {
  test(`a move with ${name} after the session ended is not shown as saved`, async () => {
    const page = await board(["alpha", "beta"]);
    await page.context().clearCookies();
    await act(page);
    await page.getByRole("alert").getByText("Not saved").waitFor();
  });
}

test("a late refresh does not undo a move made meanwhile", async () => {
  const page = await board(["alpha", "beta"]);
  await card(page, "beta").getByRole("link", { name: "beta" }).click();
  await page.locator(".anvil-side iframe").waitFor();
  const { pathname } = new globalThis.URL(page.url());
  const moved = saved(page, "/move");
  const read = answers(page, 2, pathname);
  const asked = page.waitForRequest((request) => request.resourceType() === "fetch" && request.url().endsWith(pathname));
  await page.route((address) => address.pathname === pathname, async (route) => {
    const response = await route.fetch();
    await moved;
    await route.fulfill({ response });
  }, { times: 1 });
  await page.locator(".anvil-side header button").click();
  await asked;
  await choose(page, "alpha", "Done");
  await read;
  assert.deepEqual(await columns(page), [["beta"], [], [], ["alpha"]]);
  assert.deepEqual(await kept(page), [["beta"], [], [], ["alpha"]]);
});

test("bringing an item back leaves cards alone that were moved since", async () => {
  const page = await board(["alpha", "beta", "gamma"]);
  const removed = saved(page, "/issues/projects");
  await choose(page, "alpha", "Remove from project");
  await removed;
  await card(page, "gamma").getByRole("link", { name: "gamma" }).click();
  const read = answers(page, 1, new globalThis.URL(page.url()).pathname);
  await page.locator(".anvil-side header button").click();
  await read;
  const moved = saved(page, "/move");
  await choose(page, "beta", "Done");
  await moved;
  const back = saved(page, "/move");
  await page.getByRole("button", { name: "Undo" }).click();
  await back;
  assert.deepEqual(await kept(page), [["alpha", "gamma"], [], [], ["beta"]]);
});

test("a removed item can be brought back to the same place", async () => {
  const page = await board(["alpha", "beta", "gamma"]);
  const answer = saved(page, "/issues/projects");
  await choose(page, "beta", "Remove from project");
  await answer;
  assert.deepEqual((await kept(page))[0], ["alpha", "gamma"]);
  const back = saved(page, "/move");
  await page.getByRole("button", { name: "Undo" }).click();
  await back;
  assert.deepEqual((await kept(page))[0], ["alpha", "beta", "gamma"]);
  await page.waitForFunction(() => document.querySelectorAll(".anvil-issue").length === 3);
  assert.equal(await page.getByRole("button", { name: "Undo" }).isVisible(), false);
});

test("a new issue is created in the column where it was typed", async () => {
  const page = await board(["alpha"]);
  await page.locator(".project-column").nth(1).getByRole("button", { name: "Add item" }).click();
  await page.keyboard.type("Written <i>here</i>");
  let answer = saved(page, "/move");
  await page.keyboard.press("Enter");
  await answer;
  await page.waitForFunction(() => document.activeElement.name === "title" && document.activeElement.value === "" && !document.activeElement.disabled);
  await page.keyboard.type("Another");
  answer = saved(page, "/move");
  await page.keyboard.press("Enter");
  await answer;
  assert.deepEqual(await kept(page), [["alpha"], ["Another", "Written <i>here</i>"], [], []]);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".anvil-new").isVisible(), false);
  assert.deepEqual(page.errors, []);
});

test("an existing issue is found by its title and added", async () => {
  const title = `Existing ${Date.now()}`;
  const page = await board(["alpha"]);
  await page.evaluate(async (name) => {
    await fetch("/olga/planning/issues/new", { method: "POST", body: new URLSearchParams({ title: name }) });
    const found = async () => (await (await fetch(`/olga/planning/issues/search?${new URLSearchParams({ q: name })}`)).json()).length;
    while (!await found()) await new Promise((next) => setTimeout(next, 200));
  }, title);
  await page.locator(".project-column").nth(2).getByRole("button", { name: "Add item" }).click();
  await page.keyboard.type(title);
  const answer = saved(page, "/move");
  await page.locator(".anvil-found").getByRole("button", { name: new RegExp(title) }).click();
  await answer;
  assert.deepEqual(await kept(page), [["alpha"], [], [title], []]);
});

test("a refused new issue keeps what was typed", async () => {
  const page = await board([]);
  await page.route("**/issues/new", (route) => route.fulfill({ status: 500, body: "" }));
  await page.locator(".project-column").first().getByRole("button", { name: "Add item" }).click();
  await page.keyboard.type("Do not lose this");
  await page.keyboard.press("Enter");
  await page.getByRole("alert").getByText("Not saved").waitFor();
  assert.equal(await page.locator(".anvil-new input").inputValue(), "Do not lose this");
});

test("an organization board asks in which repository the issue goes", async () => {
  const page = await open("/labs/-/projects/2", { user: "olga" });
  await page.locator(".project-column").first().getByRole("button", { name: "Add item" }).click();
  const repository = page.locator(".anvil-new").getByRole("combobox", { name: "Repository" });
  await page.waitForFunction(() => document.querySelector(".anvil-new select").options.length >= 3);
  const names = await repository.locator("option").allInnerTexts();
  assert.ok(names.includes("tools") && !names.includes("old"), names.join());
});

test("an item opens beside the board, and the board shows what changed there", async () => {
  const page = await board(["alpha", "beta"]);
  await page.getByRole("link", { name: "alpha", exact: true }).click();
  const side = page.locator("dialog.anvil-side");
  const frame = page.frameLocator(".anvil-side iframe");
  await frame.locator("#issue-title-display").waitFor();
  for (const part of ["#navbar", ".secondary-nav", ".page-footer"]) assert.equal(await frame.locator(part).first().isVisible(), false, part);
  assert.match(page.url(), /item=/);
  const middles = await side.locator("header, header > *").evaluateAll((all) => all.map((node) => node.getBoundingClientRect()).map(({ top, height }) => Math.round(top + height / 2)));
  assert.ok(Math.max(...middles) - Math.min(...middles) <= 1, middles.join());
  await frame.locator("#issue-title-edit-show").click();
  await frame.locator("#issue-title-editor input").fill("alpha, with another title");
  await frame.locator("#issue-title-editor .primary.button").click();
  await frame.locator("#issue-title-display", { hasText: "alpha, with another title" }).waitFor();
  await side.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "alpha, with another title", exact: true }).waitFor();
  assert.doesNotMatch(page.url(), /item=/);
  await page.getByRole("link", { name: "beta", exact: true }).click();
  await frame.locator("#issue-title-display").waitFor();
  await frame.locator("body").press("Escape");
  await side.waitFor({ state: "hidden" });
  assert.deepEqual(page.errors, []);
});

test("an unfinished comment is not lost by closing the panel", async () => {
  const page = await board(["alpha"]);
  await page.getByRole("link", { name: "alpha", exact: true }).click();
  const frame = page.frameLocator(".anvil-side iframe");
  await frame.locator("#comment-form textarea").first().fill("Still writing");
  page.once("dialog", (dialog) => dialog.dismiss());
  await page.locator(".anvil-side").getByRole("button", { name: "Close" }).click();
  assert.equal(await page.locator(".anvil-side").isVisible(), true);
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator(".anvil-side").getByRole("button", { name: "Close" }).click();
  await page.locator(".anvil-side").waitFor({ state: "hidden" });
});

test("a link to an open item opens the board with that item", async () => {
  const page = await open(`${PROJECT}?item=%2Folga%2Fplanning%2Fissues%2F1`, { user: "olga" });
  await page.frameLocator(".anvil-side iframe").locator("#issue-title-display", { hasText: FIRST }).waitFor();
  const other = await open(`${PROJECT}?item=https%3A%2F%2Fexample.com`, { user: "olga" });
  assert.equal(await other.locator(".anvil-side").isVisible(), false);
});

test("links that leave the item leave the panel too", async () => {
  const page = await open(PROJECT, { user: "olga" });
  await page.getByRole("link", { name: FIRST, exact: true }).click();
  await page.frameLocator(".anvil-side iframe").locator("a.author[href='/gabi']").first().click();
  await page.waitForURL("**/gabi");
});

test("the project menu holds what changes the whole project, and a column is added at the end", async () => {
  const page = await open(PROJECT, { user: "olga" });
  const menu = page.locator("details.anvil-more");
  assert.equal(await menu.getByRole("link", { name: "Edit" }).isVisible(), false);
  await menu.locator("summary").click();
  for (const name of ["Edit", "Close", "Delete"]) assert.ok(await menu.locator(".content").getByText(name, { exact: true }).isVisible(), name);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New column" }).click();
  assert.ok(await page.locator("#new-project-column-item").isVisible());
});

test("the color of a column is a dot, also right after it is changed", async () => {
  const page = await board(["alpha"]);
  const column = page.locator(".project-column").first();
  const dot = () => column.locator(".project-column-title").evaluate((node) => getComputedStyle(node, "::before").borderTopColor);
  const plain = await column.evaluate((node) => getComputedStyle(node).backgroundColor);
  await column.locator(".project-column-header .ui.dropdown").click();
  await column.getByText("Edit column", { exact: true }).first().click();
  await page.locator('dialog[open] input[name="color"]').fill("#c320f6");
  await page.locator("dialog[open] .edit-project-column-button").click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".project-column-title"), "::before").borderTopColor === "rgb(195, 32, 246)");
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.equal(await column.evaluate((node) => getComputedStyle(node).backgroundColor), plain);
  await column.locator(".project-column-header .ui.dropdown").click();
  await column.getByText("Edit column", { exact: true }).first().click();
  await page.locator('dialog[open] input[name="color"]').fill("");
  await page.locator("dialog[open] .edit-project-column-button").click();
  await page.waitForFunction(() => getComputedStyle(document.querySelector(".project-column-title"), "::before").borderTopColor !== "rgb(195, 32, 246)");
  await column.locator(".project-column-header .ui.dropdown").click();
  await column.getByText("Edit column", { exact: true }).first().click();
  await page.locator('dialog[open] input[name="color"]').fill("#c320f6");
  await page.locator("dialog[open] .edit-project-column-button").click();
  await page.locator("dialog[open]").waitFor({ state: "detached" });
  await page.reload();
  assert.equal(await dot(), "rgb(195, 32, 246)");
  assert.equal(await column.evaluate((node) => getComputedStyle(node).backgroundColor), plain);
});

test("a finished item does not look like a failure", async () => {
  const page = await open(PROJECT, { user: "olga" });
  const color = (selector) => page.locator(selector).first().evaluate((node) => getComputedStyle(node).color);
  const purple = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--color-purple)";
    return getComputedStyle(probe).color;
  });
  assert.equal(await color(".anvil-issue .octicon-issue-closed"), purple);
  await page.goto(`${URL}/olga/planning/issues/5`);
  for (const selector of [".issue-state-label", ".timeline-item .badge:has(.octicon-circle-slash)"]) {
    assert.equal(await page.locator(selector).first().evaluate((node) => getComputedStyle(node).backgroundColor), purple, selector);
  }
});

test("people who may only read get no buttons that change the board", async () => {
  const page = await open(PROJECT, { user: "carla" });
  assert.equal(await page.locator(".issue-card").count(), 7);
  assert.equal(await page.locator(".anvil-add, .anvil-actions-of, details.anvil-more, .anvil-new").count(), 0);
  assert.ok(await page.getByRole("searchbox", { name: "Filter items" }).isVisible());
});

for (const [name, view] of Object.entries({ light: {}, dark: { dark: true }, phone: { width: 390, height: 844 } })) {
  test(`open menus, forms and panels have no problems, ${name}`, async () => {
    const page = await open(PROJECT, { user: "olga", ...view });
    const check = async () => assert.deepEqual([...page.errors, ...(await page.evaluate(findProblems))], []);
    await page.locator(".project-column").first().getByRole("button", { name: "Add item" }).click();
    await check();
    await page.keyboard.press("Escape");
    await card(page, FIRST).hover();
    await card(page, FIRST).getByRole("button", { name: `Actions for ${FIRST}` }).click();
    const menu = await page.locator("#anvil-item").boundingBox();
    assert.ok(menu.x >= 0 && menu.y >= 0 && menu.x + menu.width <= (view.width ?? 1320) && menu.y + menu.height <= (view.height ?? 900), JSON.stringify(menu));
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: FIRST, exact: true }).click();
    const frame = page.frames().find((item) => item !== page.mainFrame());
    await frame.waitForSelector("#issue-title-display");
    assert.deepEqual(await frame.evaluate(findProblems), []);
  });
}

test("a card is dragged with the mouse, also while a filter hides others", async () => {
  const page = await board(["alpha", "beta", "gamma"]);
  const dragged = async (title) => {
    const answer = saved(page, "/move");
    await drag(page, title, 1);
    assert.equal((await answer).status(), 200);
  };
  await dragged("beta");
  assert.deepEqual(await kept(page), [["alpha", "gamma"], ["beta"], [], []]);
  await page.getByRole("searchbox", { name: "Filter items" }).fill("gamma");
  const left = () => page.locator(".project-column-issue-count").evaluateAll((all) => all.map((node) => `${node.dataset.left}/${node.textContent}`));
  assert.deepEqual(await left(), ["1/2", "0/1", "0/0", "0/0"]);
  await dragged("gamma");
  assert.deepEqual(await left(), ["0/1", "1/2", "0/0", "0/0"]);
  const [first, second] = await kept(page);
  assert.deepEqual([first, second.toSorted()], [["alpha"], ["beta", "gamma"]]);
  assert.equal(await page.locator(".anvil-side[open]").count(), 0);
});
