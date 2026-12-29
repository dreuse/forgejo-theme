import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open, openRepositories } from "./browser.mjs";
import { findProblems } from "./problems.mjs";

after(() => browser.close());

const FILES = "/acme/payroll-api/pulls/8/files";

for (const [name, path, width] of [["full", "/", 1320], ["narrow on a diff", FILES, 1320], ["narrow on a tablet", "/", 820]]) {
  test(`account menu opens inside the window: ${name}`, async () => {
    const page = await open(path, { user: "marina", width });
    const menu = page.locator("#navbar details.dropdown").last();
    await menu.locator("summary").click();
    const box = await menu.locator(".content").boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0, JSON.stringify(box));
    await menu.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL("**/user/settings");
  });
}

test("phone menu keeps the logo on top and lists every place", async () => {
  const page = await open("/", { user: "marina", width: 390 });
  assert.equal(await page.getByRole("link", { name: "Grafana" }).isVisible(), false);
  await page.locator("#navbar-expand-toggle").click();
  const top = async (locator) => (await locator.boundingBox()).y;
  const logo = await top(page.locator("#navbar-logo"));
  const home = await top(page.locator("#navbar .anvil-home"));
  assert.ok(logo < home && home < (await top(page.locator('#navbar a.item[href^="/issues?"]'))));
  assert.ok(await page.getByRole("link", { name: "Grafana" }).isVisible());
});

test("every sidebar item can be reached and seen with the keyboard", async () => {
  const page = await open("/", { user: "marina" });
  const seen = [];
  for (let i = 0; i < 24; i++) {
    await page.keyboard.press("Tab");
    seen.push(await page.evaluate(() => {
      const node = document.activeElement;
      return [node.closest("#navbar") ? node.textContent.trim() || node.getAttribute("aria-label") : "", getComputedStyle(node).outlineStyle];
    }));
  }
  const inside = seen.filter(([label]) => label);
  for (const label of ["Home", "Issues", "Pull requests", "Projects", "Milestones", "Repositories", "Argo CD", "Grafana", "Docs", "Reviewer"]) {
    assert.ok(inside.some(([text]) => text === label), `${label} not reached: ${JSON.stringify(inside)}`);
  }
  assert.ok(inside.every(([, outline]) => outline === "solid"), JSON.stringify(inside));
});

test("the whole sidebar fits a laptop screen without scrolling", async () => {
  const page = await open("/acme/payroll-api", { user: "marina" });
  await openRepositories(page, "infra", "time-clock", "payroll-web", "design-system", "payroll-api");
  assert.equal(await page.locator("#navbar .navbar-left").evaluate((node) => Math.max(0, node.scrollHeight - node.clientHeight)), 0);
});

test("the narrow sidebar keeps only recent repositories that a picture tells apart", async () => {
  const page = await open("/", { user: "marina", width: 820 });
  await openRepositories(page, "infra", "time-clock", "payroll-web", "design-system", "payroll-api");
  assert.equal(await page.locator(".anvil-recent").isVisible(), false);
  await page.evaluate(() => document.querySelector(".anvil-recent .anvil-tile").replaceWith(Object.assign(new Image(), { className: "anvil-tile", src: "/assets/img/logo.svg" })));
  assert.equal(await page.locator(".anvil-recent a:visible").count(), 1);
  await page.setViewportSize({ width: 1320, height: 900 });
  assert.equal(await page.locator(".anvil-recent a:visible").count(), 5);
});

test("a long name is shortened instead of leaving the sidebar", async () => {
  const page = await open("/", { user: "marina" });
  await page.evaluate(() => { document.getElementById("navbar-logo").dataset.name = "Forgejo: Beyond coding. We forge. And a lot more"; });
  const { logo, menu, button } = await page.evaluate(() => ({ logo: document.getElementById("navbar-logo").getBoundingClientRect(), menu: document.getElementById("navbar").getBoundingClientRect(), button: document.querySelector(".anvil-sidebar[value=narrow]").getBoundingClientRect() }));
  assert.ok(logo.right <= button.left + 1 && button.right <= menu.right, `${logo.right}, ${button.left}, ${menu.right}`);
  assert.ok(logo.height < 60, `${logo.height}`);
});

