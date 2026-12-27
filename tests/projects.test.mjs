import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open, URL } from "./browser.mjs";
import { findProblems } from "./problems.mjs";

const PROJECT = "/olga/roteiro/projects/4";
const TITLES = [
  "Assinatura eletrônica dos contratos de admissão", "Página inicial em espanhol",
  "Aviso de férias por mensagem para quem está em campo e não abre o portal durante a semana", "Consulta de <b>holerites</b> antigos",
  "Troca da senha pelo aplicativo", "Exportação para a contabilidade", "Cadastro de dependentes",
];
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
    for (const part of [".anvil-table", ".anvil-roadmap", "#project-board"]) assert.equal(await page.locator(part).count(), part === shown ? 1 : 0, part);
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
  assert.equal(await row.locator('a[title="gabi (Gabi Torres)"]').count(), 1);
  assert.equal(await page.locator("tbody tr", { hasText: TITLES[5] }).getByRole("link", { name: "Primeira versão" }).count(), 1);
  assert.deepEqual(await page.locator("td:last-child .text.red").evaluateAll((all) => all.map((node) => node.closest("tr").querySelector(".anvil-issue a").textContent)), [TITLES[4]]);
});

test("linked pull requests are named in the table", async () => {
  const page = await open("/acme/payroll-api/projects/1?view=table", { user: "marina" });
  const link = page.getByRole("link", { name: "#8", exact: true });
  await link.click();
  await page.waitForURL("**/acme/payroll-api/pulls/8");
});

test("a heading sorts the table both ways and leaves empty cells last", async () => {
  const page = await open(`${PROJECT}?view=table`, { user: "olga" });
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

test("the roadmap draws each item from its opening to its due date", async () => {
  const opened = Date.now() - 50 * DAY;
  const page = await open(`${PROJECT}?view=roadmap`, {
    user: "olga",
    prepare: (p) => p.route(`**${PROJECT}?view=roadmap`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replaceAll(/data-from="\d+"/g, `data-from="${Math.round(opened / 1000)}"`) });
    }),
  });
  assert.deepEqual(await titles(page), [TITLES[4], TITLES[6], TITLES[0], TITLES[2], TITLES[5], TITLES[3], TITLES[1]]);
  const { bars, day, today, scale } = await page.evaluate(() => ({
    bars: [...document.querySelectorAll(".anvil-roadmap li")].map((item) => {
      const { left, right } = item.querySelector(".anvil-bar")?.getBoundingClientRect() ?? {};
      return { due: item.dataset.to * 1000, left, right, late: item.matches(".anvil-late") };
    }),
    day: parseFloat(document.querySelector(".anvil-roadmap").style.getPropertyValue("--day")),
    today: document.querySelector(".anvil-lines i").getBoundingClientRect().left, scale: Date.now(),
  }));
  for (const { due, left, right } of bars.slice(0, -1)) {
    assert.ok(Math.abs(right - today - ((due - scale) / DAY) * day) < 3, `ends at ${right}, today is at ${today}`);
    assert.ok(Math.abs(left - today + 50 * day) < 3, `starts at ${left}, today is at ${today}`);
  }
  assert.deepEqual(bars.map((bar) => bar.late), [true, false, false, false, false, false, false]);
  assert.equal(bars.at(-1).left, undefined);
  assert.match(await page.locator(".anvil-roadmap li").last().innerText(), /No due date/);
  assert.ok((await page.locator(".anvil-months span").count()) >= 4);
});

test("years of items stay readable and the roadmap opens at today", async () => {
  const page = await open(`${PROJECT}?view=roadmap`, {
    user: "olga",
    prepare: (p) => p.route(`**${PROJECT}?view=roadmap`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/data-from="\d+"/, `data-from="${Math.round(Date.now() / 1000) - 3 * 365 * 86400}"`) });
    }),
  });
  assert.equal(await page.evaluate(() => document.querySelector(".anvil-roadmap").style.getPropertyValue("--day")), "4px");
  const [view, today, name] = await Promise.all([".anvil-roadmap", ".anvil-lines i", ".anvil-issue"].map((part) => page.locator(part).first().boundingBox()));
  assert.ok(today.x > name.x + name.width && today.x < view.x + view.width, JSON.stringify([view, today, name]));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

test("the months stay on top of a long roadmap and the lines reach its end", async () => {
  const page = await open(`${PROJECT}?view=roadmap`, {
    user: "olga", height: 700,
    prepare: (p) => p.route(`**${PROJECT}?view=roadmap`, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/<li data-from[^]*?<\/li>/, (item) => item.repeat(40)) });
    }),
  });
  await page.locator(".anvil-roadmap").evaluate((node) => node.scrollTo(0, node.scrollHeight));
  const [view, months, line] = await Promise.all([".anvil-roadmap", ".anvil-months", ".anvil-lines i"].map((part) => page.locator(part).boundingBox()));
  assert.ok(Math.abs(months.y - view.y) <= 1, `${months.y}, ${view.y}`);
  assert.ok(line.y + line.height >= view.y + view.height - 2, JSON.stringify([view, line]));
  assert.ok(view.y + view.height <= 700, JSON.stringify(view));
});

test("the whole table fits a laptop", async () => {
  const page = await open("/acme/payroll-api/projects/1?view=table", { user: "marina", width: 1440 });
  assert.ok(await page.locator(".anvil-table").evaluate((node) => node.scrollWidth <= node.clientWidth));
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
  assert.match(await page.locator(".anvil-issue").first().innerText(), /payroll-api#4/);
});

test("the views speak Portuguese", async () => {
  const page = await open(`${PROJECT}?view=table`, { user: "olga", lang: "pt-BR" });
  assert.deepEqual((await page.locator(".anvil-views a").allInnerTexts()).map((name) => name.trim()), ["Quadro", "Tabela", "Cronograma"]);
});
