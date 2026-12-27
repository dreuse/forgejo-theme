import assert from "node:assert/strict";
import { after, describe, test } from "node:test";
import { browser, open, URL } from "./browser.mjs";
import { findProblems } from "./problems.mjs";

after(() => browser.close());

const REPO = "/acme/payroll-api";
const RUNS = "/acme/integrations/actions";
const ORG = "/org/labs";
const TOOLS = "/labs/tools";
const PACKAGE = "/labs/-/packages/generic/toolbox";
const under = (base, paths) => paths.map((path) => base + path);
const RUNNERS = ["", "/new", "/RUNNER", "/RUNNER/edit"].map((path) => `/actions/runners${path}`);
const AUTOMATION = [...RUNNERS, "/actions/secrets", "/actions/variables"];
const CLEANUP = ["/packages", "/packages/rules/add", "/packages/rules/RULE", "/packages/rules/RULE/preview"];
const PAGES = {
  marina: [
    "/", "/issues", "/issues?type=your_repositories", "/issues?type=your_repositories&state=closed", "/pulls", "/pulls?type=your_repositories", "/milestones", "/notifications", "/marina", "/acme", "/acme/-/projects", "/acme/-/projects/3", "/org/acme/dashboard", "/admin", "/repo/create",
    ...under(REPO, [
      "", "/issues", "/issues/1", "/issues/4", "/issues/new", "/labels", "/milestones", "/milestone/1", "/pulls/8", "/pulls/8/commits", "/pulls/8/files",
      "/projects", "/projects/1", "/src/branch/main/run.sh", "/_edit/main/run.sh", "/commits/branch/main", "/branches", "/releases", "/wiki", "/activity",
      "/settings", "/settings/actions/secrets",
    ]),
    "/acme/integrations/pulls/1", "/acme/integrations/src/branch/receipt", "/acme/infra/actions", ...under(RUNS, ["", "?workflow=release.yml", "/runs/2/jobs/0", "/runs/4/jobs/2", "/runs/5"]),
  ],
  olga: [
    "/", "/issues", "/pulls", "/pulls?type=your_repositories", "/milestones", "/milestones?state=closed", "/milestones?q=missing", "/notifications", "/notifications/subscriptions", "/notifications/watching",
    "/explore/repos", "/explore/users", "/explore/organizations", "/olga", ...under("/olga?tab=", ["activity", "stars", "repositories", "followers"]),
    "/labs", "/org/create", "/repo/create", "/repo/migrate", ...under("/repo/migrate?service_type=", [1, 2, 3, 4, 5, 6, 7, 8, 9]),
    ...under(ORG, ["/members", "/teams", "/teams/owners", "/teams/reviewers/repositories", "/teams/new", "/teams/reviewers/edit", "/dashboard", "/issues", "/pulls", "/milestones"]),
    ...under(`${ORG}/settings`, ["", "/applications", "/applications/oauth2/APP", "/hooks", "/hooks/forgejo/new", "/hooks/slack/new", "/hooks/HOOK", "/labels", "/repos", "/delete", "/blocked_users", ...AUTOMATION, ...CLEANUP]),
    ...under("/user/settings", [
      "", "/account", "/appearance", "/security", "/security/two_factor/enroll", "/applications", "/applications/oauth2/APP", "/applications/tokens/new",
      "/authorized-integrations", "/authorized-integrations/generic/new", "/authorized-integrations/forgejo-actions-local/new", "/keys", "/organization", "/repos",
      "/hooks", "/hooks/gitea/new", "/hooks/HOOK", "/blocked_users", ...AUTOMATION, ...CLEANUP,
    ]),
    "/labs/empty", "/labs/old", "/labs/old/wiki", "/acme/design-system/pulls/1", ...under("/olga/orders/pulls/", [1, 2, 3, 4]),
    ...under(TOOLS, [
      "", ...under("/src/branch/main/", ["guide.md", "guide.md?display=source", "logo.png", "data.csv", "binary.bin", "large.zip", "long.txt", "empty.txt", "hidden.js", "main.go", "page.svg", ".forgejo", "missing.txt"]),
      "/src/commit/COMMIT", "/commit/COMMIT", "/_cherrypick/COMMIT/main", "/blame/branch/main/data.csv", "/commits/branch/main", "/commits/branch/main/data.csv",
      "/graph", "/branches", "/tags", "/find/branch/main", "/search?q=meses", "/forks", "/stars", "/watchers", "/fork",
      "/_new/main/", "/_edit/main/guide.md", "/_delete/main/empty.txt", "/_upload/main/", "/_diffpatch/main/", "/compare", "/compare/main...colors",
      "/pulls", "/pulls/3", "/pulls/3/commits", "/pulls/3/files", "/pulls/3/files?style=split", "/pulls/4", "/pulls/4/files?style=unified", "/pulls/4/files?style=split", "/issues", "/issues/1", "/issues/2", "/issues/new", "/issues/new/choose",
      "/issues/new?template=.forgejo%2fissue_template%2fbug.yml", "/labels", "/milestones", "/milestones/new", "/milestones/MILESTONE/edit", "/milestone/MILESTONE",
      "/projects", "/projects/new", "/releases", "/releases/tag/v1.0", "/releases/new", "/releases/edit/v1.0",
      "/wiki", "/wiki/Guide", "/wiki/?action=_pages", "/wiki/?action=_new", "/wiki/Guide?action=_edit", "/wiki/Guide?action=_revision",
      "/activity", "/activity/yearly", "/activity/contributors", "/activity/code-frequency", "/activity/recent-commits", "/actions", "/packages", "/missing",
    ]),
    ...under(`${TOOLS}/settings`, [
      "", "/units", "/collaboration", "/branches", "/branches/edit", "/branches/edit?rule_name=main", "/tags", "/tags/1", "/hooks", "/hooks/forgejo/new", "/hooks/HOOK",
      "/keys", "/lfs", "/lfs/show/FILE", "/lfs/pointers", "/lfs/find?oid=FILE&size=7000", "/lfs/locks", ...AUTOMATION,
    ]),
    "/labs/-/projects", "/labs/-/projects/new", "/labs/-/projects/2", "/labs/-/projects/2/edit", "/labs/-/projects/2?view=table", "/labs/-/projects/2?view=roadmap", ...under("/olga/planning/projects/4", ["", "?view=table", "?view=roadmap"]), "/olga/-/projects", "/olga/-/packages",
    "/labs/-/packages", ...under(PACKAGE, ["", "/versions", "/1.1.0", "/1.1.0/settings"]),
    ...under("/admin", [
      "", "/self_check", "/config", "/config/settings", "/monitor/stats", "/monitor/cron", "/monitor/stacktrace", "/monitor/queue", "/monitor/queue/1",
      "/users", "/users/new", "/users/1", "/users/1/edit", "/emails", "/orgs", "/repos", "/repos/unadopted", "/packages", "/notices", "/auths", "/auths/new", "/auths/1",
      "/hooks", "/hooks/HOOK", "/default-hooks/forgejo/new", "/system-hooks/forgejo/new", "/applications", "/applications/oauth2/APP", ...RUNNERS,
    ]),
    "/login/oauth/authorize?client_id=CLIENT&redirect_uri=https%3A%2F%2Fpanel.example.com%2Fcallback&response_type=code&state=x", "/login/oauth/authorize?client_id=missing&response_type=code", "/missing",
  ],
  visitor: ["/user/login", "/user/sign_up", "/user/forgot_password", "/user/recover_account?code=x", "/explore/repos", "/missing"],
};
const IDS = {
  COMMIT: [() => `${TOOLS}/commits/branch/main`, /\/commit\/([0-9a-f]{40})/],
  FILE: [() => `${TOOLS}/settings/lfs`, /lfs\/show\/([0-9a-f]{64})/],
  MILESTONE: [() => `${TOOLS}/milestones`, /milestone\/(\d+)/],
  CLIENT: [() => "/user/settings/applications", /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22})/],
  RUNNER: [(path) => path.split("/RUNNER")[0], /runners\/(\d+)\/edit/],
  APP: [(path) => path.split("/oauth2/")[0], /applications\/oauth2\/(\d+)/],
  HOOK: [(path) => path.split("/HOOK")[0], /hooks\/(\d+)/],
  RULE: [(path) => path.split("/rules/")[0], /rules\/(\d+)/],
};
const VIEWS = {
  light: { width: 1320 },
  dark: { width: 1320, dark: true },
  tablet: { width: 820 },
  phone: { width: 390 },
};

async function addressOf(path, request) {
  const id = path.match(/\b(COMMIT|FILE|MILESTONE|CLIENT|RUNNER|APP|HOOK|RULE)\b/)?.[0];
  if (!id) return path;
  const [list, found] = IDS[id];
  const html = await (await request.get(URL + list(path))).text();
  assert.match(html, found);
  return path.replace(id, html.match(found)[1]);
}

const admin = await open("/", { user: "olga" });

for (const [name, view] of Object.entries(VIEWS)) {
  describe(name, { concurrency: 8 }, () => {
    for (const [user, paths] of Object.entries(PAGES)) {
      for (const path of paths) {
        test(`${user} ${path}`, async () => {
          const page = await open(await addressOf(path, admin.request), { user: user === "visitor" ? undefined : user, ...view });
          await page.waitForTimeout(300);
          assert.deepEqual([...page.errors, ...(await page.evaluate(findProblems))], []);
          await page.context().close();
        });
      }
    }
  });
}
