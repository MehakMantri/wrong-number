import { spawnSync } from 'node:child_process';

export const RATE = 16000;

// Second-order Butterworth filter, the usual audio cookbook one.
function pass(x: Float64Array, freq: number, high = false) {
  const w = 2 * Math.PI * freq / RATE, c = Math.cos(w), a = Math.sin(w) / Math.SQRT2, k = high ? 1 + c : 1 - c;
  const b0 = k / 2 / (1 + a), b1 = (high ? -k : k) / (1 + a), a1 = -2 * c / (1 + a), a2 = (1 - a) / (1 + a);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return x.map(v => { const y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; return y; });
}
const LINES: Record<string, (x: Float64Array) => Float64Array> = {
  clear: x => pass(pass(x, 200, true), 3600),
  street: x => {
    let rumble = 0;
    return pass(pass(x, 200, true), 3400).map((v, i) => {
      const t = i / RATE, horn = t % 5 >= 2.2 && t % 5 <= 2.7 ? 0.1 * (Math.sin(2 * Math.PI * 420 * t) + Math.sin(2 * Math.PI * 530 * t)) : 0;
      rumble = (rumble + 0.02 * (Math.random() - 0.5) / 2) / 1.02;
      return v + rumble * 3.5 + horn;
    });
  },
  'weak-signal': x => pass(pass(x, 300, true), 2800).map((v, i) => { const t = i / RATE % 1.7; return t >= 1.1 && t <= 1.4 ? 0 : v; }),
  quiet: x => pass(pass(x, 200, true), 3400).map(v => v * 0.12 + (Math.random() - 0.5) * 0.004), // the phone is far from their mouth
  fan: x => pass(pass(x, 200, true), 3400).map((v, i) => v + 0.02 * Math.sin(2 * Math.PI * 240 * i / RATE) + (Math.random() - 0.5) * 0.03),
  echo: x => { const y = pass(pass(x, 200, true), 3400), late = Math.round(RATE * 0.18); return y.map((v, i) => v + (i >= late ? 0.45 * y[i - late] : 0)); }, // on speaker, in an empty room
  choppy: x => pass(pass(x, 200, true), 3400).map((v, i) => (i / RATE % 0.4 >= 0.34 ? 0 : v)), // a short piece lost, again and again
};
LINES.tv = LINES.clear; // call.js puts the voice from the TV behind the caller
export const lines = Object.keys(LINES);
function onLine(pcm: Buffer, line: string) {
  const x = LINES[line](Float64Array.from({ length: pcm.length >> 1 }, (_, i) => pcm.readInt16LE(i * 2) / 32768)), out = Buffer.alloc(x.length * 2);
  x.forEach((v, i) => out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32768))), i * 2));
  return out;
}

// A 16 kHz mono 16-bit WAV is already what we want. Anything else goes to ffmpeg.
function readWav(b: Buffer) {
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WAVE') return null;
  for (let at = 12, ok = false; at + 8 <= b.length;) {
    const name = b.toString('latin1', at, at + 4), size = b.readUInt32LE(at + 4), body = at + 8;
    if (name === 'fmt ' && body + 16 <= b.length) ok = b.readUInt16LE(body) === 1 && b.readUInt16LE(body + 2) === 1 && b.readUInt32LE(body + 4) === RATE && b.readUInt16LE(body + 14) === 16;
    if (name === 'data') { const pcm = b.subarray(body, body + size); return ok ? pcm.subarray(0, pcm.length & ~1) : null; }
    at = body + size + size % 2;
  }
  return null;
}
function decode(input: Buffer) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', String(RATE), '-f', 's16le', 'pipe:1'], { input, maxBuffer: 64e6 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  return r.stdout;
}

// Any audio -> raw 16 kHz mono PCM, optionally passed through a bad phone line.
export function toPcm(input: Buffer, line?: string): Buffer {
  const pcm = readWav(input) ?? decode(input);
  return line ? onLine(pcm, line) : pcm;
}

// Puts another sound behind the caller, repeated for as long as they talk.
export function mix(pcm: Buffer, behind: Buffer, volume = 0.3) {
  const out = Buffer.from(pcm);
  if (behind.length > 1) for (let i = 0; i + 1 < out.length; i += 2) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm.readInt16LE(i) + volume * behind.readInt16LE(i % (behind.length & ~1))))), i);
  return out;
}

export const seconds = (pcm: Buffer) => pcm.length / 2 / RATE;
export const silence = (s: number) => Buffer.alloc(Math.round(s * RATE) * 2);

export function toWav(pcm: Buffer): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