test("company tools come from the THEME_TOOLS variable", async () => {
  const page = await open("/", { user: "marina" });
  const links = await page.locator(".anvil-tools a").evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getAttribute("href")]));
  assert.deepEqual(links, [
    ["Argo CD", "https://argo.example.com"],
    ["Grafana", "https://grafana.example.com/d/home?orgId=1"],
    ["Docs", "https://docs.example.com"],
    ["Reviewer", "https://reviewer.example.com"],
  ]);
});

test("the sidebar lists several organizations and follows the one you are in", async () => {
  const page = await open("/", { user: "marina" });
  const link = (name) => page.locator("#navbar").getByRole("link", { name, exact: true });
  assert.equal(await link("Packages").getAttribute("href"), "/acme/-/packages");
  await link("Organizations").click();
  await page.waitForURL("**/explore/organizations");
  assert.equal(await link("Organizations").getAttribute("aria-current"), "page");
  await page.locator(".explore").getByRole("link", { name: "labs (Laboratory)" }).click();
  await page.waitForURL("**/labs");
  assert.equal(await link("Organizations").getAttribute("aria-current"), "page");
  assert.equal(await link("Projects").getAttribute("href"), "/labs/-/projects");
  await link("Packages").click();
  await page.waitForURL("**/labs/-/packages");
  assert.equal(await link("Packages").getAttribute("aria-current"), "page");
  await page.goto(new URL("/labs/tools", page.url()).href);
  assert.equal(await link("Packages").getAttribute("href"), "/labs/-/packages");
});

test("the sidebar opens the only organization directly", async () => {
  const page = await open("/", {
    user: "marina",
    prepare: async (page) => {
      await page.addInitScript(() => localStorage.clear());
      await page.route("**/explore/organizations", (route) => route.fulfill({ contentType: "text/html", body: '<div class="explore"><div class="flex-item-title"><a href="/labs">labs</a></div></div>' }));
    },
  });
  const link = page.locator('#navbar .anvil-organization[href="/labs"]');
  await link.waitFor();
  assert.equal(await link.innerText(), "Organization");
});

test("the sidebar leads to the projects of the whole organization", async () => {
  const page = await open("/", { user: "marina" });
  await page.locator("#navbar").getByRole("link", { name: "Projects", exact: true }).click();
  await page.waitForURL("**/acme/-/projects");
  assert.equal(await page.locator("#navbar .anvil-projects").getAttribute("aria-current"), "page");
  await page.getByRole("link", { name: "Quarterly goals", exact: true }).click();
  await page.waitForURL(/\/acme\/-\/projects\/\d+$/);
  await page.getByText("Describe the night shift calculation in the manual").waitFor();
});

const collapse = (page) => page.getByRole("button", { name: "Collapse sidebar" });
const expand = (page) => page.getByRole("button", { name: "Expand sidebar" });
const sidebarWidth = async (page) => (await page.locator("#navbar").boundingBox()).width;

test("the sidebar can be collapsed and expanded, and stays that way", async () => {
  const page = await open("/", { user: "marina" });
  const wide = await sidebarWidth(page);
  assert.equal(await expand(page).isVisible(), false);
  await collapse(page).click();
  assert.equal(await sidebarWidth(page), 57);
  assert.equal(await page.evaluate(() => Math.round(document.querySelector(".page-content").getBoundingClientRect().left)), 57);
  await page.goto(new globalThis.URL("/acme/payroll-api", page.url()).href);
  assert.equal(await sidebarWidth(page), 57);
  await expand(page).focus();
  await page.keyboard.press("Enter");
  assert.equal(await sidebarWidth(page), wide);
  assert.equal(await collapse(page).evaluate((node) => node === document.activeElement), true);
  assert.deepEqual(page.errors, []);
});

