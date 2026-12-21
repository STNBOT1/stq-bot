// Tells when two videos or photos are the same footage, even reposted by different channels with their own
// logo or a different quality: a tiny 9x8 grey "difference hash" of a few frames, plus the length.
// Also remembers what we already posted (data/clip-prints.json, 3 days) so the same clip never goes out twice.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const ffmpeg = require('ffmpeg-static');

const FILE = path.join(__dirname, '..', 'data', 'clip-prints.json');
const KEEP = 3 * 24 * 3600 * 1000;

function duration(file) {
  const err = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr || '';
  const m = err.match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
}

// 64-bit difference hash of one frame, as a string of 0/1.
function dhashAt(file, at) {
  const args = ['-loglevel', 'error'];
  if (at != null) args.push('-ss', String(at));
  args.push('-i', file, '-frames:v', '1', '-vf', 'scale=9:8:flags=area,format=gray', '-f', 'rawvideo', '-');
  const r = spawnSync(ffmpeg, args, { maxBuffer: 1 << 20 });
  const px = r.stdout;
  if (!px || px.length < 72) return null;
  let bits = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px[y * 9 + x] > px[y * 9 + x + 1] ? '1' : '0';
  return bits;
}

function print(file, isVideo) {
  if (!isVideo) return { video: false, dur: 0, h: [dhashAt(file, null)].filter(Boolean) };
  const dur = duration(file);
  const h = [0.2, 0.5, 0.8].map((p) => dhashAt(file, (dur * p).toFixed(2))).filter(Boolean);
  return { video: true, dur, h };
}

const ham = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++; return d; };

function same(a, b) {
  if (!a || !b || a.video !== b.video || !a.h.length || a.h.length !== b.h.length) return false;
  if (a.video && Math.abs(a.dur - b.dur) > 1.5) return false;
  const avg = a.h.reduce((s, x, i) => s + ham(x, b.h[i]), 0) / a.h.length;
  return avg <= 10;
}

function load() {
  try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).filter((p) => Date.now() - p.at < KEEP); } catch { return []; }
}
const posted = (p) => load().some((q) => same(p, q));
function remember(prints) {
  const all = load().concat(prints.map((p) => ({ ...p, at: Date.now() })));
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(all.slice(-500)));
}

module.exports = { print, same, posted, remember };
