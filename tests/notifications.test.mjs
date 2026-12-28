import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { api, browser, open } from "./browser.mjs";

const MANY = 55;
const shown = (page) => page.locator(".notifications-item:visible");
const threads = (page) => shown(page).evaluateAll((rows) => rows.map((row) => row.dataset.thread).sort());
const filter = (page, name) => page.getByRole("navigation", { name: "Filters" }).getByRole("button", { name });
const status = (page) => page.locator(".anvil-bar [role=status]");
const unreadOf = async () => {
  const page = await open("/notifications?q=unread&perPage=100", { user: "olga" });
  await filter(page, `many ${MANY - 2}`).waitFor();
  return threads(page);
};

before(async () => {
  await api("POST", "/user/repos", { name: "many", auto_init: true }, "bruno");
  for (let start = 1; start <= MANY; start++) await api("POST", "/repos/bruno/many/issues", { title: `Entry ${start}`, body: start === 1 ? "" : "For @olga" }, "bruno");
  await api("POST", "/repos/bruno/many/issues/1/comments", { body: "@olga" }, "bruno");
  for (const name of ["mixed", "other"]) {
    await api("POST", "/user/repos", { name, auto_init: true }, "bruno");
    await api("PUT", `/repos/bruno/${name}/collaborators/marina`, { permission: "write" }, "bruno");
    await api("POST", `/repos/bruno/${name}/issues`, { title: "Assigned", assignees: ["marina"] }, "bruno");
  }
  await api("POST", "/repos/bruno/mixed/issues", { title: "Correção", body: "@marina" }, "bruno");
  await api("POST", "/repos/bruno/mixed/contents/a.txt", { content: "YQ==", message: "a", new_branch: "a" }, "bruno");
  await api("POST", "/repos/bruno/mixed/pulls", { title: "Review", head: "a", base: "main" }, "bruno");
  await api("POST", "/repos/bruno/mixed/pulls/3/requested_reviewers", { reviewers: ["marina"] }, "bruno");
});
after(async () => {
  for (const name of ["many", "mixed", "other"]) await api("DELETE", `/repos/bruno/${name}`, undefined, "bruno");
  await browser.close();
});

test("each filter shows only its notifications, and filters combine", async () => {
  const page = await open("/notifications", { user: "marina" });
  const ours = async () => (await threads(page)).filter((thread) => thread.startsWith("bruno/"));
  await filter(page, "bruno/mixed 3").waitFor();
  for (const [name, expected] of Object.entries({
    Assigned: ["bruno/mixed#1", "bruno/other#1"], Mentioned: ["bruno/mixed#2"], "Review requested": ["bruno/mixed#3"], "Opened by you": [],
  })) {
    await filter(page, name).click();
    await page.waitForFunction((count) => document.querySelectorAll('.notifications-item[data-thread^="bruno/"]:not([hidden])').length === count, expected.length);
    assert.deepEqual(await ours(), expected, name);
  }
  await filter(page, "Assigned").click();
  await filter(page, "bruno/mixed 1").click();
  assert.deepEqual(await threads(page), ["bruno/mixed#1"]);
  await page.reload();
  await filter(page, "Assigned 1").waitFor();
  assert.deepEqual(await threads(page), ["bruno/mixed#1"]);
  await filter(page, "Assigned").click();
  await page.getByRole("searchbox", { name: "Search notifications" }).fill("CORRECAO");
  assert.deepEqual(await threads(page), ["bruno/mixed#2"]);
});

test("a long list is loaded and explained in full, and only what is selected and shown changes", async () => {
  const page = await open("/notifications", { user: "olga" });
  await filter(page, `Mentioned ${MANY}`).waitFor();
  await filter(page, `many ${MANY}`).click();
  const row = (number) => page.locator(`[data-thread="bruno/many#${number}"]`);
  for (const number of [7, 8, 9]) await row(number).getByRole("checkbox").check();
  await page.getByRole("searchbox", { name: "Search notifications" }).fill("Entry 7");
  assert.equal(await status(page).textContent(), "1 selected");
  await page.getByRole("button", { name: "Mark as read" }).first().click();
  await filter(page, "many 0").waitFor();
  await page.getByRole("searchbox", { name: "Search notifications" }).fill("");
  await row(12).hover();
  await row(12).getByRole("button", { name: "Pin" }).click();
  await filter(page, `many ${MANY - 2}`).waitFor();
  const left = await unreadOf();
  assert.ok(!left.includes("bruno/many#7") && !left.includes("bruno/many#12"));
  assert.ok(left.includes("bruno/many#8") && left.includes("bruno/many#9"));
  const pinned = await open("/notifications?q=pinned", { user: "olga" });
  await filter(pinned, "many 1").waitFor();
  assert.deepEqual(await threads(pinned), ["bruno/many#12"]);
});

test("a change that fails says so and keeps the notification", async () => {
  const page = await open("/notifications", { user: "marina" });
  await filter(page, "bruno/other 1").click();
  await page.route("**/notifications/status", (route) => route.fulfill({ status: 500 }));
  await shown(page).getByRole("checkbox").check();
  await page.locator(".anvil-bar").getByRole("button", { name: "Mark as read" }).click();
  await status(page).getByText("1 did not change. Try again.").waitFor();
  assert.deepEqual(await threads(page), ["bruno/other#1"]);
});
