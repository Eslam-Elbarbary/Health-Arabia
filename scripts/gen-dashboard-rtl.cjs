// Generates apps/dashboard/src/styles/rtl-auto.css: for every CSS rule that uses left/right, the mirrored
// declarations under [dir="rtl"], so the Arabic dashboard mirrors without editing the original styles.
// Run after changing dashboard CSS: node scripts/gen-dashboard-rtl.cjs
const fs = require("fs");
const path = require("path");

const SRC = path.join(__dirname, "../apps/dashboard/src");
const FILES = ["dashboard.css", "styles/phase4-a.css", "styles/phase4-b.css", "styles/polish.css", "styles/media.css", "styles/hiring.css"];
const OUT = path.join(SRC, "styles/rtl-auto.css");

const SIDE_PROPS = [
  ["margin-left", "margin-right"], ["padding-left", "padding-right"], ["border-left", "border-right"],
  ["border-left-color", "border-right-color"], ["border-left-width", "border-right-width"], ["border-left-style", "border-right-style"],
  ["border-top-left-radius", "border-top-right-radius"], ["border-bottom-left-radius", "border-bottom-right-radius"], ["left", "right"],
];
const RESET = { "margin-left": "0", "margin-right": "0", "padding-left": "0", "padding-right": "0", "border-left": "0", "border-right": "0",
  "border-left-color": "currentColor", "border-right-color": "currentColor", "border-left-width": "0", "border-right-width": "0",
  "border-left-style": "none", "border-right-style": "none", "border-top-left-radius": "0", "border-top-right-radius": "0",
  "border-bottom-left-radius": "0", "border-bottom-right-radius": "0", left: "auto", right: "auto" };
const OTHER = Object.fromEntries(SIDE_PROPS.flatMap(([a, b]) => [[a, b], [b, a]]));

function splitTop(value) {
  // split on spaces outside parentheses
  const out = []; let depth = 0; let cur = "";
  for (const ch of value) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (/\s/.test(ch) && depth === 0) { if (cur) out.push(cur); cur = ""; } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

// Returns mirrored declarations for one rule's declarations, or [] when nothing changes.
function mirror(decls) {
  const map = new Map(decls.map((d) => [d.prop, d.value]));
  const out = [];
  for (const { prop, value } of decls) {
    if (OTHER[prop]) {
      const other = OTHER[prop];
      out.push([other, value]);
      if (!map.has(other)) out.push([prop, RESET[prop]]);
      continue;
    }
    if ((prop === "margin" || prop === "padding" || prop === "border-width" || prop === "border-color" || prop === "border-style" || prop === "inset") && !value.includes("!")) {
      const v = splitTop(value);
      if (v.length === 4 && v[1] !== v[3]) out.push([prop, `${v[0]} ${v[3]} ${v[2]} ${v[1]}`]);
      continue;
    }
    if (prop === "border-radius" && !value.includes("/")) {
      const v = splitTop(value);
      if (v.length === 4) out.push([prop, `${v[1]} ${v[0]} ${v[3]} ${v[2]}`]);
      if (v.length === 3) out.push([prop, `${v[1]} ${v[0]} ${v[1]} ${v[2]}`]);
      continue;
    }
    if (prop === "text-align" && /^(left|right)\b/.test(value)) { out.push([prop, value.startsWith("left") ? "right" : "left"]); continue; }
    if (prop === "float" && /^(left|right)$/.test(value)) { out.push([prop, value === "left" ? "right" : "left"]); continue; }
    if (prop === "transform" && /translateX\(/.test(value) && !/scale/.test(value)) {
      out.push([prop, value.replace(/translateX\(\s*(-?)([^)]+)\)/g, (_, neg, n) => `translateX(${neg ? "" : "-"}${n})`)]);
      continue;
    }
  }
  // de-duplicate: a real declaration wins over a reset of the same property
  const seen = new Map();
  for (const [p, v] of out) if (!seen.has(p) || seen.get(p) === RESET[p]) seen.set(p, v);
  return [...seen.entries()];
}

function parse(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blocks = []; // { media, selector, decls }
  let i = 0;
  function readBlock(media) {
    while (i < css.length) {
      const open = css.indexOf("{", i);
      const close = css.indexOf("}", i);
      if (close !== -1 && (open === -1 || close < open)) { i = close + 1; return; }
      if (open === -1) { i = css.length; return; }
      const head = css.slice(i, open).trim();
      i = open + 1;
      if (head.startsWith("@media") || head.startsWith("@supports")) { readBlock(head); continue; }
      if (head.startsWith("@")) { // keyframes, font-face: skip the whole block
        let depth = 1;
        while (i < css.length && depth) { if (css[i] === "{") depth++; else if (css[i] === "}") depth--; i++; }
        continue;
      }
      const end = css.indexOf("}", i);
      const body = css.slice(i, end);
      i = end + 1;
      const decls = body.split(";").map((d) => d.trim()).filter(Boolean).map((d) => {
        const c = d.indexOf(":");
        return { prop: d.slice(0, c).trim().toLowerCase(), value: d.slice(c + 1).trim() };
      }).filter((d) => d.prop && !d.prop.startsWith("--"));
      blocks.push({ media, selector: head, decls });
    }
  }
  readBlock(null);
  return blocks;
}

const prefix = (selector) =>
  selector.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    if (/^(html|:root)/.test(s)) return s.replace(/^(html|:root)/, '$1[dir="rtl"]');
    if (/\[dir=/.test(s)) return null; // already direction-specific
    return `[dir="rtl"] ${s}`;
  }).filter(Boolean).join(",\n");

let out = "/* Generated by scripts/gen-dashboard-rtl.cjs. Do not edit: run the script again after changing dashboard CSS. */\n";
let count = 0;
for (const f of FILES) {
  const blocks = parse(fs.readFileSync(path.join(SRC, f), "utf8"));
  const byMedia = new Map();
  for (const b of blocks) {
    const m = mirror(b.decls);
    const sel = prefix(b.selector);
    if (!m.length || !sel) continue;
    const text = `${sel} { ${m.map(([p, v]) => `${p}: ${v};`).join(" ")} }`;
    if (!byMedia.has(b.media)) byMedia.set(b.media, []);
    byMedia.get(b.media).push(text);
    count++;
  }
  out += `\n/* ${f} */\n`;
  for (const [media, rules] of byMedia) {
    out += media ? `${media} {\n  ${rules.join("\n  ")}\n}\n` : rules.join("\n") + "\n";
  }
}
fs.writeFileSync(OUT, out);
console.log(`rtl-auto.css: ${count} mirrored rules`);
