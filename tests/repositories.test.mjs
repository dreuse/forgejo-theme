import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open, openRepositories, URL } from "./browser.mjs";

after(() => browser.close());

const recent = (page) => page.locator(".anvil-recent a");
const finder = (page) => page.getByRole("dialog", { name: "Search" });
const box = (page) => page.getByRole("combobox", { name: "Search", exact: true });
const options = (page) => finder(page).getByRole("option");
const at = (path) => (url) => url.pathname === path;

test("a repository is one key and a name away, from any page", async () => {
  const page = await open("/acme/payroll-api/issues", { user: "marina" });
  await page.keyboard.press("/");
  await page.keyboard.type("payroll-web");
  await page.keyboard.press("Enter");
  await page.waitForURL(at("/acme/payroll-web"));
  assert.deepEqual(page.errors, []);
});

test("the shortcut and Enter go back to the repository before this one", async () => {
  const page = await open("/acme/time-clock", { user: "marina" });
  await page.goto(`${URL}/acme/integrations/issues`);
  await page.keyboard.press("/");
  await options(page).first().waitFor();
  assert.equal(await options(page).filter({ hasText: "integrations" }).count(), 0);
  await page.keyboard.press("Enter");
  await page.waitForURL(at("/acme/time-clock"));
});

test("an exact name comes first, and the arrows move through the list", async () => {
  const page = await open("/", { user: "olga" });
  await page.getByRole("link", { name: /^Search/ }).click();
  await box(page).fill("tools");
  await page.waitForFunction(() => document.querySelectorAll('.anvil-finder [role="option"] .anvil-tile').length === 2);
  const chosen = () => finder(page).locator('[aria-selected="true"]').innerText();
  assert.match(await chosen(), /labs\s*\/\s*tools$/);
  await page.keyboard.press("ArrowDown");
  assert.match(await chosen(), /tools-fork$/);
  assert.equal(await box(page).getAttribute("aria-activedescendant"), await finder(page).locator('[aria-selected="true"]').getAttribute("id"));
  await page.keyboard.press("ArrowDown");
  assert.match(await chosen(), /labs\s*\/\s*tools$/);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await page.waitForURL(at("/olga/tools-fork"));
});