test("code changes start with a narrow sidebar that can be expanded", async () => {
  const page = await open(FILES, { user: "marina" });
  assert.equal(await sidebarWidth(page), 57);
  await expand(page).click();
  assert.equal(await sidebarWidth(page), 224);
  await page.reload();
  assert.equal(await sidebarWidth(page), 224);
});

for (const [name, width] of [["tablet", 820], ["phone", 390]]) {
  test(`a ${name} has no room for a wide sidebar, so it offers no button`, async () => {
    const page = await open("/", { user: "marina", width, prepare: (page) => page.addInitScript(() => localStorage.setItem("anvil-sidebar", "wide")) });
    if (width < 768) await page.locator("#navbar-expand-toggle").click();
    assert.equal(await collapse(page).isVisible() || await expand(page).isVisible(), false);
  });
}

const openProfile = async (page) => {
  if (page.viewportSize().width < 768) await page.locator("#navbar-expand-toggle").click();
  await page.locator("#navbar details.dropdown").last().locator("summary").click();
};

for (const [name, options] of [["computer", {}], ["computer, dark", { dark: true }], ["tablet", { width: 820 }], ["phone", { width: 390 }]]) {
  test(`everything in the open profile menu can be read: ${name}`, async () => {
    const page = await open("/", { user: "marina", ...options });
    await openProfile(page);
    assert.deepEqual((await page.evaluate(findProblems)).filter((problem) => problem.startsWith("contrast")), []);
    for (const icon of await page.locator(".anvil-theme svg").all()) assert.ok((await icon.boundingBox())?.width >= 14);
  });
}

test("the theme is chosen in the profile menu, which stays open meanwhile", async () => {
  const page = await open("/", { user: "ana" });
  const dark = page.getByRole("button", { name: "Dark theme", exact: true });
  assert.equal(await dark.isVisible(), false);
  await openProfile(page);
  const menu = page.locator("#navbar details.dropdown[open] .content");
  for (const [label, theme] of [["Dark theme", "anvil-dark"], ["Same as the device", "anvil-auto"]]) {
    const saved = page.waitForResponse((response) => response.url().endsWith("/user/settings/appearance"));
    await menu.getByRole("button", { name: label, exact: true }).click();
    await page.waitForFunction((chosen) => document.documentElement.dataset.theme === chosen, theme);
    await saved;
  }
  assert.ok(await menu.isVisible());
  assert.deepEqual(page.errors, []);
});

