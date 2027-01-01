/**
 * Lowercase hex of a digest. Uint8Array#toHex would do, but not in every browser Next.js supports.
 */
export const hex = (buffer: ArrayBuffer): string => {
  let out = "";
  for (const byte of new Uint8Array(buffer)) {
    out += byte.toString(16).padStart(2, "0");
  }
  return out;
};