const RESULTS = [
  ["Issues", "Collective leave", /^Collective leave does not deduct the allowance already paid\s+payroll-api #\d+$/, "/acme/payroll-api/issues/"],
  ["Pull requests", "rounding", /^Fix the rounding of the partial year-end bonus\s+payroll-api #8$/, "/acme/payroll-api/pulls/8"],
  ["Projects", "Quarterly", /^Quarterly goals\s+acme$/, "/acme/-/projects/"],
  ["Milestones", "New year", /^New year changes\s+payroll-api$/, "/acme/payroll-api/milestone/"],
  ["People", "carla", /carla$/, "/carla"],
];
for (const [group, query, result, path] of RESULTS) {
  test(`the search finds ${group.toLowerCase()}`, async () => {
    const page = await open("/", { user: "marina" });
    await page.keyboard.press("/");
    await box(page).fill(query);
    const found = finder(page).getByRole("group", { name: group }).getByRole("option");
    await found.first().waitFor();
    assert.match(await found.first().innerText(), result);
    await found.first().click();
    await page.waitForURL((url) => url.pathname.startsWith(path));
    assert.deepEqual(page.errors, []);
  });
}

for (const [group, query] of [["Projects", "Quarterly"], ["Milestones", "New year"]]) {
  test(`a link in a description is not listed under ${group.toLowerCase()}`, async () => {
    const page = await open("/", { user: "marina" });
    await page.keyboard.press("/");
    await box(page).fill(query);
    const found = finder(page).getByRole("group", { name: group }).getByRole("option");
    await found.first().waitFor();
    assert.equal(await found.count(), 1);
  });
}

test("inside a repository, a number and its own projects and code come up", async () => {
  const page = await open("/acme/payroll-api", { user: "marina" });
  await page.keyboard.press("/");
  await box(page).fill("#8");
  await finder(page).getByRole("group", { name: "Pull requests" }).getByRole("option", { name: /payroll-api #8$/ }).waitFor();
  await box(page).fill("December payroll");
  await finder(page).getByRole("group", { name: "Projects" }).getByRole("option", { name: /^December payroll/ }).waitFor();
  await box(page).fill("ProRata");
  await finder(page).getByText("Nothing found").waitFor();
  await finder(page).getByRole("option", { name: "Search the code of payroll-api" }).click();
  await page.waitForURL(at("/acme/payroll-api/search"));
  await page.getByText("ProRataFormula.java").first().waitFor();
});

test("Enter opens the first result even when no repository matches", async () => {
  const page = await open("/", { user: "marina" });
  await page.keyboard.press("/");
  await page.keyboard.type("Collective leave");
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/acme\/payroll-api\/issues\/\d+$/);
});

test("a long group shows five results and a way to the rest", async () => {
  const page = await open("/", { user: "marina" });
  await page.keyboard.press("/");
  await box(page).fill("payroll");
  const issues = finder(page).getByRole("group", { name: "Issues" }).getByRole("option");
  await issues.last().waitFor();
  assert.equal(await issues.count(), 6);
  await issues.filter({ hasText: "See all in Issues" }).click();
  await page.waitForURL((url) => url.pathname === "/issues" && url.searchParams.get("q") === "payroll");
});

test("the search finds projects of every organization", async () => {
  const page = await open("/", { user: "olga" });
  await page.getByRole("link", { name: "Organizations", exact: true }).waitFor();
  await page.keyboard.press("/");
  await box(page).fill("next months");
  const found = finder(page).getByRole("group", { name: "Projects" }).getByRole("option");
  await found.first().waitFor();
  assert.match(await found.first().innerText(), /^Plan for the next months\s+labs$/);
});

test("projects the person may not see are left out without an error", async () => {
  const page = await open("/", { user: "olga" });
  const refused = page.waitForResponse((response) => response.url().includes("/acme/-/projects?state=open"));
  await page.keyboard.press("/");
  await box(page).fill("nothing-like-this");
  assert.equal((await refused).status(), 404);
  await finder(page).getByText("Nothing found").waitFor();
});

test("one search that fails is named while the others still answer", async () => {
  const page = await open("/", { user: "marina" });
  await page.route("**/-/projects?*", (route) => route.abort());
  await page.keyboard.press("/");
  await box(page).fill("payroll");
  await finder(page).getByText("Did not load: Projects.").waitFor();
  assert.ok(await finder(page).getByRole("group", { name: "Repositories" }).getByRole("option").count() >= 2);
});

test("the finder says when nothing matches or the search fails, and Escape closes it", async () => {
  const page = await open("/", { user: "marina" });
  await page.keyboard.press("/");
  await box(page).fill("nothing-like-this");
  await finder(page).getByText("Nothing found").waitFor();
  await page.route("**/repo/search?*", (route) => route.abort());
  await box(page).fill("payroll");
  await finder(page).getByText("Did not load: Repositories").waitFor();
  await page.keyboard.press("Escape");
  await finder(page).waitFor({ state: "hidden" });
});

test("the shortcut still types a slash while writing", async () => {
  const page = await open("/acme/payroll-api/issues/1", { user: "marina" });
  await page.locator("textarea.markdown-text-editor").last().click();
  await page.keyboard.press("/");
  assert.match(await page.locator("textarea.markdown-text-editor").last().inputValue(), /\/$/);
  assert.equal(await finder(page).isVisible(), false);
});

test("the sidebar lists only repositories you opened, the last one first", async () => {
  const page = await open("/", { user: "marina" });
  assert.equal(await page.locator(".anvil-recent").isVisible(), false);
  await openRepositories(page, "infra", "time-clock");
  await page.goto(`${URL}/acme/design-system/issues`);
  assert.deepEqual(await recent(page).allInnerTexts(), ["design-system", "time-clock", "infra"]);
  assert.equal(await page.locator(".anvil-recent [aria-current]").innerText(), "design-system");
  await recent(page).filter({ hasText: "time-clock" }).click();
  await page.waitForURL(at("/acme/time-clock"));
  assert.deepEqual(await recent(page).allInnerTexts(), ["time-clock", "design-system", "infra"]);
  assert.equal(await page.locator(".anvil-recent [aria-current]").innerText(), "time-clock");
  await openRepositories(page, "payroll-web", "payroll-api", "integrations");
  assert.deepEqual(await recent(page).allInnerTexts(), ["integrations", "payroll-api", "payroll-web", "time-clock", "design-system"]);
});

test("a repository opened in another tab, or left with Back, shows up at once", async () => {
  const page = await open("/acme/infra", { user: "marina" });
  const first = (name) => page.waitForFunction((wanted) => document.querySelector(".anvil-recent a").innerText === wanted, name);
  const other = await page.context().newPage();
  await openRepositories(other, "time-clock");
  await first("time-clock");
  assert.equal(await page.locator(".anvil-recent [aria-current]").innerText(), "infra");
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("anvil-repositories"));
    localStorage[key] = JSON.stringify(JSON.parse(localStorage[key]).reverse());
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await first("infra");
});

test("a repository that is gone or renamed does not stay in the sidebar", async () => {
  const page = await open("/acme/infra", { user: "marina" });
  await openRepositories(page, "time-clock");
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("anvil-repositories"));
    const [first, ...rest] = JSON.parse(localStorage[key]);
    localStorage[key] = JSON.stringify([{ ...first, name: "acme/old-name" }, { id: 9999, name: "acme/gone" }, ...rest.slice(0, 3)]);
  });
  await page.goto(`${URL}/acme/gone`);
  await page.goto(`${URL}/acme/time-clock`);
  const names = await recent(page).allInnerTexts();
  assert.ok(names.includes("time-clock") && !names.includes("gone") && !names.includes("old-name"), names.join());
});