const pageColor = (page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

for (const [name, width] of [["sidebar", 1320], ["narrow sidebar", 820], ["phone menu", 390]]) {
  test(`light and dark can be switched and stay that way: ${name}`, async () => {
    const page = await open("/", { user: "carla", width });
    const choose = async (label) => {
      const saved = page.waitForResponse((response) => response.url().endsWith("/user/settings/appearance"));
      await page.getByRole("button", { name: label, exact: true }).click();
      await saved;
    };
    await openProfile(page);
    const light = await pageColor(page);
    await choose("Dark theme");
    await page.waitForFunction((color) => getComputedStyle(document.body).backgroundColor !== color, light);
    const dark = await pageColor(page);
    await page.goto(page.url());
    assert.equal(await pageColor(page), dark);
    assert.equal(await page.locator(".flash-message").count(), 0);
    await openProfile(page);
    assert.equal(await page.locator(".anvil-theme [aria-pressed=true]").getAttribute("aria-label"), "Dark theme");
    await choose("Same as the device");
    await page.waitForFunction((color) => getComputedStyle(document.body).backgroundColor === color, light);
    await page.context().close();
  });
}

test("a theme that could not be saved is put back", async () => {
  const page = await open("/", { user: "ana" });
  const before = await pageColor(page);
  await page.route("**/user/settings/appearance/theme", (route) => route.abort());
  await openProfile(page);
  await page.getByRole("button", { name: "Dark theme", exact: true }).click();
  await page.waitForFunction(() => document.querySelector(".anvil-theme [aria-pressed=true]").value === "anvil-auto");
  await page.waitForFunction((color) => getComputedStyle(document.body).backgroundColor === color, before);
});

test("signed-out people see the sign-in page and nothing else to click by mistake", async () => {
  const page = await open("/user/login");
  assert.ok(await page.getByRole("heading", { name: "Sign in" }).isVisible());
  assert.equal(await page.getByRole("link", { name: "Explore" }).isVisible(), false);
});

test("reduced motion is respected", async () => {
  const page = await open("/", { user: "marina", prepare: (p) => p.emulateMedia({ reducedMotion: "reduce" }) });
  assert.ok(await page.evaluate(() => [...document.querySelectorAll("a, button")].every((node) => getComputedStyle(node).transitionDuration === "0s" || getComputedStyle(node).transitionProperty === "none")));
});

test("board title and tabs line up with the board on a wide screen", async () => {
  const page = await open("/acme/payroll-api/projects/1", { user: "marina", width: 1920 });
  const left = async (selector) => Math.round((await page.locator(selector).first().boundingBox()).x);
  const board = await left(".project-column");
  assert.deepEqual([await left(".page-content h2"), await left(".secondary-nav .repo-header")], [board, board]);
});

for (const width of [1320, 390]) {
  test(`every merge style can be chosen at ${width} px`, async () => {
    const page = await open("/acme/payroll-api/pulls/8", { user: "marina", width });
    await page.locator("#pull-request-merge-form .ui.dropdown").first().click();
    const styles = page.locator("#pull-request-merge-form .menu .action-text");
    assert.ok((await styles.count()) >= 4);
    for (const style of await styles.all()) await style.click({ trial: true, timeout: 2000 });
  });
}

for (const width of [1320, 390]) {
  test(`a board offers a new issue for that board at ${width} px`, async () => {
    const page = await open("/acme/payroll-api/projects/1", { user: "marina", width });
    await page.getByRole("link", { name: "New issue" }).click({ timeout: 2000 });
    await page.waitForURL("**/issues/new**project=1");
  });
}

test("every sidebar item can be clicked in a short window", async () => {
  const page = await open("/", { user: "marina", height: 480 });
  for (const name of ["Home", "Repositories", "Docs", "Reviewer", "Notifications"]) await page.locator("#navbar").getByRole("link", { name }).click({ trial: true, timeout: 2000 });
  await page.locator("#navbar details.dropdown summary").last().click({ trial: true, timeout: 2000 });
});

test("changed files keep their names on a phone", async () => {
  const page = await open(FILES, { user: "marina", width: 390 });
  const box = await page.locator(".diff-file-header .file-link").first().boundingBox();
  assert.ok(box.width > 120, `${box.width}px`);
});

for (const [path, name] of [["/user/settings/keys", "SSH / GPG keys"], ["/org/labs/settings/actions/secrets", "Secrets"]]) {
  test(`a phone shows the settings page before its menu, ${path}`, async () => {
    const page = await open(path, { user: "olga", width: 390 });
    const menu = page.getByRole("button", { name, exact: true });
    const heading = page.locator(".flex-container-main h4").first();
    assert.ok((await heading.boundingBox()).y < 420, JSON.stringify(await heading.boundingBox()));
    const links = page.locator(".flex-container-nav a.item:visible");
    assert.equal(await links.count(), 0);
    await menu.click();
    assert.ok((await links.count()) > 5);
    assert.equal(await menu.getAttribute("aria-expanded"), "true");
    await menu.click();
    assert.equal(await links.count(), 0);
  });
}

test("the settings menu needs no button on a wide screen", async () => {
  const page = await open("/user/settings/hooks", { user: "olga" });
  assert.equal(await page.locator(".anvil-menu").isVisible(), false);
  assert.equal((await page.locator(".user-setting-content h4").first().innerText()).split("\n")[0].trim(), "Webhooks");
});
