// Reading and shrinking images without any packages.
import zlib from "node:zlib";

/** Shrinks an 8-bit, non-interlaced PNG to at most `wide` px. Returns null for the kinds it does not read. */
export function shrinkPng(buf, wide = 720) {
  if (buf.readUInt32BE(0) !== 0x89504e47) return null;
  let at = 8, w, h, depth, type, lace, plte, trns;
  const parts = [];
  while (at + 12 <= buf.length) {
    const len = buf.readUInt32BE(at), kind = buf.toString("latin1", at + 4, at + 8), data = buf.subarray(at + 8, at + 8 + len);
    if (kind === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; lace = data[12]; }
    else if (kind === "PLTE") plte = data;
    else if (kind === "tRNS") trns = data;
    else if (kind === "IDAT") parts.push(data);
    else if (kind === "IEND") break;
    at += 12 + len;
  }
  const n = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (depth !== 8 || lace || !n || w <= wide || w * h > 80e6) return null;
  const raw = zlib.inflateSync(Buffer.concat(parts)), stride = w * n;
  if (raw.length < (stride + 1) * h) return null;
  const f = w / wide, W = wide, H = Math.max(1, Math.round(h / f));
  const sum = new Float64Array(W * 4), out = Buffer.alloc((W * 4 + 1) * H);
  const cols = new Uint16Array(w);
  for (let x = 0; x < w; x++) cols[x] = Math.min(W - 1, Math.floor(x / f));
  const count = new Uint32Array(W);
  let prev = Buffer.alloc(stride), row = 0;
  const flush = () => {
    const base = row * (W * 4 + 1) + 1;
    for (let x = 0; x < W; x++) {
      const a = sum[x * 4 + 3], c = count[x] || 1;
      for (let k = 0; k < 3; k++) out[base + x * 4 + k] = a ? Math.round(sum[x * 4 + k] / a) : 0;
      out[base + x * 4 + 3] = Math.round(a / c);
    }
    sum.fill(0); count.fill(0);
  };
  for (let y = 0; y < h; y++) {
    const start = y * (stride + 1), filter = raw[start], line = raw.subarray(start + 1, start + 1 + stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= n ? line[i - n] : 0, b = prev[i], c = i >= n ? prev[i - n] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      line[i] = (line[i] + add) & 255;
    }
    prev = line;
    const to = Math.min(H - 1, Math.floor(y / f));
    if (to !== row) { flush(); row = to; }
    for (let x = 0; x < w; x++) {
      const i = x * n, o = cols[x] * 4;
      let r, g, b, a = 255;
      if (type === 3) { const p = line[i]; r = plte[p * 3]; g = plte[p * 3 + 1]; b = plte[p * 3 + 2]; if (trns && p < trns.length) a = trns[p]; }
      else if (type === 0 || type === 4) { r = g = b = line[i]; if (type === 4) a = line[i + 1]; }
      else { r = line[i]; g = line[i + 1]; b = line[i + 2]; if (type === 6) a = line[i + 3]; }
      sum[o] += r * a; sum[o + 1] += g * a; sum[o + 2] += b * a; sum[o + 3] += a; count[cols[x]]++;
    }
  }
  flush();
  const chunk = (kind, data) => {
    const body = Buffer.concat([Buffer.from(kind, "latin1"), data]), box = Buffer.alloc(body.length + 8);
    box.writeUInt32BE(data.length, 0); body.copy(box, 4); box.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
    return box;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head[8] = 8; head[9] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(out, { level: 3 })), chunk("IEND", Buffer.alloc(0))]);
}

/** Width and height, for the kinds that say so up front. */
export function dims(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.length > 10 && b.toString("latin1", 0, 3) === "GIF") return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.length > 4 && b.readUInt16BE(0) === 0xffd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
      if (m === 0xff || m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += m === 0xff ? 1 : 2; continue; }
      i += 2 + b.readUInt16BE(i + 2);
    }
  }
  return null;
}
