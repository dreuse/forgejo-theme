import { readFileSync, writeFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const theme = JSON.parse(read("icons/theme.json"));

const ENDINGS = {
  _c: "c", _c_sharp: "cs", _config: "cfg conf env ini properties", _cpp: "cc cpp", _csv: "tsv", _dart: "dart", _db: "sql sqlite",
  _docker: "dockerfile", _git: "keep", _go2: "go", _html: "bpmn htm html jrxml xhtml xml xsd xsl xslt", _java: "java",
  _javascript: "cjs js mjs", _jinja: "j2", _json: "json json5 jsonc jsonl", _lock: "jks p12 p7b pfx", _lua: "lua", _makefile: "mk",
  _markdown: "md", _mustache: "hbs", _perl: "pl pm", _php: "php", _powershell: "ps1 psm1", _python: "py pyi", _react: "jsx",
  _ruby: "rb", _rust: "rs", _sass: "scss", _settings: "service timer", _shell: "bash sh zsh", _swift: "swift", _terraform: "hcl",
  _windows: "bat cmd", _xls: "ods", _yml: "yaml yml", _zip: "7z bz2 gz rar tar tgz war",
};
const NAMES = {
  _docker: "compose.yaml compose.yml docker-compose.yaml docker-compose.yml dockerfile", _git: "codeowners",
  _go2: "go.mod go.sum", _gradle: "gradlew", _lock: "cacerts", _makefile: "makefile",
};
const LARGEST = 4000;

const listed = (groups) => Object.entries(groups).flatMap(([icon, names]) => names.split(" ").map((name) => [name, icon]));
const endings = new Map([...Object.entries(theme.fileExtensions), ...listed(ENDINGS)]);
const names = new Map([...Object.entries(theme.fileNames), ...listed(NAMES)]);
for (const [name, icon] of endings) {
  if (name.includes(".") && endings.get(name.split(".").at(-1)) === icon) endings.delete(name);
}

const image = (icon) => read(`icons/${theme.iconDefinitions[icon].iconPath.split("/").at(-1)}`)
  .replace(/<!--.*?-->/gs, "")
  .replace(/\sd="[^"]*"/g, (path) => path.replace(/(\.\d\d)\d+/g, "$1"))
  .replace(/\s+/g, " ").replaceAll("> <", "><").trim()
  .replaceAll('"', "'").replaceAll("%", "%25").replaceAll("#", "%23");

const rules = (found, selectors) => {
  const groups = Map.groupBy([...found].sort(([a], [b]) => a.split(".").length - b.split(".").length), ([, icon]) => icon);
  return [...groups].map(([icon, list]) => ({ icon, selector: list.flatMap(([name]) => selectors(name)).join(",\n") }));
};
const all = [
  { icon: theme.file, selector: ":root" },
  ...rules(endings, (name) => [`[title$=".${name}" i]`, `[href$=".${name}" i]`]),
  ...rules(names, (name) => [`[title="${name}" i]`, `[title$="/${name}" i]`, `[href$="/${name}" i]`]),
];
const css = all.map(({ icon, selector }) => ({ selector, svg: image(icon) })).filter(({ svg }) => svg.length < LARGEST)
  .map(({ selector, svg }) => `${selector} {\n  --anvil-file-icon: url("data:image/svg+xml,${svg}");\n}\n`).join("");
writeFileSync(process.argv[2] ?? new URL("css/anvil-files.css", import.meta.url), css);
