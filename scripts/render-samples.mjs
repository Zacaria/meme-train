// Renders every template in both ratios from sample posts: node scripts/render-samples.mjs <out-dir>
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { buildSvg, extract, propose, RATIOS, TEMPLATES } from "../src/visuals.js";

const out = process.argv[2] || "samples";
mkdirSync(out, { recursive: true });
const root = new URL("..", import.meta.url);
await initWasm(readFileSync(new URL("node_modules/@resvg/resvg-wasm/index_bg.wasm", root)));
const fonts = [
  "inter-regular",
  "inter-semibold",
  "inter-display-extrabold",
  "mono-regular",
  "mono-bold",
].map((f) => readFileSync(new URL(`src/fonts/${f}.ttf`, root)));

export const POSTS = {
  flow: "Comment mes agents publient un post sans moi.\nIdée → Brouillon copywriter → Visuel Blueprint → Validation Zacaria → Buffer\nTout passe par une carte Kanban, rien ne part sans mon clic.",
  before_after:
    "Le déploiement de Bébé Bonjour est passé de 45 min à 4 min.\nUn seul Worker, plus de build Docker, et les migrations tournent avant le trafic.",
  compare:
    "Agent seul vs agent avec une spec.\n❌ Il devine les règles métier\n❌ Il code ce qu'il comprend\n❌ Les tests valident son idée\n✅ Il lit les règles avant de coder\n✅ Il code ce qui est demandé\n✅ Les tests cachés valident le besoin",
  meme: "Quand le client demande « juste un petit bouton ».\nMoi, trois semaines plus tard, en train de migrer la base.",
};

for (const t of TEMPLATES) {
  const data = extract(t, POSTS[t]);
  console.log(t, JSON.stringify(data));
  for (const ratio of Object.keys(RATIOS)) {
    const svg = buildSvg(t, ratio, data);
    const png = new Resvg(svg, {
      font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: "Inter" },
    })
      .render()
      .asPng();
    writeFileSync(`${out}/${t}-${ratio.replace(":", "x")}.png`, png);
  }
}
for (const [k, p] of Object.entries(POSTS))
  console.log(
    "propose",
    k,
    propose(p, "x")
      .map((v) => v.template)
      .join(","),
  );
