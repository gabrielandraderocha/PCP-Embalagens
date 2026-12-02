/* Repositório genérico: versionamento, exclusão lógica (nada é apagado) e histórico automático. */
(function () {
  const P = window.PCP,
    META = ['id', 'versao', 'ativo', 'criadoEm', 'atualizadoEm'];
  P.repo = function (col) {
    const def = P.schema.collections[col],
      norm = (r) => (def.normalize ? def.normalize(r) : r);
    const S = () => P.storage,
      same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    const diff = (before, after) =>
      Object.keys(after)
        .filter((k) => (!META.includes(k) || k === 'ativo') && !same(before[k], after[k]))
        .map((k) => ({ campo: k, de: before[k] ?? null, para: after[k] ?? null }));
    return {
      async list({ inativos = false } = {}) {
        const a = await S().load(col);
        return inativos ? a : a.filter((r) => r.ativo !== false);
      },
      async get(id) {
        return (await S().load(col)).find((r) => r.id === id) || null;
      },
      async create(data, { motivo = '' } = {}) {
        const a = await S().load(col),
          now = P.util.nowISO();
        const r = norm({
          ...data,
          id: data.id || P.util.uid(col.slice(0, 3)),
          versao: 1,
          ativo: true,
          criadoEm: now,
          atualizadoEm: now,
        });
        if (def.guard) def.guard(null, r, { acao: 'criado', motivo });
        a.push(r);
        await S().save(col, a);
        await P.history.log({ entidade: col, registroId: r.id, rotulo: def.label(r), acao: 'criado', motivo });
        return r;
      },
      async update(id, patch, { motivo = '', acao = 'alterado' } = {}) {
        const a = await S().load(col),
          i = a.findIndex((r) => r.id === id);
        if (i < 0) throw new Error('Registro não encontrado.');
        const before = a[i],
          after = norm({ ...before, ...patch }),
          campos = diff(before, after);
        if (!campos.length) return before;
        if (def.guard) def.guard(before, after, { acao, motivo });
        a[i] = { ...after, versao: (before.versao || 1) + 1, atualizadoEm: P.util.nowISO() };
        await S().save(col, a);
        await P.history.log({ entidade: col, registroId: id, rotulo: def.label(a[i]), acao, campos, motivo });
        return a[i];
      },
      // Importação em lote: grava uma vez e registra o histórico de cada linha. items: [{data, id?}]
      async importMany(items, { motivo = '' } = {}) {
        const a = await S().load(col),
          now = P.util.nowISO(),
          log = [];
        for (const { data, id } of items) {
          const i = id ? a.findIndex((r) => r.id === id) : -1;
          if (i >= 0) {
            const before = a[i],
              after = norm({ ...before, ...data }),
              campos = diff(before, after);
            if (campos.length && def.guard) def.guard(before, after, { acao: 'importação', motivo });
            if (campos.length) {
              a[i] = { ...after, versao: (before.versao || 1) + 1, atualizadoEm: now };
              log.push({
                entidade: col,
                registroId: before.id,
                rotulo: def.label(a[i]),
                acao: 'atualizado (importação)',
                campos,
                motivo,
              });
            }
          } else {
            const r = norm({
              ...data,
              id: P.util.uid(col.slice(0, 3)),
              versao: 1,
              ativo: true,
              criadoEm: now,
              atualizadoEm: now,
            });
            if (def.guard) def.guard(null, r, { acao: 'importação', motivo });
            a.push(r);
            log.push({ entidade: col, registroId: r.id, rotulo: def.label(r), acao: 'criado (importação)', motivo });
          }
        }
        await S().save(col, a);
        await P.history.logMany(log);
        return log.length;
      },
    };
  };
})();
