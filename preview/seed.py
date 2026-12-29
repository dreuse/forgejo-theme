import base64
import datetime
import hashlib
import hmac
import http.cookiejar
import json
import re
import struct
import subprocess
import sys
import time
import urllib.parse
import urllib.request
import zlib

CONTAINER, URL = sys.argv[1:3]
PASSWORD = "preview-only-1"
PEOPLE = {"marina": "Marina Keller", "bruno": "Bruno Lindt", "carla": "Carla Moss", "diego": "Diego Hart", "ana": "Ana Fischer"}
NEWCOMER = {"eva": "Eva Stone"}
TWO_FACTOR = {"fabio": "Fabio Conti", "gabi": "Gabi Weber"}
TESTER = {"olga": "Olga Novak"}
P256_POINT = (0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5)
OTHER_THEMES = {"bruno": "forgejo-auto", "diego": "github-auto"}
LABELS = {"backend": "#6d5bd0", "frontend": "#c2417f", "fix": "#2f7d5b", "docs": "#5b7285", "urgent": "#fbca04", "area/payroll": "#0b508d"}
REPOS = {
    "payroll-api": "Calculates payroll, vacation, bonuses and severance.",
    "payroll-web": "The screens of the payroll system.",
    "infra": "Servers, certificates and releases.",
    "time-clock": "Imports and checks the working hours.",
    "design-system": "Components, colors and wording.",
    "integrations": "Sends data to the tax office, banks and accounting.",
}


def forgejo(*args):
    return subprocess.run(["docker", "exec", CONTAINER, "forgejo", *args], check=True, capture_output=True, text=True).stdout


TOKEN = ""


