import { readFileSync } from 'node:fs';
import { clock } from './judge.ts';
import type { Failure, Report, Turn } from './types.ts';

const show = (v: unknown): string => v == null ? 'nothing' : Array.isArray(v) ? String(v[0]) : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(', ') : String(v);
const words = (s: string) => s.replaceAll('_', ' ');

export function rows({ failure: f }: Pick<Report, 'failure'>) {
  if (!f) return [];
  const r: [string, string | null][] = [['Caller said', f.caller_said]];
  if (f.bot_heard) r.push(['Bot heard', f.bot_heard]);
  r.push(['Bot said', f.bot_said]);
  if ('saved' in f) r.push(['Bot saved', show(f.saved)]);
  if (f.expected != null) r.push(['Should be', show(f.expected)]);
  if (f.extra) r.push(['Extra digits', f.extra + (f.extra_from ? `, from "${f.extra_from}"` : '')]);
  if (f.waited) r.push(['Caller waited', `${f.waited.toFixed(1)} seconds`]);
  if (f.also_saved) r.push(['Also saved', `${show(f.also_saved)}, which nobody agreed to`]);
  if (f.broke_at) r.push(['Likely broke at', f.broke_at]);
  r.push(['Try this', f.fix]);
  return r;
}

// Enough of a report to describe it: a bare verdict will do.
type Summary = Partial<Report>;

export function headline(r: Summary) {
  if (r.error) return `ERROR    ${r.error}`;
  if (r.result === 'INVALID') return r.why ? `INVALID  ${r.why}` : 'INVALID  The call ended early or our caller went off track, so it says nothing about your bot.';
  if (r.result === 'PASSED') return 'PASSED';
  return `FAILED   ${words(r.failure!.check)}, around ${clock(r.failure!.at)}${r.failure!.fixed_later ? ' (fixed later in the call)' : ''}`;
}

const UNPROVEN = 'no x-saved header, so only the bot\'s words were checked.';
const unproven = (r: Summary) => !r.error && r.result !== 'INVALID' && !r.saw_saved_data;

