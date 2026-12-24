const Tape = require('../src/codec.js');
const texts = ['https://en.wikipedia.org/wiki/ZX_Spectrum', 'HTTPS://Example.COM/a"b?q=Ünïcode✓&x=1', 'WIFI:S:Home;T:WPA;P:secret;;'];
function resample(x, from, to, speed = 1) {
  const n = Math.floor(x.length * to / from / speed), y = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = i * from * speed / to, k = Math.floor(p), f = p - k; y[i] = (x[k] || 0) * (1 - f) + (x[k + 1] || 0) * f; }
  return y;
}
function degrade(x, sr) {
  const y = new Float32Array(x.length); let lp = 0, hp = 0, px = 0;
  const a = Math.exp(-2 * Math.PI * 4000 / sr), b = Math.exp(-2 * Math.PI * 300 / sr);
  for (let i = 0; i < x.length; i++) {
    lp = a * lp + (1 - a) * x[i]; hp = b * (hp + lp - px); px = lp;
    y[i] = -0.3 * hp + (Math.random() - 0.5) * 0.04 + 0.05;
  }
  return y;
}
let fails = 0;
for (const m of ['spectrum', 'c64']) for (const quick of [true, false]) for (const text of texts) {
  const e = Tape.encode(m, text, quick);
  const s = Tape.render(e.tl, 44100);
  const variants = {
    clean: [s, 44100],
    r48_speed3: [resample(s, 44100, 48000, 1.03), 48000],
    degraded: [degrade(resample(s, 44100, 22050, 0.97), 22050), 22050],
  };
  for (const [k, [x, sr]] of Object.entries(variants)) {
    const r = Tape.decode(x, sr);
    let want = text;
    if (m === 'c64') want = text.replace(/[^\x00-\x7f]/g, c => encodeURIComponent(c));
    const ok = r.machine === m && r.result && r.result.text === want;
    if (!ok) fails++;
    console.log(ok ? 'OK  ' : 'FAIL', m, quick ? 'quick' : 'full ', k.padEnd(11), (e.tl.t).toFixed(1) + 's', r.machine, r.header?.name, r.blocks.map(b => b.ok ? '+' : '-').join(''), ok ? '' : JSON.stringify(r.result?.text));
  }
}
console.log('fails', fails);
// streaming in 4096 chunks with noise lead-in, simulating a mic
{
  const e = Tape.encode('spectrum', 'https://example.com/Live', true), s = Tape.render(e.tl, 48000);
  const x = new Float32Array(s.length + 48000); for (let i = 0; i < x.length; i++) x[i] = (Math.random() - .5) * 0.01 + (i >= 48000 ? s[i - 48000] * 0.2 : 0);
  const es = Tape.edgeStream(48000); let got = null;
  for (let o = 0; o < x.length; o += 4096) { es.push(x.subarray(o, o + 4096)); if (o % (4096 * 8) === 0) { const r = Tape.decodeEdges({ t: es.t, dir: es.dir }); if (r.result && !got) got = [o / 48000, r.result.text]; } }
  const r = Tape.decodeEdges({ t: es.t, dir: es.dir });
  console.log('stream', r.result && r.result.text, 'first success at', got && got[0].toFixed(1) + 's of', (x.length / 48000).toFixed(1));
}