def api(method, path, body=None, user=None):
    headers = {"Authorization": f"token {TOKEN}", "Content-Type": "application/json"}
    if user:
        headers["Sudo"] = user
    request = urllib.request.Request(f"{URL}/api/v1{path}", json.dumps(body).encode() if body is not None else None, headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            text = response.read()
    except urllib.error.HTTPError as error:
        sys.exit(f"{method} {path}: {error.code} {error.read()[:300]}")
    return json.loads(text) if text else None


def commit(repo, message, files, branch="main", new_branch=None, user="bruno", update=(), owner="acme"):
    known = {}
    for path in update:
        known[path] = api("GET", f"/repos/{owner}/{repo}/contents/{path}?ref={branch}")["sha"]
    changes = [{"operation": "update" if path in known else "create", "path": path, "sha": known.get(path, ""),
                "content": base64.b64encode(text if isinstance(text, bytes) else text.encode()).decode()} for path, text in files.items()]
    body = {"files": changes, "message": message, "branch": branch}
    if new_branch:
        body["new_branch"] = new_branch
    return api("POST", f"/repos/{owner}/{repo}/contents", body, user)["commit"]["sha"]


CALC = """package payroll;

import java.math.BigDecimal;
import java.math.RoundingMode;

public class ProRataFormula {

    private static final BigDecimal TWELVE = BigDecimal.valueOf(12);

    BigDecimal calculate(Contract contract, int year) {
        int months = monthsWorked(contract, year);
        BigDecimal share = contract.salary().divide(TWELVE, 2, RoundingMode.DOWN);
        return share.multiply(BigDecimal.valueOf(months));
    }

    private int monthsWorked(Contract contract, int year) {
        return contract.monthsIn(year);
    }
}
"""
CALC_FIXED = CALC.replace(
    "BigDecimal share = contract.salary().divide(TWELVE, 2, RoundingMode.DOWN);\n        return share.multiply(BigDecimal.valueOf(months));",
    "BigDecimal total = contract.salary().multiply(BigDecimal.valueOf(months));\n        return total.divide(TWELVE, 2, RoundingMode.HALF_EVEN);",
)
README = "# payroll-api\n\nCalculates the monthly payroll, vacation, year-end bonuses and severance.\n\n## Run the tests\n\n```sh\n./gradlew test\n```\n\n| Module | What it does |\n| --- | --- |\n| payroll | Calculates the payroll |\n| vacation | Calculates vacation pay |\n\n> The rules live in versioned files, one for each pay period.\n"
CONTRACT = "package payroll;\n\nimport java.math.BigDecimal;\nimport java.time.LocalDate;\n\npublic record Contract(String employeeId, BigDecimal salary, LocalDate hiredOn) {\n\n    public int monthsIn(int year) {\n        return hiredOn.getYear() < year ? 12 : 13 - hiredOn.getMonthValue();\n    }\n}\n"
SQL = "create table payroll (\n    id bigint primary key,\n    period date not null,\n    total numeric(12, 2) not null\n);\n" * 3
ISSUES = [
    ("Tax report is empty when there are no terminations", "diego", ["backend", "fix"], "marina", True),
    ("Collective leave does not deduct the allowance already paid", "carla", ["backend", "fix"], "bruno", True),
    ("Allow the payroll of a single employee to run again", "ana", ["backend", "area/payroll"], None, False),
    ("Describe the night shift calculation in the manual", "diego", ["docs"], "diego", False),
    ("PDF payslip cuts names with more than 40 characters", "ana", ["frontend", "fix", "urgent"], "carla", True),
    ("<img src=x onerror=alert(1)> & <b>title with HTML</b>", "ana", ["frontend"], "marina", False),
    ("A very long title that shows how the list behaves when somebody writes the whole description of the problem in place of the title and keeps nothing for the text below it", "carla", ["frontend"], None, False),
]


def people():
    global TOKEN
    output = forgejo("admin", "user", "create", "--admin", "--username", "marina", "--password", PASSWORD, "--email", "marina@example.com",
                     "--must-change-password=false", "--access-token", "--access-token-scopes", "all")
    TOKEN = output.split()[-1]
    for login, name in {**PEOPLE, **NEWCOMER, **TWO_FACTOR, **TESTER}.items():
        if login != "marina":
            api("POST", "/admin/users", {"username": login, "email": f"{login}@example.com", "password": PASSWORD, "must_change_password": False})
        api("PATCH", f"/admin/users/{login}", {"source_id": 0, "login_name": login, "full_name": name})
    for login, theme in OTHER_THEMES.items():
        api("PATCH", "/user/settings", {"theme": theme}, login)
    api("POST", "/orgs", {"username": "acme", "full_name": "Acme", "visibility": "private"})
    owners = api("GET", "/orgs/acme/teams")[0]["id"]
    for login in PEOPLE:
        api("PUT", f"/teams/{owners}/members/{login}")


def repositories():
    for name, description in REPOS.items():
        api("POST", "/orgs/acme/repos", {"name": name, "description": description, "private": True, "auto_init": True, "default_branch": "main"})
    for label, color in LABELS.items():
        api("POST", "/orgs/acme/labels", {"name": label, "color": color, "exclusive": "/" in label})
    commit("payroll-api", "Import the project", {
        ".editorconfig": "root = true\n", "build.gradle.kts": "plugins { java }\n", "docs/night-shifts.md": "# Night shifts\n",
        "src/main/java/payroll/ProRataFormula.java": CALC, "src/main/java/payroll/Contract.java": CONTRACT,
        "db/payroll.sql": SQL, "run.sh": "#!/bin/sh\nexec ./gradlew bootRun\n" * 4,
    })
    commit("payroll-api", "Explain how to run the project", {"README.md": README}, update=["README.md"])
    for name, state in (("payroll-api", "failure"), ("payroll-web", "success"), ("time-clock", "pending")):
        head = api("GET", f"/repos/acme/{name}/branches/main")["commit"]["id"]
        api("POST", f"/repos/acme/{name}/statuses/{head}", {"state": state, "context": "build", "description": "Tests"})
    for name in ("payroll-api", "design-system"):
        api("PUT", f"/user/starred/acme/{name}")


def issues():
    repo = "/repos/acme/payroll-api"
    label_ids = {label["name"]: label["id"] for label in api("GET", "/orgs/acme/labels")}
    milestone = api("POST", f"{repo}/milestones", {"title": "December closing", "due_on": "2027-01-08T00:00:00Z",
                                                   "description": "Close the payroll, the bonuses and the taxes of December for every company."})["id"]
    api("POST", f"{repo}/milestones", {"title": "New year changes", "description": "### [New year changes in the manual](https://example.com/new-year)\n\nTax tables for 2027."})
    for title, author, labels, assignee, planned in ISSUES:
        api("POST", f"{repo}/issues", {"title": title, "body": "In December, company 0417 had no terminations.\n\n### How to repeat it\n\n1. Close the payroll.\n2. Open `Taxes`.\n\n- [x] Repeated\n- [ ] Fixed",
                                       "labels": [label_ids[name] for name in labels], "assignees": [assignee] if assignee else [],
                                       "milestone": milestone if planned else 0}, author)
    api("POST", f"{repo}/issues/1/comments", {"body": "The query starts from the terminations and loses the taxes of the payroll."}, "carla")
    api("PATCH", f"{repo}/issues/4", {"state": "closed"}, "diego")
    return label_ids


def pull(repo, title, head, author, **fields):
    return api("POST", f"/repos/acme/{repo}/pulls", {"title": title, "head": head, "base": "main", **fields}, author)["number"]


def pulls(label_ids):
    calc = "src/main/java/payroll/ProRataFormula.java"
    head = commit("payroll-api", "Fix the rounding of the partial year-end bonus", {calc: CALC_FIXED, "docs/year-end-bonus.md": "# Partial year-end bonus\n\nThe division happens at the end.\n"},
                  new_branch="fix/bonus-rounding", update=[calc])
    number = pull("payroll-api", "Fix the rounding of the partial year-end bonus", "fix/bonus-rounding", "bruno",
                  body="The division now happens only at the end of the calculation.\n\nSee #1.", labels=[label_ids["backend"], label_ids["fix"]])
    path = f"/repos/acme/payroll-api/pulls/{number}"
    api("POST", f"{path}/requested_reviewers", {"reviewers": ["carla", "marina"]}, "bruno")
    api("POST", f"{path}/reviews", {"event": "COMMENT", "body": "Checked against the November payroll.", "commit_id": head,
                                    "comments": [{"path": calc, "new_position": 13, "body": "Could we have a test with a salary of 2,500.00?"}]}, "carla")
    api("POST", f"{path}/reviews", {"event": "APPROVED", "body": "The numbers match."}, "carla")
    api("POST", f"/repos/acme/payroll-api/statuses/{head}", {"state": "success", "context": "build", "description": "Tests"})
    for repo, title, author, reviewers, assignees in (("payroll-web", "Vacation screen: show the balance of each year", "carla", ["marina"], ["marina"]),
                                          ("time-clock", "Import the working hours from a file", "marina", ["bruno", "ana"], ["ana"]),
                                          ("design-system", "WIP: New component to pick a period", "diego", [], [])):
        commit(repo, title, {"change.md": f"# {title}\n"}, new_branch="change", user=author)
        number = pull(repo, title, "change", author, assignees=assignees)
        if reviewers:
            api("POST", f"/repos/acme/{repo}/pulls/{number}/requested_reviewers", {"reviewers": reviewers}, author)
    commit("integrations", "Send the monthly report in batches", {"batches.md": "# Batches\n"}, new_branch="batches", user="bruno")
    pull("integrations", "Send the monthly report in batches", "batches", "bruno")
    api("POST", "/repos/acme/integrations/pulls/1/merge", {"Do": "merge"}, "carla")


def personal():
    for owner, repo, titles in (("marina", "notes", ["Review the manual"]), ("ana", "reading", [f"Read chapter {number}" for number in range(1, 13)])):
        api("POST", "/user/repos", {"name": repo, "private": True, "auto_init": True}, owner)
        for title in titles:
            api("POST", f"/repos/{owner}/{repo}/issues", {"title": title, "assignees": [owner]}, owner)


WORKFLOWS = {
    "tests.yml": """name: Tests
on:
  push:
  pull_request:
jobs:
  unit:
    name: Unit tests
    runs-on: docker
    steps:
      - name: Check out the code
        run: git fetch
      - name: Set up Java 21
        run: java -version
      - name: Run the tests
        run: ./gradlew test
      - name: Save the report
        run: ./gradlew report
  style:
    name: Code style
    runs-on: docker
    steps:
      - name: Check out the code
        run: git fetch
      - name: Check the style
        run: ./gradlew check
  integration:
    name: Integration tests with the database
    needs: [unit]
    runs-on: docker
    steps:
      - name: Start the database
        run: ./database.sh
      - name: Run the tests
        run: ./gradlew integration
""",
    "release.yml": """name: Release
on:
  workflow_dispatch:
    inputs:
      environment:
        description: Environment
        type: choice
        required: true
        default: staging
        options: [staging, production]
      version:
        description: Version
        type: string
        default: 2026.12.3
      notify:
        description: Notify the team
        type: boolean
        default: true
jobs:
  release:
    name: Publish the image
    runs-on: docker
    steps:
      - name: Build the image
        run: docker build .
      - name: Push the image
        run: docker push
""",
}
LOG = {
    "Check out the code": ["##[group]Repository", "Remote: acme/integrations", "Branch: main", "##[endgroup]", "$ git fetch --depth=1 origin main", "From http://git.example.com/acme/integrations", " * branch            main       -> FETCH_HEAD"],
    "Set up Java 21": ["$ java -version", "openjdk version \"21.0.5\" 2024-10-15 LTS", "OpenJDK 64-Bit Server VM (build 21.0.5+11-LTS, mixed mode, sharing)"],
    "Check the style": ["$ ./gradlew check", "\033[32mBUILD SUCCESSFUL\033[0m in 9s"],
    "Save the report": ["$ ./gradlew report", "Saved a report of 214 tests."],
}
TESTS = ["$ ./gradlew test --console=plain", "> Task :compileJava", "> Task :processResources", "> Task :compileTestJava", "> Task :test", "",
         "BatchTest > splits into batches of 50 employees \033[32mPASSED\033[0m", "BatchTest > keeps the order of the employees \033[32mPASSED\033[0m",
         "ReplyTest > reads the receipt number \033[32mPASSED\033[0m"]
BROKEN = TESTS + ["ReplyTest > sends again after a 503 error \033[31mFAILED\033[0m", "    org.opentest4j.AssertionFailedError: expected: <3> but was: <1>",
                  "        at integration.ReplyTest.sendsAgain(ReplyTest.java:48)", "", "\033[33mThe sender did not wait between two attempts.\033[0m",
                  "214 tests completed, 1 failed", "\033[31mProcess completed with exit code 1.\033[0m"]


class Runner:
    def __init__(self):
        self.headers = {"Content-Type": "application/json"}
        token = forgejo("forgejo-cli", "actions", "generate-runner-token").split()[-1]
        runner = self.call("Register", name="runner-1", token=token, version="v12", labels=["docker"])["runner"]
        self.headers |= {"x-runner-uuid": runner["uuid"], "x-runner-token": runner["token"]}

    def call(self, method, **body):
        request = urllib.request.Request(f"{URL}/api/actions/runner.v1.RunnerService/{method}", json.dumps(body).encode(), self.headers)
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read())

    def run(self, failing=None, stop_at=None, seconds=0):
        for _ in range(50):
            task = self.call("FetchTask", tasksVersion=0).get("task")
            if task:
                break
            time.sleep(0.2)
        else:
            sys.exit("no workflow job became ready")
        now = datetime.datetime.now(datetime.timezone.utc)
        at = lambda seconds: (now + datetime.timedelta(seconds=seconds)).isoformat().replace("+00:00", "Z")
        names = re.findall(r"- name: (.+)", base64.b64decode(task["workflowPayload"]).decode())
        rows, steps, clock, result = [{"time": at(0), "content": "runner-1(version:v12) received task of job"}], [], 1, "RESULT_SUCCESS"
        for number, name in enumerate(names):
            if result == "RESULT_FAILURE":
                steps.append({"id": number, "result": "RESULT_SKIPPED", "startedAt": at(clock), "stoppedAt": at(clock)})
                continue
            lines = BROKEN if name == failing else LOG.get(name, TESTS)
            step = {"id": number, "startedAt": at(clock), "logIndex": len(rows), "logLength": len(lines)}
            rows += [{"time": at(clock + index), "content": line} for index, line in enumerate(lines)]
            steps.append(step)
            if name == stop_at:
                break
            clock += 3 * len(lines)
            result = "RESULT_FAILURE" if name == failing else "RESULT_SUCCESS"
            step |= {"result": result, "stoppedAt": at(clock)}
        running = stop_at in names
        if not running:
            rows.append({"time": at(clock), "content": "Job finished"})
        time.sleep(seconds)
        self.call("UpdateLog", taskId=task["id"], index=0, rows=rows, noMore=not running)
        self.call("UpdateTask", state={"id": task["id"], "startedAt": at(0), "steps": steps, **({} if running else {"result": result, "stoppedAt": at(clock + 1)})})


