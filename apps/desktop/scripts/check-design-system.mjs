import fs from "node:fs";
import path from "node:path";

const TARGETS = ["src/components/server-bar/server-bar.svelte", "src/components/sidebar/sidebar-status-menu.svelte"];

const RULES = [
  { name: "Emoji na interface", regex: /[🎮🛡📚💻🎵🎬💬👥🇧🇷🔍🎙🟢🔴🟡⚪👑🔒🔊⚡]/u },
  { name: "Pílula 999px proibida", regex: /border-radius:\s*999px/ },
  { name: "Sombra difusa ou glow", regex: /box-shadow:\s*0\s+(?:0|12|14|16|24)px\s+\d+px/ },
  { name: "Blur pesado em backdrop", regex: /backdrop-filter:\s*blur\(/ },
];

const root = path.resolve(process.cwd());
const issues = [];

for (const rel of TARGETS) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) continue;
  const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const rule of RULES) {
      if (rule.regex.test(line)) {
        issues.push(`${rel}:${idx + 1} [${rule.name}] -> ${line.trim()}`);
      }
    }
  });
}

if (issues.length > 0) {
  console.error("Design system lint encontrou violações:");
  for (const i of issues) console.error("  -", i);
  process.exit(1);
}

console.log(`Design system lint passou (${TARGETS.length} arquivos verificados, 0 violações).`);
