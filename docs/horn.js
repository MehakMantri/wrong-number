// A truck's air horn, made in the browser: pom, pom, pommm. Two trumpets, a third apart.
const POMS = [[0, .17], [.27, .17], [.54, .75]];
export function horn(ctx, out, from) {
  const cut = ctx.createBiquadFilter(), peak = ctx.createBiquadFilter(), air = ctx.createGain(), end = from + 1.4;
  cut.type = 'lowpass'; cut.frequency.value = 3200; peak.type = 'peaking'; peak.frequency.value = 900; peak.gain.value = 8; air.gain.value = 0;
  air.connect(peak).connect(cut).connect(out);
  const pipes = [311, 313, 392, 394].map(hz => { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.connect(air); o.start(from); o.stop(end); return [o.frequency, hz]; });
  for (const [at, long] of POMS) {
    const s = from + at; for (const [f, hz] of pipes) { f.setValueAtTime(hz * .94, s); f.exponentialRampToValueAtTime(hz, s + .05); f.setValueAtTime(hz, s + long - .06); f.exponentialRampToValueAtTime(hz * .96, s + long); }
    air.gain.setValueAtTime(0, s); air.gain.linearRampToValueAtTime(.25, s + .02); air.gain.setValueAtTime(.25, s + long - .06); air.gain.linearRampToValueAtTime(0, s + long);
  }
}
