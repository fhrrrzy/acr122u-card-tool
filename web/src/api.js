const token = () => document.querySelector('meta[name="acr-token"]')?.content ?? "";

export async function api(path, body = {}) {
  let res;
  try { res = await fetch(`/api/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Token": token() },
    body: JSON.stringify(body),
  }); } catch { const e = new Error("Can’t reach the local server."); e.offline = true; throw e; }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export const spaced = (h) => (h || "").match(/.{1,2}/g)?.join(" ") ?? "";
export const ascii = (h) =>
  (h.match(/.{2}/g) || []).map((x) => { const c = parseInt(x, 16); return c >= 32 && c < 127 ? String.fromCharCode(c) : "."; }).join("");
export const sectorBlocks = (s) => s < 32 ? [s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 3]
  : Array.from({ length: 16 }, (_, i) => 128 + (s - 32) * 16 + i);
export const isTrailer = (b) => (b < 128 ? b % 4 === 3 : b % 16 === 15);

export function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function downloadHex(name, hex) {
  const bytes = new Uint8Array((hex.match(/../g) || []).map((h) => parseInt(h, 16)));
  const el = document.createElement("a");
  el.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  el.download = name; el.click(); URL.revokeObjectURL(el.href);
}
export const fileHex = async (f) => [...new Uint8Array(await f.arrayBuffer())].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
