import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { browser, open } from "./browser.mjs";

after(() => browser.close());

const RUNS = "/acme/integrations/actions";
const FAILED = `${RUNS}/runs/2/jobs/0`;
const rows = (page) => page.locator(".run-list > .flex-item");
const openSteps = (page) => page.locator(".job-step-summary.selected .step-summary-msg");

describe("actions", { concurrency: 6 }, () => {
  test("the run list sums up the latest runs and draws one bar for each", async () => {
    const page = await open(RUNS, { user: "marina" });
    const strip = page.getByRole("region", { name: "Last 5 runs, by duration" });
    assert.match(await strip.innerText(), /2\s+success\s+1\s+failure\s+1\s+running\s+1\s+waiting/i);
    const bars = await strip.locator(".anvil-bars a").evaluateAll((nodes) => nodes.map((node) => ({ to: node.pathname, x: node.getBoundingClientRect().x, height: node.firstElementChild.getBoundingClientRect().height })));
    assert.deepEqual(bars.toSorted((a, b) => a.x - b.x).map((bar) => bar.to), [1, 2, 3, 4, 5].map((run) => `${RUNS}/runs/${run}`));
    assert.ok(bars.every((bar) => bar.height >= 8 && bar.height <= 44), JSON.stringify(bars));
    assert.ok(Math.max(...bars.map((bar) => bar.height)) > 43, JSON.stringify(bars));
  });

  test("an issue number in a title stays in the sentence", async () => {
    const page = await open(RUNS, { user: "marina" });
    const { end, number } = await rows(page).locator(".flex-item-title", { hasText: "(#1)" }).evaluate((title) => {
      const [before, link] = title.querySelectorAll("a");
      return { end: [...before.getClientRects()].at(-1), number: link.getBoundingClientRect() };
    });
    assert.ok(Math.abs(number.left - end.right) < 1 && Math.abs(number.top - end.top) < 2, JSON.stringify({ end, number }));
  });

  test("status tabs and the menu for other statuses filter the list", async () => {
    const page = await open(RUNS, { user: "marina" });
    const tabs = page.getByRole("navigation", { name: "Status" });
    assert.deepEqual(await tabs.getByRole("link").allInnerTexts(), ["All", "Failure", "Running", "Waiting", "Success"]);
    await tabs.getByRole("link", { name: "Failure" }).click();
    await page.waitForURL("**status=2**");
    assert.equal(await tabs.locator('[aria-current="page"]').innerText(), "Failure");
    assert.equal(await rows(page).count(), 1);
    await page.locator("#status_dropdown").click();
    await page.locator("#status_dropdown .menu").getByText("Canceled").click();
    await page.waitForURL("**status=3**");
    assert.match(await page.locator("#status_dropdown > .text").innerText(), /Canceled/);
    assert.ok(await page.getByText("No results matched.").isVisible());
  });

  test("a workflow and a person can be chosen without losing the other filters", async () => {
    const page = await open(`${RUNS}?status=1`, { user: "marina" });
    const workflows = page.getByRole("navigation", { name: "Workflow" });
    await workflows.getByRole("link", { name: "tests" }).click();
    await page.waitForURL("**workflow=tests.yml**status=1**");
    assert.equal(await workflows.locator('[aria-current="page"]').innerText(), "Tests");
    await page.locator("#actor_dropdown").click();
    await page.locator("#actor_dropdown .menu a").filter({ hasText: "bruno" }).click();
    await page.waitForURL((url) => url.searchParams.get("actor") !== "0" && url.searchParams.get("workflow") === "tests.yml" && url.searchParams.get("status") === "1");
    assert.equal(await rows(page).count(), 1);
  });

  test("only unfinished runs have a menu, and it changes their priority", async () => {
    const page = await open(RUNS, { user: "marina" });
    assert.equal(await rows(page).filter({ hasText: "#2 ·" }).locator("details").count(), 0);
    const waiting = rows(page).filter({ hasText: "#5 ·" });
    for (const [action, labels] of [["Prioritize run", 1], ["Do not prioritize run", 0]]) {
      await waiting.locator("summary").click();
      await Promise.all([page.waitForEvent("load"), waiting.getByRole("button", { name: action, exact: true }).click()]);
      assert.equal(await waiting.getByText("Prioritized").count(), labels);
    }
  });

  test("the list keeps refreshing by itself", async () => {
    const page = await open(RUNS, { user: "marina" });
    const refreshed = page.waitForResponse((response) => response.url().includes("list_inner=true"));
    await page.evaluate(() => document.dispatchEvent(new CustomEvent("simulate-polling-interval")));
    assert.equal((await refreshed).status(), 200);
    assert.equal(await rows(page).count(), 5);
    assert.equal(await page.locator(".anvil-actions").count(), 1);
  });

  for (const width of [1320, 820, 390]) {
    test(`a workflow can be started at ${width} px`, async () => {
      const page = await open(`${RUNS}?workflow=release.yml`, { user: "marina", width });
      await page.route("**/actions/manual", (route) => route.fulfill({ body: "ok" }));
      await page.locator("#workflow_dispatch_dropdown > button").click();
      const form = page.locator("#branch-dropdown-form");
      await form.getByLabel("Version").fill("2027.1.0");
      const box = await page.locator("#workflow_dispatch_dropdown > .menu").boundingBox();
      assert.ok(box.x >= 0 && box.x + box.width <= width, JSON.stringify(box));
      const [request] = await Promise.all([page.waitForRequest("**/actions/manual"), form.getByRole("button", { name: "Run workflow" }).click()]);
      const sent = new URLSearchParams(request.postData());
      assert.deepEqual([sent.get("workflow"), sent.get("ref"), sent.get("inputs[version]"), sent.get("inputs[environment]"), sent.get("inputs[notify]")], ["release.yml", "main", "2027.1.0", "staging", "true"]);
    });
  }

  test("the failed step opens by itself and its red lines stand out", async () => {
    const page = await open(FAILED, { user: "marina" });
    await openSteps(page).first().waitFor();
    assert.deepEqual(await openSteps(page).allInnerTexts(), ["Run the tests"]);
    const back = (text) => page.locator(".job-log-line").filter({ hasText: text }).evaluate((node) => getComputedStyle(node).backgroundColor);
    assert.notEqual(await back("503 error FAILED"), await back("compileJava"));
    await page.locator(".job-step-summary.selected").click();
    await page.waitForTimeout(700);
    assert.equal(await openSteps(page).count(), 0);
  });

  test("the step being run opens by itself", async () => {
    const page = await open(`${RUNS}/runs/4/jobs/2`, { user: "marina" });
    await openSteps(page).first().waitFor();
    assert.deepEqual(await openSteps(page).allInnerTexts(), ["Run the tests"]);
    assert.ok(await page.getByRole("button", { name: "Cancel" }).isVisible());
  });

  test("a link to a log line opens that step and nothing else", async () => {
    const page = await open(`${FAILED}#jobstep-1-1`, { user: "marina" });
    await openSteps(page).first().waitFor();
    await page.waitForTimeout(700);
    assert.deepEqual(await openSteps(page).allInnerTexts(), ["Check out the code"]);
    const line = await page.locator("#jobstep-1-1").boundingBox();
    const step = await page.locator(".job-step-summary.selected").boundingBox();
    assert.ok(line.y >= step.y + step.height - 1, `${line.y} is hidden behind ${step.y + step.height}`);
  });

  test("job names are never cut", async () => {
    const page = await open(FAILED, { user: "marina" });
    const cut = await page.locator(".job-brief-name").evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.textContent));
    assert.deepEqual(cut, []);
  });

  test("other themes keep Forgejo's own actions pages", async () => {
    const list = await open(RUNS, { user: "bruno" });
    assert.equal(await list.locator(".anvil-actions").count(), 0);
    assert.equal(await list.getByText("Options").count(), 5);
    const run = await open(FAILED, { user: "bruno" });
    await run.waitForTimeout(700);
    assert.equal(await openSteps(run).count(), 0);
  });
});
