const Tape = (() => {
  const SPC = 3500000, C64C = 985248;
  const SP = { P: 2168, S1: 667, S2: 735, B0: 855, B1: 1710 };
  const CS = 0x30 * 8, CM = 0x42 * 8, CL = 0x56 * 8;
  const enc = new TextEncoder();
  const xor = a => a.reduce((x, v) => x ^ v, 0);

  // ---------- timeline of edges (kind: 0 silence, 1 leader, 2 data) ----------
  function TL() { return { t: 0, times: [], lev: [], kind: [], level: -1, marks: [], pulses: [] }; }
  function half(b, sec, kind) { b.level = b.level > 0 ? -1 : 1; b.times.push(b.t); b.lev.push(b.level); b.kind.push(kind); b.t += sec; }
  function quiet(b, sec) { b.times.push(b.t); b.lev.push(0); b.kind.push(0); b.t += sec; b.level = -1; }
  function close(b) { half(b, 0.0004, 0); }
  function mark(b, label) { b.marks.push({ t: b.t, label }); }

  // ---------- ZX Spectrum ROM SAVE format ----------
  function specProgram(bytes) {
    const body = [0xF5, 0x22];
    for (const v of bytes) { body.push(v); if (v === 0x22) body.push(0x22); }
    body.push(0x22, 0x0D);
    return [0x00, 10, body.length & 255, body.length >> 8, ...body];
  }
  function specBlock(b, block, pilots, tap) {
    for (let i = 0; i < pilots; i++) half(b, SP.P / SPC, 1);
    half(b, SP.S1 / SPC, 1); half(b, SP.S2 / SPC, 1);
    for (const v of block) for (let k = 7; k >= 0; k--) {
      const d = ((v >> k) & 1 ? SP.B1 : SP.B0) / SPC;
      half(b, d, 2); half(b, d, 2);
    }
    close(b);
    tap.push(block.length & 255, block.length >> 8, ...block);
  }
  function encodeSpectrum(text, quick) {
    const prog = specProgram(enc.encode(text));
    const name = [...'qrcode'.padEnd(10)].map(c => c.charCodeAt(0));
    const hdr = [0x00, 0x00, ...name, prog.length & 255, prog.length >> 8, 10, 0, prog.length & 255, prog.length >> 8];
    hdr.push(xor(hdr));
    const dat = [0xFF, ...prog]; dat.push(xor(dat));
    const b = TL(), tap = [];
    quiet(b, 0.3); mark(b, 'header');
    specBlock(b, hdr, quick ? 1600 : 8063, tap);
    mark(b, 'headerDone'); quiet(b, quick ? 0.4 : 1.0); mark(b, 'data');
    specBlock(b, dat, quick ? 800 : 3223, tap);
    mark(b, 'dataDone'); quiet(b, 0.5);
    return { tl: b, tap: new Uint8Array(tap), ext: 'tap', bytes: prog.length, name: 'qrcode', listing: '10 PRINT "' + text.replace(/"/g, '""') + '"' };
  }

  // ---------- Commodore 64 Kernal tape format ----------
  function toPet(s) {
    s = s.replace(/[^\x00-\x7f]/g, c => encodeURIComponent(c));
    return [...s].map(ch => { const c = ch.charCodeAt(0); return c >= 0x61 && c <= 0x7A ? c - 0x20 : c >= 0x41 && c <= 0x5A ? c + 0x80 : c; });
  }
  function fromPet(a) {
    return a.map(c => c >= 0x41 && c <= 0x5A ? c + 0x20 : c >= 0xC1 && c <= 0xDA ? c - 0x80 : c >= 0x61 && c <= 0x7A ? c - 0x20 : c)
      .map(c => String.fromCharCode(c)).join('');
  }
  function c64Pulse(b, cyc, kind, pulses) { const h = cyc / C64C / 2; half(b, h, kind); half(b, h, kind); pulses.push(cyc >> 3); }
  function c64Byte(b, v, p) {
    c64Pulse(b, CL, 2, p); c64Pulse(b, CM, 2, p);
    let par = 1;
    for (let i = 0; i < 9; i++) {
      const bit = i < 8 ? (v >> i) & 1 : par;
      if (i < 8) par ^= bit;
      if (bit) { c64Pulse(b, CM, 2, p); c64Pulse(b, CS, 2, p); } else { c64Pulse(b, CS, 2, p); c64Pulse(b, CM, 2, p); }
    }
  }
  function c64Block(b, data, leader, p) {
    const ck = xor(data);
    for (let i = 0; i < leader; i++) c64Pulse(b, CS, 1, p);
    for (let copy = 0; copy < 2; copy++) {
      for (let s = 9; s >= 1; s--) c64Byte(b, (copy ? 0 : 0x80) | s, p);
      for (const v of data) c64Byte(b, v, p);
      c64Byte(b, ck, p);
      c64Pulse(b, CL, 2, p); c64Pulse(b, CS, 2, p);
      for (let i = 0; i < (copy ? 0x4E : 0x4F); i++) c64Pulse(b, CS, 1, p);
    }
    close(b);
  }
  function encodeC64(text, quick) {
    const pet = toPet(text), start = 0x0801;
    const body = [0x99, 0xC7, 0x28, 0x31, 0x34, 0x29, 0x22, ...pet, 0x22, 0x00];
    const next = start + 4 + body.length;
    const prog = [next & 255, next >> 8, 10, 0, ...body, 0, 0];
    const end = start + prog.length;
    const hdr = [0x01, start & 255, start >> 8, end & 255, end >> 8, ...[...'QRCODE'.padEnd(16)].map(c => c.charCodeAt(0))];
    while (hdr.length < 192) hdr.push(0x20);
    const b = TL(), p = b.pulses;
    quiet(b, 0.3); mark(b, 'header');
    c64Block(b, hdr, quick ? 0x0C00 : 0x6A00, p);
    mark(b, 'headerDone'); quiet(b, 0.35); p.push(0, ...le24(Math.round(0.35 * C64C))); mark(b, 'data');
    c64Block(b, prog, quick ? 0x0600 : 0x1A00, p);
    mark(b, 'dataDone'); quiet(b, 0.5);
    const tap = new Uint8Array(20 + p.length);
    tap.set([...'C64-TAPE-RAW'].map(c => c.charCodeAt(0)), 0); tap[12] = 1;
    tap.set(le32(p.length), 16); tap.set(p, 20);
    return { tl: b, tap, ext: 'tap', bytes: prog.length, name: 'QRCODE', listing: '10 PRINT CHR$(14)"' + fromPet(pet) + '"' };
  }
  const le24 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
  const le32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];

  // ---------- timeline -> samples / WAV ----------
  function render(tl, sr, amp = 0.6) {
    const end = tl.t, out = new Float32Array(Math.ceil(end * sr));
    const { times, lev } = tl;
    for (let i = 0; i < times.length; i++) {
      const s0 = Math.round(times[i] * sr), s1 = Math.min(out.length, Math.round((i + 1 < times.length ? times[i + 1] : end) * sr));
      out.fill(lev[i] * amp, s0, s1);
    }
    return out;
  }
  function wav(samples, sr) {
    const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
    return new Uint8Array(buf);
  }

  // ---------- samples -> edges (streaming Schmitt trigger, sub-sample zero crossing) ----------
  function edgeStream(sr) {
    const a = Math.exp(-2 * Math.PI * 120 / sr), dec = Math.exp(-1 / (sr * 0.008)), pdec = Math.exp(-1 / (sr * 1.5));
    let y = 0, px = 0, env = 0, peak = 0, st = 0, n = 0, run = 0, lastT = -1, lastD = 0, hp = new Float32Array(sr * 4);
    const t = [], dir = [], kind = [];
    return {
      t, dir, kind, get n() { return n; }, get level() { return peak; },
      push(x) {
        if (n + x.length > hp.length) { const nh = new Float32Array(Math.max(hp.length * 2, n + x.length)); nh.set(hp.subarray(0, n)); hp = nh; }
        for (let i = 0; i < x.length; i++, n++) {
          y = a * (y + x[i] - px); px = x[i]; hp[n] = y;
          const m = Math.abs(y); env = Math.max(m, env * dec); peak = Math.max(m, peak * pdec);
          if (n < 2) continue;
          const th = Math.max(0.3 * env, 0.04 * peak, 2e-4);
          const up = st <= 0 && y > th, dn = st >= 0 && y < -th;
          if (!up && !dn) continue;
          let j = n;
          if (up) while (j > 1 && hp[j - 1] > 0) j--; else while (j > 1 && hp[j - 1] < 0) j--;
          const f = hp[j] - hp[j - 1], tt = (f ? (j - 1) + (-hp[j - 1]) / f : j) / sr;
          const d = lastT < 0 ? 1e9 : (tt - lastT) * 1e6;
          run = Math.abs(d - lastD) < 0.15 * lastD ? run + 1 : 0;
          t.push(tt); dir.push(up ? 1 : -1); kind.push(d > 2500 ? 0 : run > 48 ? 1 : 2);
          lastT = tt; lastD = d; st = up ? 1 : -1;
        }
      }
    };
  }
  function edges(x, sr) { const s = edgeStream(sr); s.push(x); return s; }

  // ---------- Spectrum decoder ----------
  function decodeSpectrum(E) {
    const t = E.t, n = Math.max(0, t.length - 1), d = new Float64Array(n);
    for (let i = 0; i < n; i++) d[i] = (t[i + 1] - t[i]) * 1e6;
    const blocks = [], hist = [];
    let i = 0;
    while (i < n) {
      if (d[i] < 380 || d[i] > 950) { i++; continue; }
      let j = i, mean = d[i], sum = 0;
      while (j < n && Math.abs(d[j] - mean) < 0.25 * mean) { sum += d[j]; j++; mean = sum / (j - i); }
      if (j - i < 200 || j + 2 >= n) { i = Math.max(j, i + 1); continue; }
      const sc = mean / (SP.P / SPC * 1e6);
      if (!(d[j] < 0.6 * mean && d[j + 1] < 0.6 * mean)) { i = j; continue; }
      let k = j + 2, cur = 0, nb = 0;
      const bytes = [];
      while (k + 1 < n) {
        const s = (d[k] + d[k + 1]) / sc;
        if (s < 330 || s > 1300) break;
        hist.push(d[k] / sc, d[k + 1] / sc);
        cur = (cur << 1) | (s > 733 ? 1 : 0);
        if (++nb === 8) { bytes.push(cur); cur = 0; nb = 0; }
        k += 2;
      }
      for (let q = i; q < j; q += 8) hist.push(d[q] / sc);
      if (bytes.length >= 2) blocks.push({ bytes, ok: xor(bytes) === 0, t0: t[i], t1: t[k], speed: sc });
      i = k;
    }
    let header = null, data = null;
    for (const b of blocks) {
      if (!b.ok) continue;
      if (b.bytes[0] === 0 && b.bytes.length === 19) header = { b, type: b.bytes[1], name: String.fromCharCode(...b.bytes.slice(2, 12)).trim(), len: b.bytes[12] | b.bytes[13] << 8 };
      else if (b.bytes[0] === 0xFF && !data) data = { b, bytes: b.bytes.slice(1, -1) };
    }
    return { machine: 'spectrum', blocks, header, data, hist, speed: blocks[0]?.speed };
  }

  // ---------- C64 decoder ----------
  function decodeC64(E, pol) {
    const t = E.t.filter((_, i) => E.dir[i] === pol), n = Math.max(0, t.length - 1);
    const tok = new Uint8Array(n), hist = []; // 0 X, 1 S, 2 M, 3 L
    let sc = 1, run = 0, rmean = 0, rsum = 0, speed = null;
    for (let i = 0; i < n; i++) {
      const c = (t[i + 1] - t[i]) * 1e6;
      if (c > 220 && c < 620 && run && Math.abs(c - rmean) < 0.2 * rmean) { run++; rsum += c; rmean = rsum / run; }
      else { run = 1; rsum = c; rmean = c; }
      if (run >= 150) { sc = rmean / (CS / C64C * 1e6); speed = sc; }
      const v = c / sc;
      tok[i] = v < 280 ? 0 : v < 463 ? 1 : v < 617 ? 2 : v < 880 ? 3 : 0;
      if (tok[i] && (i & 3) === 0 || tok[i] > 1) hist.push(v);
    }
    const raw = [];
    let cur = null;
    for (let k = 0; k < n - 1;) {
      if (tok[k] === 3 && tok[k + 1] === 2) {
        let v = 0, par = 0, ok = true, bitc = 0;
        for (let q = 0; q < 9; q++) {
          const a = tok[k + 2 + q * 2], b = tok[k + 3 + q * 2];
          const bit = a === 1 && b === 2 ? 0 : a === 2 && b === 1 ? 1 : -1;
          if (bit < 0) { ok = false; break; }
          if (q < 8) { v |= bit << q; par ^= bit; } else bitc = bit;
        }
        if (ok) {
          if (!cur) cur = { bytes: [], err: 0, t0: t[k] };
          cur.bytes.push(v); if (bitc !== (1 ^ par)) cur.err++;
          k += 20; continue;
        }
        if (cur) cur.err++;
        k += 2; continue;
      }
      if (tok[k] === 3 && tok[k + 1] === 1 && cur) { cur.t1 = t[k + 2]; raw.push(cur); cur = null; k += 2; continue; }
      if (tok[k] === 0 && cur) { cur.t1 = t[k]; cur.err++; raw.push(cur); cur = null; }
      k++;
    }
    const blocks = raw.filter(b => b.bytes.length > 10).map(b => {
      const cd = b.bytes.slice(0, 9), copy = cd[0] === 0x89 ? 1 : cd[0] === 0x09 ? 2 : 0;
      const pay = b.bytes.slice(9, -1), ck = b.bytes[b.bytes.length - 1];
      const cdok = cd.every((v, i) => v === ((copy === 1 ? 0x80 : 0) | (9 - i)));
      return { bytes: pay, copy, ok: !b.err && cdok && xor(pay) === ck, t0: b.t0, t1: b.t1 };
    });
    let header = null, data = null;
    for (const b of blocks) {
      if (!b.ok) continue;
      if (!header && b.bytes.length === 192 && [1, 3].includes(b.bytes[0])) {
        const st = b.bytes[1] | b.bytes[2] << 8, en = b.bytes[3] | b.bytes[4] << 8;
        header = { b, type: b.bytes[0], start: st, len: en - st, name: fromPet(b.bytes.slice(5, 21)).trim() };
      } else if (header && !data && b.bytes.length === header.len) data = { b, bytes: b.bytes };
    }
    return { machine: 'c64', blocks, header, data, hist, speed };
  }

  // ---------- program bytes -> text ----------
  const dec = new TextDecoder();
  function extract(r) {
    if (!r.data) return null;
    const p = r.data.bytes;
    if (r.machine === 'spectrum') {
      const len = p[2] | p[3] << 8, body = p.slice(4, 4 + len);
      if (body[0] === 0xF5 && body[1] === 0x22) {
        let e = body.lastIndexOf(0x22); if (e < 2) e = body.length - 1;
        const out = [];
        for (let i = 2; i < e; i++) { out.push(body[i]); if (body[i] === 0x22 && body[i + 1] === 0x22) i++; }
        return { text: dec.decode(new Uint8Array(out)), basic: true };
      }
    } else {
      const body = p.slice(4, p.indexOf(0, 4));
      let i = 0;
      if (body[i] === 0x99) {
        i++;
        if (body[i] === 0xC7) { while (i < body.length && body[i] !== 0x29) i++; i++; }
        if (body[i] === 0x22) {
          let e = body.lastIndexOf(0x22); if (e <= i) e = body.length;
          return { text: fromPet(body.slice(i + 1, e)), basic: true };
        }
      }
    }
    const printable = p.filter(c => c >= 32 && c < 127).length / p.length > 0.9;
    return { text: printable ? String.fromCharCode(...p) : [...p].map(c => c.toString(16).padStart(2, '0')).join(' '), basic: false };
  }

  function decode(samples, sr) { return decodeEdges(edges(samples, sr)); }
  function decodeEdges(E) {
    const cands = [decodeSpectrum(E), decodeC64(E, 1), decodeC64(E, -1)];
    const score = r => (r.data ? 1000 : 0) + (r.header ? 100 : 0) + r.blocks.filter(b => b.ok).length * 10 + r.blocks.length;
    cands.sort((a, b) => score(b) - score(a));
    const r = cands[0];
    r.result = extract(r);
    r.edges = E;
    return r;
  }

  // ---------- tiny store-only ZIP ----------
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = a => { let c = ~0; for (const v of a) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const parts = [], cen = []; let off = 0;
    for (const f of files) {
      const nm = enc.encode(f.name), c = crc(f.data), sz = f.data.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, c, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true);
      parts.push(new Uint8Array(h.buffer), nm, f.data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint32(16, c, true); ch.setUint32(20, sz, true); ch.setUint32(24, sz, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
      cen.push(new Uint8Array(ch.buffer), nm);
      off += 30 + nm.length + sz;
    }
    const cl = cen.reduce((s, a) => s + a.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cl, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...cen, new Uint8Array(e.buffer)]);
  }

  return { encode: (m, text, quick) => Object.assign(m === 'c64' ? encodeC64(text, quick) : encodeSpectrum(text, quick), { machine: m }), render, wav, decode, decodeEdges, edgeStream, zip, decodeSpectrumEdges: E => { const r = decodeSpectrum(E); r.result = extract(r); return r; }, toPet, fromPet };
})();
if (typeof module !== 'undefined') module.exports = Tape;