def runs():
    runner = Runner()
    commit("integrations", "Test every change and publish the image", {f".forgejo/workflows/{name}": text for name, text in WORKFLOWS.items()})
    for _ in range(3):
        runner.run(seconds=1)
    commit("integrations", "Send again after a 503 error", {"retries.md": "# Retries\n"}, user="carla")
    runner.run(failing="Run the tests", seconds=1)
    runner.run()
    api("POST", "/repos/acme/integrations/actions/workflows/release.yml/dispatches", {"ref": "main", "inputs": {"environment": "staging", "version": "2026.12.3", "notify": "true"}}, "marina")
    runner.run(seconds=2)
    commit("integrations", "Wait between two attempts", {"waiting.md": "# Waiting\n"}, new_branch="waiting", user="diego")
    runner.run()
    runner.run()
    runner.run(stop_at="Run the tests")
    commit("integrations", "Read the receipt of the monthly report and keep its number in the sending history of each company (#1)\n\nThe number comes with the reply of the tax office.", {"receipt.md": "# Receipt\n", "settings-of-the-monthly-reports-for-each-company-and-workplace.yaml": "mode: batch\n"}, new_branch="receipt", user="ana")


def signed_in(login):
    browser = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    browser.addheaders = [("Origin", URL)]

    def send(path, body=None, /, **fields):
        data = json.dumps(body) if body else urllib.parse.urlencode(fields)
        return browser.open(urllib.request.Request(f"{URL}{path}", data.encode() or None, {"Content-Type": "application/json"} if body else {}), timeout=30).read().decode()

    send("/user/login", user_name=login, password=PASSWORD)
    return send


