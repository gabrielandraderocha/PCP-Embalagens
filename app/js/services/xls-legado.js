/* Leitor mínimo offline de XLS BIFF8, para exportações legadas do programa de produção.
   Não processa macros, fórmulas nem arquivos externos: extrai somente células de dados. */
(function () {
  const P = (window.PCP = window.PCP || {});
  const DE = (a) => new DataView(a.buffer, a.byteOffset, a.byteLength);
  const U16 = (v, i) => v.getUint16(i, true),
    U32 = (v, i) => v.getUint32(i, true);
  const decode = (bytes, unicode) => {
    if (unicode) {
      const chars = [];
      for (let i = 0; i + 1 < bytes.length; i += 2) chars.push(String.fromCharCode(bytes[i] | (bytes[i + 1] << 8)));
      return chars.join('');
    }
    try {
      return new TextDecoder('windows-1252').decode(bytes);
    } catch (e) {
      return Array.from(bytes, (x) => String.fromCharCode(x)).join('');
    }
  };
  function workbook(buf) {
    const bytes = new Uint8Array(buf),
      v = DE(bytes);
    if (bytes.length < 512 || U32(v, 0) !== 0xe011cfd0 || U32(v, 4) !== 0xe11ab1a1)
      throw Error('O arquivo não é um XLS antigo válido.');
    const sectorSize = 2 ** U16(v, 30),
      miniSize = 2 ** U16(v, 32),
      limit = U32(v, 56);
    if (![512, 4096].includes(sectorSize) || miniSize !== 64) throw Error('Formato OLE não suportado.');
    const sector = (id) => {
      const start = 512 + id * sectorSize;
      if (start < 0 || start + sectorSize > bytes.length) throw Error('Setor XLS fora do arquivo.');
      return bytes.subarray(start, start + sectorSize);
    };
    const fatIds = [];
    for (let i = 0; i < 109; i++) {
      const id = U32(v, 76 + 4 * i);
      if (id < 0xfffffffc) fatIds.push(id);
    }
    let next = U32(v, 68),
      left = U32(v, 72);
    while (next < 0xfffffffc && left-- > 0) {
      const b = sector(next),
        w = DE(b);
      for (let i = 0; i < sectorSize - 4; i += 4) {
        const id = U32(w, i);
        if (id < 0xfffffffc) fatIds.push(id);
      }
      next = U32(w, sectorSize - 4);
    }
    const FAT = [];
    for (const id of fatIds.slice(0, U32(v, 44))) {
      const b = sector(id),
        w = DE(b);
      for (let i = 0; i < sectorSize; i += 4) FAT.push(U32(w, i));
    }
    const follow = (id, table) => {
      const out = [],
        seen = new Set();
      while (id < 0xfffffffc && !seen.has(id) && id < table.length && out.length < 100000) {
        seen.add(id);
        out.push(id);
        id = table[id];
      }
      return out;
    };
    const stream = (id, length) => {
      const ids = follow(id, FAT),
        out = new Uint8Array(Math.min(ids.length * sectorSize, length)),
        count = out.length;
      let off = 0;
      for (const k of ids) {
        if (off >= count) break;
        const b = sector(k),
          n = Math.min(b.length, count - off);
        out.set(b.subarray(0, n), off);
        off += n;
      }
      return out;
    };
    const directory = stream(U32(v, 48), 1e7),
      entries = [];
    for (let off = 0; off + 128 <= directory.length; off += 128) {
      const b = directory.subarray(off, off + 128),
        w = DE(b),
        n = Math.min(64, U16(w, 64));
      if (n < 2) continue;
      entries.push({ name: decode(b.subarray(0, n - 2), true), type: b[66], first: U32(w, 116), size: U32(w, 120) });
    }
    const root = entries.find((e) => e.type === 5),
      book = entries.find((e) => e.name === 'Workbook' || e.name === 'Book');
    if (!root || !book) throw Error('Planilha XLS sem Workbook reconhecível.');
    let data;
    if (book.size >= limit) data = stream(book.first, book.size);
    else {
      const minifat = [],
        miniIds = follow(U32(v, 60), FAT).slice(0, U32(v, 64));
      for (const id of miniIds) {
        const w = DE(sector(id));
        for (let j = 0; j < sectorSize; j += 4) minifat.push(U32(w, j));
      }
      const rootData = stream(root.first, root.size);
      data = new Uint8Array(book.size);
      let at = 0;
      for (const k of follow(book.first, minifat)) {
        if (at >= book.size) break;
        const b = rootData.subarray(k * miniSize, (k + 1) * miniSize);
        data.set(b.subarray(0, Math.min(b.length, book.size - at)), at);
        at += b.length;
      }
    }
    return data;
  }
  function read(buf) {
    const bytes = workbook(buf),
      v = DE(bytes),
      recs = [];
    for (let off = 0; off + 4 <= bytes.length; ) {
      const id = U16(v, off),
        len = U16(v, off + 2);
      if (off + 4 + len > bytes.length) break;
      recs.push({ id, b: bytes.subarray(off + 4, off + 4 + len) });
      off += 4 + len;
    }
    let strings = [];
    for (let j = 0; j < recs.length; j++)
      if (recs[j].id === 0xfc) {
        // Nas exportações da fábrica, SST é BIFF8 com cadeias tipicamente inteiras.
        // Caso uma string atravesse CONTINUE, preferir SheetJS se disponível.
        const chunks = [recs[j].b.subarray(8)];
        while (recs[j + 1]?.id === 0x3c) chunks.push(recs[++j].b);
        const size = chunks.reduce((n, b) => n + b.length, 0),
          data = new Uint8Array(size);
        let at = 0;
        for (const b of chunks) {
          data.set(b, at);
          at += b.length;
        }
        const w = DE(data),
          count = U32(DE(recs[j - chunks.length + 1].b), 4);
        let pos = 0;
        for (let i = 0; i < count && pos + 3 <= size; i++) {
          const n = U16(w, pos),
            flags = data[pos + 2];
          pos += 3;
          let rich = 0,
            extra = 0;
          if (flags & 8) {
            rich = U16(w, pos);
            pos += 2;
          }
          if (flags & 4) {
            extra = U32(w, pos);
            pos += 4;
          }
          const len = n * (flags & 1 ? 2 : 1);
          if (pos + len > size) throw Error('String de XLS dividida entre blocos; abra o arquivo com SheetJS.');
          strings.push(decode(data.subarray(pos, pos + len), Boolean(flags & 1)));
          pos += len + 4 * rich + extra;
        }
        break;
      }
    const rows = [];
    const put = (r, c, x) => {
      if (r > 300000 || c > 300) throw Error('Arquivo XLS excedeu limites de segurança.');
      if (!rows[r]) rows[r] = [];
      rows[r][c] = x;
    };
    const rk = (x) => {
      const val = x & 2 ? (x | 0) >> 2 : new DataView(new Uint32Array([0, x & 0xfffffffc]).buffer).getFloat64(0, true);
      return x & 1 ? val / 100 : val;
    };
    let started = false,
      finished = false;
    for (const { id, b } of recs) {
      const w = DE(b);
      if (id === 0x809) {
        if (b.length >= 4 && U16(w, 2) === 0x10) {
          started = true;
          finished = false;
        } else if (started) finished = true;
        continue;
      }
      if (id === 0x0a && started) {
        finished = true;
        continue;
      }
      if (!started || finished) continue;
      if (id === 0xfd && b.length >= 10) {
        const si = U32(w, 6);
        put(U16(w, 0), U16(w, 2), strings[si] ?? '');
      } else if (id === 0x203 && b.length >= 14) put(U16(w, 0), U16(w, 2), w.getFloat64(6, true));
      else if (id === 0x27e && b.length >= 10) put(U16(w, 0), U16(w, 2), rk(U32(w, 6)));
      else if (id === 0xbd && b.length >= 12) {
        const r = U16(w, 0),
          col = U16(w, 2),
          end = U16(w, b.length - 2);
        for (let c = col; c <= end; c++) put(r, c, rk(U32(w, 4 + (c - col) * 6 + 2)));
      } else if (id === 0x4 && b.length >= 8) {
        const n = U16(w, 6);
        put(U16(w, 0), U16(w, 2), decode(b.subarray(8, 8 + n), false));
      } else if (id === 0x205 && b.length >= 8) put(U16(w, 0), U16(w, 2), b[6] !== 0);
    }
    if (!rows.length) throw Error('Não encontrei dados na primeira aba do XLS.');
    return rows.map((r) => r || []);
  }
  P.xlsLegado = { read };
})();