test("the arrow beside the repository name switches to another one", async () => {
  const page = await open("/acme/payroll-api/pulls", { user: "marina", width: 390 });
  await page.getByRole("button", { name: "Switch repository" }).click();
  await box(page).fill("time-clock");
  await page.keyboard.press("Enter");
  await page.waitForURL(at("/acme/time-clock"));
});

test("a repository without a picture has the plain repository icon everywhere", async () => {
  const page = await open("/acme/payroll-api", { user: "marina" });
  const plain = async (scope) => {
    const found = await page.waitForFunction((selector) => {
      const icon = document.querySelector(selector)?.querySelector("svg.octicon-repo");
      return icon?.checkVisibility() && {
        text: getComputedStyle(icon.parentElement, "::before").content + icon.parentElement.textContent.trim(),
        color: getComputedStyle(icon).color, background: getComputedStyle(icon.parentElement).backgroundColor,
      };
    }, `${scope} span.anvil-tile`);
    const { text, color, background } = await found.jsonValue();
    assert.deepEqual([text, background], ["none", "rgba(0, 0, 0, 0)"], scope);
    const [red, green, blue] = color.match(/[\d.]+/g).map(Number);
    assert.ok(Math.max(red, green, blue) - Math.min(red, green, blue) < 60, `${scope}: ${color}`);
  };
  await plain(".repo-header");
  await plain(".anvil-recent [aria-current]");
  await page.locator(".anvil-find").click();
  await plain('.anvil-finder [role="option"]');
  await page.goto(`${URL}/explore/repos?q=payroll-api`);
  await plain(".explore .flex-list");
  await page.goto(`${URL}/acme?q=payroll-api`);
  await plain(".organization .flex-list");
  await page.goto(`${URL}/milestones`);
  await plain("nav.anvil-repos a[title]");
  await page.goto(`${URL}/`);
  await plain('#anvil-repos li:has(a[title="acme/payroll-api"])');
});

test("the icons of recent repositories line up with the menu above them", async () => {
  const page = await open("/acme/payroll-api", { user: "marina" });
  const edges = await page.evaluate(() => ["#navbar .anvil-issues", "#navbar .anvil-recent a"].map((selector) => {
    const link = document.querySelector(selector);
    const text = document.createRange();
    text.selectNodeContents(link.querySelector("span:last-child") ?? link.lastChild);
    return [link.querySelector("svg").getBoundingClientRect().left, text.getBoundingClientRect().left].map(Math.round);
  }));
  assert.deepEqual(edges[0], edges[1]);
});

