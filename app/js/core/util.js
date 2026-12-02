(function () {
  const P = (window.PCP = window.PCP || {});
  const pad = (n) => String(n).padStart(2, '0');
  const U = (P.util = {
    uid: (p = 'id') => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    norm: (s) =>
      String(s ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()
        .replace(/\s+/g, ' '),
    esc: (s) =>
      String(s ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
      ),
    nowISO: () => new Date().toISOString(),
    isoDate: (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    today: () => U.isoDate(new Date()),
    fmtDate: (iso) => (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split('-').reverse().join('/') : ''),
    fmtDateTime: (iso) => {
      const d = new Date(iso);
      return isNaN(d)
        ? ''
        : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    },
    fmtNum: (n) => (n == null || n === '' ? '' : Number(n).toLocaleString('pt-BR')),
    // Retorna 'AAAA-MM-DD', null (vazio) ou false (inválido).
    parseDate(v) {
      if (v === '' || v == null) return null;
      if (v instanceof Date) return isNaN(v) ? false : U.isoDate(new Date(v.getTime() + 12 * 3600e3)); // +12h: absorve deslocamento de fuso do SheetJS
      if (typeof v === 'number') {
        if (v < 1 || v > 80000) return false;
        const d = new Date(Math.round((v - 25569) * 864e5));
        return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
      }
      const s = String(v).trim();
      let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2}|\d{4})$/),
        y,
        mo,
        d;
      if (m) {
        d = +m[1];
        mo = +m[2];
        y = +m[3];
        if (y < 100) y += 2000;
      } else if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) {
        y = +m[1];
        mo = +m[2];
        d = +m[3];
      } else return false;
      const t = new Date(y, mo - 1, d);
      return t.getFullYear() === y && t.getMonth() === mo - 1 && t.getDate() === d
        ? `${y}-${pad(mo)}-${pad(d)}`
        : false;
    },
    // Retorna número, null (vazio) ou false (inválido). Aceita "5.000" e "1.234,5".
    num(v) {
      if (v === '' || v == null) return null;
      if (typeof v === 'number') return isFinite(v) ? v : false;
      let s = String(v).trim().replace(/\s/g, '');
      if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
      else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
      const n = Number(s);
      return s !== '' && isFinite(n) ? n : false;
    },
    hue: (s) => {
      let h = 0;
      for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360;
      return h;
    },
    download(blob, name) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
  });
})();
