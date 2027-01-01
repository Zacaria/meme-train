export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "body must be JSON");
  }
}

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export async function downloadImage(url, label, sizeLabel = label) {
  const res = await fetch(url, { headers: { "user-agent": "meme-train/1" } });
  if (!res.ok) throw new HttpError(422, `${label} answered ${res.status}`);
  const type = (res.headers.get("content-type") || "").split(";")[0].trim();
  if (!type.startsWith("image/"))
    throw new HttpError(422, `${label} is not an image (${type || "no content-type"})`);
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > MAX_IMAGE_BYTES)
    throw new HttpError(422, `${sizeLabel} image is larger than 10 MB`);
  return { bytes, type };
}
