import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open } from "./browser.mjs";

after(() => browser.close());

const card = (page) => page.locator(".anvil-overview");
const signals = (page) => card(page).locator(".anvil-signals > *").evaluateAll((cells) => cells.map((cell) => cell.textContent.replace(/\s+/g, " ").trim()));
const box = (locator) => locator.evaluate((node) => {
  const { left, right, top, bottom, width } = node.getBoundingClientRect();
  return { left, right, top, bottom, width };
});

for (const [path, title, sentence, wanted] of [
  ["/acme/payroll-api/pulls/8", "Ready to merge", "can be merged automatically", ["Checks 1 passed", "Comments 1 unresolved", "Approvals 1 of 2"]],
  ["/labs/tools/pulls/4", "Approval required", "0 of 1", null],
  ["/acme/design-system/pulls/1", "Draft", "work in progress", ["Checks None", "Comments None", "Approvals None"]],
  ["/acme/integrations/pulls/1", null, "successfully merged", ["Checks None", "Comments None", "Approvals None"]],
  ["/olga/pedidos/pulls/1", "Conflicts to resolve", "README.md", null],
  ["/olga/pedidos/pulls/2", null, "closed", null],
  ["/olga/pedidos/pulls/3", "Merged", "None", ["Checks None", "Comments None", "Approvals None"]],
  ["/olga/pedidos/pulls/4", "Ready to merge", "out-of-date", ["Checks 1 failed", "Comments None", "Approvals None"]],
]) {
  test(`${path} says what stands between it and the merge`, async () => {
    const page = await open(path, { user: "olga" });
    const text = (await card(page).innerText()).replace(/\s+/g, " ");
    if (title) assert.equal(await card(page).locator("h2").innerText(), title);
    else assert.equal(await card(page).locator("h2").count(), 0);
    assert.ok(text.includes(sentence), text);
    if (wanted) assert.deepEqual(await signals(page), wanted);
    assert.equal(await page.locator(".merge.box").count(), path === "/olga/pedidos/pulls/3" ? 0 : 1);
    assert.equal(await page.locator(".merge.box > .timeline-avatar:visible, .merge.box > .content > .fitted:visible").count(), 0);
    const order = await page.locator(".anvil-overview, .timeline-item.first, .anvil-comments").evaluateAll((nodes) => nodes.map((node) => node.classList[0]));
    assert.deepEqual(order, ["anvil-overview", "timeline-item", "anvil-comments"]);
    assert.deepEqual(page.errors, []);
  });
}

test("the checks open from the card, and failed ones are open from the start", async () => {
  const page = await open("/acme/payroll-api/pulls/8", { user: "olga" });
  const button = card(page).getByRole("button", { name: /^Checks/ });
  const list = card(page).locator("#anvil-checks");
  assert.equal(await list.isVisible(), false);
  await button.click();
  assert.equal(await button.getAttribute("aria-expanded"), "true");
  assert.equal(await list.locator(".commit-status-item:visible").count(), 1);
  await button.click();
  assert.equal(await list.isVisible(), false);
  const failed = await open("/olga/pedidos/pulls/4", { user: "olga" });
  assert.equal(await card(failed).locator(".commit-status-item:visible").count(), 3);
  assert.equal(await card(failed).getByRole("button", { name: /^Checks/ }).getAttribute("aria-expanded"), "true");
});

test("the merge button sits beside the state and its form takes the full width", async () => {
  const page = await open("/acme/payroll-api/pulls/8", { user: "olga" });
  const form = card(page).locator("#pull-request-merge-form");
  const button = form.locator(".merge-button");
  const title = await box(card(page).locator("h2"));
  assert.ok((await box(button)).left > title.right && (await box(button)).top < title.bottom);
  await form.locator(".merge-button > .button").first().click();
  await form.locator("textarea").waitFor();
  assert.ok((await box(form.locator("textarea"))).width > (await box(card(page))).width - 60);
  await form.locator(".merge-cancel").click();
  await button.waitFor();
});

test("merging past the rules is a quiet button, not a red one", async () => {
  const page = await open("/labs/tools/pulls/4", { user: "olga" });
  const form = card(page).locator("#pull-request-merge-form");
  const colour = (locator) => locator.evaluate((node) => getComputedStyle(node).backgroundColor);
  const quiet = await colour(page.locator("#issue-title-edit-show"));
  for (const button of await form.locator(".merge-button > .button").all()) assert.equal(await colour(button), quiet);
  await form.locator(".merge-button > .button").first().click();
  const submit = form.locator("button[type=submit]").first();
  assert.equal(await colour(submit), await colour(page.locator("#comment-form .primary.button")));
});

