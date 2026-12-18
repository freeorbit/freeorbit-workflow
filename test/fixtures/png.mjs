// PNGs made in a test, so samePicture is tried on known pixels. Each row
// takes the next of PNG's five filter types, so a decode undoes them all.
import { crc32, deflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** One chunk: length, type, body, and its CRC. */
export function chunk(type, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])));
  return Buffer.concat([head, body, crc]);
}

/** A picture's pixels: `width` x `height`, white, as RGBA bytes a row after another. */
export function canvas(width, height) {
  return { width, height, pixels: Buffer.alloc(width * height * 4, 255) };
}

/** Set `count` pixels of a canvas, from `start`, a row at a time, to `rgb`. */
export function paint(picture, start, count, rgb) {
  for (let at = start; at < start + count; at += 1) picture.pixels.set(rgb, at * 4);
  return picture;
}

/** A canvas as PNG bytes: RGBA, or RGB with `channels` 3; `header` overrides IHDR fields, such as { depth: 16 }. */
export function encode({ width, height, pixels }, { channels = 4, header = {} } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([header.depth ?? 8, header.colour ?? (channels === 4 ? 6 : 2), 0, 0, header.interlace ?? 0], 8);
  const stride = width * channels;
  const raw = Buffer.alloc(height * stride);
  for (let p = 0; p < width * height; p += 1) raw.set(pixels.subarray(p * 4, p * 4 + channels), p * channels);
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const type = y % 5;
    const row = Buffer.alloc(stride + 1);
    row[0] = type;
    for (let i = 0; i < stride; i += 1) {
      const x = raw[y * stride + i];
      const a = i >= channels ? raw[y * stride + i - channels] : 0;
      const b = y ? raw[(y - 1) * stride + i] : 0;
      const c = y && i >= channels ? raw[(y - 1) * stride + i - channels] : 0;
      const p = a + b - c;
      const near = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const by = [0, a, b, (a + b) >> 1, near][type];
      row[i + 1] = (x - by) & 0xff;
    }
    rows.push(row);
  }
  return Buffer.concat([SIGNATURE, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

/** A 1440x900 screen: white, with a band of dark "text". */
export const screen = () => paint(canvas(1440, 900), 200 * 1440, 40 * 1440, [20, 20, 20]);

/** The screen drawn on another machine: 400 edge pixels off by 135, and 900 more off by 20. */
export const smoothed = () => paint(paint(screen(), 240 * 1440, 400, [120, 120, 120]), 241 * 1440, 900, [235, 235, 235]);
