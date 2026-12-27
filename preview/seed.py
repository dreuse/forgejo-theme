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
PEOPLE = {"marina": "Marina Alves", "bruno": "Bruno Lima", "carla": "Carla Rocha", "diego": "Diego Matos", "ana": "Ana Souza"}
NEWCOMER = {"eva": "Eva Prado"}
TWO_FACTOR = {"fabio": "Fábio Nunes", "gabi": "Gabi Torres"}
TESTER = {"olga": "Olga Reis"}
P256_POINT = (0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296, 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5)
OTHER_THEMES = {"bruno": "forgejo-auto", "diego": "github-auto"}
LABELS = {"backend": "#6d5bd0", "frontend": "#c2417f", "fix": "#2f7d5b", "docs": "#5b7285", "urgente": "#fbca04", "area/folha": "#0b508d"}
REPOS = {
    "payroll-api": "Cálculo da folha, férias, 13º e rescisões.",
    "payroll-web": "Telas do sistema de folha.",
    "infra": "Servidores, certificados e publicação.",
    "time-clock": "Importação e tratamento do ponto.",
    "design-system": "Componentes, cores e textos das telas.",
    "integrations": "Envio ao eSocial, bancos e contabilidade.",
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


CALC = """package folha;

import java.math.BigDecimal;
import java.math.RoundingMode;

public class CalculoDecimoTerceiro {

    private static final BigDecimal DOZE = BigDecimal.valueOf(12);

    BigDecimal calcula(Contrato contrato, int ano) {
        int meses = mesesTrabalhados(contrato, ano);
        BigDecimal parcela = contrato.salario().divide(DOZE, 2, RoundingMode.DOWN);
        return parcela.multiply(BigDecimal.valueOf(meses));
    }

    private int mesesTrabalhados(Contrato contrato, int ano) {
        return contrato.mesesAte(ano);
    }
}
"""
CALC_FIXED = CALC.replace(
    "BigDecimal parcela = contrato.salario().divide(DOZE, 2, RoundingMode.DOWN);\n        return parcela.multiply(BigDecimal.valueOf(meses));",
    "BigDecimal total = contrato.salario().multiply(BigDecimal.valueOf(meses));\n        return total.divide(DOZE, 2, RoundingMode.HALF_EVEN);",
)
README = "# payroll-api\n\nServiço que calcula a folha mensal, as férias, o 13º e as rescisões.\n\n## Rodar os testes\n\n```sh\n./gradlew test\n```\n\n| Módulo | O que faz |\n| --- | --- |\n| folha | Calcula a folha |\n| ferias | Calcula as férias |\n\n> As regras ficam em arquivos versionados, um por competência.\n"
CONTRATO = "package folha;\n\nimport java.math.BigDecimal;\nimport java.time.LocalDate;\n\npublic record Contrato(String matricula, BigDecimal salario, LocalDate admissao) {\n\n    public int mesesAte(int ano) {\n        return admissao.getYear() < ano ? 12 : 13 - admissao.getMonthValue();\n    }\n}\n"
SQL = "create table folha (\n    id bigint primary key,\n    competencia date not null,\n    total numeric(12, 2) not null\n);\n" * 3
ISSUES = [
    ("Relatório de encargos sai vazio quando não há rescisões", "diego", ["backend", "fix"], "marina", True),
    ("Férias coletivas não descontam o abono já pago", "carla", ["backend", "fix"], "bruno", True),
    ("Permitir reprocessar a folha de um único funcionário", "ana", ["backend", "area/folha"], None, False),
    ("Descrever o cálculo de horas noturnas no manual", "diego", ["docs"], "diego", False),
    ("Holerite em PDF corta nomes com mais de 40 caracteres", "ana", ["frontend", "fix", "urgente"], "carla", True),
    ("<img src=x onerror=alert(1)> & <b>título com HTML</b>", "ana", ["frontend"], "marina", False),
    ("Um título muito comprido para verificar como a lista se comporta quando alguém escreve a descrição inteira do problema no lugar do título e não deixa nada para o corpo", "carla", ["frontend"], None, False),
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
    commit("payroll-api", "Importa o projeto", {
        ".editorconfig": "root = true\n", "build.gradle.kts": "plugins { java }\n", "docs/horas.md": "# Horas noturnas\n",
        "src/main/java/folha/CalculoDecimoTerceiro.java": CALC, "src/main/java/folha/Contrato.java": CONTRATO,
        "db/folha.sql": SQL, "rodar.sh": "#!/bin/sh\nexec ./gradlew bootRun\n" * 4,
    })
    commit("payroll-api", "Explica como rodar o projeto", {"README.md": README}, update=["README.md"])
    for name, state in (("payroll-api", "failure"), ("payroll-web", "success"), ("time-clock", "pending")):
        head = api("GET", f"/repos/acme/{name}/branches/main")["commit"]["id"]
        api("POST", f"/repos/acme/{name}/statuses/{head}", {"state": state, "context": "build", "description": "Testes"})
    for name in ("payroll-api", "design-system"):
        api("PUT", f"/user/starred/acme/{name}")


def issues():
    repo = "/repos/acme/payroll-api"
    label_ids = {label["name"]: label["id"] for label in api("GET", "/orgs/acme/labels")}
    milestone = api("POST", f"{repo}/milestones", {"title": "Fechamento de dezembro", "due_on": "2027-01-08T00:00:00Z",
                                                   "description": "Fechar a folha, o 13º e os encargos de dezembro para todas as empresas."})["id"]
    api("POST", f"{repo}/milestones", {"title": "Virada do ano", "description": "### [Virada segundo o manual](https://example.com/virada)\n\nTabelas de INSS e IRRF de 2027."})
    for title, author, labels, assignee, planned in ISSUES:
        api("POST", f"{repo}/issues", {"title": title, "body": "Em dezembro, a empresa 0417 não teve rescisões.\n\n### Como repetir\n\n1. Feche a folha.\n2. Abra `Encargos`.\n\n- [x] Repetido\n- [ ] Corrigido",
                                       "labels": [label_ids[name] for name in labels], "assignees": [assignee] if assignee else [],
                                       "milestone": milestone if planned else 0}, author)
    api("POST", f"{repo}/issues/1/comments", {"body": "A consulta parte das rescisões e perde os encargos da folha."}, "carla")
    api("PATCH", f"{repo}/issues/4", {"state": "closed"}, "diego")
    return label_ids


def pull(repo, title, head, author, **fields):
    return api("POST", f"/repos/acme/{repo}/pulls", {"title": title, "head": head, "base": "main", **fields}, author)["number"]


def pulls(label_ids):
    calc = "src/main/java/folha/CalculoDecimoTerceiro.java"
    head = commit("payroll-api", "Corrige o arredondamento do 13º proporcional", {calc: CALC_FIXED, "docs/decimo-terceiro.md": "# 13º proporcional\n\nA divisão acontece no fim.\n"},
                  new_branch="fix/13-proporcional", update=[calc])
    number = pull("payroll-api", "Corrige o arredondamento do 13º proporcional", "fix/13-proporcional", "bruno",
                  body="A divisão agora acontece só no fim do cálculo.\n\nCorrige #1.", labels=[label_ids["backend"], label_ids["fix"]])
    path = f"/repos/acme/payroll-api/pulls/{number}"
    api("POST", f"{path}/requested_reviewers", {"reviewers": ["carla", "marina"]}, "bruno")
    api("POST", f"{path}/reviews", {"event": "COMMENT", "body": "Conferi com a folha de novembro.", "commit_id": head,
                                    "comments": [{"path": calc, "new_position": 13, "body": "Podemos ter um teste com salário de R$ 2.500,00?"}]}, "carla")
    api("POST", f"{path}/reviews", {"event": "APPROVED", "body": "Os valores batem."}, "carla")
    api("POST", f"/repos/acme/payroll-api/statuses/{head}", {"state": "success", "context": "build", "description": "Testes"})
    for repo, title, author, reviewers, assignees in (("payroll-web", "Tela de férias: mostra o saldo por período aquisitivo", "carla", ["marina"], ["marina"]),
                                          ("time-clock", "Importa o ponto a partir do arquivo AFD", "marina", ["bruno", "ana"], ["ana"]),
                                          ("design-system", "WIP: Novo componente de seleção de período", "diego", [], [])):
        commit(repo, title, {"mudanca.md": f"# {title}\n"}, new_branch="mudanca", user=author)
        number = pull(repo, title, "mudanca", author, assignees=assignees)
        if reviewers:
            api("POST", f"/repos/acme/{repo}/pulls/{number}/requested_reviewers", {"reviewers": reviewers}, author)
    commit("integrations", "Envia o S-1200 em lotes", {"lotes.md": "# Lotes\n"}, new_branch="lotes", user="bruno")
    pull("integrations", "Envia o S-1200 em lotes", "lotes", "bruno")
    api("POST", "/repos/acme/integrations/pulls/1/merge", {"Do": "merge"}, "carla")


def personal():
    for owner, repo, titles in (("marina", "notas", ["Rever o manual"]), ("ana", "estudos", [f"Ler o capítulo {number}" for number in range(1, 13)])):
        api("POST", "/user/repos", {"name": repo, "private": True, "auto_init": True}, owner)
        for title in titles:
            api("POST", f"/repos/{owner}/{repo}/issues", {"title": title, "assignees": [owner]}, owner)


WORKFLOWS = {
    "testes.yml": """name: Testes
on:
  push:
  pull_request:
jobs:
  unidade:
    name: Testes de unidade
    runs-on: docker
    steps:
      - name: Baixa o código
        run: git fetch
      - name: Prepara o Java 21
        run: java -version
      - name: Roda os testes
        run: ./gradlew test
      - name: Guarda o relatório
        run: ./gradlew report
  estilo:
    name: Estilo do código
    runs-on: docker
    steps:
      - name: Baixa o código
        run: git fetch
      - name: Confere o estilo
        run: ./gradlew check
  integracao:
    name: Testes de integração com o banco
    needs: [unidade]
    runs-on: docker
    steps:
      - name: Sobe o banco
        run: ./banco.sh
      - name: Roda os testes
        run: ./gradlew integration
""",
    "publicar.yml": """name: Publicar
on:
  workflow_dispatch:
    inputs:
      ambiente:
        description: Ambiente
        type: choice
        required: true
        default: homologação
        options: [homologação, produção]
      versao:
        description: Versão
        type: string
        default: 2026.12.3
      avisar:
        description: Avisar a equipe
        type: boolean
        default: true
jobs:
  publicar:
    name: Publica a imagem
    runs-on: docker
    steps:
      - name: Monta a imagem
        run: docker build .
      - name: Envia a imagem
        run: docker push
""",
}
LOG = {
    "Baixa o código": ["##[group]Repositório", "Remoto: acme/integrations", "Ramo: main", "##[endgroup]", "$ git fetch --depth=1 origin main", "From http://git.example.com/acme/integrations", " * branch            main       -> FETCH_HEAD"],
    "Prepara o Java 21": ["$ java -version", "openjdk version \"21.0.5\" 2024-10-15 LTS", "OpenJDK 64-Bit Server VM (build 21.0.5+11-LTS, mixed mode, sharing)"],
    "Confere o estilo": ["$ ./gradlew check", "\033[32mBUILD SUCCESSFUL\033[0m in 9s"],
    "Guarda o relatório": ["$ ./gradlew report", "Relatório com 214 testes guardado."],
}
TESTS = ["$ ./gradlew test --console=plain", "> Task :compileJava", "> Task :processResources", "> Task :compileTestJava", "> Task :test", "",
         "LoteS1200Test > divide em lotes de 50 eventos \033[32mPASSED\033[0m", "LoteS1200Test > mantém a ordem dos trabalhadores \033[32mPASSED\033[0m",
         "RetornoTest > lê o protocolo de envio \033[32mPASSED\033[0m"]
BROKEN = TESTS + ["RetornoTest > repete o envio depois de um erro 503 \033[31mFAILED\033[0m", "    org.opentest4j.AssertionFailedError: expected: <3> but was: <1>",
                  "        at integracao.RetornoTest.repeteOEnvio(RetornoTest.java:48)", "", "\033[33mO envio não esperou o intervalo entre tentativas.\033[0m",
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
    commit("integrations", "Testa cada mudança e publica a imagem", {f".forgejo/workflows/{name}": text for name, text in WORKFLOWS.items()})
    for _ in range(3):
        runner.run(seconds=1)
    commit("integrations", "Repete o envio depois de um erro 503", {"repeticao.md": "# Repetição\n"}, user="carla")
    runner.run(failing="Roda os testes", seconds=1)
    runner.run()
    api("POST", "/repos/acme/integrations/actions/workflows/publicar.yml/dispatches", {"ref": "main", "inputs": {"ambiente": "homologação", "versao": "2026.12.3", "avisar": "true"}}, "marina")
    runner.run(seconds=2)
    commit("integrations", "Espera entre as tentativas de envio", {"espera.md": "# Espera\n"}, new_branch="espera", user="diego")
    runner.run()
    runner.run()
    runner.run(stop_at="Roda os testes")
    commit("integrations", "Lê o recibo do S-1200 e guarda o número do protocolo no histórico de envios de cada empresa (#1)\n\nO número vem no retorno do eSocial.", {"recibo.md": "# Recibo\n", "configuracao-dos-envios-ao-esocial-por-empresa-e-estabelecimento.yaml": "envio: lote\n"}, new_branch="recibo", user="ana")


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

    options = json.loads(send("/user/settings/security/webauthn/request_register", name="Chave"))["publicKey"]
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


GUIDE = """# Guia

Texto com **negrito**, _itálico_, `código`, ~~riscado~~, [um link](https://example.com), uma nota[^1] e @marina.

[^1]: Uma nota no fim da página.

> [!NOTE]
> Uma informação útil.

> [!WARNING]
> Um aviso importante.

- [x] Feito
- [ ] Por fazer
  - Um item dentro de outro

1. Primeiro
2. Segundo

| Nome | Valor | Uma coluna com um texto bem mais comprido do que as outras |
| --- | ---: | --- |
| INSS | 11,00 | Desconto calculado sobre o salário bruto de cada competência |

```java
int meses = mesesTrabalhados(contrato, ano);
```

<details><summary>Mais detalhes</summary>

Texto escondido.

</details>

![Logotipo](logo.png)

---

$$\\sum_{i=1}^{12} s_i$$
"""


MILESTONES = [
    ("#1.4 - Projeto - Implantação do módulo de gestão estratégica de pessoas em todas as unidades", "2026-03-10", ""),
    ("Sprint 1", "2026-08-07", "- Atualização das telas\n-"),
    ("Desempenho da consulta de chamados", "2026-03-15", "> Tipo: projeto de melhoria.\n> Equipe: desenvolvimento.\n\n- Início: 01/01/2026\n- Fim do desenvolvimento: 15/03/2026\n- Fim do projeto: 23/05/2026"),
    ("Sem data", None, "Ideias para depois."),
]


def every_page():
    send = signed_in("olga")

    def make(path, body=None, method="POST"):
        return api(method, path, body, "olga")

    api("PATCH", "/admin/users/olga", {"source_id": 0, "login_name": "olga", "admin": True})
    make("/orgs", {"username": "labs", "full_name": "Laboratório", "description": "Testes e ideias.", "location": "Brasília", "website": "https://labs.example.com", "email": "labs@example.com", "visibility": "private"})
    for repo in ({"name": "tools", "description": "Ferramentas internas.", "auto_init": True, "license": "MIT", "gitignores": "Go"}, {"name": "empty"}, {"name": "old", "auto_init": True}):
        make("/orgs/labs/repos", {"private": True, "default_branch": "main", **repo})
    make("/repos/labs/old", {"archived": True}, "PATCH")
    make("/repos/labs/tools/topics", {"topics": ["folha", "ferramentas"]}, "PUT")

    def save(message, files, **more):
        return commit("tools", message, files, user="olga", owner="labs", **more)

    save("Adiciona os arquivos", {
        "guia.md": GUIDE, "horas.go": HOURS, "logo.png": picture(240, 120, (11, 80, 141)), "dados.csv": "nome,valor,mes\nINSS,11,dezembro\nIRRF,27,dezembro\n", "binario.bin": bytes(range(256)),
        "grande.zip": large_file("labs/tools", "grande.zip", b"arquivo grande" * 500, "olga"), ".gitattributes": "*.zip filter=lfs diff=lfs merge=lfs -text\n",
        "longo.txt": "uma linha muito comprida " * 60 + "\n", "vazio.txt": "", "oculto.js": "const nivel = 'user\u202e \u2066// admin\u2069 \u2066';\n",
        "main.go": "package main\n\nfunc main() {\n\tprintln(\"olá\")\n}\n" * 12, "pagina.svg": '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"><rect width="80" height="40" fill="#08b1f3"/></svg>\n',
        ".forgejo/issue_template/erro.yml": "name: Erro\nabout: Algo não funciona\ntitle: 'Erro: '\nbody:\n  - type: markdown\n    attributes: {value: Descreva o problema.}\n  - type: input\n    id: onde\n    attributes: {label: Onde, description: A tela ou o comando}\n    validations: {required: true}\n  - type: dropdown\n    id: peso\n    attributes: {label: Peso, options: [Baixo, Alto]}\n  - type: checkboxes\n    id: li\n    attributes: {label: Antes de enviar, options: [{label: Procurei uma tarefa igual}]}\n",
        ".forgejo/issue_template/ideia.md": "---\nname: Ideia\nabout: Uma sugestão\n---\n\nO que falta?\n",
        ".forgejo/issue_template/config.yml": "blank_issues_enabled: true\ncontact_links:\n  - {name: Manual, url: 'https://example.com', about: Leia primeiro}\n",
    })
    save("Troca as cores", {"logo.png": picture(240, 160, (8, 177, 243)), "dados.csv": "nome,valor,mes\nINSS,12,janeiro\nFGTS,8,janeiro\n"}, new_branch="cores", update=["logo.png", "dados.csv"])
    save("Muda a mesma linha", {"dados.csv": "nome,valor,mes\nINSS,14,março\n"}, update=["dados.csv"])
    make("/repos/labs/tools/labels", {"name": "ideia", "color": "#6d5bd0", "description": "Uma sugestão"})
    make("/repos/labs/tools/milestones", {"title": "Versão 2", "description": "Tudo o que entra na segunda versão."})
    make("/orgs/labs/repos", {"name": "plataforma-de-atendimento-ao-colaborador", "description": "Portal de atendimento, com chamados, mensagens e base de conhecimento para as pessoas das empresas atendidas", "private": True, "auto_init": True})
    for title, due, description in MILESTONES:
        make("/repos/labs/plataforma-de-atendimento-ao-colaborador/milestones", {"title": title, "description": description, **({"due_on": f"{due}T00:00:00Z"} if due else {})})
    make("/repos/labs/tools/issues", {"title": "Melhorar o guia", "body": GUIDE, "due_date": "2026-12-20T00:00:00Z"})
    make("/repos/labs/tools/issues", {"title": "Trancada e resolvida", "body": "Pronto."})
    make("/repos/labs/tools/issues/1/dependencies", {"owner": "labs", "repo": "tools", "index": 2})
    make("/repos/labs/tools/issues/1/times", {"time": 5400})
    make("/repos/labs/tools/issues/2/pin")
    make("/repos/labs/tools/issues/1/reactions", {"content": "rocket"})
    send("/labs/tools/issues/2/lock", reason="Resolved")
    make("/repos/labs/tools/pulls", {"title": "Troca as cores", "head": "cores", "base": "main"})
    release = make("/repos/labs/tools/releases", {"tag_name": "v1.0", "name": "Versão 1", "body": GUIDE, "target_commitish": "main"})["id"]
    upload(f"/api/v1/repos/labs/tools/releases/{release}/assets?name=ferramentas.tar.gz", b"pacote", "olga")
    make("/repos/labs/tools/releases", {"tag_name": "v2.0", "name": "Versão 2", "body": "Ainda em teste.", "prerelease": True, "target_commitish": "main"})
    for title, text in (("Home", "# Manual\n\nComece pelo [guia](Guia).\n\n## Instalar\n\nBaixe a versão mais nova."), ("Guia", GUIDE), ("_Sidebar", "- [Início](Home)\n- [Guia](Guia)"), ("_Footer", "Equipe do laboratório")):
        make("/repos/labs/tools/wiki/new", {"title": title, "content_base64": base64.b64encode(text.encode()).decode(), "message": f"Escreve {title}"})
    make("/repos/labs/tools/branch_protections", {"rule_name": "main", "required_approvals": 1, "enable_status_check": True, "status_check_contexts": ["build"]})
    make("/repos/labs/tools/tag_protections", {"name_pattern": "v*", "whitelist_usernames": ["olga"]})
    make("/repos/labs/tools/keys", {"title": "Publicação", "read_only": True, "key": "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJ7bV8rkP1TqAcrGF3cOmpWN0HFvZEH5tLc0nH7Nf4aE preview"})
    hook = {"type": "forgejo", "active": True, "events": ["push"], "config": {"url": "https://hooks.example.com/build", "content_type": "json"}}
    for path in ("/repos/labs/tools/hooks", "/orgs/labs/hooks", "/user/hooks", "/admin/hooks"):
        make(path, hook)
    make("/repos/labs/tools/subscription", method="PUT")
    make("/user/starred/labs/tools", method="PUT")
    make("/repos/labs/tools/forks", {"name": "tools-fork"})
    make("/orgs/labs/teams", {"name": "revisores", "description": "Quem revisa.", "permission": "write", "units": ["repo.code", "repo.issues", "repo.pulls"], "includes_all_repositories": True})
    make("/user/block/eva", method="PUT")
    make("/orgs/labs/block/eva", method="PUT")
    for owner in ("labs", "olga"):
        for version in ("1.0.0", "1.1.0"):
            upload(f"/api/packages/{owner}/generic/ferramentas/{version}/ferramentas.txt", b"pacote", "olga", method="PUT")
    for scope in ("/user/settings", "/org/labs/settings", "/admin"):
        send(f"{scope}/applications/oauth2", application_name="Painel", redirect_uris="https://panel.example.com/callback", confidential_client="on")
        if scope != "/admin":
            send(f"{scope}/packages/rules/add", action="save", enabled="on", type="generic", keep_count=1, remove_days=7)
    send("/user/settings/applications/tokens/new", name="Leitura", scope="read:repository", resource="all")
    for scope in ("/user/settings", "/org/labs/settings", "/labs/tools/settings", "/admin"):
        send(f"{scope}/actions/runners/new", runner_name="maquina-1", runner_description="Máquina de testes")
    send("/labs/-/projects/new", title="Plano do trimestre", content="O que vem agora.", template_type="basic_kanban", card_type="text_only")
    marina = signed_in("marina")
    marina("/acme/-/projects/new", title="Entregas do trimestre", content="### [Entregas segundo o manual](https://example.com/entregas)\n\nTudo o que a Acme entrega até março.", template_type="basic_kanban", card_type="text_only")
    marina("/acme/payroll-api/issues/projects", issue_ids=api("GET", "/repos/acme/payroll-api/issues/4")["id"], id=3)


HOURS = """package main

import "time"

type Ponto struct {
	Entrada time.Time
	Saida   time.Time
}

func horas(pontos []Ponto) float64 {
	total := 0.0
	for _, ponto := range pontos {
		total += ponto.Saida.Sub(ponto.Entrada).Hours()
	}
	return total
}

func extras(pontos []Ponto) float64 {
	extra := horas(pontos) - 220
	if extra < 0 {
		return 0
	}
	return extra
}
"""
HOURS_CHANGED = HOURS.replace("""	total := 0.0
	for _, ponto := range pontos {
		total += ponto.Saida.Sub(ponto.Entrada).Hours()
	}
	return total
""", """	var total time.Duration
	for _, ponto := range pontos {
		if ponto.Saida.Before(ponto.Entrada) {
			continue
		}
		total += ponto.Saida.Sub(ponto.Entrada)
	}
	return total.Hours()
""").replace("- 220", "- jornada").replace("type Ponto", "const jornada = 220\n\ntype Ponto")


def review():
    path = "/repos/labs/tools/pulls/4"
    send = signed_in("olga")
    commit("tools", "Ignora pontos com a saída antes da entrada", {"horas.go": HOURS_CHANGED}, new_branch="horas", update=["horas.go"], user="olga", owner="labs")
    api("POST", "/repos/labs/tools/pulls", {"title": "Ignora pontos com a saída antes da entrada", "head": "horas", "base": "main"}, "olga")
    comments = [
        {"new_position": 15, "extra_lines_count": 2, "body": "Um ponto invertido some sem aviso. Que tal devolver um erro?\n\n```go\nif ponto.Saida.Before(ponto.Entrada) {\n\treturn 0, fmt.Errorf(\"ponto invertido: %v\", ponto)\n}\n```"},
        {"new_position": 20, "body": "> `total.Hours()`\n\nO arredondamento continua igual?"},
        {"old_position": 19, "body": "Bom tirar o número daqui."},
        {"new_position": 5, "body": "Este valor muda por convenção coletiva."},
    ]
    for name in ("ana", "carla"):
        api("PUT", f"/repos/labs/tools/collaborators/{name}", {"permission": "write"}, "olga")
    changes = api("POST", f"{path}/reviews", {"event": "REQUEST_CHANGES", "body": "Quase lá. Falta tratar o ponto invertido.",
                                              "comments": [{"path": "horas.go", **comment} for comment in comments]}, "ana")["id"]
    approval = api("POST", f"{path}/reviews", {"event": "APPROVED", "body": "Por mim está bom."}, "carla")["id"]
    api("POST", f"{path}/reviews/{approval}/dismissals", {"message": "Faltou olhar o ponto invertido."}, "olga")
    resolved = next(comment["id"] for comment in api("GET", f"{path}/reviews/{changes}/comments") if "arredondamento" in comment["body"])
    send("/labs/tools/issues/resolve_conversation", origin="diff", action="Resolve", comment_id=resolved)
    head = commit("tools", "Aceita jornada com fração", {"horas.go": HOURS_CHANGED.replace("= 220", "= 220.0")}, branch="horas", update=["horas.go"], user="olga", owner="labs")
    for line, more in ((15, {"extra_lines_count": 2, "content": "Boa. Mudo ainda hoje.", "reply": changes}), (24, {"content": "Falta um teste com jornada reduzida.", "pending_review": ""})):
        send("/labs/tools/pulls/4/files/reviews/comments", origin="diff", latest_commit_id=head, side="proposed", line=line, path="horas.go", **more)


def pull_states():
    api("POST", "/user/repos", {"name": "pedidos", "private": True, "auto_init": True, "default_branch": "main"}, "olga")
    path = "/repos/olga/pedidos"
    for head, title, file in (("conflito", "Muda a apresentação", "README.md"), ("desistencia", "Troca o formato da nota", "nota.md"), ("pronto", "Mostra o prazo de entrega", "prazo.md"), ("atrasado", "Calcula o frete por região", "frete.md")):
        last = commit("pedidos", title, {file: f"# {title}\n"}, new_branch=head, update=[file] if file == "README.md" else [], user="olga", owner="olga")
        api("POST", f"{path}/pulls", {"title": title, "head": head, "base": "main"}, "olga")
    commit("pedidos", "Reescreve a apresentação", {"README.md": "# Pedidos da loja\n"}, update=["README.md"], user="olga", owner="olga")
    api("PATCH", f"{path}/pulls/2", {"state": "closed"}, "olga")
    api("POST", f"{path}/pulls/3/merge", {"Do": "merge", "delete_branch_after_merge": True}, "olga")
    for context, state in (("build", "success"), ("lint", "failure"), ("publicação", "pending")):
        api("POST", f"{path}/statuses/{last}", {"state": state, "context": context, "description": "Conferência"})


def board():
    post = signed_in("marina")
    post("/acme/payroll-api/projects/new", title="Folha de dezembro", content="", template_type="basic_kanban", card_type="text_only")
    issue_ids = ",".join(str(api("GET", f"/repos/acme/payroll-api/issues/{number}")["id"]) for number in (1, 2, 3, 5))
    post("/acme/payroll-api/issues/projects", issue_ids=issue_ids, id=1)



ROADMAP = [
    ("Assinatura eletrônica dos contratos de admissão", 12, "gabi", 0, False),
    ("Aviso de férias por mensagem para quem está em campo e não abre o portal durante a semana", 40, "olga", 1, False),
    ("Consulta de <b>holerites</b> antigos", 75, None, 1, False),
    ("Troca da senha pelo aplicativo", -9, "olga", 2, False),
    ("Cadastro de dependentes", -3, "gabi", 3, True),
    ("Página inicial em espanhol", None, None, 0, False),
]


def roadmap():
    path = "/repos/olga/roteiro"
    api("POST", "/user/repos", {"name": "roteiro", "description": "O que vem no portal.", "auto_init": True, "default_branch": "main"}, "olga")
    api("PUT", f"{path}/collaborators/gabi", {"permission": "write"}, "olga")
    post = signed_in("olga")
    post("/olga/roteiro/projects/new", title="Portal em 2027", content="", template_type="basic_kanban", card_type="text_only")
    label = api("POST", f"{path}/labels", {"name": "portal", "color": "#0e8a7d"}, "olga")["id"]
    milestone = api("POST", f"{path}/milestones", {"title": "Primeira versão", "due_on": f"{datetime.date.today() + datetime.timedelta(60)}T00:00:00Z"}, "olga")["id"]
    columns = re.findall(r'data-board="(\d+)"', post("/olga/roteiro/projects/4"))
    placed = {}
    for title, days, person, column, closed in [*ROADMAP, ("Exportação para a contabilidade", "milestone", None, 2, False)]:
        issue = api("POST", f"{path}/issues", {"title": title, "body": "", "labels": [label], "assignees": [person] if person else [],
                                               **({"milestone": milestone} if days == "milestone" else {"due_date": f"{datetime.date.today() + datetime.timedelta(days)}T00:00:00Z"} if days else {})}, "olga")
        post("/olga/roteiro/issues/projects", issue_ids=issue["id"], id=4)
        placed.setdefault(columns[column], []).append(issue["id"])
        if closed:
            api("PATCH", f"{path}/issues/{issue['number']}", {"state": "closed"}, "olga")
    for column, issue_ids in placed.items():
        post(f"/olga/roteiro/projects/4/{column}/move", {"issues": [{"issueID": issue_id, "sorting": place} for place, issue_id in enumerate(issue_ids)]})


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