test("the filters keep only open conversations or your own comments", async () => {
  const page = await open("/labs/tools/pulls/4", { user: "ana" });
  const filter = (name) => page.locator(".anvil-comments").getByRole("button", { name });
  const conversations = page.locator(".conversation-holder:visible");
  const events = page.locator(".anvil-comments ~ .timeline-item.event:visible");
  const all = await conversations.count();
  assert.ok(all > 1 && await events.count() > 0);
  await filter(/^Unresolved/).click();
  assert.equal(await filter(/^Unresolved/).getAttribute("aria-pressed"), "true");
  assert.equal(await filter("All").getAttribute("aria-pressed"), "false");
  assert.equal(await conversations.count(), all - 1);
  assert.equal(await events.count(), 0);
  assert.equal(await page.locator("#comment-form").isVisible(), true);
  await filter("Mine").click();
  assert.deepEqual([...new Set(await page.locator(".anvil-comments ~ .timeline-item-group:visible > .timeline-item.event:first-child .author").allInnerTexts())], ["ana"]);
  await filter("All").click();
  assert.equal(await conversations.count(), all);
  const quiet = await open("/acme/design-system/pulls/1", { user: "olga" });
  await quiet.locator(".anvil-comments").getByRole("button", { name: /^Unresolved/ }).click();
  assert.equal(await quiet.locator(".anvil-comments [role=status]").innerText(), "Nothing to show.");
});

test("resolving a conversation updates the card at once", async () => {
  const page = await open("/acme/payroll-api/pulls/8", { user: "olga" });
  const comments = card(page).getByRole("link", { name: /^Comments/ });
  const until = (text) => comments.filter({ hasText: text }).waitFor();
  await until("1 unresolved");
  await page.locator(".resolve-conversation:visible").click();
  await until("All resolved");
  await page.locator(".show-outdated:visible").click();
  await page.locator(".resolve-conversation:visible").click();
  await until("1 unresolved");
});

test("a bar keeps the title and state in view once the card is gone", async () => {
  const page = await open("/labs/tools/pulls/4", { user: "olga" });
  const bar = page.locator(".anvil-pull-bar > div");
  assert.equal(await bar.isVisible(), false);
  await page.locator("#comment-form").scrollIntoViewIfNeeded();
  await bar.waitFor();
  assert.equal(Math.round((await box(bar)).top), 0);
  assert.match(await bar.innerText(), /Ignora pontos com a saída antes da entrada #4[^]*Approval required/);
  await bar.getByRole("link").click();
  await bar.waitFor({ state: "hidden" });
});

test("the description and every comment sit in the same subtle frame", async () => {
  for (const path of ["/acme/payroll-api/pulls/8", "/labs/tools/pulls/4"]) {
    const page = await open(path, { user: "olga" });
    const frames = await page.locator(".timeline .comment-container, .timeline .conversation-holder").evaluateAll((nodes) => nodes.filter((node) => node.checkVisibility() && !node.parentElement.closest(".comment-container, .conversation-holder")).map((node) => {
      const { borderTopWidth, borderBottomWidth, borderLeftWidth, borderTopColor, borderTopLeftRadius } = getComputedStyle(node);
      return [borderTopWidth, borderBottomWidth, borderLeftWidth, borderTopColor, borderTopLeftRadius].join(" ");
    }));
    const wanted = await card(page).evaluate((node) => {
      const { borderTopColor, borderTopLeftRadius } = getComputedStyle(node);
      return ["1px 1px 1px", borderTopColor, borderTopLeftRadius].join(" ");
    });
    assert.ok(frames.length > 3, path);
    assert.deepEqual([...new Set(frames)], [wanted], path);
  }
});

test("the page is translated", async () => {
  const page = await open("/acme/payroll-api/pulls/8", { user: "olga", lang: "pt-BR" });
  assert.equal(await card(page).locator("h2").innerText(), "Pronto para o merge");
  assert.deepEqual(await signals(page), ["Verificações 1 passou", "Comentários 1 em aberto", "Aprovações 1 de 2"]);
});

test("other themes and issues keep Forgejo's own page", async () => {
  const other = await open("/acme/payroll-api/pulls/8", { user: "bruno" });
  assert.equal(await other.locator(".anvil-overview, .anvil-comments").count(), 0);
  const order = await other.locator(".timeline-item.first, .merge.box, #comment-form").evaluateAll((nodes) => nodes.map((node) => node.id || node.classList[2]));
  assert.deepEqual(order.slice(1), ["merge", "comment-form"]);
  const issue = await open("/acme/payroll-api/issues/1", { user: "olga" });
  assert.equal(await issue.locator(".anvil-overview, .anvil-comments").count(), 0);
});

for (const dark of [false, true]) {
  test(`nothing sticks out on a phone, ${dark ? "dark" : "light"}`, async () => {
    for (const path of ["/labs/tools/pulls/4", "/olga/pedidos/pulls/4", "/olga/pedidos/pulls/1"]) {
      const page = await open(path, { user: "olga", width: 375, height: 800, dark });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path);
      const { right } = await box(card(page));
      const out = await card(page).locator("*:visible").evaluateAll((nodes, edge) => nodes.filter((node) => node.getBoundingClientRect().right > edge + 1).map((node) => node.className), right);
      assert.deepEqual(out, [], path);
    }
  });
}
