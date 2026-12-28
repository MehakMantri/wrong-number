import { clock } from './judge.mjs';

const show = v => v == null ? 'nothing' : Array.isArray(v) ? String(v[0]) : typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}: ${x}`).join(', ') : String(v);
const words = s => s.replaceAll('_', ' ');

export function rows({ failure: f }) {
  if (!f) return [];
  const r = [['Caller said', f.caller_said]];
  if (f.bot_heard) r.push(['Bot heard', f.bot_heard]);
  r.push(['Bot said', f.bot_said]);
  if ('saved' in f) r.push(['Bot saved', show(f.saved)]);
  if (f.expected != null) r.push(['Should be', show(f.expected)]);
  if (f.waited) r.push(['Caller waited', `${f.waited.toFixed(1)} seconds`]);
  if (f.also_saved) r.push(['Also saved', `${show(f.also_saved)}, which nobody agreed to`]);
  if (f.broke_at) r.push(['Likely broke at', f.broke_at]);
  r.push(['Try this', f.fix]);
  return r;
}

export function headline(r) {
  if (r.error) return `ERROR    ${r.error}`;
  if (r.result === 'INVALID') return r.why ? `INVALID  ${r.why}` : 'INVALID  The call ended early or our caller went off track, so it says nothing about your bot.';
  if (r.result === 'PASSED') return 'PASSED';
  return `FAILED   ${words(r.failure.check)}, around ${clock(r.failure.at)}${r.failure.fixed_later ? ' (fixed later in the call)' : ''}`;
}

export function asText(r) {
  const lines = [headline(r), ...rows(r).map(([k, v]) => `  ${k.padEnd(16)}${v}`), ...(r.notes ?? []).map(n => `  Note: ${n}`)];
  if (!r.error && r.result !== 'INVALID' && !r.saw_saved_data) lines.push('  Note: no x-saved header, so only the bot\'s words were checked.');
  return lines.join('\n');
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

// The results file that GitHub Actions, GitLab and Jenkins already know how to show.
export function asJunit(about, results) {
  const kind = r => (r.error ? 'error' : r.result === 'FAILED' ? 'failure' : r.result === 'INVALID' ? 'skipped' : null), count = k => results.filter(r => kind(r) === k).length, xml = s => esc(String(s ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ''));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="${xml(about)}" tests="${results.length}" failures="${count('failure')}" errors="${count('error')}" skipped="${count('skipped')}">\n${results.map(r => `  <testcase classname="wrong-number" name="${xml(`${r.test}: ${r.about}`)}">${kind(r) ? `<${kind(r)} message="${xml(headline(r))}">${xml(asText(r))}</${kind(r)}>` : ''}</testcase>`).join('\n')}\n</testsuite>\n`;
}

export function asHtml(about, results) {
  const count = k => results.filter(r => r.result === k).length;
  const one = r => `<article class="${r.error ? 'error' : r.result.toLowerCase()}"><h2>${esc(r.about)}</h2><p class="head">${esc(headline(r))}</p>
${r.failure ? `<dl>${rows(r).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>` : ''}${(r.notes ?? []).map(n => `<p class="dim">${esc(n)}</p>`).join('')}
${r.turns?.some(t => t.en) ? '<p class="dim">English by Sarvam Translate. It can be wrong, so trust the original.</p>' : ''}${r.id ? `<audio controls preload="none" src="${esc(r.id)}.wav"></audio><details><summary>Read the whole call</summary><ol>${r.turns.map((t, i) => `<li${r.failure?.line === i ? ' class="bad"' : ''}><time>${clock(t.start)}</time> <b>${t.who === 'agent' ? 'Bot' : 'Caller'}</b> ${esc(t.text)}${t.en ? `<br><span class="dim">${esc(t.en)}</span>` : ''}</li>`).join('')}</ol></details>` : ''}</article>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wrong Number report</title><style>
:root{color-scheme:dark}body{margin:0;background:#0b0c0e;color:#ece8df;font:17px/1.55 "IBM Plex Sans",system-ui,"Nirmala UI",sans-serif}main{max-width:760px;margin:auto;padding:40px 20px 72px}
h1{font-size:36px;line-height:1.15;margin:0 0 10px}h2{font-size:20px;margin:0}p{margin:6px 0}.dim,dt,time{color:#9a9da4}article{border-top:1px solid #2a2c31;padding:26px 0}
.head{font-weight:600}.failed .head,.bad{color:#ff5a4d}.passed .head{color:#5ecb8b}.invalid .head,.error .head{color:#e6b450}
dl{background:#f1ede3;color:#1b1b1b;padding:8px 20px 18px;margin:14px 0}dl div{display:grid;grid-template-columns:140px 1fr;gap:12px;padding-top:10px}dt{color:#625e55}dd{margin:0;overflow-wrap:anywhere}
audio{width:100%;margin-top:14px}summary{cursor:pointer;margin-top:10px}ol{list-style:none;padding:0}li{padding:6px 0}@media(max-width:480px){dl div{grid-template-columns:1fr;gap:0}}
</style><main><h1>${count('PASSED')} of ${results.length} tests passed</h1><p class="dim">${esc(about)}</p>
${results.map(one).join('\n')}<p class="dim">Made by Wrong Number. Every caller is an AI voice. The judge can be wrong, and one pass does not prove a bot is reliable, so listen before you decide.</p></main></html>`;
}
