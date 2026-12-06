'use strict';

/**
 * Sisa memori untuk menyalakan Chromium WhatsApp.
 *
 * Di produksi container berjalan di dalam LXC 2 GB, tetapi dari dalam container
 * /proc/meminfo menunjukkan host fisik (4 GB) dan memory.max container 2,5 GB:
 * keduanya terlalu optimis. Batas LXC hanya terlihat lewat cgroup host yang
 * di-mount ke /host-cgroup (compose.yml). Yang diambil adalah sisa terkecil.
 */

const fs = require('node:fs');
const path = require('node:path');

const MB = 1024 * 1024;
// Satu Chromium WhatsApp ±300–400 MB saat sinkron (XL 4 Des: RSS ±400 MB).
const CHROMIUM_NEED_BYTES = (Number(process.env.WA_CHROMIUM_MIN_FREE_MB) || 350) * MB;
const DEFAULT_DIRS = [process.env.WA_MEMORY_CGROUP_DIR, '/host-cgroup', '/sys/fs/cgroup'].filter(Boolean);

function readNumber(file, readFile) {
  try {
    const value = String(readFile(file, 'utf8')).trim();
    if (!/^\d+$/.test(value)) return null; // 'max' = tanpa batas
    return Number(value);
  } catch {
    return null;
  }
}

/** Page cache yang bisa dilepas kernel tanpa OOM; memory.current ikut menghitungnya. */
function inactiveFile(dir, readFile) {
  try {
    const match = /^inactive_file\s+(\d+)/m.exec(String(readFile(path.join(dir, 'memory.stat'), 'utf8')));
    return match ? Number(match[1]) : 0;
  } catch {
    return 0;
  }
}

function memAvailable(readFile) {
  try {
    const match = /^MemAvailable:\s+(\d+)\s+kB/m.exec(String(readFile('/proc/meminfo', 'utf8')));
    return match ? Number(match[1]) * 1024 : null;
  } catch {
    return null;
  }
}

/**
 * @returns {{ availableBytes: number|null, source: string|null }} null = tak terukur.
 */
function readHeadroom({ dirs = DEFAULT_DIRS, readFile = fs.readFileSync } = {}) {
  let best = { availableBytes: null, source: null };
  const consider = (bytes, source) => {
    if (bytes == null || !Number.isFinite(bytes)) return;
    if (best.availableBytes == null || bytes < best.availableBytes) best = { availableBytes: Math.max(0, bytes), source };
  };
  for (const dir of dirs) {
    const max = readNumber(path.join(dir, 'memory.max'), readFile);
    const current = readNumber(path.join(dir, 'memory.current'), readFile);
    if (max != null && current != null) consider(max - current + inactiveFile(dir, readFile), dir);
  }
  consider(memAvailable(readFile), '/proc/meminfo');
  return best;
}

/** Tak terukur dianggap cukup: gerbang ini tidak boleh mematikan server yang tak punya cgroup. */
function hasRoomForChromium(headroom, needBytes = CHROMIUM_NEED_BYTES) {
  return headroom?.availableBytes == null || headroom.availableBytes >= needBytes;
}

module.exports = { readHeadroom, hasRoomForChromium, CHROMIUM_NEED_BYTES, MB };
