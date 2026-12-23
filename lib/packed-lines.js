"use strict";

/**
 * Map lines as whole numbers in one block of memory.
 *
 * The routes and tracks hold about 2.6 million points.  As [lon, lat] arrays
 * they take most of the server's memory; packed, each point takes 8 bytes.
 */

const SCALE = 1e6; // the data has at most 6 decimals, so nothing is lost

function pack(points) {
  const packed = new Int32Array(points.length * 2);
  for (let i = 0; i < points.length; i += 1) {
    packed[2 * i] = Math.round(points[i][0] * SCALE);
    packed[2 * i + 1] = Math.round(points[i][1] * SCALE);
  }
  return packed;
}

function unpack(packed, start = 0, end = packed.length) {
  const points = [];
  for (let i = start; i < end; i += 2) points.push([packed[i] / SCALE, packed[i + 1] / SCALE]);
  return points;
}

/** Many short lines, looked up by key. */
class PackedLines {
  constructor(lines) {
    const entries = Object.entries(lines);
    this.starts = new Map();
    this.points = new Int32Array(entries.reduce((n, [, points]) => n + points.length * 2, 0));
    this.ends = new Int32Array(entries.length);
    let at = 0;
    entries.forEach(([key, points], i) => {
      this.starts.set(key, i);
      this.points.set(pack(points), at);
      at += points.length * 2;
      this.ends[i] = at;
    });
  }

  get size() {
    return this.starts.size;
  }

  get(key) {
    const i = this.starts.get(key);
    return i === undefined ? undefined : unpack(this.points, i ? this.ends[i - 1] : 0, this.ends[i]);
  }
}

module.exports = { pack, unpack, PackedLines };
