import { appendFileSync, readFileSync } from "node:fs";

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

const { version } = read("../src-tauri/tauri.conf.json");
const release = read("../src/changelog.json").find((item) => item.version === version);

if (!release) {
  console.error(`Add release notes for ${version} to src/changelog.json`);
  process.exit(1);
}

for (const [locale, notes] of Object.entries(release.notes)) {
  const icons = (notes.features ?? []).map((item) => item.icon).filter(Boolean);
  if (new Set(icons).size !== icons.length) {
    console.error(`Give each ${locale} feature of ${version} a different icon in src/changelog.json`);
    process.exit(1);
  }
}

const line = (item) => {
  if (typeof item === "string") {
    return `- ${item}`;
  }
  return item.text ? `- **${item.title}**: ${item.text}` : `- **${item.title}**`;
};
const section = (title, items = []) => (items.length ? `### ${title}\n${items.map(line).join("\n")}\n` : "");
const summary = (notes) => (notes.summary ? `${notes.summary}\n` : "");
const { pt, en } = release.notes;

const body = [
  "## Novidades da versão",
  summary(pt),
  section("Novidades", pt.features),
  section("Correções", pt.fixes),
  "## What's new",
  summary(en),
  section("New", en.features),
  section("Fixes", en.fixes),
  "Baixe o instalador **ludra-setup.exe** abaixo. / Download **ludra-setup.exe** below.",
]
  .filter(Boolean)
  .join("\n");

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `body<<NOTES\n${body}\nNOTES\n`);
} else {
  console.log(body);
}
