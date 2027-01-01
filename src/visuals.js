// Blueprint Sombre visuals: pure functions from a post to an SVG the Worker turns into a PNG.
// No I/O here, so Node tests and the sample script use the exact same code as the Worker.
import METRICS from "./fonts/metrics.json" with { type: "json" };

export const TEMPLATES = ["flow", "before_after", "compare", "meme"];
export const TEMPLATE_NAMES = {
  flow: "Flux / Architecture",
  before_after: "Avant / Après chiffré",
  compare: "Comparatif 2 colonnes",
  meme: "Mème",
};
export const RATIOS = { "16:9": [1200, 675], "4:5": [1080, 1350] };

const C = {
  bg: "#0B1220",
  bg2: "#101A2E",
  gridMinor: "#1C2A44",
  gridMajor: "#26385A",
  text: "#F8FAFC",
  muted: "#94A3B8",
  faint: "#475569",
  panel: "#0F1A2D",
  cyan: "#22D3EE",
  emerald: "#34D399",
  indigo: "#818CF8",
};
const ACCENTS = [C.cyan, C.indigo, C.emerald];
const FONT = {
  display: { family: "Inter Display", weight: 800, key: "inter-display-extrabold" },
  semibold: { family: "Inter", weight: 600, key: "inter-semibold" },
  regular: { family: "Inter", weight: 400, key: "inter-regular" },
  mono: { family: "JetBrains Mono", weight: 400, key: "mono-regular" },
  monoBold: { family: "JetBrains Mono", weight: 700, key: "mono-bold" },
};
const LIMITS = { title: 120, label: 48, detail: 90, value: 16, name: 40, point: 80, line: 110 };

// ---------- text measuring and wrapping

// Characters the fonts cannot draw (emoji, rare scripts) are dropped so the PNG never shows tofu.
export function clean(s, max = 200) {
  const text = [
    ...String(s ?? "")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/\s+/g, " "),
  ]
    .filter((ch) => ch === " " || METRICS["inter-regular"][ch.codePointAt(0)] !== undefined)
    .join("")
    .replace(/ {2,}/g, " ")
    .trim();
  return cut(text, max);
}

function cut(text, max) {
  if (text.length <= max) return text;
  const head = text.slice(0, max - 1);
  const space = head.lastIndexOf(" ");
  return (space > max * 0.6 ? head.slice(0, space) : head).replace(/[\s,;:.–—-]+$/, "") + "…";
}

export function measure(text, font, size, spacing = 0) {
  const table = METRICS[font.key];
  let w = 0;
  for (const ch of text) w += table[ch.codePointAt(0)] ?? 0.6;
  return w * size + spacing * Math.max(0, [...text].length - 1);
}