for (const path of ["/labs", "/explore/repos"]) {
  test(`names start at the same edge with and without a picture, ${path}`, async () => {
    const page = await open(path, { user: "olga" });
    await page.evaluate(() => document.querySelector(".flex-list .anvil-tile").replaceWith(Object.assign(new Image(), { className: "anvil-tile", src: "/assets/img/logo.svg" })));
    const edges = await page.locator(".flex-list a.name:last-of-type").evaluateAll((nodes) => nodes.map((node) => Math.round(node.closest(".flex-item-main").getBoundingClientRect().left)));
    assert.ok(edges.length > 2 && new Set(edges).size === 1, edges.join());
  });
}

test("a picture of the repository's own takes the place of the tile, until it is removed", async () => {
  const page = await open("/labs/tools/settings", { user: "olga" });
  const remove = page.locator('[data-url$="/settings/avatar/delete"]');
  await page.locator("form.anvil-avatar > span.anvil-tile").waitFor();
  assert.equal(await remove.isVisible(), false);
  const picture = async (scope, largest = 36) => {
    const size = await page.waitForFunction((selector) => {
      const image = document.querySelector(selector);
      const { width, height } = image?.getBoundingClientRect() ?? {};
      return image?.naturalWidth && width && { width, height };
    }, `${scope} img.anvil-tile`);
    const { width, height } = await size.jsonValue();
    assert.ok(width === height && width >= 22 && width <= largest, `${scope}: ${width} x ${height}`);
  };
  const logo = await page.request.get(`${URL}/labs/tools/raw/branch/main/logo.png`);
  await page.locator('input[type=file][name="avatar"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: await logo.body() });
  await page.locator('form:has(input[name="avatar"]) button.primary').click();
  await picture("form.anvil-avatar", 72);
  await picture(".repo-header");
  await picture(".anvil-recent [aria-current]");
  await page.goto(`${URL}/explore/repos?q=tools`);
  await picture('.explore .flex-item:has(a[href="/labs/tools"])');
  await page.goto(`${URL}/labs?q=tools`);
  await picture(".organization .flex-list");
  await page.goto(`${URL}/milestones`);
  await picture('nav.anvil-repos a[title="labs/tools"]');
  await page.goto(`${URL}/`);
  await page.locator("#anvil-repos input").fill("tools");
  await picture('#anvil-repos li:has(a[title="labs/tools"])');
  await page.locator(".anvil-find").click();
  await box(page).fill("tools");
  await picture('.anvil-finder [role="option"][href="/labs/tools"]');

  const elsewhere = await open("/labs/tools", { user: "ana" });
  await elsewhere.goto(`${URL}/`);
  await elsewhere.locator('.anvil-recent a[title="labs/tools"] img.anvil-tile').waitFor();
  await elsewhere.locator("#anvil-repos input").fill("tools");
  await elsewhere.locator('#anvil-repos li:has(a[title="labs/tools"]) img.anvil-tile').waitFor();

  await page.goto(`${URL}/labs/tools/settings`);
  await remove.click();
  await page.locator(".repo-header span.anvil-tile").waitFor();
  assert.equal(await page.locator("img.anvil-tile").count(), 0);
  await elsewhere.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith("anvil-pictures-at-")) localStorage.removeItem(key);
  });
  await elsewhere.reload();
  await elsewhere.locator('.anvil-recent a[title="labs/tools"] span.anvil-tile').waitFor();
  assert.deepEqual([...page.errors, ...elsewhere.errors], []);
});