def passcode(secret):
    digest = hmac.new(base64.b32decode(secret), struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest()
    start = digest[-1] & 15
    return f"{(struct.unpack('>I', digest[start:start + 4])[0] & 0x7fffffff) % 1000000:06}"


def security_key(send):
    def text(data):
        return base64.urlsafe_b64encode(data).decode().rstrip("=")

    options = json.loads(send("/user/settings/security/webauthn/request_register", name="Key"))["publicKey"]
    client = json.dumps({"type": "webauthn.create", "challenge": options["challenge"], "origin": URL, "crossOrigin": False}).encode()
    identity = b"preview-security-key"
    public_key = b"\xa5\x01\x02\x03\x26\x20\x01\x21\x58\x20" + P256_POINT[0].to_bytes(32, "big") + b"\x22\x58\x20" + P256_POINT[1].to_bytes(32, "big")
    device = hashlib.sha256(options["rp"]["id"].encode()).digest() + b"\x41" + bytes(20) + struct.pack(">H", len(identity)) + identity + public_key
    attestation = b"\xa3\x63fmt\x64none\x67attStmt\xa0\x68authData\x58" + bytes([len(device)]) + device
    send("/user/settings/security/webauthn/register", {"id": text(identity), "rawId": text(identity), "type": "public-key",
                                                       "response": {"attestationObject": text(attestation), "clientDataJSON": text(client)}})


def two_factor():
    for login in TWO_FACTOR:
        send = signed_in(login)
        secret = re.search(r"\b[A-Z2-7]{32,}\b", send("/user/settings/security/two_factor/enroll")).group()
        if "/two_factor/disable" not in send("/user/settings/security/two_factor/enroll", passcode=passcode(secret)):
            sys.exit(f"{login} has no two-factor sign-in")
    security_key(send)


def picture(width, height, color):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    pixels = (b"\0" + bytes(color) * width) * height
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b"")


