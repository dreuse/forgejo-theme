import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { browser, open, submitSignIn } from "./browser.mjs";
import { findProblems } from "./problems.mjs";

after(() => browser.close());

const VIEWS = {
  light: { width: 1320 },
  "light, small laptop": { width: 920, height: 600 },
  dark: { width: 1320, dark: true },
  tablet: { width: 820 },
  phone: { width: 390, height: 844 },
};

async function passwordAccepted(user, view) {
  const page = await open("/user/login", view);
  await submitSignIn(page, user);
  await page.waitForTimeout(300);
  return page;
}

test("the page shows the name of this Forgejo, and a side panel only when an image is chosen", async () => {
  const chosen = process.env.THEME_LOGIN_IMAGE;
  const page = await open("/user/login", { width: 1320 });
  const { shown, logo, form } = await page.evaluate(() => {
    const { left, right } = document.querySelector("form.ui.form").getBoundingClientRect();
    return {
      logo: document.querySelector("#navbar-logo img").naturalWidth,
      shown: getComputedStyle(document.querySelector("#navbar-logo"), "::after").content, form: (left + right) / 2,
    };
  });
  assert.equal(shown, `"${process.env.APP_NAME ?? "Forgejo"}"`);
  assert.ok(logo > 0);
  const panel = page.locator(".anvil-panel");
  if (!chosen) {
    assert.equal(await panel.count(), 0);
    assert.ok(Math.abs(form - 660) < 10, `the form is centered at ${form}`);
    return;
  }
  const { image, box } = await panel.evaluate((node) => ({ image: getComputedStyle(node).backgroundImage, box: node.getBoundingClientRect().toJSON() }));
  const address = image.slice(5, -2);
  assert.equal(new globalThis.URL(address).pathname, chosen);
  assert.equal((await page.request.get(address)).status(), 200);
  assert.deepEqual([box.top, box.bottom, box.right], [0, 900, 1320]);
  assert.ok(form < box.left, `the form is centered at ${form}, the panel starts at ${box.left}`);
  await page.setViewportSize({ width: 820, height: 900 });
  assert.equal(await panel.isVisible(), false);
});

test("the footer names the version beside Forgejo", async () => {
  const page = await open("/user/login", { width: 1320 });
  assert.match((await page.locator(".page-footer .left-links").innerText()).replace(/\s+/g, " "), /^Powered by Forgejo Version: \d+\.\d+\.\d+/);
  assert.deepEqual(await problemsOf(page), []);
  await page.context().close();
});

const problemsOf = async (page) => [...page.errors, ...(await page.evaluate(findProblems))];

for (const [name, view] of Object.entries(VIEWS)) {
  describe(name, { concurrency: 4 }, () => {
    test("the code from the phone can be typed and a wrong one is explained", async () => {
      const page = await passwordAccepted("fabio", view);
      assert.equal(new globalThis.URL(page.url()).pathname, "/user/two_factor");
      assert.deepEqual(await problemsOf(page), []);
      await page.click("#passcode");
      await page.keyboard.type("000000");
      await page.keyboard.press("Enter");
      await page.waitForSelector(".ui.message:visible");
      assert.deepEqual(await problemsOf(page), []);
      await page.context().close();
    });

    test("the recovery key can be typed", async () => {
      const page = await passwordAccepted("fabio", view);
      await page.click("a[href$='/two_factor/scratch']");
      await page.click("#token");
      assert.deepEqual(await problemsOf(page), []);
      await page.context().close();
    });

    test("the security key page offers the code instead", async () => {
      const page = await passwordAccepted("gabi", view);
      assert.equal(new globalThis.URL(page.url()).pathname, "/user/webauthn");
      assert.deepEqual(await problemsOf(page), []);
      await page.click("a[href$='/user/two_factor']");
      await page.click("#passcode");
      await page.context().close();
    });

    test("a wrong password is explained", async () => {
      const page = await open("/user/login", view);
      await page.fill("#user_name", "fabio");
      await page.fill("#password", "errada");
      await page.press("#password", "Enter");
      await page.waitForSelector(".ui.message:visible");
      assert.deepEqual(await problemsOf(page), []);
      await page.context().close();
    });
  });
}
