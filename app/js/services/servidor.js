/* Modo servidor (rede interna): login, permissões e dados guardados no servidor da fábrica.
   Aberto pelo arquivo (file://) o sistema continua no modo local de sempre (dados no navegador). */
(function () {
  const P = window.PCP;
  const esc = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const NIVEIS = [
    ['nenhum', 'Não vê'],
    ['ver', 'Só visualiza'],
    ['editar', 'Pode alterar'],
  ];
  // Tela → área de permissão (telas sem área: só leitura, abertas a todos).
  const AREA_DA_TELA = {
    programacao: 'programacao',
    entregas: 'entregas',
    chapas: 'estoque',
    pedidos: 'pedidos',
    importar: 'pedidos',
    indicadores: 'producao',
    'producao-importada': 'producao',
    'metas-peso': 'producao',
    'ao-vivo': 'producao',
    'expedicao-pcp': 'expedicao',
    maquinas: 'maquinas',
  };

  async function api(metodo, caminho, corpo, extra) {
    const h = { 'X-PCP': '1', ...(extra || {}) };
    let body;
    if (corpo !== undefined) {
      body = typeof corpo === 'string' ? corpo : JSON.stringify(corpo);
      h['Content-Type'] = 'application/json; charset=utf-8';
    }
    const r = await fetch(caminho, { method: metodo, headers: h, body, credentials: 'same-origin', cache: 'no-store' });
    let j = null;
    try {
      j = await r.json();
    } catch (e) {
      /* sem corpo */
    }
    if (r.status === 401 && !['api/login', 'api/estado', 'api/autorizar'].includes(caminho)) {
      sessaoExpirada();
    }
    return { ok: r.ok, status: r.status, j: j || {} };
  }
  function aviso(msg) {
    const e = new Error(msg);
    e.pcpAviso = true;
    return e;
  }
  let expirou = false;
  function sessaoExpirada() {
    if (expirou) return;
    expirou = true;
    alert('Sua sessão expirou. Entre de novo.');
    location.reload();
  }

  // ---------- adaptador de dados no servidor (mesma interface do LocalStorageAdapter) ----------
  class ServerAdapter {
    constructor() {
      this.cache = {};
      this.persistente = true;
      this.servidor = true;
    }
    async load(col) {
      const c = this.cache[col],
        r = await api('GET', `api/dados/${col}${c ? '?rev=' + c.rev : ''}`);
      if (!r.ok) throw aviso(r.j.erro || `Falha ao ler ${col} do servidor (${r.status}).`);
      if (r.j.igual && c) return JSON.parse(c.txt);
      const txt = JSON.stringify(r.j.dados || []);
      this.cache[col] = { rev: r.j.rev, txt };
      return JSON.parse(txt);
    }
    async save(col, rows, forcar) {
      const txt = JSON.stringify(rows),
        c = this.cache[col] || { rev: 0 };
      const r = await api('PUT', `api/dados/${col}`, txt, {
        'X-Rev': String(c.rev),
        ...(forcar ? { 'X-Forcar': '1' } : {}),
      });
      if (r.status === 409) {
        delete this.cache[col];
        throw aviso(
          'Outra pessoa alterou estes dados no mesmo instante. A tela foi atualizada; confira e refaça a última ação.'
        );
      }
      if (r.status === 403) throw aviso(r.j.erro || 'Você só tem permissão para visualizar.');
      if (!r.ok) throw aviso(r.j.erro || `Falha ao gravar no servidor (${r.status}).`);
      this.cache[col] = { rev: r.j.rev, txt };
    }
    async dump() {
      const o = {};
      for (const c of Object.keys(P.schema.collections)) o[c] = await this.load(c);
      return o;
    }
    async restore(o) {
      for (const c of Object.keys(P.schema.collections)) await this.save(c, Array.isArray(o[c]) ? o[c] : [], true);
    }
    async revs() {
      const r = await api('GET', 'api/revs');
      return r.ok ? r.j : null;
    }
  }

  // ---------- permissões ----------
  const auth = {
    modo: 'local',
    usuario: null,
    areas: [],
    nivel(area) {
      if (this.modo !== 'servidor' || !area) return 'editar';
      if (this.usuario.admin) return 'editar';
      return (this.usuario.permissoes || {})[area] || 'ver';
    },
    pode(area) {
      return this.nivel(area) === 'editar';
    },
    podeTela(tela) {
      if (this.modo !== 'servidor') return true;
      if (['sistema', 'usuarios'].includes(tela)) return !!this.usuario.admin;
      return this.nivel(AREA_DA_TELA[tela]) !== 'nenhum';
    },
    editaTela(tela) {
      if (this.modo !== 'servidor') return true;
      if (['sistema', 'usuarios'].includes(tela)) return !!this.usuario.admin;
      const a = AREA_DA_TELA[tela];
      return a ? this.pode(a) : this.usuario.admin || Object.values(this.usuario.permissoes || {}).includes('editar');
    },
    podeGravar(col) {
      if (this.modo !== 'servidor' || this.usuario.admin) return true;
      if (col === 'historico') return Object.values(this.usuario.permissoes || {}).includes('editar');
      return this.areas.some((a) => this.pode(a.id) && a.colecoes.includes(col));
    },
    NIVEIS,
    AREA_DA_TELA,
    api,
  };
  P.auth = auth;

  // ---------- telas de entrada ----------
  function telaCheia(html) {
    document.body.innerHTML = `<div class="lg-wrap"><div class="lg-card"><div class="brand"><span class="flute" aria-hidden="true"></span><b>PCP Embalagens</b></div>${html}</div></div>`;
  }
  function formEntrada(primeiro) {
    telaCheia(
      primeiro
        ? `<h1>Criar o administrador</h1><p class="mut">Primeiro acesso a este servidor. Este usuário terá acesso total e vai liberar o acesso dos demais.</p>
        <form id="lg"><label>Nome<input name="nome" required autocomplete="name"></label><label>Usuário (sem espaço e sem acento)<input name="usuario" required autocomplete="username" pattern="[a-zA-Z0-9._\\-]{2,30}"></label><label>Senha (mínimo 6)<input name="senha" type="password" required minlength="6" autocomplete="new-password"></label><label>Repita a senha<input name="senha2" type="password" required minlength="6" autocomplete="new-password"></label><div id="lgErr"></div><button class="primary">Criar e entrar</button></form>`
        : `<h1>Entrar</h1><form id="lg"><label>Usuário<input name="usuario" required autocomplete="username" autofocus></label><label>Senha<input name="senha" type="password" required autocomplete="current-password"></label><div id="lgErr"></div><button class="primary">Entrar</button></form><p class="mut">Esqueceu a senha? Peça ao administrador para criar uma nova.</p>`
    );
    const f = document.getElementById('lg');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const err = document.getElementById('lgErr');
      err.innerHTML = '';
      if (primeiro && f.senha.value !== f.senha2.value) {
        err.innerHTML = '<div class="errbox">As senhas não conferem.</div>';
        return;
      }
      f.querySelector('button').disabled = true;
      const r = await api(
        'POST',
        primeiro ? 'api/primeiro-admin' : 'api/login',
        primeiro
          ? { nome: f.nome.value.trim(), usuario: f.usuario.value.trim().toLowerCase(), senha: f.senha.value }
          : { usuario: f.usuario.value.trim().toLowerCase(), senha: f.senha.value }
      );
      if (r.ok) return location.reload();
      f.querySelector('button').disabled = false;
      err.innerHTML = `<div class="errbox">${esc(r.j.erro || 'Não foi possível entrar.')}</div>`;
    };
  }
  function trocarSenha(obrigatorio) {
    const html = `<h1>${obrigatorio ? 'Crie sua senha' : 'Trocar minha senha'}</h1>${obrigatorio ? '<p class="mut">O administrador criou uma senha provisória. Escolha uma senha só sua para continuar.</p>' : ''}<form id="ts"><label>Senha atual${obrigatorio ? ' (a provisória)' : ''}<input name="atual" type="password" required autocomplete="current-password"></label><label>Nova senha (mínimo 6)<input name="nova" type="password" required minlength="6" autocomplete="new-password"></label><label>Repita a nova senha<input name="nova2" type="password" required minlength="6" autocomplete="new-password"></label><div id="tsErr"></div><div class="actions">${obrigatorio ? '' : '<button type="button" class="ghost" id="tsX">Cancelar</button>'}<button class="primary">Salvar</button></div></form>`;
    if (obrigatorio) telaCheia(html);
    else P.ui.open(`<div class="dlg">${html}</div>`);
    const f = document.getElementById('ts'),
      x = document.getElementById('tsX');
    if (x) x.onclick = () => P.ui.close();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const err = document.getElementById('tsErr');
      if (f.nova.value !== f.nova2.value) {
        err.innerHTML = '<div class="errbox">As senhas não conferem.</div>';
        return;
      }
      const r = await api('POST', 'api/minha-senha', { atual: f.atual.value, nova: f.nova.value });
      if (!r.ok) {
        err.innerHTML = `<div class="errbox">${esc(r.j.erro || 'Erro')}</div>`;
        return;
      }
      if (obrigatorio) location.reload();
      else {
        P.ui.close();
        P.ui.toast('Senha alterada.');
      }
    };
  }

  // Chamado pelo app.js antes de qualquer leitura de dados. Retorna false quando a tela de login foi mostrada.
  auth.iniciar = async function () {
    if (!/^https?:$/.test(location.protocol)) return true; // aberto pelo arquivo: modo local
    let r;
    try {
      r = await api('GET', 'api/estado');
    } catch (e) {
      return true;
    }
    if (!r.ok || r.j.modo !== 'servidor') return true; // servido por outro programa: modo local
    this.modo = 'servidor';
    this.areas = r.j.areas || [];
    P.storage = new ServerAdapter();
    if (!r.j.configurado) {
      formEntrada(true);
      return false;
    }
    if (!r.j.usuario) {
      formEntrada(false);
      return false;
    }
    this.usuario = r.j.usuario;
    if (this.usuario.trocarSenha) {
      trocarSenha(true);
      return false;
    }
    P.session.usuario = () => this.usuario.nome || this.usuario.usuario;
    P.session.setUsuario = () => {};
    addEventListener('unhandledrejection', (ev) => {
      if (ev.reason && ev.reason.pcpAviso) {
        ev.preventDefault();
        P.ui.toast(ev.reason.message, 'err');
        if (/Outra pessoa/.test(ev.reason.message)) setTimeout(() => P.app.refresh(), 300);
      }
    });
    vigiar();
    return true;
  };
  auth.sair = async () => {
    await api('POST', 'api/sair', {});
    location.reload();
  };
  auth.trocarSenha = () => trocarSenha(false);

  // Avisa quando outra pessoa alterou dados (sem recarregar sozinho no meio de uma edição).
  function vigiar() {
    setInterval(async () => {
      if (document.hidden) return;
      const st = P.storage,
        rv = await st.revs().catch(() => null);
      if (!rv) return;
      const mudou = Object.keys(st.cache).filter(
        (c) => c !== 'historico' && rv[c] != null && rv[c] !== st.cache[c].rev
      );
      let b = document.getElementById('srvAviso');
      if (!mudou.length) {
        if (b) b.remove();
        return;
      }
      const ocupado = document.querySelector('dialog[open]') || document.querySelector('.arr');
      if (!ocupado && document.getElementById('view') && !b) {
        b = document.createElement('div');
        b.id = 'srvAviso';
        b.className = 'srv-aviso';
        b.innerHTML = 'Outra pessoa alterou dados. <button class="primary">Atualizar a tela</button>';
        b.querySelector('button').onclick = () => {
          b.remove();
          P.app.refresh();
        };
        document.body.appendChild(b);
      }
    }, 20000);
  }
  P.ServerAdapter = ServerAdapter;
})();
