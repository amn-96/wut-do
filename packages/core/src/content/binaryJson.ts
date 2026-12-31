const B64 = '$b64';
export const toBase64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

const fromBase64 = (b64: string) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

/** JSON with binary (guide images, art) embedded as base64. */
export const toBinaryJson = (value: unknown) =>
  // `v` is after toJSON, which turns a Node Buffer into a number array, so test the raw value.
  JSON.stringify(value, function (this: Record<string, unknown>, k, v) { const raw = this[k]; return raw instanceof Uint8Array ? { [B64]: toBase64(raw) } : v; });
export const fromBinaryJson = (text: string) => JSON.parse(text, (_k, v) => (v && typeof v === 'object' && B64 in v ? fromBase64(v[B64]) : v));