function wrap(text, font, size, maxW) {
  const lines = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    const next = line ? line + " " + word : word;
    if (measure(next, font, size) <= maxW) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    while (measure(line, font, size) > maxW && line.length > 1) {
      let i = line.length - 1;
      while (i > 1 && measure(line.slice(0, i) + "-", font, size) > maxW) i--;
      lines.push(line.slice(0, i) + "-");
      line = line.slice(i);
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Largest size in `sizes` whose wrapped text fits in maxLines; else the smallest size, ellipsised.
export function fit(text, font, sizes, maxW, maxLines) {
  for (const size of sizes) {
    const lines = wrap(text, font, size, maxW);
    if (lines.length <= maxLines) return { size, lines };
  }
  const size = sizes[sizes.length - 1];
  const lines = wrap(text, font, size, maxW).slice(0, maxLines);
  let last = lines[maxLines - 1] ?? "";
  while (last && measure(last + "…", font, size) > maxW) last = last.replace(/\s*\S+$/, "");
  lines[maxLines - 1] = (last || "").replace(/[\s,;:.–—-]+$/, "") + "…";
  return { size, lines };
}

const esc = (s) =>
  String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Draws wrapped lines; `top` is the top of the first line box. Returns the bottom edge.
function textBlock(block, font, x, top, color, { anchor = "start", lh = 1.18, spacing = 0 } = {}) {
  const { size, lines } = block;
  const step = Math.round(size * lh);
  const tspans = lines
    .map(
      (l, i) => `<tspan x="${x}" y="${Math.round(top + size * 0.93 + i * step)}">${esc(l)}</tspan>`,
    )
    .join("");
  const svg = `<text font-family="${font.family}" font-weight="${font.weight}" font-size="${size}" fill="${color}" text-anchor="${anchor}"${spacing ? ` letter-spacing="${spacing}"` : ""}>${tspans}</text>`;
  return { svg, bottom: top + size * 1.08 + (lines.length - 1) * step };
}

function badge(text, x, y, color, size = 15) {
  const label = text.toUpperCase();
  const spacing = size * 0.12;
  const w = Math.round(measure(label, FONT.monoBold, size, spacing) + size * 1.6);
  const h = Math.round(size * 2);
  return {
    w,
    svg:
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${color}" fill-opacity="0.12" stroke="${color}" stroke-opacity="0.7"/>` +
      `<text x="${x + w / 2}" y="${y + h / 2 + size * 0.36}" font-family="${FONT.monoBold.family}" font-weight="700" font-size="${size}" letter-spacing="${spacing}" fill="${color}" text-anchor="middle">${esc(label)}</text>`,
  };
}

// ---------- frame shared by every template

function frame(W, H, inner, kind, accent) {
  const pad = W > H ? 56 : 64;
  const tick = (x, y, dx, dy) =>
    `<path d="M${x} ${y + dy * 22}V${y}H${x + dx * 22}" fill="none" stroke="${C.faint}" stroke-width="2"/>`;
  const footY = H - pad + 6;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${C.bg2}"/><stop offset="1" stop-color="${C.bg}"/></linearGradient>` +
    `<pattern id="minor" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="${C.gridMinor}" stroke-width="1"/></pattern>` +
    `<pattern id="major" width="120" height="120" patternUnits="userSpaceOnUse"><path d="M120 0H0V120" fill="none" stroke="${C.gridMajor}" stroke-width="1.2"/></pattern>` +
    `<radialGradient id="glow" cx="0.85" cy="0.1" r="0.7"><stop offset="0" stop-color="${accent}" stop-opacity="0.16"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient></defs>` +
    `<rect width="${W}" height="${H}" fill="url(#bg)"/><rect width="${W}" height="${H}" fill="url(#minor)" opacity="0.55"/><rect width="${W}" height="${H}" fill="url(#major)" opacity="0.6"/>` +
    `<rect width="${W}" height="${H}" fill="url(#glow)"/>` +
    tick(20, 20, 1, 1) +
    tick(W - 20, 20, -1, 1) +
    tick(20, H - 20, 1, -1) +
    tick(W - 20, H - 20, -1, -1) +
    inner +
    `<line x1="${pad}" y1="${footY - 30}" x2="${W - pad}" y2="${footY - 30}" stroke="${C.gridMajor}" stroke-width="1.5"/>` +
    `<text x="${pad}" y="${footY}" font-family="${FONT.mono.family}" font-size="17" fill="${C.muted}">havesomecode.io</text>` +
    `<text x="${W / 2}" y="${footY}" font-family="${FONT.mono.family}" font-size="15" fill="${C.faint}" text-anchor="middle" letter-spacing="2">${esc(kind)}</text>` +
    `<text x="${W - pad}" y="${footY}" font-family="${FONT.mono.family}" font-size="17" fill="${C.muted}" text-anchor="end">@ChtatarZacaria</text>` +
    `</svg>`
  );
}

// Badge + title; returns the svg and the y where the template body starts.
function header(W, H, label, title, accent) {
  const pad = W > H ? 56 : 64;
  const b = badge(label, pad, pad, accent);
  const sizes = W > H ? [54, 48, 42, 36] : [66, 58, 50, 44];
  const t = textBlock(
    fit(clean(title, LIMITS.title), FONT.display, sizes, W - pad * 2, W > H ? 2 : 3),
    FONT.display,
    pad,
    pad + 54,
    C.text,
    { lh: 1.1 },
  );
  return { svg: b.svg + t.svg, top: t.bottom + (W > H ? 34 : 56), pad };
}

function bodyBottom(W, H) {
  return H - (W > H ? 56 : 64) - 58;
}

function arrow(x1, y1, x2, y2, color) {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const h = 13;
  const p = (da) =>
    `${(x2 - h * Math.cos(a + da)).toFixed(1)} ${(y2 - h * Math.sin(a + da)).toFixed(1)}`;
  return (
    `<line x1="${x1}" y1="${y1}" x2="${x2 - 6 * Math.cos(a)}" y2="${y2 - 6 * Math.sin(a)}" stroke="${color}" stroke-width="3" stroke-dasharray="9 7" stroke-linecap="round"/>` +
    `<path d="M${p(0.45)}L${x2} ${y2}L${p(-0.45)}Z" fill="${color}"/>`
  );
}

// ---------- templates

function flowSvg(W, H, d) {
  const h = header(W, H, "Architecture", d.title, C.cyan);
  const steps = d.steps;
  const n = steps.length;
  const top = h.top,
    bottom = bodyBottom(W, H),
    pad = h.pad;
  let body = "";
  if (W > H) {
    const gap = 46;
    const bw = (W - pad * 2 - gap * (n - 1)) / n;
    const size = n > 4 ? 23 : n > 3 ? 26 : 30;
    const need = Math.max(...steps.map((s) => nodeHeight(bw, s, size)));
    const bh = Math.min(bottom - top, Math.max(170, need));
    const y = top + (bottom - top - bh) / 2;
    steps.forEach((s, i) => {
      const x = pad + i * (bw + gap),
        color = ACCENTS[i % 3];
      body += node(x, y, bw, bh, i, s, color, size);
      if (i < n - 1) body += arrow(x + bw + 6, y + bh / 2, x + bw + gap - 4, y + bh / 2, C.cyan);
    });
  } else {
    const gap = 40;
    const bh = Math.min((bottom - top - gap * (n - 1)) / n, 190);
    const total = bh * n + gap * (n - 1);
    let y = top + (bottom - top - total) / 2;
    steps.forEach((s, i) => {
      const color = ACCENTS[i % 3];
      body += node(pad, y, W - pad * 2, bh, i, s, color, 38);
      if (i < n - 1) body += arrow(W / 2, y + bh + 4, W / 2, y + bh + gap - 2, C.cyan);
      y += bh + gap;
    });
  }
  return frame(W, H, h.svg + body, "FLUX", C.cyan);
}

function nodeHeight(w, step, size) {
  const label = fit(step.label, FONT.semibold, [size, size - 4, size - 8], w - 44, 3);
  const detail = step.detail
    ? fit(step.detail, FONT.regular, [19, 17], w - 44, 4).lines.length * 19 * 1.25 + 10
    : 0;
  return 56 + label.size * (1.08 + (label.lines.length - 1) * 1.18) + detail + 26;
}

function node(x, y, w, h, i, step, color, size) {
  const inner = w - 44;
  let svg =
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="${C.panel}" fill-opacity="0.92" stroke="${color}" stroke-width="2"/>` +
    `<rect x="${x}" y="${y}" width="6" height="${h}" rx="3" fill="${color}"/>` +
    `<text x="${x + 22}" y="${y + 38}" font-family="${FONT.monoBold.family}" font-weight="700" font-size="17" fill="${color}" letter-spacing="2">${String(i + 1).padStart(2, "0")}</text>`;
  const label = fit(step.label, FONT.semibold, [size, size - 4, size - 8], inner, 3);
  const l = textBlock(label, FONT.semibold, x + 22, y + 56, C.text);
  svg += l.svg;
  const room = Math.floor((y + h - 18 - (l.bottom + 10)) / (19 * 1.25));
  if (step.detail && room > 0)
    svg += textBlock(
      fit(step.detail, FONT.regular, [19, 17], inner, Math.min(room, 4)),
      FONT.regular,
      x + 22,
      l.bottom + 10,
      C.muted,
      { lh: 1.25 },
    ).svg;
  return svg;
}

function beforeAfterSvg(W, H, d) {
  const h = header(W, H, "Avant / Après", d.title, C.emerald);
  const top = h.top,
    bottom = bodyBottom(W, H),
    pad = h.pad;
  const wide = W > H;
  const gap = wide ? 96 : 84;
  const pw = wide ? (W - pad * 2 - gap) / 2 : W - pad * 2;
  const metric = d.metric && d.metric.toLowerCase() !== d.title.toLowerCase() ? d.metric : "";
  const metricH = metric ? 44 : 0;
  const ph = wide ? Math.min(bottom - top - metricH, 300) : (bottom - top - metricH - gap) / 2;
  let body = "";
  let y0 = top;
  if (metric) {
    body += textBlock(
      fit(metric.toUpperCase(), FONT.monoBold, [20, 18], W - pad * 2, 1),
      FONT.monoBold,
      wide ? W / 2 : pad,
      y0,
      C.muted,
      { anchor: wide ? "middle" : "start", spacing: 2 },
    ).svg;
    y0 += metricH;
  }
  const panel = (x, y, side, color, tag) => {
    let s = `<rect x="${x}" y="${y}" width="${pw}" height="${ph}" rx="22" fill="${C.panel}" fill-opacity="0.92" stroke="${color}" stroke-width="2"/>`;
    s += badge(tag, x + 28, y + 26, color, 14).svg;
    const vsizes = wide ? [112, 96, 80, 64, 52] : [128, 110, 92, 76, 60];
    const v = fit(side.value, FONT.monoBold, vsizes, pw - 56, 1);
    const vy = y + (side.label ? ph * 0.5 - v.size * 0.62 : ph / 2 - v.size * 0.42);
    s += textBlock(v, FONT.monoBold, x + 28, vy, color).svg;
    if (side.label)
      s += textBlock(
        fit(side.label, FONT.regular, [24, 21, 19], pw - 56, 2),
        FONT.regular,
        x + 28,
        vy + v.size * 1.12,
        C.muted,
        { lh: 1.25 },
      ).svg;
    return s;
  };
  if (wide) {
    const y = y0 + (bottom - y0 - ph) / 2;
    body +=
      panel(pad, y, d.before, C.indigo, "Avant") +
      panel(pad + pw + gap, y, d.after, C.emerald, "Après");
    body += arrow(pad + pw + 16, y + ph / 2, pad + pw + gap - 16, y + ph / 2, C.cyan);
    if (d.delta) body += deltaPill(pad + pw + gap / 2, y + ph / 2 - 48, d.delta);
  } else {
    body +=
      panel(pad, y0, d.before, C.indigo, "Avant") +
      panel(pad, y0 + ph + gap, d.after, C.emerald, "Après");
    body += arrow(W / 2, y0 + ph + 12, W / 2, y0 + ph + gap - 12, C.cyan);
    if (d.delta) body += deltaPill(W - pad - 10, y0 + ph + gap / 2, d.delta, "end");
  }
  return frame(W, H, h.svg + body, "AVANT / APRÈS", C.emerald);
}

function deltaPill(cx, cy, text, align = "middle") {
  const size = 24,
    w = Math.round(measure(text, FONT.monoBold, size) + 32),
    hh = 44;
  const x = align === "end" ? cx - w : cx - w / 2;
  return (
    `<rect x="${x}" y="${cy - hh / 2}" width="${w}" height="${hh}" rx="${hh / 2}" fill="${C.emerald}"/>` +
    `<text x="${x + w / 2}" y="${cy + size * 0.36}" font-family="${FONT.monoBold.family}" font-weight="700" font-size="${size}" fill="${C.bg}" text-anchor="middle">${esc(text)}</text>`
  );
}

function compareSvg(W, H, d) {
  const h = header(W, H, "Comparatif", d.title, C.indigo);
  const top = h.top,
    bottom = bodyBottom(W, H),
    pad = h.pad;
  const gap = W > H ? 40 : 32;
  const cw = (W - pad * 2 - gap) / 2;
  const ch = bottom - top;
  const col = (x, side, color, mark) => {
    let s = `<rect x="${x}" y="${top}" width="${cw}" height="${ch}" rx="22" fill="${C.panel}" fill-opacity="0.92" stroke="${color}" stroke-width="2"/>`;
    const name = textBlock(
      fit(side.name, FONT.display, W > H ? [34, 30, 26] : [42, 36, 30], cw - 56, 2),
      FONT.display,
      x + 28,
      top + 26,
      color,
      { lh: 1.08 },
    );
    s +=
      name.svg +
      `<line x1="${x + 28}" y1="${name.bottom + 18}" x2="${x + cw - 28}" y2="${name.bottom + 18}" stroke="${color}" stroke-opacity="0.4" stroke-width="1.5"/>`;
    let y = name.bottom + 44;
    const n = Math.max(d.left.points.length, d.right.points.length, 1);
    const room = (top + ch - 24 - y) / n;
    const size = Math.max(W > H ? 20 : 24, Math.min(W > H ? 30 : 38, Math.floor(room / 2.4)));
    for (const p of side.points) {
      if (y + size * 1.3 > top + ch - 20) break;
      const maxLines = Math.max(1, Math.min(3, Math.floor((top + ch - 20 - y) / (size * 1.3))));
      s += `<text x="${x + 28}" y="${Math.round(y + size * 0.93)}" font-family="${FONT.monoBold.family}" font-weight="700" font-size="${size}" fill="${color}">${mark}</text>`;
      const t = textBlock(
        fit(p, FONT.regular, [size, size - 3], cw - 56 - size * 1.4, maxLines),
        FONT.regular,
        x + 28 + size * 1.4,
        y,
        C.text,
        { lh: 1.28 },
      );
      s += t.svg;
      y = t.bottom + size * 0.75;
    }
    return s;
  };
  const vs =
    `<circle cx="${W / 2}" cy="${top + ch / 2}" r="30" fill="${C.bg}" stroke="${C.cyan}" stroke-width="2"/>` +
    `<text x="${W / 2}" y="${top + ch / 2 + 8}" font-family="${FONT.monoBold.family}" font-weight="700" font-size="22" fill="${C.cyan}" text-anchor="middle">VS</text>`;
  return frame(
    W,
    H,
    h.svg + col(pad, d.left, C.indigo, "✗") + col(pad + cw + gap, d.right, C.emerald, "✓") + vs,
    "COMPARATIF",
    C.indigo,
  );
}

function memeSvg(W, H, d) {
  const pad = W > H ? 56 : 64;
  const label = badge("Mème", pad, pad, C.cyan);
  const bottom = bodyBottom(W, H);
  let body = label.svg;
  let top = pad + 54;
  if (d.title) {
    const t = textBlock(
      fit(d.title, FONT.semibold, [26, 23], W - pad * 2, 1),
      FONT.semibold,
      pad,
      top,
      C.muted,
    );
    body += t.svg;
    top = t.bottom + 18;
  }
  if (d.image) {
    // Classic meme: picture framed in the grid, punchlines above and below.
    const capSize = W > H ? [40, 34, 30] : [52, 44, 38];
    const topCap = d.top && fit(d.top, FONT.display, capSize, W - pad * 2, 2);
    const botCap = d.bottom && fit(d.bottom, FONT.display, capSize, W - pad * 2, 2);
    const t1 =
      topCap && textBlock(topCap, FONT.display, W / 2, top, C.text, { anchor: "middle", lh: 1.08 });
    const capH = botCap ? botCap.size * (1.08 + (botCap.lines.length - 1) * 1.08) : 0;
    const imgTop = t1 ? t1.bottom + 20 : top,
      imgBottom = bottom - capH - (botCap ? 20 : 0);
    body +=
      (t1?.svg || "") +
      `<rect x="${pad}" y="${imgTop}" width="${W - pad * 2}" height="${imgBottom - imgTop}" rx="18" fill="#000" stroke="${C.cyan}" stroke-width="2"/>` +
      `<image x="${pad + 4}" y="${imgTop + 4}" width="${W - pad * 2 - 8}" height="${imgBottom - imgTop - 8}" href="${esc(d.image)}" preserveAspectRatio="xMidYMid meet"/>` +
      (botCap
        ? textBlock(botCap, FONT.display, W / 2, imgBottom + 18, C.emerald, {
            anchor: "middle",
            lh: 1.08,
          }).svg
        : "");
    return frame(W, H, body, "MÈME", C.cyan);
  }
  // Two-panel "non / oui" meme drawn in the charter: the rejected thing above, the preferred one below.
  const gap = 28;
  const rh = (bottom - top - gap) / 2;
  const row = (y, text, color, mark) => {
    const icon = Math.min(rh - 40, W > H ? 150 : 210);
    let s =
      `<rect x="${pad}" y="${y}" width="${W - pad * 2}" height="${rh}" rx="22" fill="${C.panel}" fill-opacity="0.92" stroke="${color}" stroke-width="2"/>` +
      `<rect x="${pad + 20}" y="${y + (rh - icon) / 2}" width="${icon}" height="${icon}" rx="18" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-opacity="0.6"/>` +
      `<text x="${pad + 20 + icon / 2}" y="${y + rh / 2 + icon * 0.2}" font-family="${FONT.monoBold.family}" font-weight="700" font-size="${Math.round(icon * 0.56)}" fill="${color}" text-anchor="middle">${mark}</text>`;
    const tx = pad + 20 + icon + 32,
      tw = W - pad - 28 - tx;
    const block = fit(
      text,
      FONT.display,
      W > H ? [44, 38, 32, 28] : [54, 46, 40, 34],
      tw,
      W > H ? 3 : 5,
    );
    const bh = block.size * (1.08 + (block.lines.length - 1) * 1.1);
    s += textBlock(
      block,
      FONT.display,
      tx,
      y + (rh - bh) / 2,
      color === C.emerald ? C.text : C.muted,
      { lh: 1.1 },
    ).svg;
    return s;
  };
  body += row(top, d.top, C.indigo, "✗") + row(top + rh + gap, d.bottom, C.emerald, "✓");
  return frame(W, H, body, "MÈME", C.cyan);
}

const DRAW = { flow: flowSvg, before_after: beforeAfterSvg, compare: compareSvg, meme: memeSvg };

// `data` must come from normalize(); `image` (data URI) is only used by the meme template.
export function buildSvg(template, ratio, data, image = null) {
  const [W, H] = RATIOS[ratio];
  return DRAW[template](W, H, template === "meme" ? { ...data, image } : data);
}

// ---------- validation of template data (agent input or extraction output)

const str = (v, max) => clean(typeof v === "string" ? v : "", max);

export function normalize(template, raw) {
  const d = raw && typeof raw === "object" ? raw : {};
  const title = str(d.title, LIMITS.title);
  if (template === "flow") {
    const steps = (Array.isArray(d.steps) ? d.steps : [])
      .map((s) => (typeof s === "string" ? { label: s } : s || {}))
      .map((s) => ({ label: str(s.label, LIMITS.label), detail: str(s.detail, LIMITS.detail) }))
      .filter((s) => s.label)
      .slice(0, 5);
    if (!title || steps.length < 2) return null;
    return { title, steps: steps.map((s) => (s.detail ? s : { label: s.label })) };
  }
  if (template === "before_after") {
    const side = (s) => ({
      value: str(s?.value, LIMITS.value),
      label: str(s?.label, LIMITS.detail),
    });
    const before = side(d.before),
      after = side(d.after);
    if (!title || !before.value || !after.value) return null;
    const out = {
      title,
      before: before.label ? before : { value: before.value },
      after: after.label ? after : { value: after.value },
    };
    const metric = str(d.metric, LIMITS.name);
    const delta = str(d.delta, 12);
    if (metric) out.metric = metric;
    if (delta) out.delta = delta;
    return out;
  }
  if (template === "compare") {
    const side = (s) => ({
      name: str(s?.name, LIMITS.name),
      points: (Array.isArray(s?.points) ? s.points : [])
        .map((p) => str(p, LIMITS.point))
        .filter(Boolean)
        .slice(0, 5),
    });
    const left = side(d.left),
      right = side(d.right);
    if (!title || !left.name || !right.name) return null;
    return { title, left, right };
  }
  if (template === "meme") {
    const top = str(d.top, LIMITS.line),
      bottom = str(d.bottom, LIMITS.line);
    const imageId =
      typeof d.image_item_id === "string" && /^[\w-]{1,64}$/.test(d.image_item_id)
        ? d.image_item_id
        : null;
    if (!imageId && (!top || !bottom)) return null;
    const out = {};
    if (top) out.top = top;
    if (bottom) out.bottom = bottom;
    if (title) out.title = title;
    if (imageId) out.image_item_id = imageId;
    return out;
  }
  return null;
}

// ---------- routing and extraction from a post's text (agent's choice: simple keyword rules)

const NUM = String.raw`[+-−]?\d[\d\s.,]*(?:\s?(?:%|€|\$|ms|min|mn|sec|s|h|j|jours?|k|K|M|Md|x|×|pts?|req\/s|\/j|\/jour|€\/mois))?`;
const PAIRS = [
  new RegExp(String.raw`\b(?:de|from)\s+(${NUM})\s+(?:à|a|to|vers)\s+(${NUM})`, "i"),
  new RegExp(String.raw`(${NUM})\s*(?:→|->|=>|⇒|➡️?)\s*(${NUM})`),
  new RegExp(String.raw`avant\s*:?\s*(${NUM}).{0,60}?après\s*:?\s*(${NUM})`, "i"),
];
const VS = /([^\n.!?:]{2,40}?)\s+(?:vs\.?|versus|contre)\s+([^\n.!?:,]{2,40})/i;
const KEYWORDS = {
  flow: /\b(architecture|pipeline|workflow|flux|étapes?|process(?:us)?|agents?|orchestr\w*|intégration|api|webhook|stack|automatis\w*|comment ça marche|schéma)\b/gi,
  before_after:
    /\b(avant|après|passé de|réduit|gagné|divisé|multiplié|résultats?|économis\w*|plus rapide)\b|%|×/gi,
  compare:
    /\b(comparé|comparatif|plutôt que|au lieu de|différence|versus|alternative|mieux que|sans|avec)\b/gi,
  meme: /\b(quand|moi ?:|pov|personne ?:|lol|spoiler|le jour où|vous aussi)\b|😂|🤡|🙃|💀/gi,
};

function lines(text) {
  return String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}
function sentences(text) {
  return lines(text)
    .flatMap((l) => l.split(/(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ0-9«"])/))
    .map((s) => s.trim())
    .filter(Boolean);
}
const BULLET = /^(?:[-•*▪▸►→✓✔✗✘❌✅👉➡][\uFE0E\uFE0F]?|\d+[.)/])\s*/u;
const strip = (l) => l.replace(BULLET, "").replace(/\s+/g, " ").trim();
const marked = (text, re) =>
  lines(text)
    .filter((l) => re.test(l))
    .map(strip)
    .filter(Boolean);
const bullets = (text) => marked(text, BULLET);

const tidy = (s) => {
  const t = clean(s, 90).replace(/[.:;,]+$/, "");
  return t.charAt(0).toUpperCase() + t.slice(1);
};
function titleOf(text) {
  const first = sentences(text)
    .map(strip)
    .find((s) => clean(s));
  return tidy(first || "Post");
}

function arrowChain(text) {
  for (const l of lines(text)) {
    const parts = l
      .split(/\s*(?:→|->|=>|⇒|➡️?)\s*/u)
      .map(strip)
      .filter(Boolean);
    if (parts.length >= 3) return parts;
  }
  return null;
}

function numberPair(text) {
  for (const s of sentences(text)) {
    for (const re of PAIRS) {
      const m = s.match(re);
      if (m)
        return {
          sentence: s,
          before: m[1].trim().replace(/[.,]$/, ""),
          after: m[2].trim().replace(/[.,]$/, ""),
          index: m.index,
        };
    }
  }
  return null;
}

const UNIT = {
  ms: 0.001,
  s: 1,
  sec: 1,
  min: 60,
  mn: 60,
  h: 3600,
  j: 86400,
  jour: 86400,
  jours: 86400,
};
function quantity(v) {
  const m = v
    .replace(/\s/g, "")
    .replace("−", "-")
    .match(/^([+-]?\d+(?:[.,]\d+)?)(.*)$/);
  if (!m) return null;
  let n = parseFloat(m[1].replace(",", "."));
  let unit = m[2].toLowerCase();
  if (unit === "k") {
    n *= 1e3;
    unit = "";
  }
  if (unit === "m" && /M$/.test(v.trim())) {
    n *= 1e6;
    unit = "";
  }
  if (unit === "md") {
    n *= 1e9;
    unit = "";
  }
  if (UNIT[unit] !== undefined) return { n: n * UNIT[unit], dim: "time" };
  return { n, dim: unit };
}

export function delta(before, after) {
  const a = quantity(before),
    b = quantity(after);
  if (!a || !b || a.dim !== b.dim || a.n <= 0 || b.n <= 0 || a.dim === "%") return "";
  const r = b.n / a.n;
  const round = (x) =>
    x >= 10 ? String(Math.round(x)) : String(Math.round(x * 10) / 10).replace(".", ",");
  if (r >= 2) return "×" + round(r);
  if (r > 1) return "+" + Math.round((r - 1) * 100) + " %";
  if (r <= 0.5) return "÷" + round(1 / r);
  if (r < 1) return "−" + Math.round((1 - r) * 100) + " %";
  return "";
}

function stepOf(s) {
  const [label, ...rest] = s.split(/\s*[:—–]\s+/);
  if (rest.length && label.length <= LIMITS.label) return { label, detail: rest.join(" : ") };
  return clean(s).length <= 34 ? { label: s } : { label: cut(clean(s), 34), detail: s };
}

export function extract(template, text) {
  const title = titleOf(text);
  if (template === "flow") {
    const chain = arrowChain(text);
    let steps = chain || bullets(text);
    if (steps.length < 2) steps = sentences(text).slice(1);
    if (steps.length < 2) steps = title.split(/,\s*|\s+(?:puis|ensuite|et)\s+/).filter(Boolean);
    if (steps.length < 2) steps = [title, "Résultat"];
    return normalize("flow", {
      title,
      steps: steps.slice(0, 5).map((s) => (chain ? { label: s } : stepOf(s))),
    });
  }
  if (template === "before_after") {
    const pair = numberPair(text);
    if (!pair) {
      const nums =
        String(text)
          .match(new RegExp(NUM, "g"))
          ?.map((n) => n.trim())
          .filter((n) => /\d/.test(n)) || [];
      return normalize("before_after", {
        title,
        before: { value: nums[0] || "Avant" },
        after: { value: nums[1] || "Après" },
        delta: nums[1] ? delta(nums[0], nums[1]) : "",
      });
    }
    const metric = pair.sentence
      .slice(0, pair.index)
      .replace(
        /\b(?:est |a |ont |sont )?(?:passée?s?|réduite?s?|tombée?s?|montée?s?|descendue?s?)?\s*$/i,
        "",
      )
      .replace(/^.*[,:;]\s*/, "")
      .trim();
    return normalize("before_after", {
      title: title === tidy(pair.sentence) && metric ? tidy(metric) : title,
      metric: metric.split(" ").length <= 6 ? metric : "",
      before: { value: pair.before },
      after: { value: pair.after },
      delta: delta(pair.before, pair.after),
    });
  }
  if (template === "compare") {
    const vs = text.match(VS);
    const no = marked(text, /^(?:❌|✗|✘|sans\b)/iu),
      yes = marked(text, /^(?:✅|✓|✔|avec\b)/iu);
    const list = bullets(text).filter((b) => !no.includes(b) && !yes.includes(b));
    const half = Math.ceil(list.length / 2);
    const left = no.length || yes.length ? no : list.slice(0, half);
    const right = no.length || yes.length ? yes : list.slice(half);
    const name = (s, fallback) =>
      tidy(strip(s || "").replace(/^[«"]|[»"]$/g, "")).slice(0, LIMITS.name) || fallback;
    return normalize("compare", {
      title,
      left: { name: name(vs?.[1]?.split(/[,;]/).pop(), "Avant"), points: left },
      right: { name: name(vs?.[2], "Maintenant"), points: right },
    });
  }
  if (template === "meme") {
    const no = marked(text, /^(?:❌|✗|✘)/u),
      yes = marked(text, /^(?:✅|✓|✔)/u);
    if (no.length && yes.length) return normalize("meme", { top: no[0], bottom: yes[0] });
    const s = sentences(text)
      .map(strip)
      .filter((x) => clean(x));
    if (s.length >= 2) return normalize("meme", { top: s[0], bottom: s[s.length - 1] });
    const parts = (s[0] || title).split(/,\s*|\s+[—–-]\s+/);
    return normalize("meme", {
      top: parts[0] || title,
      bottom: parts.slice(1).join(", ") || "Moi : 👀",
    });
  }
  return null;
}

export function scores(text) {
  const count = (re) => Math.min(3, (String(text).match(re) || []).length);
  const no = marked(text, /^(?:❌|✗|✘|sans\b)/iu).length,
    yes = marked(text, /^(?:✅|✓|✔|avec\b)/iu).length;
  return {
    flow:
      (arrowChain(text) ? 3 : 0) +
      count(KEYWORDS.flow) +
      (bullets(text).length >= 3 && /^\s*\d/m.test(text) ? 1 : 0),
    before_after: (numberPair(text) ? 3 : 0) + Math.min(2, count(KEYWORDS.before_after)),
    compare: (VS.test(text) ? 3 : 0) + (no && yes ? 2 : 0) + Math.min(2, count(KEYWORDS.compare)),
    meme: 0.5 + count(KEYWORDS.meme),
  };
}

export function ratioFor(channel) {
  return channel === "linkedin" ? "4:5" : "16:9";
}

// 1–2 proposals: the best-scoring template, plus the runner-up when it clearly fits too.
export function propose(text, channel) {
  const ranked = Object.entries(scores(text)).sort(
    (a, b) => b[1] - a[1] || TEMPLATES.indexOf(a[0]) - TEMPLATES.indexOf(b[0]),
  );
  const picked = [ranked[0][0]];
  if (ranked[1][1] >= 2) picked.push(ranked[1][0]);
  return picked.map((template) => ({
    template,
    ratio: ratioFor(channel),
    data: extract(template, text),
  }));
}

// Instructions are kept for an agent; `titre : …` is applied at once.
export function applyInstruction(template, data, instruction) {
  const m = String(instruction || "").match(/^\s*titre\s*:\s*(.+)$/i);
  if (!m) return { data, applied: false };
  const key = template === "meme" && !(data.image_item_id && !data.top) ? "top" : "title";
  const next = normalize(template, { ...data, [key]: m[1] });
  return next ? { data: next, applied: true } : { data, applied: false };
}
