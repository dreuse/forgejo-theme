import { chromium } from "playwright-core";

export const URL = process.env.URL ?? "http://127.0.0.1:3300";
const PASSWORD = "preview-only-1";

export async function api(method, path, body, user = "marina") {
  const headers = { authorization: `Basic ${btoa(`${user}:${PASSWORD}`)}`, "content-type": "application/json" };
  const response = await fetch(`${URL}/api/v1${path}`, { method, headers, body: body && JSON.stringify(body) });
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`);
  return response.json().catch(() => null);
}

export const browser = await chromium.launch();
const sessions = {};

export async function submitSignIn(page, user) {
  await page.fill("#user_name", user);
  await page.fill("#password", PASSWORD);
  await page.press("#password", "Enter");
  await page.waitForURL((url) => !url.pathname.includes("login"));
}

async function signIn(user) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`${URL}/user/login`);
  await submitSignIn(page, user);
  const state = await context.storageState();
  await context.close();
  return state;
}

export async function openRepositories(page, ...names) {
  for (const name of names) await page.goto(`${URL}/acme/${name}`);
}

export async function open(path, { user, dark, width = 1320, height = 900, prepare } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: dark ? "dark" : "light",
    storageState: user && (await (sessions[user] ??= signIn(user))),
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.errors = [];
  page.on("pageerror", (error) => page.errors.push(error.message));
  await prepare?.(page);
  await page.goto(URL + path);
  return page;
}