test("pictures are found on every page of the repository list, once an hour", async () => {
  const asked = [];
  const row = (name, image) => `<div class="flex-item"><div class="flex-item-leading">${image}</div><div class="flex-item-title"><a class="name" href="/labs">labs</a>/<a class="name" href="/labs/${name}">${name}</a></div></div>`;
  const page = await open("/labs/tools", {
    user: "marina",
    prepare: (p) => p.route("**/explore/repos?**", (route) => {
      const number = new globalThis.URL(route.request().url()).searchParams.get("page");
      asked.push(number);
      const pages = `<div class="pagination"><a class="${number === "1" ? "active " : ""}item">1</a><a class="${number === "2" ? "active " : ""}item">2</a><a class="item navigation">Next</a></div>`;
      return route.fulfill({ contentType: "text/html", body: `<div class="explore">${number === "1" ? row("old", "") : row("tools", '<img src="/assets/img/logo.svg">')}</div>${pages}` });
    }),
  });
  await page.locator('.anvil-recent a[title="labs/tools"] img.anvil-tile').waitFor();
  await page.goto(`${URL}/`);
  await page.locator('.anvil-recent a[title="labs/tools"] img.anvil-tile').waitFor();
  assert.deepEqual(asked, ["1", "2"]);
});

for (const path of ["/org/labs/settings", "/user/settings"]) {
  test(`the current picture stands beside the form that changes it, ${path}`, async () => {
    const page = await open(path, { user: "olga" });
    const image = page.locator("form.anvil-avatar > img.anvil-tile");
    await page.waitForFunction((node) => node.naturalWidth > 0, await image.elementHandle());
    const { x, width } = await image.boundingBox();
    assert.ok(width === 72 && x + width < (await page.locator('form.anvil-avatar input[name="avatar"]').boundingBox()).x);
  });
}

test("a picture that is gone gives way to the tile", async () => {
  const page = await open("/acme/infra", { user: "marina" });
  await openRepositories(page, "time-clock");
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("anvil-repositories"));
    const gone = JSON.parse(localStorage[key]).map(({ name }) => [name, "/repo-avatars/gone"]);
    localStorage[key.replace("repositories", "pictures")] = JSON.stringify(Object.fromEntries(gone));
  });
  await page.goto(`${URL}/`);
  await page.waitForFunction(() => document.querySelectorAll(".anvil-recent span.anvil-tile").length === 2);
});

for (const [name, width] of [["tablet", 820], ["phone", 390]]) {
  test(`the finder opens and fits on a ${name}`, async () => {
    const page = await open("/acme/payroll-api", { user: "marina", width, height: 700 });
    if (width < 768) await page.locator("#navbar-expand-toggle").click();
    await page.getByRole("link", { name: /^Search/ }).click();
    await options(page).nth(3).waitFor();
    const area = await finder(page).boundingBox();
    assert.ok(area.x >= 0 && area.x + area.width <= width && area.y >= 0 && area.y + area.height <= 700, JSON.stringify(area));
    await options(page).first().click();
    await page.waitForURL((url) => url.pathname !== "/acme/payroll-api");
  });
}

test("the side column shows the latest release, the packages and who wrote most", async () => {
  const twice = { name: "Diego", login: "diego", avatar_link: "/avatars/none", home_link: "/diego", total_commits: 2 };
  const page = await open("/labs/tools", { user: "olga", prepare: (page) => page.route("**/activity/contributors/data", async (route) => {
    const response = await route.fetch();
    if (response.status() !== 200) return route.fulfill({ response });
    await route.fulfill({ response, json: { ...await response.json(), "diego@example.com": twice, "diego@home.example.com": twice } });
  }) });
  const section = (name) => page.locator(`.anvil-repo [data-from="${name}"]`);
  const release = section("releases").locator("div a");
  assert.equal(await release.getAttribute("href"), "/labs/tools/releases/tag/v1.0");
  assert.match(await release.innerText(), /^Version 1\s+Latest$/);
  assert.equal(await section("releases").locator("relative-time").count(), 1);
  assert.equal(await section("packages").locator("div a").getAttribute("href"), "/labs/-/packages/generic/toolbox/1.1.0");
  await section("contributors").waitFor();
  assert.deepEqual(await section("contributors").locator("div a").evaluateAll((people) => people.map(({ title }) => title)), ["Diego: 4 commits", "Olga Novak: 3 commits"]);
  assert.deepEqual(page.errors, []);
});
