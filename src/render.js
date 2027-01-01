// SVG → PNG inside the Worker with resvg (WebAssembly) and the bundled fonts only: same SVG, same bytes.
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import wasm from "@resvg/resvg-wasm/index_bg.wasm";
import interRegular from "./fonts/inter-regular.ttf";
import interSemibold from "./fonts/inter-semibold.ttf";
import interDisplay from "./fonts/inter-display-extrabold.ttf";
import monoRegular from "./fonts/mono-regular.ttf";
import monoBold from "./fonts/mono-bold.ttf";

const FONTS = [interRegular, interSemibold, interDisplay, monoRegular, monoBold].map(
  (b) => new Uint8Array(b),
);
let ready = null;

export async function renderPng(svg) {
  ready ??= initWasm(wasm);
  await ready;
  const resvg = new Resvg(svg, {
    font: { fontBuffers: FONTS, loadSystemFonts: false, defaultFontFamily: "Inter" },
  });
  const image = resvg.render();
  const png = image.asPng();
  image.free();
  resvg.free();
  return png;
}
