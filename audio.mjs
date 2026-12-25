import { spawnSync } from 'node:child_process';

export const RATE = 16000;

const LINES = {
  clear: 'highpass=f=200,lowpass=f=3600',
  kitchen: "highpass=f=200,lowpass=f=3600[v];anoisesrc=c=pink:a=0.06:r=16000[n];aevalsrc='0.22*sin(2*PI*2300*t)*between(mod(t,4),1.6,2.5)':s=16000[w];[v][n][w]amix=inputs=3:duration=first:normalize=0",
  'weak-signal': "highpass=f=300,lowpass=f=2800,volume=0:enable='between(mod(t,1.7),1.1,1.4)'",
};

// Any audio ffmpeg can read -> raw 16 kHz mono PCM, optionally passed through a bad phone line.
export function toPcm(input, line) {
  const filter = line ? ['-filter_complex', `[0:a]aresample=${RATE},${LINES[line]}`] : [];
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', ...filter, '-ac', '1', '-ar', RATE, '-f', 's16le', 'pipe:1'],
    { input, maxBuffer: 64e6 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  return r.stdout;
}

export const seconds = pcm => pcm.length / 2 / RATE;
export const silence = s => Buffer.alloc(Math.round(s * RATE) * 2);

export function toWav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
