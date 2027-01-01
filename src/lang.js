const FR = new Set(
  "le la les l un une des du de d et est en au aux pour par pas plus ne n que qu qui quoi sur sous dans avec sans ton ta tes mon ma mes son sa ses leur leurs tu il ils elle on nous vous je j ce c cette ces se ou où à y mais tout tous toute après avant pendant depuis chez pourquoi comment quand deux trois".split(
    " ",
  ),
);
const EN = new Set(
  "the a an of to and is are in on for by not no with without your my his her their our you he she they we it its i this that these from at as but all after before while when why how who what don be was were have has will than then or every just let me us".split(
    " ",
  ),
);

export const channelLang = (channel) => (channel === "linkedin" ? "fr" : "en");

export function textLang(text) {
  const words =
    (text || "")
      .toLowerCase()
      .replaceAll("’", "'")
      .match(/[a-zà-öø-ÿœ]+/g) || [];
  let fr = 0,
    en = 0;
  for (const word of words) {
    if (FR.has(word)) fr++;
    if (EN.has(word)) en++;
  }
  // Only use French accents as a fallback for short captions without known words.
  if (!fr && !en && words.some((word) => /[àâçéèêëîïôœùûüÿ]/.test(word))) return "fr";
  return fr === en ? null : fr > en ? "fr" : "en";
}

export function imageLang(sourceUrl, declared) {
  try {
    const url = new URL(sourceUrl);
    if (url.hostname !== "api.memegen.link") return declared ?? null;
    let path = url.pathname;
    try {
      path = decodeURIComponent(path);
    } catch {
      path = path.replace(/(?:%[0-9a-f]{2})+/gi, (s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      });
    }
    return (
      textLang(
        path
          .replace(/^\/images\/[^/]+\/?/, "")
          .replace(/\.[^/.]+$/, "")
          .replaceAll("_", " ")
          .replaceAll("--", "-"),
      ) ??
      declared ??
      null
    );
  } catch {
    return declared ?? null;
  }
}

export function dataLang(data) {
  const values = [];
  function collect(value) {
    if (typeof value === "string") values.push(value);
    else if (value && typeof value === "object")
      for (const [key, child] of Object.entries(value)) if (key !== "image_item_id") collect(child);
  }
  collect(data);
  return textLang(values.join(" "));
}

export async function imageKey(env, itemId, lang) {
  const row = await env.DB.prepare(
    "SELECT i.source_url, i.lang, ii.lang AS version FROM items i LEFT JOIN item_images ii ON ii.item_id = i.id AND ii.lang = ? WHERE i.id = ?",
  )
    .bind(lang, itemId)
    .first();
  if (!row) return null;
  return row.version
    ? `${itemId}-${lang}`
    : lang === null || imageLang(row.source_url, row.lang) === lang
      ? itemId
      : null;
}
