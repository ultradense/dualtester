// CRC32 (IEEE 802.3), required at the end of every Bluetooth report.
const TABLE = new Uint32Array(256).map((_, i) => {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(...parts: ArrayLike<number>[]): number {
  let crc = 0xffffffff;
  for (const p of parts) for (let i = 0; i < p.length; i++) crc = TABLE[(crc ^ p[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

/** Writes the checksum of `buf` (preceded by `prefix`) into its last four bytes. */
export function seal(buf: Uint8Array, ...prefix: number[]) {
  const end = buf.length - 4;
  new DataView(buf.buffer, buf.byteOffset).setUint32(end, crc32(prefix, buf.subarray(0, end)), true);
}
