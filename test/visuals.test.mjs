// Blueprint Sombre templates: routing, extraction, text fitting and deterministic PNGs (no Worker needed).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import {
  applyInstruction,
  buildSvg,
  clean,
  delta,
  extract,
  fit,
  measure,
  normalize,
  propose,
  RATIOS,
  TEMPLATES,
} from "../src/visuals.js";

const root = new URL("..", import.meta.url);
const fonts = [
  "inter-regular",
  "inter-semibold",
  "inter-display-extrabold",
  "mono-regular",
  "mono-bold",
].map((f) => readFileSync(new URL(`src/fonts/${f}.ttf`, root)));
await initWasm(readFileSync(new URL("node_modules/@resvg/resvg-wasm/index_bg.wasm", root)));
const png = (svg) =>
  new Resvg(svg, {
    font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Inter" },
  })
    .render()
    .asPng();

const POSTS = {
  flow: "Comment mes agents publient un post sans moi.\nIdée → Brouillon copywriter → Visuel Blueprint → Validation Zacaria → Buffer\nRien ne part sans mon clic.",
  before_after:
    "Le déploiement de Bébé Bonjour est passé de 45 min à 4 min.\nUn seul Worker, plus de build Docker.",
  compare:
    "Agent seul vs agent avec une spec.\n❌ Il devine les règles métier\n❌ Les tests valident son idée\n✅ Il lit les règles avant de coder\n✅ Les tests cachés valident le besoin",
  meme: "Quand le client demande « juste un petit bouton ».\nMoi, trois semaines plus tard, en train de migrer la base.",
};

test("each kind of post gets its template first, and never more than two proposals", () => {
  for (const [kind, text] of Object.entries(POSTS)) {
    const proposals = propose(text, "x");
    assert.equal(proposals[0].template, kind, kind);
    assert.ok(proposals.length >= 1 && proposals.length <= 2);
    for (const p of proposals) assert.ok(p.data, `${kind} → ${p.template} has data`);
  }
});

test("the channel picks the ratio: LinkedIn 4:5, X 16:9", () => {
  assert.equal(propose(POSTS.flow, "linkedin")[0].ratio, "4:5");
  assert.equal(propose(POSTS.flow, "x")[0].ratio, "16:9");
});

test("extraction reads the steps, the numbers and the two sides out of the text", () => {
  assert.deepEqual(
    extract("flow", POSTS.flow).steps.map((s) => s.label),
    ["Idée", "Brouillon copywriter", "Visuel Blueprint", "Validation Zacaria", "Buffer"],
  );
  const ba = extract("before_after", POSTS.before_after);
  assert.equal(ba.before.value, "45 min");
  assert.equal(ba.after.value, "4 min");
  assert.equal(ba.delta, "÷11");
  const cmp = extract("compare", POSTS.compare);
  assert.equal(cmp.left.name, "Agent seul");
  assert.equal(cmp.right.name, "Agent avec une spec");
  assert.deepEqual(cmp.right.points, [
    "Il lit les règles avant de coder",
    "Les tests cachés valident le besoin",
  ]);
  const meme = extract("meme", POSTS.meme);
  assert.match(meme.top, /petit bouton/);
  assert.match(meme.bottom, /migrer la base/);
});

test("an emoji bullet is removed with its invisible variation selector", () => {
  // ✔️ is U+2714 U+FE0F: a line holding only the bullet is not a point.
  assert.equal(extract("meme", "❌ Coder sans test\n✔\uFE0F\n✔\uFE0F Tester").bottom, "Tester");
  assert.deepEqual(
    extract("flow", "Pipeline\n➡\uFE0F\n➡\uFE0F Lire\n1. Coder\n- Tester").steps.map(
      (s) => s.label,
    ),
    ["Lire", "Coder", "Tester"],
  );
  assert.equal(
    extract("compare", "▪\uFE0E « Seul » vs équipe").left.name,
    extract("compare", "▪ « Seul » vs équipe").left.name,
  );
});

test("delta compares like units only", () => {
  assert.equal(delta("10 min", "30 s"), "÷20");
  assert.equal(delta("100", "250"), "×2,5");
  assert.equal(delta("80 €", "60 €"), "−25 %");
  assert.equal(delta("3 h", "40 €"), "");
});

test("any text still gives usable data for every template", () => {
  for (const t of TEMPLATES)
    assert.ok(normalize(t, extract(t, "Un post sans structure ni chiffres")), t);
});

test("normalize refuses data that cannot fill the template", () => {
  assert.equal(normalize("flow", { title: "T", steps: ["seule étape"] }), null);
  assert.equal(normalize("before_after", { title: "T", before: { value: "1" } }), null);
  assert.equal(normalize("compare", { title: "T", left: { name: "A" } }), null);
  assert.equal(normalize("meme", { top: "haut" }), null);
  assert.deepEqual(normalize("meme", { image_item_id: "meme-1" }), { image_item_id: "meme-1" });
  assert.equal(
    applyInstruction("meme", { image_item_id: "meme-1" }, "titre : Bonjour").data.title,
    "Bonjour",
  );
  assert.equal(normalize("nope", {}), null);
});

test("text the fonts cannot draw is dropped instead of showing empty boxes", () => {
  assert.equal(clean("Ça marche 🚀 vraiment"), "Ça marche vraiment");
  assert.equal(clean("x".repeat(300), 20).length, 20);
});

test("wrapped lines stay inside the width, long text ends with an ellipsis", () => {
  const font = { key: "inter-regular" };
  const { size, lines } = fit(
    "Une phrase assez longue pour devoir passer sur plusieurs lignes dans la boîte ".repeat(4),
    font,
    [40, 30],
    400,
    3,
  );
  assert.equal(lines.length, 3);
  assert.equal(size, 30);
  for (const l of lines) assert.ok(measure(l, font, size) <= 400, l);
  assert.ok(lines[2].endsWith("…"));
});

test("a « titre : » instruction changes the title at once", () => {
  const data = extract("before_after", POSTS.before_after);
  const { data: next, applied } = applyInstruction(
    "before_after",
    data,
    "titre : Déploiement 11 fois plus rapide",
  );
  assert.equal(applied, true);
  assert.equal(next.title, "Déploiement 11 fois plus rapide");
  assert.equal(applyInstruction("before_after", data, "plus de contraste").applied, false);
});

test("every template renders a PNG of the exact size, byte-identical on a second render", () => {
  for (const t of TEMPLATES) {
    for (const [ratio, [w, h]] of Object.entries(RATIOS)) {
      const svg = buildSvg(t, ratio, extract(t, POSTS[t]));
      assert.match(svg, /havesomecode\.io/);
      assert.ok(
        !svg.includes("undefined") && !svg.includes("NaN"),
        `${t} ${ratio} has no undefined/NaN`,
      );
      const a = png(svg),
        b = png(svg);
      assert.deepEqual(a, b, `${t} ${ratio} deterministic`);
      const view = Buffer.from(a);
      assert.equal(view.readUInt32BE(16), w);
      assert.equal(view.readUInt32BE(20), h);
    }
  }
});
