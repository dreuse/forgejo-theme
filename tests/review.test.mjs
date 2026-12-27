import assert from "node:assert/strict";
import { after, test } from "node:test";
import { browser, open } from "./browser.mjs";

after(() => browser.close());

const FILES = "/labs/tools/pulls/4/files";
const edges = (locator) => locator.evaluate((node) => {
  const { left, right, width, height } = node.getBoundingClientRect();
  return { left: Math.round(left), right: Math.round(right), width: Math.round(width), height: Math.round(height) };
});

for (const style of ["unified", "split"]) {
  test(`the button for a new comment stays off the code, ${style}`, async () => {
    const page = await open(`${FILES}?style=${style}`, { user: "olga" });
    const cell = page.locator("td.lines-code", { hasText: "var total time.Duration" });
    await cell.hover();
    const button = cell.locator(".add-code-comment");
    await page.waitForFunction((node) => getComputedStyle(node).opacity === "1", await button.elementHandle());
    const { right, width, height } = await edges(button);
    assert.ok(right <= (await edges(cell.locator(".code-inner"))).left + 1);
    assert.equal(width, 22);
    assert.ok(height <= (await edges(cell)).height);
    await button.click();
    await page.locator(".comment-code-cloud textarea[name=content]:visible").waitFor();
  });

  test(`lines with a comment keep the colour of an added line, ${style}`, async () => {
    const page = await open(`${FILES}?style=${style}`, { user: "olga" });
    const commented = page.locator(".lines-num-new.diff-line-commented-range, .diff-line-commented-range .lines-num-new");
    await commented.first().waitFor();
    assert.equal(await commented.count(), 3);
    const seen = (locator) => locator.evaluate((node) => [node, node.parentElement].map((part) => getComputedStyle(part).backgroundColor).find((color) => color !== "rgba(0, 0, 0, 0)"));
    assert.equal(await seen(commented.first()), await seen(page.locator("tr.add-code:not(.diff-line-commented-range) td.lines-num-new:not(.diff-line-commented-range)").first()));
  });
}

test("a resolved conversation lines up with the other comments", async () => {
  const page = await open(`${FILES}?style=unified`, { user: "olga" });
  const { left, right } = await edges(page.locator(".comment-code-cloud:visible").first());
  const resolved = await edges(page.locator(".resolved-placeholder"));
  assert.deepEqual([resolved.left, resolved.right], [left, right]);
});

test("the lines of a comment are named once per conversation", async () => {
  const page = await open(`${FILES}?style=unified`, { user: "olga" });
  await page.locator(".markup", { hasText: "Good point. I will change it today." }).waitFor();
  assert.equal(await page.getByText("Lines 15-17").filter({ visible: true }).count(), 1);
});

for (const style of ["unified", "split"]) {
  test(`nothing sticks out of a comment on a phone, ${style}`, async () => {
    const page = await open(`${FILES}?style=${style}`, { user: "olga", width: 390, height: 844 });
    const boxes = page.locator(".comment-code-cloud:visible, .resolved-placeholder");
    await boxes.first().waitFor();
    await page.locator('.add-code-comment[data-side=right][data-idx="9"]').first().dispatchEvent("click");
    await page.locator(".comment-code-cloud textarea[name=content]:visible").waitFor();
    const outside = await boxes.evaluateAll((all) => all.flatMap((box) => {
      const { left, right } = box.getBoundingClientRect();
      return [...box.querySelectorAll("*")].filter((node) => node.checkVisibility({ visibilityProperty: true }) && !node.closest(".menu")).filter((node) => {
        const place = node.getBoundingClientRect();
        return place.width > 0 && (place.right > right || place.left < left);
      }).map((node) => `${node.tagName}.${node.className}`);
    }));
    assert.deepEqual(outside, []);
  });
}
