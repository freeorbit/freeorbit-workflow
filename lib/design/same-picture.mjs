// Whether a picture drawn again is the one already kept. Chromium draws
// letters a little differently on each machine: their edges, and how much of
// each pixel a letter covers. So a frame or a screen drawn on another
// computer differs in thousands of pixels of every line of text, and nothing
// a person sees. Such a picture is the same, and the old file stays, so a
// redraw does not rewrite every PNG.
//
// So the pictures are compared in blocks of BLOCK x BLOCK pixels, each by its
// mean colour, as a person sees them: a letter covers about as much of its
// block on any machine. Anything else counts as a change:
//
//   - a picture of another size;
//   - over `hardMax` blocks with a channel's mean off by more than HARD, or
//     a row or column of the block off by more than LINE (a moved, added, or
//     removed thing, from a 60x50 button at about 190 blocks; or a line, as a
//     border or divider recoloured across the picture);
//   - over `softMax` blocks off by more than SOFT (a quiet recolour, such as a
//     card's tint, that never passes HARD);
//   - a PNG this does not read: only 8-bit RGB and RGBA, not interlaced, as
//     Chromium writes them, are decoded.
//
// The limits are counts, not a share of the picture, so a tall frame allows
// no more than a short one, and a project can set its own (design.samePicture).
// Measured in one project (2026-12-17), over 133 frames drawn on another
// machine from unchanged sources: at most 73 hard blocks and 834 past SOFT,
// where the old per-pixel count found up to 5,600 pixels past its own limit
// of 800. A change smaller than that is not seen here: a letter or two, an
// icon of about 32x32 or less, or a thin band's slight tint. Where the source
// is known, the caller also asks whether it changed (render.mjs).

import { lstatSync, readFileSync } from "node:fs";
import { crc32, inflateSync } from "node:zlib";

/** The side of a block, in pixels: a letter's stroke and its smoothing fall inside one. */
export const BLOCK = 4;
/** A block whose mean channel is off by more than this has a hard difference: a thing moved, added, or removed. */
export const HARD = 32;
/** A row or column of a block whose mean channel is off by more than this is a line drawn, moved, or recoloured, which a block's mean thins out. */
export const LINE = 96;
/** A block whose mean channel is off by more than this has a difference a person may see as a colour. */
export const SOFT = 12;
/** The most blocks past HARD, and past SOFT, a picture may have and still be the same, unless the project sets its own. */
export const LIMITS = Object.freeze({ hardMax: 100, softMax: 1500 });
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
 * How two decoded pictures of one size differ: { hard, soft }, the blocks
 * past HARD, or with a row or column of the block past LINE, and the blocks
 * whose mean is past SOFT. Each is the most any channel's mean is off; alpha
 * counts, and RGB reads as opaque. A block at the right or bottom edge is as
 * wide or tall as the picture leaves it. Counting stops once either is past
 * its limit.
 */
export function difference(a, b, limits = LIMITS) {
  let hard = 0;
  let soft = 0;
  // Per channel, the sum of the block, of each of its rows, and of each of its columns, the old picture's less the new's.
  const block = new Float64Array(4);
  const rows = new Float64Array(BLOCK * 4);
  const columns = new Float64Array(BLOCK * 4);
  for (let top = 0; top < a.height; top += BLOCK) {
    const bottom = Math.min(top + BLOCK, a.height);
    for (let left = 0; left < a.width; left += BLOCK) {
      const right = Math.min(left + BLOCK, a.width);
      block.fill(0);
      rows.fill(0);
      columns.fill(0);
      for (let y = top; y < bottom; y += 1) {
        for (let x = left; x < right; x += 1) {
          const pa = y * a.stride + 1 + x * a.channels;
          const pb = y * b.stride + 1 + x * b.channels;
          for (let c = 0; c < 4; c += 1) {
            const va = c < 3 || a.channels === 4 ? a.rows[pa + c] : 255;
            const vb = c < 3 || b.channels === 4 ? b.rows[pb + c] : 255;
            const off = va - vb;
            block[c] += off;
            rows[(y - top) * 4 + c] += off;
            columns[(x - left) * 4 + c] += off;
          }
        }
      }
      const tall = bottom - top;
      const wide = right - left;
      let mean = 0;
      let line = 0;
      for (let c = 0; c < 4; c += 1) {
        mean = Math.max(mean, Math.abs(block[c]) / (tall * wide));
        for (let i = 0; i < tall; i += 1) line = Math.max(line, Math.abs(rows[i * 4 + c]) / wide);
        for (let i = 0; i < wide; i += 1) line = Math.max(line, Math.abs(columns[i * 4 + c]) / tall);
      }
      if (mean > SOFT) soft += 1;
      if (mean > HARD || line > LINE) hard += 1;
      if (hard > limits.hardMax || soft > limits.softMax) return { hard, soft };
    }
  }
  return { hard, soft };
}

/**
 * Whether `next` is the picture `old` already is: the same bytes, or, both
 * read, the same size and within the limits, { hardMax, softMax } in blocks.
 * A missing old file, or one either side this cannot read, is a change.
 */
export function samePicture(old, next, limits = LIMITS) {
  if (!old || !next) return false;
  if (old.equals(next)) return true;
  if (!sameSize(old, next)) return false;
  const a = decodePng(old);
  const b = a && decodePng(next);
  if (!b || a.width !== b.width || a.height !== b.height) return false;
  const { hard, soft } = difference(a, b, limits);
  return hard <= limits.hardMax && soft <= limits.softMax;
}
