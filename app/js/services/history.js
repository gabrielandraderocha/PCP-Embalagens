/* Histórico de alterações (somente inclusão — nunca editado nem apagado). */
(function () {
  const P = window.PCP;
  const ls = (f) => {
    try {
      return f();
    } catch (e) {
      return null;
    }
  }; // localStorage pode ser negado (content://, modo privado)
  P.session = {
    usuario: () => ls(() => localStorage.getItem('pcp.usuario')) || 'PCP (TESTE)',
    setUsuario: (n) => ls(() => localStorage.setItem('pcp.usuario', n)),
  };
  P.history = {
    async log(e) {
      return P.history.logMany([e]);
    },
    async logMany(entries) {
      if (!entries.length) return;
      const all = await P.storage.load('historico'),
        ts = P.util.nowISO(),
        usuario = P.session.usuario();
      entries.forEach((e) => all.push({ id: P.util.uid('his'), ts, usuario, campos: [], motivo: '', ...e }));
      await P.storage.save('historico', all);
    },
    async list() {
      return (await P.storage.load('historico')).sort((a, b) => (a.ts < b.ts ? 1 : -1));
    },
    short(v) {
      const s = v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);
      return s.length > 70 ? s.slice(0, 67) + '…' : s;
    },
  };
})();
