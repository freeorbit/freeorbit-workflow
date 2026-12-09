// Whether a picture drawn again is the one already kept. Chromium smooths
// letter edges a little differently on each machine, so a frame or a screen
// drawn on another computer differs in a few hundred edge pixels and nothing a
// person sees. Such a picture is the same, and the old file stays, so a redraw
// does not rewrite every PNG. Anything else counts as a change:
//
//   - a picture of another size;
//   - over HARD_MAX pixels with a channel off by more than HARD (a moved or
//     added thing, from about 1,200 pixels up in a 1440x900 picture);
//   - over SOFT_MAX pixels with a channel off by more than SOFT (a quiet
//     recolour, such as a border or a tint, that never passes HARD);
//   - a PNG this does not read: only 8-bit RGB and RGBA, not interlaced, as
//     Chromium writes them, are decoded.
//
// The limits are counts, not a share of the picture, so a tall frame allows
// no more than a short one. Measured in one project (2026-12-09): smoothing
// moved 150 to 550 pixels past HARD, and real changes 1,200 and up. A change
// smaller than smoothing, such as one letter, is not seen here; where the
// source is known, the caller also asks whether it changed (render.mjs).

import { lstatSync, readFileSync } from "node:fs";
import { crc32, inflateSync } from "node:zlib";

/** A channel off by more than this is a hard difference: a letter edge, or a real change. */
export const HARD = 64;
/** The most pixels with a hard difference a picture may have and still be the same. */
export const HARD_MAX = 800;
/** A channel off by more than this is a difference a person may see as a colour. */
export const SOFT = 16;
/** The most pixels with any visible difference a picture may have and still be the same. */
export const SOFT_MAX = 3000;
/** The largest picture decoded, in pixels: a full-page frame at 1920 wide and 20,000 tall is under it. */
const MAX_PIXELS = 40_000_000;

/** The largest PNG file read to compare: far over a full-page frame, so only a file that is no picture is passed by. */
const MAX_BYTES = 64 * 1024 * 1024;

/** The eight bytes every PNG file starts with. */
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A PNG's width and height, from its header; null when the file is not a PNG. */
export function pngSize(bytes) {
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(SIGNATURE) || bytes.toString("latin1", 12, 16) !== "IHDR") return null;
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

/** Whether two PNGs' headers give one size, read before either is decoded. */
export function sameSize(a, b) {
  const [sa, sb] = [pngSize(a), pngSize(b)];
  return Boolean(sa && sb && sa[0] === sb[0] && sa[1] === sb[1]);
}
/** Bytes a pixel, by PNG colour type: 2 is RGB, 6 is RGBA. */
const CHANNELS = { 2: 3, 6: 4 };

/** The picture kept at `path` to compare a new one with: a regular file, not a link, of at most MAX_BYTES; else null. */
export function keptPicture(path) {
  try {
    const stat = lstatSync(path);
    return stat.isFile() && stat.size <= MAX_BYTES ? readFileSync(path) : null;
  } catch {
    return null;
  }
}

/**
 * A PNG's pixels, as { width, height, channels, rows }: `rows` holds each row
 * unfiltered, `stride` bytes apart, its filter byte first. Null for a PNG
 * this does not read, or bytes that are not a whole, sound PNG.
 */
export function decodePng(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8 || !bytes.subarray(0, 8).equals(SIGNATURE)) return null;
  let header = null;
  const data = [];
  for (let at = 8; ; ) {
    if (at + 12 > bytes.length) return null;
    const length = bytes.readUInt32BE(at);
    const end = at + 12 + length;
    if (end > bytes.length) return null;
    const type = bytes.toString("latin1", at + 4, at + 8);
    if (crc32(bytes.subarray(at + 4, at + 8 + length)) !== bytes.readUInt32BE(at + 8 + length)) return null;
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") header = body;
    else if (type === "IDAT") data.push(body);
    else if (type === "IEND") break;
    at = end;
  }
  if (!header || header.length !== 13 || !data.length) return null;
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const [depth, colour, compression, filter, interlace] = header.subarray(8);
  const channels = CHANNELS[colour];
  if (depth !== 8 || !channels || compression || filter || interlace) return null;
  if (!width || !height || width * height > MAX_PIXELS) return null;
  const stride = 1 + width * channels;
  let rows;
  try {
    // The output is held to the size the header gives, so a small file cannot inflate to fill memory.
    rows = inflateSync(Buffer.concat(data), { maxOutputLength: stride * height });
  } catch {
    return null;
  }
  if (rows.length !== stride * height || !unfilter(rows, stride, channels)) return null;
  return { width, height, channels, stride, rows };
}

/** Undo each row's filter in place, from the row above it; false on a filter type PNG has not got. */
function unfilter(rows, stride, bpp) {
  for (let start = 0; start < rows.length; start += stride) {
    const type = rows[start];
    if (type > 4) return false;
    if (type === 0) continue;
    const up = start - stride;
    for (let i = 1; i < stride; i += 1) {
      const left = i > bpp ? rows[start + i - bpp] : 0;
      const above = up >= 0 ? rows[up + i] : 0;
      const corner = up >= 0 && i > bpp ? rows[up + i - bpp] : 0;
      const add = type === 1 ? left : type === 2 ? above : type === 3 ? (left + above) >> 1 : paeth(left, above, corner);
      rows[start + i] = (rows[start + i] + add) & 0xff;
    }
  }
  return true;
}

/** PNG's Paeth predictor: of left, above, and the corner, the one nearest left + above - corner. */
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * How two decoded pictures of one size differ: { hard, soft }, the pixels
 * with a channel off by more than HARD and by more than SOFT. Alpha counts,
 * and RGB reads as opaque. Counting stops once either is past its limit.
 */
export function difference(a, b) {
  let hard = 0;
  let soft = 0;
  for (let y = 0; y < a.height; y += 1) {
    const ra = y * a.stride + 1;
    const rb = y * b.stride + 1;
    for (let x = 0; x < a.width; x += 1) {
      const pa = ra + x * a.channels;
      const pb = rb + x * b.channels;
      let most = 0;
      for (let c = 0; c < 3; c += 1) most = Math.max(most, Math.abs(a.rows[pa + c] - b.rows[pb + c]));
      most = Math.max(most, Math.abs((a.channels === 4 ? a.rows[pa + 3] : 255) - (b.channels === 4 ? b.rows[pb + 3] : 255)));
      if (most > SOFT) soft += 1;
      if (most > HARD) hard += 1;
      if (hard > HARD_MAX || soft > SOFT_MAX) return { hard, soft };
    }
  }
  return { hard, soft };
}

/**
 * Whether `next` is the picture `old` already is: the same bytes, or, both
 * read, the same size and within HARD_MAX and SOFT_MAX. A missing old file,
 * or one either side this cannot read, is a change.
 */
export function samePicture(old, next) {
  if (!old || !next) return false;
  if (old.equals(next)) return true;
  if (!sameSize(old, next)) return false;
  const a = decodePng(old);
  const b = a && decodePng(next);
  if (!b || a.width !== b.width || a.height !== b.height) return false;
  const { hard, soft } = difference(a, b);
  return hard <= HARD_MAX && soft <= SOFT_MAX;
}