def upload(path, data, user, method="POST", kind="application/octet-stream"):
    request = urllib.request.Request(f"{URL}{path}", data, {"Authorization": "Basic " + base64.b64encode(f"{user}:{PASSWORD}".encode()).decode(),
                                                           "Content-Type": kind, "Accept": kind if "lfs" in kind else "application/json"}, method=method)
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read()


def large_file(repo, path, data, user):
    oid = hashlib.sha256(data).hexdigest()
    batch = {"operation": "upload", "transfers": ["basic"], "objects": [{"oid": oid, "size": len(data)}]}
    upload(f"/{repo}.git/info/lfs/objects/batch", json.dumps(batch).encode(), user, kind="application/vnd.git-lfs+json")
    upload(f"/{repo}.git/info/lfs/objects/{oid}/{len(data)}", data, user, method="PUT")
    upload(f"/{repo}.git/info/lfs/locks", json.dumps({"path": path}).encode(), user, kind="application/vnd.git-lfs+json")
    return f"version https://git-lfs.github.com/spec/v1\noid sha256:{oid}\nsize {len(data)}\n"


GUIDE = """# Guide

Text with **bold**, _italics_, `code`, ~~struck out~~, [a link](https://example.com), a note[^1] and @marina.

[^1]: A note at the end of the page.

> [!NOTE]
> Useful information.

> [!WARNING]
> An important warning.

- [x] Done
- [ ] To do
  - An item inside another one

1. First
2. Second

| Name | Value | A column with a text that is much longer than the others |
| --- | ---: | --- |
| Pension | 11.00 | Deduction calculated from the gross salary of each pay period |

```java
int months = monthsWorked(contract, year);
```

<details><summary>More details</summary>

Hidden text.

</details>

![Logo](logo.png)

---

$$\\sum_{i=1}^{12} s_i$$
"""


MILESTONES = [
    ("#1.4 - Project - Rollout of the strategic people management module to all of the branches", "2026-03-10", ""),
    ("Sprint 1", "2026-08-07", "- Updated screens\n-"),
    ("Speed of the ticket search", "2026-03-15", "> Type: improvement project.\n> Team: development.\n\n- Start: 2026-01-01\n- End of development: 2026-03-15\n- End of project: 2026-05-23"),
    ("No date", None, "Ideas for later."),
]


