/* Camada de armazenamento. Interface assíncrona: load(col) -> array; save(col, array).
   Para migrar para API/banco, crie outro adaptador com a mesma interface e troque P.storage. */
(function () {
  const P = window.PCP,
    PREFIX = 'pcp.fabrica.v1.';
  class LocalStorageAdapter {
    constructor() {
      this.mem = {};
      this.persistente = this.testar();
    } // persistente=false: dados só em memória (somem ao fechar a aba)
    testar() {
      try {
        const k = PREFIX + '__teste';
        localStorage.setItem(k, '1');
        localStorage.removeItem(k);
        return true;
      } catch (e) {
        console.warn('localStorage indisponível:', e.message);
        return false;
      }
    }
    async load(col) {
      try {
        return JSON.parse((this.persistente ? localStorage.getItem(PREFIX + col) : this.mem[col]) || '[]');
      } catch (e) {
        console.error(e);
        return [];
      }
    }
    async save(col, rows) {
      const s = JSON.stringify(rows);
      if (this.persistente) localStorage.setItem(PREFIX + col, s);
      else this.mem[col] = s;
    }
    async dump() {
      const o = {};
      for (const c of Object.keys(P.schema.collections)) o[c] = await this.load(c);
      return o;
    }
    // Restauração completa: coleções ausentes em backups antigos voltam vazias,
    // evitando misturar registros novos com um backup anterior.
    async restore(o) {
      for (const c of Object.keys(P.schema.collections)) await this.save(c, Array.isArray(o[c]) ? o[c] : []);
    }
  }
  P.LocalStorageAdapter = LocalStorageAdapter;
  P.storage = new LocalStorageAdapter();
})();