export function asText(r: Summary) {
  const lines = [headline(r), ...rows(r).map(([k, v]) => `  ${k.padEnd(16)}${v}`), ...(r.notes ?? []).map(n => `  Note: ${n}`)];
  if (unproven(r)) lines.push(`  Note: ${UNPROVEN}`);
  return lines.join('\n');
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// The results file that GitHub Actions, GitLab and Jenkins already know how to show.
export function asJunit(about: string, results: Report[]) {
  const kind = (r: Report) => (r.error ? 'error' : r.result === 'FAILED' ? 'failure' : r.result === 'INVALID' ? 'skipped' : null), count = (k: string) => results.filter(r => kind(r) === k).length, xml = (s: unknown) => esc(String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="${xml(about)}" tests="${results.length}" failures="${count('failure')}" errors="${count('error')}" skipped="${count('skipped')}">\n${results.map(r => `  <testcase classname="wrong-number" name="${xml(`${r.test}: ${r.about}`)}">${kind(r) ? `<${kind(r)} message="${xml(headline(r))}">${xml(asText(r))}</${kind(r)}>` : ''}</testcase>`).join('\n')}\n</testsuite>\n`;
}

const KINDS = [['failed', 'failed'], ['error', 'crashed'], ['invalid', 'gave no verdict'], ['passed', 'passed']]; // worst first
const kindOf = (r: Report) => (r.error ? 'error' : (r.result ?? 'error').toLowerCase());
const play = (at: number, text: string, cls: string) => `<button class="${cls}" data-at="${Number(at) || 0}">${text}</button>`;
const savedText = (saved: Turn['saved'] = {}) => Object.entries(saved).map(([k, v]) => `${k} (${show(v)})`).join(', ') || 'nothing';

function transcript(r: Report) {
  let before = '{}';
  return r.turns.map((t, i) => {
    const now = JSON.stringify(t.saved ?? JSON.parse(before)), changed = now !== before; before = now;
    return `<li${r.failure?.line === i ? ' class="bad"' : ''}>${play(t.start, clock(t.start), 'at')}<div><b>${t.who === 'agent' ? 'Bot' : 'Caller'}</b><span class="said">${esc(t.text)}</span>${t.en ? `<br><span class="dim">${esc(t.en)}</span>` : ''}${changed ? `<br><span class="saved">Saved so far: ${esc(savedText(t.saved))}</span>` : ''}</div></li>`;
  }).join('');
}

function card(r: Report, i: number) {
  const f = r.failure, notes = [...(r.notes ?? []), ...(unproven(r) ? [UNPROVEN] : [])];
  const slip = f ? `<div class="slip"><div class="receipt"><p class="head">${esc(headline(r))}</p><dl>${rows(r).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div></div>` : `<p class="head">${esc(headline(r))}</p>`;
  return `<article id="call-${i}" class="${kindOf(r)}"><h2>${esc(r.about)}</h2><div class="${f ? 'two' : 'one'}">${slip}<div>
${r.id ? `${f ? play(f.at, 'Play the moment it went wrong', 'jump') : ''}<audio controls preload="none" src="${esc(r.id)}.wav"></audio><details${f || r.error ? ' open' : ''}><summary>The whole call</summary><ol>${transcript(r)}</ol>${r.goal ? `<p class="dim small">What our caller was told: ${esc(r.goal)}</p>` : ''}</details>` : ''}
${notes.map(n => `<p class="dim small">${esc(n)}</p>`).join('')}${r.turns?.some(t => t.who === 'agent' && t.en) ? '<p class="dim small">English by Sarvam Translate. It can be wrong, so trust the original.</p>' : ''}</div></div></article>`;
}

// The website's own pixel art, copied into the page so the report still works offline and on its own.
const ART = readFileSync(new URL('../docs/pixel.js', import.meta.url), 'utf8').replace(/^export /gm, '');
const PAGE = `
const dark = matchMedia('(prefers-color-scheme: dark)'), players = [...document.querySelectorAll('audio')];
let on = null, wrongAt = Infinity;
const sky = rooftops(document.querySelector('#sky'), () => (dark.matches ? 'dark' : 'light'), () => ({ playing: !!on, who: 'caller', wrong: !!on && on.currentTime >= wrongAt }));
dark.addEventListener('change', () => sky.rebuild());
const bots = [...document.querySelectorAll('.windows canvas')].map(c => [c, c.closest('a').className === 'failed']);
const paint = t => bots.forEach(([c, sad], i) => robot(c, t + i * .7, sad));
paint(1); if (!calm.matches) setInterval(() => document.hidden || paint(performance.now() / 1000), 140);
document.addEventListener('click', e => { const b = e.target.closest('[data-at]'); if (!b) return; const a = b.closest('article').querySelector('audio'); a.currentTime = +b.dataset.at; a.play(); });
for (const a of players) {
  const card = a.closest('article'), lines = [...card.querySelectorAll('.at')];
  a.addEventListener('play', () => { players.forEach(x => x !== a && x.pause()); on = a; wrongAt = +(card.querySelector('.jump')?.dataset.at ?? Infinity); });
  a.addEventListener('pause', () => { if (on === a) on = null; });
  a.addEventListener('timeupdate', () => { const now = lines.findLast(b => +b.dataset.at <= a.currentTime + .05); lines.forEach(b => b.closest('li').classList.toggle('now', b === now)); });
}`;
const TORN = Array.from({ length: 21 }, (_, i) => `${100 - i * 5}% ${i % 2 ? '100%' : 'calc(100% - 8px)'}`).join(',');
const DARK = '--ink:#f5eefb;--dim:#b9abd2;--page:#120f29;--card:#1f1a40;--soft:#2a2352;--line:#40366f;--go:#57dd9a;--bad:#ff6a66;--bad-ink:#2a0406;--warn:#ffc861;--wall:#4a2b66;--wall2:#382050;--trim:#6d4a8d;--road:#0c0a1d;color-scheme:dark';
const CSS = `
:root{--ink:#0e2e30;--dim:#48666a;--page:#f3faf5;--card:#fff;--soft:#e3f0e8;--line:#c5dacd;--go:#0c7a4b;--bad:#c9252c;--bad-ink:#fff;--warn:#8a5a00;--wall:#e98a6c;--wall2:#cf6f53;--trim:#fbe4c4;--road:#1d3f42;--sans:"Bricolage Grotesque","Mukta",system-ui,"Nirmala UI",sans-serif;--mono:"Spline Sans Mono","Mukta",ui-monospace,"Nirmala UI",monospace;color-scheme:light}
@media(prefers-color-scheme:dark){:root{${DARK}}}
*{box-sizing:border-box}html{scroll-behavior:smooth;background:var(--page)}body{margin:0;color:var(--ink);background:var(--page);font:400 18px/1.55 var(--sans)}
p,h1,h2,dl,dd,ol{margin:0}ol{list-style:none;padding:0}canvas{image-rendering:pixelated;display:block}:focus-visible{outline:3px solid var(--ink);outline-offset:3px}
.dim{color:var(--dim)}.small{font-size:16px;margin-top:10px}
header{position:relative;overflow:hidden}#sky{position:absolute;inset:0;width:100%;height:100%}
.street{position:relative;max-width:1180px;margin:auto;padding:36px clamp(18px,4vw,40px) 0;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,460px);gap:clamp(24px,5vw,64px);min-height:460px}
.brand{font-size:21px;font-weight:700;letter-spacing:-.01em;margin-bottom:28px}
h1{font-size:clamp(40px,5.6vw,72px);line-height:.98;letter-spacing:-.035em;font-weight:700;text-wrap:balance}
.tally{display:flex;flex-wrap:wrap;gap:8px;margin:22px 0 60px}.tally span{background:var(--card);border-radius:999px;padding:7px 16px;font-weight:600}
.tally .failed,.failed .head{color:var(--bad)}.tally .passed,.passed .head{color:var(--go)}.tally .error,.tally .invalid,.error .head,.invalid .head{color:var(--warn)}
.building{align-self:end;background:var(--wall);padding:20px 30px 0 18px;border-radius:6px 6px 0 0;box-shadow:inset -12px 0 0 var(--wall2),0 -12px 0 var(--wall2)}
.windows{display:grid;grid-template-columns:repeat(auto-fill,minmax(82px,1fr));gap:14px 12px}.many .windows{grid-template-columns:repeat(auto-fill,minmax(48px,1fr));gap:8px}
.windows a{display:block;background:var(--trim);border:5px solid var(--trim);border-bottom-width:9px;border-radius:4px;color:var(--ink);text-decoration:none;box-shadow:0 5px 0 var(--wall2);transition:transform .18s cubic-bezier(.2,.9,.3,1)}.windows a:hover{transform:translateY(-3px)}
.windows canvas{width:100%;aspect-ratio:28/24;padding:6px 8px;background:#bfe6d0}.windows .failed canvas{background:#ffc9c2}.windows .error canvas,.windows .invalid canvas{background:#3a3550;filter:grayscale(1) brightness(.6)}
.windows span{display:block;font:600 13px/1.15 var(--sans);padding:6px 1px 0;overflow-wrap:anywhere}.many .windows span{display:none}
.door{height:44px;width:62px;margin:18px auto 0;background:var(--trim);border:solid var(--wall2);border-width:6px 6px 0}
.kerb{position:relative;height:12px;background:repeating-linear-gradient(90deg,#f2c230 0 32px,#1b1b24 32px 64px)}.road{position:relative;height:22px;background:var(--road)}
main{max-width:1180px;margin:auto;padding:36px clamp(18px,4vw,40px) 72px}.about{max-width:44em}
.alert{margin-top:16px;color:var(--warn);font-weight:600}.better{margin-top:16px;color:var(--go);font-weight:600}
article{margin-top:28px;padding:clamp(20px,3vw,34px);background:var(--card);border-radius:18px;scroll-margin-top:20px}
h2{font-size:clamp(23px,2.6vw,30px);line-height:1.15;letter-spacing:-.02em;font-weight:700;text-wrap:balance}.head{font-weight:600}.one .head{margin-top:6px}
.two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(22px,3vw,40px);margin-top:20px;align-items:start}
.slip{filter:drop-shadow(0 12px 14px rgb(8 20 40/.22))}.receipt{background:#fffdf6;color:#1f1d1a;font:400 16px/1.5 var(--mono);padding:24px clamp(18px,2.4vw,28px) 30px;clip-path:polygon(0 0,100% 0,${TORN})}
.receipt .head{font-size:19px;color:#b81f26;padding-bottom:12px;border-bottom:2px dashed #cfc7b4}dl div{display:grid;grid-template-columns:7.6em 1fr;gap:12px;padding-top:12px}dt{color:#665f52}dd{overflow-wrap:anywhere}
button{font:inherit;cursor:pointer;border:0}.jump{background:var(--bad);color:var(--bad-ink);border-radius:12px;min-height:48px;padding:12px 20px;font-weight:600}.jump:hover{filter:brightness(1.07)}
audio{display:block;width:100%;margin-top:14px}summary{cursor:pointer;font-weight:600;padding:12px 0 6px}
li{display:grid;grid-template-columns:48px 1fr;gap:8px;padding:9px 10px 9px 4px;border-radius:10px;line-height:1.45;font-size:17px;overflow-wrap:anywhere}li b{display:block;font-size:15px;color:var(--dim)}li.now{background:var(--soft)}
.at{background:none;color:var(--dim);font:400 14px/1.7 var(--mono);text-decoration:underline;text-underline-offset:4px;padding:0;min-height:32px;align-self:start}.said{color:inherit}.bad .said{color:var(--bad);font-weight:600}
.saved{display:inline-block;margin-top:6px;background:var(--soft);color:var(--go);border-radius:8px;padding:3px 10px;font:600 14px/1.5 var(--mono)}.bad .saved,.now .saved{background:var(--card)}.bad .saved{color:var(--bad);outline:1px solid}
.foot{margin-top:36px;max-width:44em}
@media(max-width:860px){.street{grid-template-columns:minmax(0,1fr);gap:0;padding-top:22px}.tally{margin-bottom:44px}.two{grid-template-columns:minmax(0,1fr)}}@media(max-width:520px){dl div{grid-template-columns:1fr;gap:0}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;scroll-behavior:auto!important}}`;

// planned: how many calls the run set out to make. broken, fixed: test names that changed since the last run.
export function asHtml(about: string, results: Report[], { planned = results.length, broken = [], fixed = [], when = new Date() }: { planned?: number; broken?: string[]; fixed?: string[]; when?: Date } = {}) {
  const count = (k: string) => results.filter(r => kindOf(r) === k).length, alert = (s: string) => `<p class="alert">${esc(s)}</p>`;
  const sorted = KINDS.flatMap(([k]) => results.filter(r => kindOf(r) === k)), word = Object.fromEntries(KINDS);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wrong Number report</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&amp;family=Mukta:wght@400;600&amp;family=Spline+Sans+Mono:wght@400;600&amp;display=swap"><style>${CSS}</style>
<header><canvas id="sky" aria-hidden="true"></canvas><div class="street"><div><p class="brand">Wrong Number</p><h1>${count('passed')} of ${results.length} tests passed</h1><p class="tally">${KINDS.filter(([k]) => count(k)).map(([k, w]) => `<span class="${k}">${count(k)} ${w}</span>`).join('')}</p></div>
<nav class="building${results.length > 15 ? ' many' : ''}" aria-label="Calls"><div class="windows">${sorted.map((r, i) => `<a class="${kindOf(r)}" href="#call-${i}" aria-label="${esc(`${r.about}: ${word[kindOf(r)]}`)}"><canvas></canvas><span>${esc(words(String(r.test ?? '').replaceAll('-', ' ')))}</span></a>`).join('')}</div><div class="door"></div></nav></div><div class="kerb"></div><div class="road"></div></header>
<main><p class="about">${esc(about)}</p><p class="dim small">${esc(when.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}</p>
${results.length < planned ? alert(`Only ${results.length} of ${planned} planned calls ${results.length === 1 ? 'was' : 'were'} made.`) : ''}${broken.length ? alert(`Passed last time, fails now: ${broken.join(', ')}`) : ''}${fixed.length ? `<p class="better">Failed last time, passes now: ${esc(fixed.join(', '))}</p>` : ''}
${sorted.map(card).join('\n')}<p class="dim small foot">Made by Wrong Number. Every caller is an AI voice. The judge can be wrong, and one pass does not prove a bot is reliable, so listen before you decide.</p></main>
<script type="module">${ART}${PAGE}</script></html>`;
}