def every_page():
    send = signed_in("olga")

    def make(path, body=None, method="POST"):
        return api(method, path, body, "olga")

    api("PATCH", "/admin/users/olga", {"source_id": 0, "login_name": "olga", "admin": True})
    make("/orgs", {"username": "labs", "full_name": "Laboratory", "description": "Tests and ideas.", "location": "Lisbon", "website": "https://labs.example.com", "email": "labs@example.com", "visibility": "private"})
    for repo in ({"name": "tools", "description": "Internal tools.", "auto_init": True, "license": "MIT", "gitignores": "Go"}, {"name": "empty"}, {"name": "old", "auto_init": True}):
        make("/orgs/labs/repos", {"private": True, "default_branch": "main", **repo})
    make("/repos/labs/old", {"archived": True}, "PATCH")
    make("/repos/labs/tools/topics", {"topics": ["payroll", "cli"]}, "PUT")

    def save(message, files, **more):
        return commit("tools", message, files, user="olga", owner="labs", **more)

    save("Add the files", {
        "guide.md": GUIDE, "hours.go": HOURS, "logo.png": picture(240, 120, (11, 80, 141)), "data.csv": "name,value,month\nPension,11,December\nIncome tax,27,December\n", "binary.bin": bytes(range(256)),
        "large.zip": large_file("labs/tools", "large.zip", b"a large file" * 500, "olga"), ".gitattributes": "*.zip filter=lfs diff=lfs merge=lfs -text\n",
        "long.txt": "a line that is very long " * 60 + "\n", "empty.txt": "", "hidden.js": "const level = 'user\u202e \u2066// admin\u2069 \u2066';\n",
        "main.go": "package main\n\nfunc main() {\n\tprintln(\"hello\")\n}\n" * 12, "page.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#08b1f3"/></svg>\n',
        ".forgejo/issue_template/bug.yml": "name: Bug\nabout: Something does not work\ntitle: 'Bug: '\nbody:\n  - type: markdown\n    attributes: {value: Describe the problem.}\n  - type: input\n    id: where\n    attributes: {label: Where, description: The screen or the command}\n    validations: {required: true}\n  - type: dropdown\n    id: severity\n    attributes: {label: Severity, options: [Low, High]}\n  - type: checkboxes\n    id: read\n    attributes: {label: Before you send it, options: [{label: I looked for the same issue first}]}\n",
        ".forgejo/issue_template/idea.md": "---\nname: Idea\nabout: A suggestion\n---\n\nWhat is missing?\n",
        ".forgejo/issue_template/config.yml": "blank_issues_enabled: true\ncontact_links:\n  - {name: Manual, url: 'https://example.com', about: Read this first}\n",
    })
    save("Change the colors", {"logo.png": picture(240, 160, (8, 177, 243)), "data.csv": "name,value,month\nPension,12,January\nHousing fund,8,January\n"}, new_branch="colors", update=["logo.png", "data.csv"])
    save("Change the same line", {"data.csv": "name,value,month\nPension,14,March\n"}, update=["data.csv"])
    make("/repos/labs/tools/labels", {"name": "idea", "color": "#6d5bd0", "description": "A suggestion"})
    make("/repos/labs/tools/milestones", {"title": "Version 2", "description": "Everything that goes into the second version."})
    make("/orgs/labs/repos", {"name": "employee-support-and-knowledge-platform", "description": "Support portal with tickets, messages and a knowledge base for the employees of all the companies it serves", "private": True, "auto_init": True})
    for title, due, description in MILESTONES:
        make("/repos/labs/employee-support-and-knowledge-platform/milestones", {"title": title, "description": description, **({"due_on": f"{due}T00:00:00Z"} if due else {})})
    make("/repos/labs/tools/issues", {"title": "Improve the guide", "body": GUIDE, "due_date": "2026-12-20T00:00:00Z"})
    make("/repos/labs/tools/issues", {"title": "Locked and resolved", "body": "Done."})
    make("/repos/labs/tools/issues/1/dependencies", {"owner": "labs", "repo": "tools", "index": 2})
    make("/repos/labs/tools/issues/1/times", {"time": 5400})
    make("/repos/labs/tools/issues/2/pin")
    make("/repos/labs/tools/issues/1/reactions", {"content": "rocket"})
    send("/labs/tools/issues/2/lock", reason="Resolved")
    make("/repos/labs/tools/pulls", {"title": "Change the colors", "head": "colors", "base": "main"})
    release = make("/repos/labs/tools/releases", {"tag_name": "v1.0", "name": "Version 1", "body": GUIDE, "target_commitish": "main"})["id"]
    upload(f"/api/v1/repos/labs/tools/releases/{release}/assets?name=tools.tar.gz", b"package", "olga")
    make("/repos/labs/tools/releases", {"tag_name": "v2.0", "name": "Version 2", "body": "Still being tested.", "prerelease": True, "target_commitish": "main"})
    for title, text in (("Home", "# Manual\n\nStart with the [guide](Guide).\n\n## Install\n\nDownload the newest version."), ("Guide", GUIDE), ("_Sidebar", "- [Start](Home)\n- [Guide](Guide)"), ("_Footer", "The laboratory team")):
        make("/repos/labs/tools/wiki/new", {"title": title, "content_base64": base64.b64encode(text.encode()).decode(), "message": f"Write {title}"})
    make("/repos/labs/tools/branch_protections", {"rule_name": "main", "required_approvals": 1, "enable_status_check": True, "status_check_contexts": ["build"]})
    make("/repos/labs/tools/tag_protections", {"name_pattern": "v*", "whitelist_usernames": ["olga"]})
    make("/repos/labs/tools/keys", {"title": "Release", "read_only": True, "key": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJ7bV8rkP1TqAcrGF3cOmpWN0HFvZEH5tLc0nH7Nf4aE preview"})
    hook = {"type": "forgejo", "active": True, "events": ["push"], "config": {"url": "https://hooks.example.com/build", "content_type": "json"}}
    for path in ("/repos/labs/tools/hooks", "/orgs/labs/hooks", "/user/hooks", "/admin/hooks"):
        make(path, hook)
    make("/repos/labs/tools/subscription", method="PUT")
    make("/user/starred/labs/tools", method="PUT")
    make("/repos/labs/tools/forks", {"name": "tools-fork"})
    make("/orgs/labs/teams", {"name": "reviewers", "description": "The people who review.", "permission": "write", "units": ["repo.code", "repo.issues", "repo.pulls"], "includes_all_repositories": True})
    crew = {name: make("/orgs/labs/teams", {"name": name, "permission": "read", "units": ["repo.code"], **more})["id"] for name, more in {"operators": {"description": "The people who keep the machines running."}, "archive": {}}.items()}
    for number in range(1, 25):
        login = f"operator{number:02}"
        make("/admin/users", {"username": login, "full_name": "Zoé Últimá" if number == 24 else f"Operator {number}", "email": f"{login}@example.com", "password": PASSWORD, "must_change_password": False})
        make(f"/teams/{crew['operators']}/members/{login}", method="PUT")
    make("/user/block/eva", method="PUT")
    make("/orgs/labs/block/eva", method="PUT")
    for owner in ("labs", "olga"):
        for version in ("1.0.0", "1.1.0"):
            upload(f"/api/packages/{owner}/generic/toolbox/{version}/toolbox.txt", b"package", "olga", method="PUT")
    make("/packages/labs/generic/toolbox/-/link/tools")
    for scope in ("/user/settings", "/org/labs/settings", "/admin"):
        send(f"{scope}/applications/oauth2", application_name="Dashboard", redirect_uris="https://panel.example.com/callback", confidential_client="on")
        if scope != "/admin":
            send(f"{scope}/packages/rules/add", action="save", enabled="on", type="generic", keep_count=1, remove_days=7)
    send("/user/settings/applications/tokens/new", name="Read only", scope="read:repository", resource="all")
    for scope in ("/user/settings", "/org/labs/settings", "/labs/tools/settings", "/admin"):
        send(f"{scope}/actions/runners/new", runner_name="machine-1", runner_description="Test machine")
    send("/labs/-/projects/new", title="Plan for the next months", content="What comes next.", template_type="basic_kanban", card_type="text_only")
    marina = signed_in("marina")
    marina("/acme/-/projects/new", title="Quarterly goals", content="### [Quarterly goals in the manual](https://example.com/goals)\n\nEverything Acme delivers by March.", template_type="basic_kanban", card_type="text_only")
    marina("/acme/payroll-api/issues/projects", issue_ids=api("GET", "/repos/acme/payroll-api/issues/4")["id"], id=3)


HOURS = """package main

import "time"

type Shift struct {
	Start time.Time
	End   time.Time
}

func hours(shifts []Shift) float64 {
	total := 0.0
	for _, shift := range shifts {
		total += shift.End.Sub(shift.Start).Hours()
	}
	return total
}

func overtime(shifts []Shift) float64 {
	extra := hours(shifts) - 220
	if extra < 0 {
		return 0
	}
	return extra
}
"""
HOURS_CHANGED = HOURS.replace("""	total := 0.0
	for _, shift := range shifts {
		total += shift.End.Sub(shift.Start).Hours()
	}
	return total
""", """	var total time.Duration
	for _, shift := range shifts {
		if shift.End.Before(shift.Start) {
			continue
		}
		total += shift.End.Sub(shift.Start)
	}
	return total.Hours()
""").replace("- 220", "- limit").replace("type Shift", "const limit = 220\n\ntype Shift")


def review():
    path = "/repos/labs/tools/pulls/4"
    send = signed_in("olga")
    commit("tools", "Ignore shifts that end before they start", {"hours.go": HOURS_CHANGED}, new_branch="hours", update=["hours.go"], user="olga", owner="labs")
    api("POST", "/repos/labs/tools/pulls", {"title": "Ignore shifts that end before they start", "head": "hours", "base": "main"}, "olga")
    comments = [
        {"new_position": 15, "extra_lines_count": 2, "body": "A reversed shift disappears without a warning. What about returning an error?\n\n```go\nif shift.End.Before(shift.Start) {\n\treturn 0, fmt.Errorf(\"reversed shift: %v\", shift)\n}\n```"},
        {"new_position": 20, "body": "> `total.Hours()`\n\nIs the rounding still the same?"},
        {"old_position": 19, "body": "Good to take the number out of here."},
        {"new_position": 5, "body": "This value is different in some contracts."},
    ]
    for name in ("ana", "carla"):
        api("PUT", f"/repos/labs/tools/collaborators/{name}", {"permission": "write"}, "olga")
    changes = api("POST", f"{path}/reviews", {"event": "REQUEST_CHANGES", "body": "Almost there. The reversed shift still has no handling.",
                                              "comments": [{"path": "hours.go", **comment} for comment in comments]}, "ana")["id"]
    approval = api("POST", f"{path}/reviews", {"event": "APPROVED", "body": "Looks good to me."}, "carla")["id"]
    api("POST", f"{path}/reviews/{approval}/dismissals", {"message": "The reversed shift was not checked."}, "olga")
    resolved = next(comment["id"] for comment in api("GET", f"{path}/reviews/{changes}/comments") if "rounding" in comment["body"])
    send("/labs/tools/issues/resolve_conversation", origin="diff", action="Resolve", comment_id=resolved)
    head = commit("tools", "Accept a limit with a fraction", {"hours.go": HOURS_CHANGED.replace("= 220", "= 220.0")}, branch="hours", update=["hours.go"], user="olga", owner="labs")
    for line, more in ((15, {"extra_lines_count": 2, "content": "Good point. I will change it today.", "reply": changes}), (24, {"content": "A test with a lower limit is missing.", "pending_review": ""})):
        send("/labs/tools/pulls/4/files/reviews/comments", origin="diff", latest_commit_id=head, side="proposed", line=line, path="hours.go", **more)


def pull_states():
    api("POST", "/user/repos", {"name": "orders", "private": True, "auto_init": True, "default_branch": "main"}, "olga")
    path = "/repos/olga/orders"
    for head, title, file in (("conflict", "Change the introduction", "README.md"), ("abandoned", "Change the format of the invoice", "invoice.md"), ("ready", "Show the delivery date", "delivery.md"), ("behind", "Calculate the shipping for each region", "shipping.md")):
        last = commit("orders", title, {file: f"# {title}\n"}, new_branch=head, update=[file] if file == "README.md" else [], user="olga", owner="olga")
        api("POST", f"{path}/pulls", {"title": title, "head": head, "base": "main"}, "olga")
    commit("orders", "Write the introduction again", {"README.md": "# Orders of the shop\n"}, update=["README.md"], user="olga", owner="olga")
    api("PATCH", f"{path}/pulls/2", {"state": "closed"}, "olga")
    api("POST", f"{path}/pulls/3/merge", {"Do": "merge", "delete_branch_after_merge": True}, "olga")
    for context, state in (("build", "success"), ("lint", "failure"), ("release", "pending")):
        api("POST", f"{path}/statuses/{last}", {"state": state, "context": context, "description": "Check"})


def board():
    post = signed_in("marina")
    post("/acme/payroll-api/projects/new", title="December payroll", content="", template_type="basic_kanban", card_type="text_only")
    issue_ids = ",".join(str(api("GET", f"/repos/acme/payroll-api/issues/{number}")["id"]) for number in (1, 2, 3, 5))
    post("/acme/payroll-api/issues/projects", issue_ids=issue_ids, id=1)



ROADMAP = [
    ("Electronic signature for new contracts", 12, "gabi", 0, False),
    ("Résumé reminder by message for people in the field who do not open the portal during the week", 40, "olga", 1, False),
    ("Search in old <b>payslips</b>", 75, None, 1, False),
    ("Password change in the app", -9, "olga", 2, False),
    ("Register of dependents", -3, "gabi", 3, True),
    ("Home page in Spanish", None, None, 0, False),
]


def roadmap():
    path = "/repos/olga/planning"
    api("POST", "/user/repos", {"name": "planning", "description": "What is coming to the portal.", "auto_init": True, "default_branch": "main"}, "olga")
    api("PUT", f"{path}/collaborators/gabi", {"permission": "write"}, "olga")
    post = signed_in("olga")
    post("/olga/planning/projects/new", title="Portal in 2027", content="", template_type="basic_kanban", card_type="text_only")
    label = api("POST", f"{path}/labels", {"name": "portal", "color": "#0e8a7d"}, "olga")["id"]
    milestone = api("POST", f"{path}/milestones", {"title": "First version", "due_on": f"{datetime.date.today() + datetime.timedelta(60)}T00:00:00Z"}, "olga")["id"]
    columns = re.findall(r'data-board="(\d+)"', post("/olga/planning/projects/4"))
    placed = {}
    for title, days, person, column, closed in [*ROADMAP, ("Export for the accounting team", "milestone", None, 2, False)]:
        issue = api("POST", f"{path}/issues", {"title": title, "body": "", "labels": [label], "assignees": [person] if person else [],
                                               **({"milestone": milestone} if days == "milestone" else {"due_date": f"{datetime.date.today() + datetime.timedelta(days)}T00:00:00Z"} if days else {})}, "olga")
        post("/olga/planning/issues/projects", issue_ids=issue["id"], id=4)
        placed.setdefault(columns[column], []).append(issue["id"])
        if closed:
            api("PATCH", f"{path}/issues/{issue['number']}", {"state": "closed"}, "olga")
    for column, issue_ids in placed.items():
        post(f"/olga/planning/projects/4/{column}/move", {"issues": [{"issueID": issue_id, "sorting": place} for place, issue_id in enumerate(issue_ids)]})


forgejo("admin", "auth", "add-oauth", "--name", "Microsoft", "--provider", "openidConnect", "--key", "preview", "--secret", "preview",
        "--auto-discover-url", "http://127.0.0.1:3000/.well-known/openid-configuration")
people()
repositories()
pulls(issues())
personal()
board()
two_factor()
runs()
every_page()
review()
pull_states()
roadmap()
