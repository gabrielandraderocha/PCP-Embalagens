/* Estoque de chapas: entrada de carga, saldo por lote, encaixe (qual lote serve para a OF), cobertura dos pedidos e baixa.
   Coleção "chapas": um registro por lote, com reservas para OFs e histórico de movimentos. Feito para usar também no celular. */
(function () {
  const P = window.PCP,
    U = P.util,
    esc = U.esc,
    COL = 'chapas';
  const TIPOS = ['B2E40', 'B2E50', 'C2E34', 'C2E50', 'BC48', 'BC60', 'B3E35'];
  // O estoque de chapas não usa mais o MDMBox (o saldo vem do inventário e das entradas/saídas daqui). Para religar: true.
  const USAR_MDMBOX = false;
  const st = { aba: 'estoque', tipo: '', busca: '', zerados: false, of: '', risco: null };
  const G = () => P.programacao;
  const pode = () => !P.auth || P.auth.podeGravar(COL);
  const n = (v) => U.fmtNum(Math.round(v || 0));
  let ctx = null;

  // ---------- regras ----------
  const reservado = (l) => (l.reservas || []).reduce((s, r) => s + (r.qtd || 0), 0);
  const reservaTotal = (l) => (USAR_MDMBOX ? Math.max(reservado(l), (l.mdm && l.mdm.reserva) || 0) : reservado(l));
  const livre = (l) => Math.max(0, (l.quantidade || 0) - reservaTotal(l));
  const MDM = () => P.mdmboxChapas;
  const ehMdm = (l) => USAR_MDMBOX && l.origem === 'MDMBOX';
  const papel = (l) => l.papelao || l.tipo || '';
  const aReceber = (l) => (USAR_MDMBOX && l.mdm && l.mdm.aReceber) || 0;
  const vincos = (l) => (l.mdm && Array.isArray(l.mdm.vincos) && l.mdm.vincos.length ? l.mdm.vincos.join(' × ') : '');
  function tipoDoProduto(prod) {
    const m = String(prod || '')
      .toUpperCase()
      .match(/\b((?:BC|B|C)\d?E\d{2}|BC\d{2})\b/);
    return m ? m[1] : '';
  }
  // Risco (chapa de uma peça) da OF: lado curto × lado comprido, em mm.
  function riscoDaOF(o) {
    if (!G()) return null;
    const c = G().chapa(o);
    if (!c) return null;
    return { w: Math.min(c.L, c.W), l: Math.max(c.L, c.W), partes: c.partes, tipo: tipoDoProduto(o.produto) };
  }
  // Encaixe de um lote num risco: posição normal ou girando o lote, sobra e quantas peças saem de cada chapa.
  function encaixe(l, r) {
    const a = +l.largura,
      b = +l.comprimento,
      normal = a >= r.w && b >= r.l,
      gira = b >= r.w && a >= r.l;
    if (!normal && !gira) return null;
    const pos = normal ? { sw: a - r.w, sl: b - r.l, girou: false } : { sw: b - r.w, sl: a - r.l, girou: true };
    const rende = Math.max(Math.floor(a / r.w) * Math.floor(b / r.l), Math.floor(a / r.l) * Math.floor(b / r.w)) || 1;
    return { ...pos, exato: pos.sw === 0 && pos.sl === 0, rende, perda: 1 - (rende * r.w * r.l) / (a * b) };
  }
  const m2 = (l) => (((+l.largura || 0) * (+l.comprimento || 0)) / 1e6) * (l.quantidade || 0);
  const GRAM = { B: 0.339, C: 0.412, BC: 0.514 };
  const kgLote = (l) => {
    if (+l.gramatura > 0) return (m2(l) * l.gramatura) / 1000;
    const t = String(l.tipo || '').toUpperCase(),
      g = t.startsWith('BC') ? GRAM.BC : t.startsWith('C') ? GRAM.C : GRAM.B;
    return m2(l) * g;
  };
  const t1 = (kg) => (kg / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 });

  async function carregar() {
    const [lotes, pedidos] = await Promise.all([P.repo(COL).list(), P.repo('pedidos').list()]);
    ctx = {
      lotes: lotes.filter((l) => l.ativo !== false),
      pedidos,
      ped: new Map(pedidos.map((o) => [o.id, o])),
      sync: USAR_MDMBOX && MDM() ? await MDM().status() : null,
      inv: P.inventarioChapas ? await P.inventarioChapas.aberto() : null,
    };
  }
  const ativos = () => ctx.pedidos.filter((o) => o.ativo !== false && !['Concluído', 'Cancelado'].includes(o.status));
  const necessidade = (o, r, rende = 1) => {
    const rest = Math.max(0, (o.qtdSolicitada || 0) - (o.qtdProduzida || 0));
    return Math.ceil((rest * (r.partes || 1)) / Math.max(1, rende));
  };

  // Movimento no lote (entrada, saída, ajuste, reserva) com histórico.
  async function mover(lote, mud, mov, motivo) {
    const atual = await P.repo(COL).get(lote.id),
      movs = [...(atual.movimentos || []), { em: U.nowISO(), usuario: P.session.usuario(), ...mov }];
    return P.repo(COL).update(lote.id, { ...mud, movimentos: movs }, { motivo });
  }
  async function baixar(lote, qtd, o, obs, origem) {
    const reservas = (lote.reservas || []).map((r) => ({ ...r }));
    let resto = qtd;
    if (o)
      for (const r of reservas)
        if (r.pedidoId === o.id && resto > 0) {
          const t = Math.min(r.qtd, resto);
          r.qtd -= t;
          resto -= t;
        }
    return mover(
      lote,
      { quantidade: Math.max(0, (lote.quantidade || 0) - qtd), reservas: reservas.filter((r) => r.qtd > 0) },
      {
        tipo: 'SAIDA',
        qtd,
        pedidoId: o ? o.id : null,
        numeroOF: o ? o.numeroOF || '' : '',
        obs: obs || '',
        origem: origem || 'estoque',
      },
      `Saída de ${qtd} chapas ${lote.tipo} ${lote.largura}×${lote.comprimento}${o ? ' para a OF ' + (o.numeroOF || o.numero) : ''}`
    );
  }
  P.chapas = {
    encaixe,
    riscoDaOF,
    livre,
    baixar,
    carregar: async () => {
      await carregar();
      return ctx;
    },
  };

  // ---------- telas ----------
  async function render(root) {
    await carregar();
    const abas = [
      ['estoque', 'Estoque'],
      ...(USAR_MDMBOX ? [['receber', 'A receber']] : []),
      ['inventario', 'Inventário'],
      ['entrada', 'Entrada'],
      ['encaixe', 'Encaixe'],
      ['pedidos', 'Pedidos'],
    ];
    if (st.aba === 'receber' && !USAR_MDMBOX) st.aba = 'estoque';
    root.innerHTML = `<div class="ch-top"><div><small class="mut">Armazém</small><h1>Chapas</h1></div><div class="ch-abas" role="tablist">${abas.map(([k, l]) => `<button data-aba="${k}" class="${st.aba === k ? 'on' : ''}">${l}</button>`).join('')}</div></div><div id="chBody"></div>`;
    root.querySelectorAll('[data-aba]').forEach(
      (b) =>
        (b.onclick = () => {
          st.aba = b.dataset.aba;
          render(root);
        })
    );
    const body = root.querySelector('#chBody');
    ({
      estoque: telaEstoque,
      receber: telaReceber,
      inventario: telaInventario,
      entrada: telaEntrada,
      encaixe: telaEncaixe,
      pedidos: telaPedidos,
    })[st.aba](body, root);
  }

  function cartaoLote(l, extra = '') {
    const res = l.reservas || [],
      dest = l.destino || res.map((r) => r.cliente || 'OF ' + r.numeroOF).join(', ');
    const det = [
      esc(l.fornecedor || ''),
      l.local ? esc(l.local) : '',
      vincos(l) ? 'vincos ' + esc(vincos(l)) : '',
      USAR_MDMBOX && l.mdm && l.mdm.chave ? 'chave ' + l.mdm.chave : '',
    ]
      .filter(Boolean)
      .join(' · ');
    const mdmRes =
      USAR_MDMBOX && l.mdm && l.mdm.reserva > reservado(l) ? `Reservada no MDMBox · ${n(l.mdm.reserva)}` : '';
    return `<button class="ch-lote${l.quantidade ? '' : ' zero'}" data-lote="${l.id}"><span class="ch-tipo" title="${esc(l.nomePapel || '')}">${esc(papel(l) || '—')}</span><span class="ch-med"><b>${n(l.largura)} × ${n(l.comprimento)}</b> <small>mm${det ? ' · ' + det : ''}</small></span>
      <span class="ch-qtd"><b>${n(l.quantidade)}</b> <small>un</small>${reservaTotal(l) && livre(l) !== l.quantidade ? `<small>${n(livre(l))} livres</small>` : ''}${+l.gramatura > 0 && l.quantidade ? `<small>${n(kgLote(l))} kg</small>` : ''}</span>
      <span class="ch-st ${dest || mdmRes ? 'dest' : 'livre'}">${dest ? 'Destinada · ' + esc(dest) : mdmRes || (l.quantidade ? 'Livre no armazém' : 'Sem saldo')}${aReceber(l) ? ` <span class="ch-oc">+ ${n(aReceber(l))} a receber</span>` : ''}${!ehMdm(l) && ctx.lotes.some(ehMdm) ? ' <span class="ch-man">lançado à mão</span>' : ''}</span>${extra}</button>`;
  }
  function telaEstoque(body, root) {
    const tipos = [
      ...new Set(
        ctx.lotes
          .filter((l) => (l.quantidade || 0) > 0)
          .map(papel)
          .filter(Boolean)
      ),
    ].sort();
    const lista = ctx.lotes
      .filter(
        (l) =>
          (st.zerados || (l.quantidade || 0) > 0) &&
          (!st.tipo || papel(l) === st.tipo) &&
          (!st.busca ||
            U.norm(
              [
                l.tipo,
                l.papelao,
                l.nomePapel,
                l.fornecedor,
                l.largura + 'x' + l.comprimento,
                l.largura + ' ' + l.comprimento,
                l.mdm && l.mdm.chave,
                l.nf,
                l.destino,
                ...(l.reservas || []).map((r) => r.numeroOF + ' ' + r.cliente),
              ].join(' ')
            ).includes(U.norm(st.busca)))
      )
      .sort(
        (a, b) =>
          String(papel(a)).localeCompare(String(papel(b))) || a.largura - b.largura || a.comprimento - b.comprimento
      );
    const comSaldo = ctx.lotes.filter((l) => (l.quantidade || 0) > 0);
    const grupos = [
      ...comSaldo
        .reduce((m, l) => {
          const k = papel(l) || '—',
            g = m.get(k) || { k, nome: l.nomePapel || '', gram: l.gramatura || 0, pc: 0, m2: 0, kg: 0, lotes: 0 };
          g.pc += l.quantidade;
          g.m2 += m2(l);
          g.kg += kgLote(l);
          g.lotes++;
          return m.set(k, g);
        }, new Map())
        .values(),
    ].sort((a, b) => b.kg - a.kg);
    const invBan = ctx.inv
      ? `<div class="ch-mdm ch-inv-ban"><div>📋 <b>${esc(ctx.inv.nome)}</b> em andamento · ${n((ctx.inv.itens || []).length)} linha(s) contada(s). O saldo abaixo ainda é o de antes da contagem.</div><div class="ch-mdm-bt"><button type="button" class="primary" data-ir-inv>Ir para o inventário</button></div></div>`
      : '';
    body.innerHTML = `${invBan}${barraMdm()}<div class="kpis"><div class="kpi"><small>Peças</small><b>${n(comSaldo.reduce((s, l) => s + l.quantidade, 0))}</b></div><div class="kpi"><small>Medidas com saldo</small><b>${comSaldo.length}</b></div><div class="kpi"><small>Destinadas / reservadas</small><b>${comSaldo.filter((l) => l.destino || reservaTotal(l)).length}</b></div><div class="kpi"><small>Área / peso</small><b>${n(comSaldo.reduce((s, l) => s + m2(l), 0))} m²</b><small>${t1(comSaldo.reduce((s, l) => s + kgLote(l), 0))} t</small></div></div>
      ${grupos.length > 1 ? `<details class="card ch-resumo"${st.resumo ? ' open' : ''}><summary>Resumo por papelão (${grupos.length})</summary><div class="tw"><table><thead><tr><th>Papelão</th><th class="num">Gram.</th><th class="num">Medidas</th><th class="num">Peças</th><th class="num">m²</th><th class="num">kg</th></tr></thead><tbody>${grupos.map((g) => `<tr data-tp="${esc(g.k)}"><td><b>${esc(g.k)}</b> <small class="mut">${esc(g.nome)}</small></td><td class="num">${g.gram || ''}</td><td class="num">${g.lotes}</td><td class="num">${n(g.pc)}</td><td class="num">${n(g.m2)}</td><td class="num">${n(g.kg)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      <div class="ch-chips"><button data-tp="" class="${st.tipo ? '' : 'on'}">Todos</button>${tipos.map((t) => `<button data-tp="${esc(t)}" class="${st.tipo === t ? 'on' : ''}">${esc(t)}</button>`).join('')}<input id="chBusca" type="search" placeholder="Buscar medida, papelão, chave, OF, cliente" value="${esc(st.busca)}"></div>
      <div class="ch-lista">${lista.map((l) => cartaoLote(l)).join('') || `<p class="mut">Nenhum lote${st.tipo ? ' ' + esc(st.tipo) : ''} com saldo. ${pode() ? 'Traga o saldo do MDMBox (acima) ou lance a carga em <b>Entrada</b>.' : ''}</p>`}</div>
      <label class="chk"><input type="checkbox" id="chZero"${st.zerados ? ' checked' : ''}> Mostrar zerados</label>`;
    ligarMdm(body, root);
    const ir = body.querySelector('[data-ir-inv]');
    if (ir)
      ir.onclick = () => {
        st.aba = 'inventario';
        render(root);
      };
    const det = body.querySelector('.ch-resumo');
    if (det)
      det.ontoggle = () => {
        st.resumo = det.open;
      };
    body.querySelectorAll('[data-tp]').forEach(
      (b) =>
        (b.onclick = () => {
          st.tipo = b.dataset.tp;
          render(root);
        })
    );
    let t;
    body.querySelector('#chBusca').oninput = (e) => {
      clearTimeout(t);
      t = setTimeout(() => {
        st.busca = e.target.value;
        render(root).then(() => {
          const i = root.querySelector('#chBusca');
          if (i) {
            i.focus();
            i.setSelectionRange(i.value.length, i.value.length);
          }
        });
      }, 250);
    };
    body.querySelector('#chZero').onchange = (e) => {
      st.zerados = e.target.checked;
      render(root);
    };
    body.querySelectorAll('[data-lote]').forEach((b) => (b.onclick = () => detalhe(root, b.dataset.lote)));
  }

  // ---------- MDMBox ----------
  const quando = (iso) => {
    if (!iso) return '';
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    return min < 1
      ? 'agora'
      : min < 60
        ? `há ${min} min`
        : min < 1440
          ? `há ${Math.round(min / 60)} h`
          : U.fmtDateTime(iso);
  };
  function barraMdm() {
    if (!USAR_MDMBOX || !MDM()) return '';
    const s = ctx.sync,
      servidor = P.auth && P.auth.modo === 'servidor',
      ult = MDM().ultimo();
    const fonte = s ? (s.fonte === 'posicao' ? 'do relatório Posição física' : 'da Consulta chapas / OC') : '';
    const txt = s
      ? `<b>MDMBox</b> · saldo ${fonte} de <b>${U.fmtDateTime(s.modificado)}</b> · trazido ${quando(s.aplicadoEm)}${s.usuario ? ' por ' + esc(s.usuario) : ''}`
      : '<b>MDMBox</b> · o estoque ainda não foi ligado ao MDMBox.';
    const alerta =
      ult && !ult.ok && !ult.antigo
        ? `<div class="ch-mdm-al">${esc(ult.motivo || '')}</div>`
        : ult && ult.antigo
          ? `<div class="ch-mdm-al">${esc(ult.motivo)}</div>`
          : '';
    const botoes = pode()
      ? `${servidor ? '<button type="button" class="primary" id="chMdmAt">Atualizar agora</button>' : ''}<label class="ch-mdm-arq">Importar arquivo do MDMBox<input type="file" id="chMdmArq" accept=".xls,.xlsx,.csv" hidden></label>${!ctx.lotes.some(ehMdm) && window.PCP_CHAPAS_MDMBOX ? `<button type="button" id="chMdmPos">Trazer posição de ${U.fmtDateTime(window.PCP_CHAPAS_MDMBOX.geradoEm)}</button>` : ''}<button type="button" class="ghost" id="chMdmAj">Como funciona</button>`
      : '';
    return `<div class="ch-mdm${s ? ' ok' : ''}"><div>${txt}${servidor && s ? '<br><small class="mut">Confere o MDMBox sozinho a cada minuto.</small>' : ''}</div><div class="ch-mdm-bt">${botoes}</div>${alerta}</div>`;
  }
  function resumoSync(r) {
    if (!r) return '';
    if (r.semNovidade) return 'O MDMBox não tem exportação nova desde a última atualização.';
    return `Estoque atualizado pelo MDMBox: ${r.linhas} linhas · ${r.novos} medida(s) nova(s) · ${r.alterados} saldo(s) alterado(s) · ${r.zerados} zerada(s).`;
  }
  function ligarMdm(body, root) {
    const at = body.querySelector('#chMdmAt'),
      arq = body.querySelector('#chMdmArq'),
      pos = body.querySelector('#chMdmPos'),
      aj = body.querySelector('#chMdmAj');
    if (at)
      at.onclick = async () => {
        at.disabled = true;
        at.textContent = 'Atualizando…';
        const r = await MDM().sincronizarDoServidor({ forcar: true });
        P.ui.toast(r.ok ? resumoSync(r) : r.motivo, r.ok ? '' : 'err');
        render(root);
      };
    if (arq)
      arq.onchange = async () => {
        const f = arq.files[0];
        if (!f) return;
        try {
          const lido = MDM().lerArquivo(await f.arrayBuffer(), f.name);
          if (
            !(await P.ui.confirm(
              'Atualizar pelo MDMBox',
              `${f.name}: ${lido.itens.length} linhas de chapas. O saldo de cada medida passa a ser o do MDMBox (as reservas por OF continuam). Continuar?`
            ))
          )
            return;
          const r = await MDM().aplicar(lido, {
            fonte: 'consulta',
            arquivo: f.name,
            modificado: new Date(f.lastModified || Date.now()).toISOString(),
            forcar: true,
          });
          P.ui.toast(resumoSync(r));
          render(root);
        } catch (e) {
          P.ui.toast(e.message, 'err');
        }
      };
    if (pos)
      pos.onclick = async () => {
        const snap = window.PCP_CHAPAS_MDMBOX,
          tot = snap.lotes.reduce((a, l) => a + l.qtFisica, 0);
        if (
          !(await P.ui.confirm(
            'Trazer estoque do MDMBox',
            `Posição física do MDMBox de ${U.fmtDateTime(snap.geradoEm)}: ${snap.lotes.length} medidas, ${n(tot)} chapas. Os lotes lançados à mão continuam como estão. Continuar?`
          ))
        )
          return;
        const r = await MDM().aplicar(MDM().itensDaPosicao(snap), {
          fonte: 'posicao',
          arquivo: 'Posição física (relatório)',
          modificado: snap.geradoEm,
          forcar: true,
        });
        P.ui.toast(resumoSync(r));
        render(root);
      };
    if (aj)
      aj.onclick = () =>
        P.ui.open(`<form method="dialog" class="dlg"><h2>Estoque de chapas ligado ao MDMBox</h2>
      <p>O saldo de cada medida vem do MDMBox. Quando alguém exporta a consulta de chapas no MDMBox, este sistema percebe em até 1 minuto e atualiza tudo sozinho.</p>
      <ol><li>No MDMBox: <b>Módulos → Estoque → Chapas → Consulta chapas / OC</b>.</li><li>Clique em <b>Consultar</b> e depois em <b>Exportar Excel</b> → OK.</li><li>Quando perguntar se quer abrir o arquivo, pode responder <b>Não</b>.</li></ol>
      <p>O MDMBox grava o arquivo em <code>\\\\SERVIDOR-ERP\\MDMBox\\Temp\\&lt;seu usuário&gt;\\ConsChpOC.xls</code>; o servidor do PCP pega o mais novo de qualquer usuário.</p>
      <p class="mut">Vêm do MDMBox: papelão, onda, gramatura, medidas, chave, saldo, reservas e o que está <b>a receber</b> de cada fornecedor (OC). Vincos e data do último movimento vieram do relatório de posição física. As reservas por OF feitas aqui continuam valendo. Ajustes feitos à mão num lote do MDMBox são substituídos na próxima atualização.</p>
      <p class="mut">Sem o servidor, use <b>Importar arquivo do MDMBox</b> e escolha o ConsChpOC.xls.</p>
      <div class="actions"><button value="x" class="primary">Entendi</button></div></form>`);
  }

  function telaReceber(body, root) {
    const lista = ctx.lotes
      .filter((l) => aReceber(l) > 0)
      .sort(
        (a, b) =>
          String(papel(a)).localeCompare(String(papel(b))) || a.largura - b.largura || a.comprimento - b.comprimento
      );
    const forn = {};
    for (const l of lista)
      for (const [f, q] of Object.entries((l.mdm && l.mdm.porFornecedor) || {})) forn[f] = (forn[f] || 0) + q;
    const kg = lista.reduce(
      (s, l) => s + (((+l.largura * +l.comprimento) / 1e6) * aReceber(l) * (+l.gramatura || 340)) / 1000,
      0
    );
    const temConsulta = ctx.sync && ctx.sync.fonte === 'consulta';
    body.innerHTML = `${barraMdm()}<p class="mut">Chapas compradas (OC) que ainda vão chegar, pela consulta de chapas / OC do MDMBox.</p>
      ${
        lista.length
          ? `<div class="kpis"><div class="kpi"><small>Chapas a receber</small><b>${n(lista.reduce((s, l) => s + aReceber(l), 0))}</b></div><div class="kpi"><small>Medidas</small><b>${lista.length}</b></div><div class="kpi"><small>Peso aproximado</small><b>${t1(kg)} t</b></div>${Object.entries(
              forn
            )
              .sort((a, b) => b[1] - a[1])
              .map(([f, q]) => `<div class="kpi"><small>${esc(f)}</small><b>${n(q)}</b></div>`)
              .join('')}</div>
      <div class="ch-lista ch-rec">${lista
        .map((l) =>
          cartaoLote(
            l,
            `<span class="ch-enc">${Object.entries((l.mdm && l.mdm.porFornecedor) || {})
              .map(([f, q]) => `${esc(f)}: <b>${n(q)}</b>`)
              .join(' · ')}</span>`
          )
        )
        .join('')}</div>`
          : `<p class="mut">${temConsulta ? 'Nenhuma chapa a receber no MDMBox.' : 'Ainda não chegou nenhuma consulta de chapas / OC do MDMBox. Exporte a consulta no MDMBox (veja "Como funciona").'}</p>`
      }`;
    ligarMdm(body, root);
    body.querySelectorAll('[data-lote]').forEach((b) => (b.onclick = () => detalhe(root, b.dataset.lote)));
  }

  // ---------- inventário (contagem física do zero) ----------
  const INV = () => P.inventarioChapas;
  const tiposConhecidos = () =>
    [
      ...new Set(
        [...TIPOS, ...ctx.lotes.map((l) => l.tipo), ...ctx.pedidos.map((o) => tipoDoProduto(o.produto))].filter(Boolean)
      ),
    ].sort();
  const fornConhecidos = () => [
    ...new Set(
      ['Papelão Norte', 'Papelão Sul', 'Papelão Leste', 'Papelão Oeste', ...ctx.lotes.map((l) => l.fornecedor)].filter(
        Boolean
      )
    ),
  ];
  const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
  const medida = (a, b) => `${n(a)} × ${n(b)}`;
  const acharOF = (txt) => {
    const t = String(txt || '')
      .replace(/^OF\s*/i, '')
      .replace(/\./g, '')
      .trim();
    return t ? ctx.pedidos.find((o) => String(o.numeroOF || '').replace(/\./g, '') === t) || null : null;
  };
  function camposContagem(v = {}) {
    const tipos = tiposConhecidos(),
      outro = v.tipo && !tipos.includes(v.tipo);
    return `<div class="ch-2"><label>Papelão<select name="tipo" required><option value="">Escolha…</option>${tipos.map((t) => `<option${v.tipo === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}<option value="__outro"${outro ? ' selected' : ''}>Outro…</option></select></label>
      <label>Fornecedor<input name="forn" list="invForn" value="${esc(v.fornecedor || '')}" placeholder="opcional"><datalist id="invForn">${fornConhecidos()
        .map((f) => `<option value="${esc(f)}">`)
        .join('')}</datalist></label></div>
      <label class="inv-outro"${outro ? '' : ' hidden'}>Qual papelão?<input name="outro" value="${outro ? esc(v.tipo) : ''}" placeholder="ex.: B2E32"></label>
      <div class="ch-2"><label>Largura (mm)<input name="larg" type="number" inputmode="numeric" min="50" max="3000" required value="${v.largura || ''}"></label><label>Comprimento (mm)<input name="comp" type="number" inputmode="numeric" min="50" max="5000" required value="${v.comprimento || ''}"></label></div>
      <div class="ch-2"><label>Quantidade contada<input name="qtd" type="number" inputmode="numeric" min="0" required value="${v.quantidade ?? ''}"></label><label>Local / pilha<input name="local" list="invLoc" value="${esc(v.local || '')}" placeholder="ex.: Rua 2"></label></div>
      <details${v.numeroOF || v.obs ? ' open' : ''}><summary>Separada para uma OF? / observação</summary><div class="ch-2"><label>OF<input name="of" list="invOF" inputmode="numeric" value="${esc(v.numeroOF || '')}" placeholder="número da OF"><datalist id="invOF">${ativos()
        .filter((o) => o.numeroOF)
        .map((o) => `<option value="${esc(o.numeroOF)}">${esc(o.cliente)}</option>`)
        .join(
          ''
        )}</datalist></label><label>Observação<input name="obs" value="${esc(v.obs || '')}"></label></div></details>`;
  }
  function lerContagem(f) {
    const tipo = (f.tipo.value === '__outro' ? f.outro.value : f.tipo.value).trim().toUpperCase(),
      o = acharOF(f.of.value);
    if (f.of.value.trim() && !o) throw new Error(`OF ${f.of.value.trim()} não encontrada nos pedidos.`);
    return {
      tipo,
      fornecedor: f.forn.value.trim(),
      largura: +f.larg.value,
      comprimento: +f.comp.value,
      quantidade: f.qtd.value === '' ? NaN : +f.qtd.value,
      local: f.local.value.trim(),
      pedidoId: o ? o.id : '',
      numeroOF: o ? o.numeroOF : '',
      cliente: o ? o.cliente : '',
      obs: f.obs.value.trim(),
    };
  }
  const ligarOutro = (f, cx) => {
    f.tipo.onchange = () => {
      cx.querySelector('.inv-outro').hidden = f.tipo.value !== '__outro';
    };
  };

  async function telaInventario(body, root) {
    const lista = await INV().lista(),
      inv = lista.find((i) => i.status === 'ABERTO');
    if (!inv) return telaSemInventario(body, root, lista);
    const itens = inv.itens || [],
      grupos = [...INV().agrupar(itens).values()],
      quemContou = [...new Set(itens.map((i) => i.contadoPor).filter(Boolean))];
    st.invVista = st.invVista || 'contar';
    body.innerHTML = `<div class="card ch-inv-top"><div><b>📋 ${esc(inv.nome)}</b><br><small class="mut">aberto por ${esc(inv.abertoPor || '—')} em ${U.fmtDateTime(inv.abertoEm)} · ${n(itens.length)} linha(s) · ${n(grupos.length)} medida(s) · ${n(itens.reduce((a, i) => a + i.quantidade, 0))} chapas${quemContou.length ? ' · contando: ' + quemContou.map(esc).join(', ') : ''}</small></div>
      <div class="ch-inv-vis" role="tablist"><button data-iv="contar" class="${st.invVista === 'contar' ? 'on' : ''}">Contar</button><button data-iv="conferir" class="${st.invVista === 'conferir' ? 'on' : ''}">Conferir e fechar</button></div></div><div id="invBody"></div>`;
    body.querySelectorAll('[data-iv]').forEach(
      (b) =>
        (b.onclick = () => {
          st.invVista = b.dataset.iv;
          telaInventario(body, root);
        })
    );
    const cx = body.querySelector('#invBody');
    if (st.invVista === 'conferir') return telaConferir(cx, body, root, inv);
    telaContar(cx, body, root, inv, itens, grupos);
  }

  function telaSemInventario(body, root, lista) {
    body.innerHTML = `<div class="card ch-inv-intro"><h2>Inventário de chapas</h2>
      <p>Contagem física do zero, sem usar o MDMBox. Depois de contar, o sistema vincula cada medida contada ao estoque que já existe.</p>
      <ol><li><b>Abra o inventário.</b></li><li><b>Contem cada pilha pelo celular:</b> papelão, medida e quantidade. Duas ou mais pessoas podem contar ao mesmo tempo, e a mesma medida em pilhas diferentes vai somando.</li><li><b>Em Conferir e fechar</b>, vejam o contado x o que o sistema tem e fechem. O estoque passa a ser o contado.</li></ol>
      <p class="mut">Durante a contagem o estoque atual continua valendo. Nada é apagado: os lotes ajustados ou zerados guardam o histórico, e as reservas por OF continuam.</p>
      ${pode() ? `<div class="ch-2 ch-inv-abrir"><label>Nome do inventário<input id="invNome" value="Inventário ${U.fmtDate(U.today())}"></label><button class="primary ch-big" id="invAbrir">Abrir inventário</button></div>` : '<div class="srv-ro">👁 Você só visualiza o estoque de chapas.</div>'}</div>
      ${
        lista.length
          ? `<h3>Inventários anteriores</h3><div class="tw"><table><thead><tr><th>Inventário</th><th>Situação</th><th>Aberto</th><th>Fechado</th><th class="num">Linhas</th><th class="num">Contado</th><th>Resultado</th><th></th></tr></thead><tbody>${lista
              .map((i) => {
                const r = i.resultado || {};
                return `<tr><td><b>${esc(i.nome)}</b></td><td>${i.status === 'FECHADO' ? 'Fechado' : i.status === 'CANCELADO' ? 'Cancelado' : 'Aberto'}</td><td>${U.fmtDateTime(i.abertoEm)}<br><small class="mut">${esc(i.abertoPor || '')}</small></td><td>${i.fechadoEm ? U.fmtDateTime(i.fechadoEm) + '<br><small class="mut">' + esc(i.fechadoPor || '') + '</small>' : i.canceladoEm ? U.fmtDateTime(i.canceladoEm) : '—'}</td><td class="num">${n((i.itens || []).length)}</td><td class="num">${n((i.itens || []).reduce((a, x) => a + x.quantidade, 0))}</td><td>${i.status === 'FECHADO' ? `${n(r.ajustados)} ajustado(s) · ${n(r.novos)} novo(s) · ${n(r.zerados)} zerado(s) · ${n(r.conferidos)} sem diferença` : ''}</td><td><button type="button" data-xls="${i.id}">⬇ Excel</button></td></tr>`;
              })
              .join('')}</tbody></table></div>`
          : ''
      }`;
    const ab = body.querySelector('#invAbrir');
    if (ab)
      ab.onclick = async () => {
        try {
          ab.disabled = true;
          await INV().abrir(body.querySelector('#invNome').value.trim());
          st.invVista = 'contar';
          P.ui.toast('Inventário aberto. Pode começar a contar.');
          render(root);
        } catch (e) {
          P.ui.toast(e.message, 'err');
          ab.disabled = false;
        }
      };
    body.querySelectorAll('[data-xls]').forEach(
      (b) =>
        (b.onclick = () => {
          const i = lista.find((x) => x.id === b.dataset.xls);
          excelInventario(i, null);
        })
    );
  }

  function telaContar(cx, body, root, inv, itens, grupos) {
    const v = st.invUlt || {},
      locais = [...new Set(itens.map((i) => i.local).filter(Boolean))];
    const filtro = U.norm(st.invBusca || ''),
      vis = itens
        .slice()
        .reverse()
        .filter(
          (i) =>
            !filtro ||
            U.norm(
              [
                i.tipo,
                i.fornecedor,
                i.largura + 'x' + i.comprimento,
                i.largura + ' ' + i.comprimento,
                i.local,
                i.numeroOF,
                i.contadoPor,
              ].join(' ')
            ).includes(filtro)
        );
    cx.innerHTML = `${
      pode()
        ? `<form id="invF" class="card ch-form ch-inv-f">${camposContagem({ ...v, quantidade: '' })}<datalist id="invLoc">${locais.map((l) => `<option value="${esc(l)}">`).join('')}</datalist>
      <div id="invErr"></div><div class="ch-inv-bt"><button class="primary ch-big">Adicionar contagem</button><button type="button" id="invNova">Nova medida</button></div>
      <p class="mut ch-inv-dica">Depois de adicionar, papelão, fornecedor, medida e local continuam preenchidos: para a próxima pilha da mesma medida, é só digitar a quantidade.</p></form>`
        : ''
    }
      <div class="ch-chips"><input id="invBusca" type="search" placeholder="Buscar medida, papelão, local, OF, quem contou" value="${esc(st.invBusca || '')}"></div>
      ${
        grupos.length
          ? `<details class="card ch-resumo"${st.invSoma ? ' open' : ''}><summary>Somado por medida (${grupos.length})</summary><div class="tw"><table><thead><tr><th>Papelão</th><th>Medida (mm)</th><th class="num">Pilhas</th><th class="num">Chapas</th><th>Locais</th></tr></thead><tbody>${grupos
              .sort((a, b) => String(a.tipo).localeCompare(String(b.tipo)) || a.largura - b.largura)
              .map(
                (g) =>
                  `<tr><td><b>${esc(g.tipo)}</b></td><td>${medida(g.largura, g.comprimento)}</td><td class="num">${g.linhas}</td><td class="num"><b>${n(g.total)}</b></td><td>${esc([...g.locais].join(', '))}</td></tr>`
              )
              .join('')}</tbody></table></div></details>`
          : ''
      }
      <div class="ch-inv-lista">${vis.map((i) => `<div class="ch-inv-l"><div class="ch-inv-m"><span class="ch-tipo">${esc(i.tipo)}</span> <b>${medida(i.largura, i.comprimento)}</b> <small class="mut">${[esc(i.fornecedor || ''), i.local ? esc(i.local) : '', i.numeroOF ? 'OF ' + esc(i.numeroOF) : '', i.obs ? esc(i.obs) : ''].filter(Boolean).join(' · ')}</small></div><div class="ch-inv-q"><b>${n(i.quantidade)}</b> <small>un</small></div><small class="mut ch-inv-p">${esc(i.contadoPor || '')} ${hora(i.editadoEm || i.em)}${i.editadoEm ? ' (editada)' : ''}</small>${pode() ? `<span class="ch-inv-a"><button type="button" data-ed="${i.id}" title="Corrigir">✎</button><button type="button" data-rm="${i.id}" title="Excluir">✕</button></span>` : ''}</div>`).join('') || `<p class="mut">${itens.length ? 'Nada encontrado com essa busca.' : 'Nenhuma chapa contada ainda.'}</p>`}</div>`;
    const sm = cx.querySelector('.ch-resumo');
    if (sm)
      sm.ontoggle = () => {
        st.invSoma = sm.open;
      };
    const bu = cx.querySelector('#invBusca');
    let tb = null;
    bu.oninput = () => {
      clearTimeout(tb);
      tb = setTimeout(() => {
        st.invBusca = bu.value;
        telaContar(cx, body, root, inv, itens, grupos);
        const nb = cx.querySelector('#invBusca');
        nb.focus();
        nb.setSelectionRange(nb.value.length, nb.value.length);
      }, 350);
    };
    const f = cx.querySelector('#invF');
    if (!f) return;
    ligarOutro(f, f);
    if (v.tipo && v.largura) setTimeout(() => f.qtd.focus(), 50);
    cx.querySelector('#invNova').onclick = () => {
      st.invUlt = { tipo: v.tipo, fornecedor: v.fornecedor, local: v.local };
      telaContar(cx, body, root, inv, itens, grupos);
      setTimeout(() => (f.isConnected ? null : cx.querySelector('[name=larg]').focus()), 50);
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const bt = f.querySelector('button.primary');
      try {
        const it = lerContagem(f);
        bt.disabled = true;
        const linha = await INV().adicionar(inv.id, it);
        st.invUlt = {
          tipo: linha.tipo,
          fornecedor: linha.fornecedor,
          largura: linha.largura,
          comprimento: linha.comprimento,
          local: linha.local,
        };
        P.ui.toast(`Contado: ${n(linha.quantidade)} × ${linha.tipo} ${medida(linha.largura, linha.comprimento)}`);
        telaInventario(body, root);
      } catch (err) {
        cx.querySelector('#invErr').innerHTML = `<div class="errbox">${esc(err.message)}</div>`;
        bt.disabled = false;
      }
    };
    cx.querySelectorAll('[data-rm]').forEach(
      (b) =>
        (b.onclick = async () => {
          const i = itens.find((x) => x.id === b.dataset.rm);
          if (
            !(await P.ui.confirm(
              'Excluir contagem',
              `Excluir a linha ${i.tipo} ${medida(i.largura, i.comprimento)} · ${n(i.quantidade)} un?`
            ))
          )
            return;
          try {
            await INV().remover(inv.id, i.id);
            P.ui.toast('Linha excluída.');
          } catch (err) {
            P.ui.toast(err.message, 'err');
          }
          telaInventario(body, root);
        })
    );
    cx.querySelectorAll('[data-ed]').forEach(
      (b) =>
        (b.onclick = () => {
          const i = itens.find((x) => x.id === b.dataset.ed);
          const d = P.ui.open(
            `<form method="dialog" class="dlg ch-form" id="invEd"><h2>Corrigir contagem</h2>${camposContagem(i)}<datalist id="invLoc"></datalist><div id="invEdErr"></div><div class="actions"><button value="x" class="ghost" formnovalidate>Cancelar</button><button value="ok" class="primary">Salvar</button></div></form>`
          );
          const fe = d.querySelector('#invEd');
          ligarOutro(fe, fe);
          fe.onsubmit = async (ev) => {
            if (ev.submitter && ev.submitter.value !== 'ok') return;
            ev.preventDefault();
            try {
              await INV().editar(inv.id, i.id, lerContagem(fe));
              P.ui.close();
              P.ui.toast('Contagem corrigida.');
              telaInventario(body, root);
            } catch (err) {
              fe.querySelector('#invEdErr').innerHTML = `<div class="errbox">${esc(err.message)}</div>`;
            }
          };
        })
    );
  }

  function textoAcao(a, ln) {
    const nome = a.acao === 'AJUSTAR' ? a.fornecedorAntes || a.fornecedor : a.fornecedor,
      forn = nome ? ' ' + esc(nome) : '';
    if (a.acao === 'NOVO')
      return `<span class="inv-novo">Lote novo${forn}: ${n(a.para)}</span>${ln.porOF.length ? ' · reservado ' + ln.porOF.map((o) => 'OF ' + esc(o.numeroOF)).join(', ') : ''}`;
    if (a.acao === 'ZERAR') return `<span class="inv-zera">Zera lote${forn}: ${n(a.de)} → 0</span>`;
    if (a.acao === 'MANTER') return `Mantém lote${forn}: ${n(a.de)} (não contado)`;
    return a.de === a.para
      ? `Confere lote${forn}: ${n(a.para)}`
      : `<span class="inv-aj">Ajusta lote${forn}: ${n(a.de)} → ${n(a.para)}</span>`;
  }
  async function telaConferir(cx, body, root, inv) {
    if (st.invZerar == null) st.invZerar = true;
    const todos = await P.storage.load(COL),
      { linhas, resumo: r } = INV().conciliar(inv, todos, { zerarNaoContados: st.invZerar });
    const filt = st.invFiltro || '',
      vis = linhas.filter((l) => !filt || (filt === 'dif' ? l.situacao !== 'IGUAL' : l.situacao === filt));
    const SIT = {
      IGUAL: ['Igual', 'ok'],
      DIFERENTE: ['Diferente', 'aviso'],
      NOVA: ['Nova', 'novo'],
      NAO_CONTADA: ['Não contada', 'zera'],
    };
    cx.innerHTML = `<div class="kpis"><div class="kpi"><small>Contado</small><b>${n(r.totalContado)}</b><small>chapas</small></div><div class="kpi"><small>No sistema hoje</small><b>${n(r.totalSistema)}</b></div><div class="kpi"><small>Estoque depois de fechar</small><b>${n(r.totalDepois)}</b></div><div class="kpi"><small>Medidas</small><b>${n(r.medidas)}</b><small>${n(r.iguais)} iguais · ${n(r.diferentes)} diferentes · ${n(r.novas)} novas · ${n(r.naoContadas)} não contadas</small></div></div>
      <div class="card ch-inv-op"><label class="chk"><input type="checkbox" id="invZerar"${st.invZerar ? ' checked' : ''}> Zerar as medidas que estão no sistema e não foram contadas <small class="mut">(recomendado num inventário do zero; o lote fica com saldo 0 e histórico, não é apagado)</small></label>
      <select id="invFiltro"><option value="">Todas as medidas</option><option value="dif"${filt === 'dif' ? ' selected' : ''}>Só as com diferença</option><option value="NOVA"${filt === 'NOVA' ? ' selected' : ''}>Só as novas</option><option value="NAO_CONTADA"${filt === 'NAO_CONTADA' ? ' selected' : ''}>Só as não contadas</option></select></div>
      <div class="tw"><table class="ch-inv-t"><thead><tr><th>Papelão</th><th>Medida (mm)</th><th class="num">Contado</th><th class="num">Sistema</th><th class="num">Diferença</th><th>Situação</th><th>O que acontece ao fechar</th></tr></thead><tbody>${vis.map((l) => `<tr class="inv-${SIT[l.situacao][1]}"><td><b>${esc(l.tipo)}</b></td><td>${medida(l.largura, l.comprimento)}${l.locais.length ? `<br><small class="mut">${esc(l.locais.join(', '))}</small>` : ''}</td><td class="num">${n(l.contado)}</td><td class="num">${n(l.sistema)}</td><td class="num"><b>${l.diferenca > 0 ? '+' : ''}${n(l.diferenca)}</b></td><td>${SIT[l.situacao][0]}</td><td>${l.acoes.map((a) => textoAcao(a, l)).join('<br>')}</td></tr>`).join('') || '<tr><td colspan="7" class="mut">Nenhuma medida nesse filtro.</td></tr>'}</tbody></table></div>
      <div class="ch-inv-fim">${pode() ? `<button type="button" class="primary ch-big" id="invFechar"${(inv.itens || []).length ? '' : ' disabled'}>Fechar inventário e atualizar o estoque</button>` : ''}<button type="button" id="invXls">⬇ Baixar Excel do inventário</button>${pode() ? '<button type="button" class="ghost" id="invCanc">Cancelar inventário</button>' : ''}</div>`;
    cx.querySelector('#invZerar').onchange = (e) => {
      st.invZerar = e.target.checked;
      telaConferir(cx, body, root, inv);
    };
    cx.querySelector('#invFiltro').onchange = (e) => {
      st.invFiltro = e.target.value;
      telaConferir(cx, body, root, inv);
    };
    cx.querySelector('#invXls').onclick = () => excelInventario(inv, linhas);
    const fe = cx.querySelector('#invFechar');
    if (fe)
      fe.onclick = async () => {
        const aj = linhas.reduce(
            (a, l) => a + l.acoes.filter((x) => x.acao === 'AJUSTAR' && x.de !== x.para).length,
            0
          ),
          nv = linhas.reduce((a, l) => a + l.acoes.filter((x) => x.acao === 'NOVO').length, 0),
          ze = linhas.reduce((a, l) => a + l.acoes.filter((x) => x.acao === 'ZERAR').length, 0);
        if (
          !(await P.ui.confirm(
            'Fechar inventário',
            `O estoque passa a ser o contado: ${n(r.totalContado)} chapas. ${aj} lote(s) ajustado(s), ${nv} lote(s) novo(s)${st.invZerar ? `, ${ze} lote(s) zerado(s)` : ''}. Depois de fechar não dá para contar mais neste inventário. Continuar?`
          ))
        )
          return;
        try {
          fe.disabled = true;
          const res = await INV().fechar(inv.id, { zerarNaoContados: st.invZerar });
          P.ui.toast(
            `Inventário fechado: ${res.ajustados} ajustado(s), ${res.novos} novo(s), ${res.zerados} zerado(s), ${res.conferidos} sem diferença.`
          );
          st.aba = 'estoque';
          st.invVista = 'contar';
          render(root);
        } catch (e) {
          P.ui.toast(e.message, 'err');
          fe.disabled = false;
        }
      };
    const ca = cx.querySelector('#invCanc');
    if (ca)
      ca.onclick = async () => {
        const mot = await P.ui.prompt(
          'Cancelar inventário',
          'O estoque não será alterado e as contagens ficam guardadas no histórico. Motivo do cancelamento:',
          ''
        );
        if (mot == null) return;
        await INV().cancelar(inv.id, mot);
        P.ui.toast('Inventário cancelado. O estoque não foi alterado.');
        render(root);
      };
  }

  function excelInventario(inv, linhas) {
    const X = P.fichaXlsx,
      S = X.S,
      itens = (inv.itens || [])
        .slice()
        .sort(
          (a, b) =>
            String(a.tipo).localeCompare(String(b.tipo)) || a.largura - b.largura || a.comprimento - b.comprimento
        );
    const tit = (t, nc) => ({
      h: 28,
      cells: [{ v: t, s: S.titulo }, ...Array.from({ length: nc - 1 }, () => ({ s: S.titulo }))],
    });
    const sub = (t, nc) => ({
      h: 20,
      cells: [{ v: t, s: S.subtitulo }, ...Array.from({ length: nc - 1 }, () => ({ s: S.base }))],
    });
    const H1 = [
      'Papelão',
      'Largura (mm)',
      'Comprimento (mm)',
      'Fornecedor',
      'Quantidade',
      'Local / pilha',
      'OF',
      'Observação',
      'Contado por',
      'Hora',
    ];
    const L1 = [
      tit(`EMBALAGENS MODELO — ${inv.nome.toUpperCase()}`, H1.length),
      sub(
        `Aberto em ${U.fmtDateTime(inv.abertoEm)} por ${inv.abertoPor || '—'}${inv.fechadoEm ? ' · fechado em ' + U.fmtDateTime(inv.fechadoEm) : ''}`,
        H1.length
      ),
      { h: 6, cells: [] },
      { h: 24, cells: H1.map((v) => ({ v, s: S.cab })) },
    ];
    const r0 = L1.length + 1;
    for (const i of itens)
      L1.push({
        h: 18,
        cells: [
          { v: i.tipo, s: S.centro },
          { v: i.largura, s: S.num },
          { v: i.comprimento, s: S.num },
          { v: i.fornecedor || '', s: S.txt },
          { v: i.quantidade, s: S.num },
          { v: i.local || '', s: S.txt },
          { v: i.numeroOF || '', s: S.centro },
          { v: i.obs || '', s: S.txt },
          { v: i.contadoPor || '', s: S.txt },
          { v: U.fmtDateTime(i.em), s: S.centro },
        ],
      });
    L1.push({
      h: 20,
      cells: [
        ...Array.from({ length: 3 }, () => ({ s: S.totRot })),
        { v: 'Total', s: S.totRot },
        itens.length ? { f: `SUM(E${r0}:E${L1.length})`, s: S.totNum } : { v: 0, s: S.totNum },
        ...Array.from({ length: 5 }, () => ({ s: S.totRot })),
      ],
    });
    const abas = [
      {
        nome: 'Contagem',
        linhas: L1,
        cols: [10, 12, 15, 16, 11, 16, 9, 24, 14, 16],
        merges: ['A1:J1', 'A2:J2'],
        titulosImpressao: '$4:$4',
        rodape: `PCP Embalagens · ${inv.nome}`,
      },
    ];
    if (linhas) {
      const H2 = ['Papelão', 'Medida (mm)', 'Contado', 'Sistema', 'Diferença', 'O que acontece ao fechar'],
        L2 = [
          tit('CONFERÊNCIA: CONTADO × SISTEMA', H2.length),
          sub(`${inv.nome} · ${U.fmtDateTime(U.nowISO())}`, H2.length),
          { h: 6, cells: [] },
          { h: 24, cells: H2.map((v) => ({ v, s: S.cab })) },
        ];
      const txt = (a) =>
        a.acao === 'NOVO'
          ? `Lote novo ${a.fornecedor || ''}: ${a.para}`
          : a.acao === 'ZERAR'
            ? `Zera lote ${a.fornecedor || ''}: ${a.de} → 0`
            : a.acao === 'MANTER'
              ? `Mantém ${a.de}`
              : a.de === a.para
                ? `Confere ${a.para}`
                : `Ajusta lote ${a.fornecedor || ''}: ${a.de} → ${a.para}`;
      for (const l of linhas)
        L2.push({
          h: 18,
          cells: [
            { v: l.tipo, s: S.centro },
            { v: `${l.largura} × ${l.comprimento}`, s: S.centro },
            { v: l.contado, s: S.num },
            { v: l.sistema, s: S.num },
            { v: l.diferenca, s: l.diferenca ? S.alerta : S.num },
            { v: l.acoes.map(txt).join(' | '), s: S.txt },
          ],
        });
      abas.push({
        nome: 'Conferência',
        linhas: L2,
        cols: [10, 16, 11, 11, 11, 60],
        merges: ['A1:F1', 'A2:F2'],
        titulosImpressao: '$4:$4',
        rodape: `PCP Embalagens · ${inv.nome}`,
      });
    }
    U.download(X.workbook(abas), `${inv.nome.replace(/[\\/:*?"<>|]/g, '-')}.xlsx`);
  }

  function telaEntrada(body, root) {
    if (!pode()) {
      body.innerHTML = '<div class="srv-ro">👁 Você só visualiza o estoque de chapas.</div>';
      return;
    }
    const forn = [
      ...new Set([
        'Papelão Norte',
        'Papelão Sul',
        'Papelão Leste',
        'Papelão Oeste',
        ...ctx.lotes.map((l) => l.fornecedor).filter(Boolean),
      ]),
    ];
    const clientes = [...new Set(ctx.pedidos.map((o) => o.cliente).filter(Boolean))].sort();
    body.innerHTML = `<form id="chEnt" class="card ch-form">${ctx.inv ? `<div class="ch-mdm-al">${esc(ctx.inv.nome)} em andamento: uma carga que chegou agora pode ser lançada aqui normalmente. Se ela já estiver no armazém durante a contagem, conte também no inventário.</div>` : ''}${ctx.lotes.some(ehMdm) ? '<div class="ch-mdm-al">O estoque está ligado ao MDMBox: as cargas lançadas lá entram aqui sozinhas. Use esta tela só para o que <b>ainda não</b> foi lançado no MDMBox, para não contar duas vezes.</div>' : ''}<p class="mut">Lance a carga quando ela chegar. A NF vem com a entrega; o lançamento oficial no sistema fiscal é feito depois.</p>
      <label>Tipo de papelão<select name="tipo" required><option value="">Escolha…</option>${[...new Set([...TIPOS, ...ctx.lotes.map((l) => l.tipo).filter(Boolean)])].map((t) => `<option>${esc(t)}</option>`).join('')}<option value="__outro">Outro…</option></select></label>
      <label id="chOutro" hidden>Qual tipo?<input name="outro" placeholder="ex.: B2E32"></label>
      <label>Fornecedor<input name="forn" list="chForn" required value="Papelão Sul"><datalist id="chForn">${forn.map((f) => `<option value="${esc(f)}">`).join('')}</datalist></label>
      <div class="ch-2"><label>Largura (mm)<input name="larg" type="number" inputmode="numeric" min="50" max="3000" required></label><label>Comprimento (mm)<input name="comp" type="number" inputmode="numeric" min="50" max="5000" required></label></div>
      <label>Quantidade<input name="qtd" type="number" inputmode="numeric" min="1" required></label>
      <label>NF <small class="mut">(opcional)</small><input name="nf" inputmode="numeric"></label>
      <label>Já destinada a um cliente ou OF? <small class="mut">(deixe vazio se a carga é livre)</small><input name="dest" list="chCli" placeholder="cliente ou número da OF"><datalist id="chCli">${clientes.map((c) => `<option value="${esc(c)}">`).join('')}${ativos()
        .filter((o) => o.numeroOF)
        .map((o) => `<option value="OF ${esc(o.numeroOF)}">${esc(o.cliente)}</option>`)
        .join('')}</datalist></label>
      <label>Observação<input name="obs" placeholder="ex.: já separada na chegada"></label>
      <div id="chErr"></div><button class="primary ch-big">Lançar no estoque</button></form>`;
    const f = body.querySelector('#chEnt');
    f.tipo.onchange = () => {
      body.querySelector('#chOutro').hidden = f.tipo.value !== '__outro';
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const tipo = (f.tipo.value === '__outro' ? f.outro.value : f.tipo.value).trim().toUpperCase(),
        larg = +f.larg.value,
        comp = +f.comp.value,
        qtd = Math.round(+f.qtd.value);
      if (!tipo || !(larg > 0) || !(comp > 0) || !(qtd > 0)) {
        body.querySelector('#chErr').innerHTML = '<div class="errbox">Preencha tipo, medidas e quantidade.</div>';
        return;
      }
      const d = f.dest.value.trim(),
        mOF = d.match(/^OF\s*(\S+)/i),
        o = mOF ? ctx.pedidos.find((x) => String(x.numeroOF) === mOF[1]) : null;
      const lote = {
        tipo,
        fornecedor: f.forn.value.trim(),
        largura: larg,
        comprimento: comp,
        quantidade: qtd,
        nf: f.nf.value.trim(),
        destino: o ? o.cliente : d,
        reservas: o ? [{ pedidoId: o.id, numeroOF: o.numeroOF, cliente: o.cliente, qtd, em: U.nowISO() }] : [],
        obs: f.obs.value.trim(),
        entradaEm: U.nowISO(),
        movimentos: [
          {
            em: U.nowISO(),
            usuario: P.session.usuario(),
            tipo: 'ENTRADA',
            qtd,
            nf: f.nf.value.trim(),
            obs: f.obs.value.trim(),
          },
        ],
      };
      await P.repo(COL).create(lote, {
        motivo: `Entrada de ${qtd} chapas ${tipo} ${larg}×${comp} (${lote.fornecedor}${lote.nf ? ', NF ' + lote.nf : ''})`,
      });
      if (o && o.situacaoMaterial === 'AGUARDANDO_CHAPA' && (!P.auth || P.auth.podeGravar('pedidos')))
        await P.repo('pedidos').update(
          o.id,
          { situacaoMaterial: 'DISPONIVEL' },
          { motivo: 'Chapa chegou (estoque de chapas)' }
        );
      P.ui.toast('Carga lançada no estoque.');
      st.aba = 'estoque';
      render(root);
    };
  }

  function telaEncaixe(body, root) {
    const ofs = ativos()
      .filter((o) => riscoDaOF(o))
      .sort((a, b) => String(a.numeroOF).localeCompare(String(b.numeroOF), undefined, { numeric: true }));
    const o = st.of ? ctx.ped.get(st.of) : null;
    let r = o ? riscoDaOF(o) : st.risco;
    body.innerHTML = `<div class="card ch-form"><label>Pelo pedido (OF)<input id="chOF" list="chOFs" placeholder="digite a OF ou o cliente" value="${o ? esc('OF ' + o.numeroOF + ' · ' + o.cliente) : ''}"><datalist id="chOFs">${ofs.map((x) => `<option value="OF ${esc(x.numeroOF)} · ${esc(x.cliente)}">`).join('')}</datalist></label>
      <p class="mut">ou pelo desenho:</p><div class="ch-3"><label>Papelão<select id="chT"><option value="">qualquer</option>${[...new Set([...TIPOS, ...ctx.lotes.map((l) => l.tipo).filter(Boolean)])].map((t) => `<option${r && r.tipo === t ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label><label>Largura do risco<input id="chW" type="number" inputmode="numeric" value="${r ? r.w : ''}"></label><label>Comprimento do risco<input id="chL" type="number" inputmode="numeric" value="${r ? r.l : ''}"></label></div><button class="primary" id="chVer">Ver lotes que cabem</button></div><div id="chRes"></div>`;
    const sel = () => {
      const v = body.querySelector('#chOF').value,
        m = v.match(/^OF\s*(\S+)/i),
        x = m && ctx.pedidos.find((y) => String(y.numeroOF) === m[1]);
      return x || null;
    };
    body.querySelector('#chOF').onchange = () => {
      const x = sel();
      st.of = x ? x.id : '';
      st.risco = null;
      render(root);
    };
    body.querySelector('#chVer').onclick = () => {
      st.of = '';
      st.risco = {
        tipo: body.querySelector('#chT').value,
        w: Math.min(+body.querySelector('#chW').value, +body.querySelector('#chL').value),
        l: Math.max(+body.querySelector('#chW').value, +body.querySelector('#chL').value),
        partes: 1,
      };
      render(root);
    };
    if (!r || !(r.w > 0)) {
      body.querySelector('#chRes').innerHTML = '<p class="mut">Escolha uma OF ou informe o risco.</p>';
      return;
    }
    if (o && !r.tipo) r = { ...r, tipo: '' };
    const doTipo = ctx.lotes.filter((l) => (l.quantidade || 0) > 0 && (!r.tipo || l.tipo === r.tipo));
    const cabem = doTipo
      .map((l) => ({ l, e: encaixe(l, r) }))
      .filter((x) => x.e)
      .sort((a, b) => b.e.exato - a.e.exato || (livre(b.l) > 0) - (livre(a.l) > 0) || a.e.perda - b.e.perda);
    const naoCabem = doTipo.filter((l) => !encaixe(l, r)),
      outros = ctx.lotes.filter((l) => (l.quantidade || 0) > 0 && r.tipo && l.tipo !== r.tipo).length;
    const precisa = o ? necessidade(o, r) : null,
      resOF = o
        ? ctx.lotes.reduce(
            (s, l) => s + (l.reservas || []).filter((x) => x.pedidoId === o.id).reduce((a, x) => a + x.qtd, 0),
            0
          )
        : 0;
    body.querySelector('#chRes').innerHTML =
      `<div class="card"><h2>${o ? `OF ${esc(o.numeroOF)} · ${esc(o.cliente)}` : 'Risco informado'} <span class="mut">· risco ${n(r.w)} × ${n(r.l)} mm${r.tipo ? ' · ' + esc(r.tipo) : ''}${r.partes > 1 ? ' · caixa em 2 partes' : ''}</span></h2>
      ${o ? `<p>${esc(o.produto)}<br>Precisa de <b>${n(precisa)}</b> chapas (1 por peça)${resOF ? ` · já reservadas <b>${n(resOF)}</b>` : ''}${o.situacaoMaterial === 'AGUARDANDO_CHAPA' ? ' · <span class="pg-t ruim">marcada como aguardando chapa</span>' : ''}</p>` : ''}
      <h3>${cabem.length} lote${cabem.length === 1 ? '' : 's'} cabe${cabem.length === 1 ? '' : 'm'}</h3><div class="ch-lista">${cabem.map(({ l, e }) => cartaoLote(l, `<span class="ch-enc">${e.exato ? '<b class="pg-t ok">Exata</b>' : e.girou ? '<span class="pg-t aviso">Cabe girando o lote</span>' : '<span class="pg-t">Cabe</span>'} sobra ${n(e.sw)} / ${n(e.sl)} mm${e.rende > 1 ? ` · <b>rende ${e.rende} por chapa</b>` : ''}</span>${o && pode() && livre(l) > 0 ? `<span class="ch-acao" data-res="${l.id}" data-rende="${e.rende}">Reservar para a OF ${esc(o.numeroOF)}</span>` : ''}`)).join('') || '<p class="mut">Nenhum lote com saldo cabe nesse risco.</p>'}</div>
      ${naoCabem.length ? `<p class="mut">Não servem (pequenos demais): ${naoCabem.map((l) => `${n(l.largura)} × ${n(l.comprimento)} (${n(l.quantidade)} un)`).join(' · ')}</p>` : ''}${outros ? `<p class="mut">${outros} lote(s) de outros tipos de papelão ficaram de fora.</p>` : ''}</div>`;
    body.querySelectorAll('[data-lote]').forEach(
      (b) =>
        (b.onclick = (ev) => {
          const ac = ev.target.closest('[data-res]');
          if (ac) {
            ev.stopPropagation();
            return reservar(
              root,
              ctx.lotes.find((l) => l.id === ac.dataset.res),
              o,
              Math.ceil(necessidade(o, r) / (+ac.dataset.rende || 1)) - 0
            );
          }
          detalhe(root, b.dataset.lote);
        })
    );
  }

  function telaPedidos(body, root) {
    const linhas = ativos()
      .map((o) => {
        const r = riscoDaOF(o);
        if (!r) return null;
        const res = ctx.lotes.reduce(
            (s, l) => s + (l.reservas || []).filter((x) => x.pedidoId === o.id).reduce((a, x) => a + x.qtd, 0),
            0
          ),
          prec = necessidade(o, r);
        const comp = ctx.lotes
          .filter((l) => livre(l) > 0 && (!r.tipo || l.tipo === r.tipo))
          .map((l) => ({ l, e: encaixe(l, r) }))
          .filter((x) => x.e);
        const livres = comp.reduce((s, x) => s + livre(x.l) * x.e.rende, 0);
        const st2 =
          res >= prec && prec
            ? ['ok', 'Reservada']
            : res > 0
              ? ['aviso', `Reservada em parte (${n(res)} de ${n(prec)})`]
              : livres >= prec && prec
                ? ['ok', 'Tem no estoque (livre)']
                : livres > 0
                  ? ['aviso', `Estoque cobre ${n(livres)} de ${n(prec)}`]
                  : ['ruim', 'Sem chapa no estoque'];
        return { o, r, prec, res, st2, exata: comp.some((x) => x.e.exato) };
      })
      .filter(Boolean)
      .filter((x) => x.prec > 0)
      .sort((a, b) => (a.o.prazoEntrega || '9999').localeCompare(b.o.prazoEntrega || '9999'));
    body.innerHTML = `<p class="mut">O que vai para a máquina, pelo número da OF: o risco de cada pedido, quantas chapas precisa e se o estoque cobre.</p>
      <div class="ch-lista">${linhas.map(({ o, r, prec, st2 }) => `<button class="ch-lote" data-enc="${o.id}"><span class="ch-tipo">${esc(r.tipo || '?')}</span><span class="ch-med"><b>OF ${esc(o.numeroOF || '—')}</b> · ${n(o.qtdSolicitada)} un · ${esc(o.cliente)}<br><small>${esc(o.produto)}</small></span><span class="ch-qtd"><b>${n(r.w)} × ${n(r.l)}</b><small>precisa ${n(prec)}</small></span><span class="ch-st ${st2[0]}">${esc(st2[1])}${o.prazoEntrega ? ' · sai ' + U.fmtDate(o.prazoEntrega).slice(0, 5) : ''}${o.situacaoMaterial === 'AGUARDANDO_CHAPA' ? ' · aguardando chapa' : ''}</span></button>`).join('') || '<p class="mut">Nenhuma OF em aberto com medida.</p>'}</div>`;
    body.querySelectorAll('[data-enc]').forEach(
      (b) =>
        (b.onclick = () => {
          st.of = b.dataset.enc;
          st.aba = 'encaixe';
          render(root);
        })
    );
  }

  // ---------- lote: detalhe, saída, ajuste, reserva ----------
  function detalhe(root, id) {
    const l = ctx.lotes.find((x) => x.id === id);
    if (!l) return;
    const ed = pode();
    const ofsRes = (l.reservas || []).map((r) => r.pedidoId),
      ofs = ativos()
        .filter((o) => o.numeroOF)
        .sort(
          (a, b) =>
            ofsRes.includes(b.id) - ofsRes.includes(a.id) ||
            String(a.numeroOF).localeCompare(String(b.numeroOF), undefined, { numeric: true })
        );
    const md = l.mdm || {};
    const d = P.ui
      .open(`<form method="dialog" class="dlg ch-dlg"><h2>${esc(papel(l))} · ${n(l.largura)} × ${n(l.comprimento)} mm</h2>
      <p class="mut">${[l.nomePapel ? esc(l.nomePapel) : '', esc(l.fornecedor || ''), l.onda ? 'onda ' + esc(l.onda) : '', +l.gramatura ? l.gramatura + ' g/m²' : '', l.tipo && l.papelao ? 'nos pedidos: ' + esc(l.tipo) : ''].filter(Boolean).join(' · ')}${l.nf ? ' · NF ' + esc(l.nf) : ''}<br>${ehMdm(l) ? `MDMBox chave <b>${md.chave || '—'}</b>${vincos(l) ? ' · vincos ' + esc(vincos(l)) : ''}${md.ultMov ? ' · último movimento no MDMBox ' + U.fmtDate(md.ultMov) : ''} · atualizado ${quando(md.sincronizadoEm)}` : 'entrada ' + U.fmtDateTime(l.entradaEm || l.criadoEm)}${l.local ? ' · local ' + esc(l.local) : ''}${l.ultimoInventario ? ` · conferida no ${esc(l.ultimoInventario.nome)}` : ''}${l.obs ? '<br>' + esc(l.obs) : ''}</p>
      <div class="kpis"><div class="kpi"><small>Saldo</small><b>${n(l.quantidade)} un</b>${l.quantidade ? `<small>${n(m2(l))} m² · ${n(kgLote(l))} kg</small>` : ''}</div><div class="kpi"><small>Livres</small><b>${n(livre(l))}</b></div>${md.reserva ? `<div class="kpi"><small>Reservadas no MDMBox</small><b>${n(md.reserva)}</b></div>` : ''}${
        aReceber(l)
          ? `<div class="kpi"><small>A receber (OC)</small><b>${n(aReceber(l))}</b><small>${Object.entries(
              md.porFornecedor || {}
            )
              .map(([f, q]) => esc(f) + ' ' + n(q))
              .join(' · ')}</small></div>`
          : ''
      }<div class="kpi"><small>Destino</small><b style="font-size:14px">${esc(l.destino || '—')}</b></div></div>
      ${(l.reservas || []).length ? `<h3>Reservas</h3><ul>${l.reservas.map((r, i) => `<li>OF ${esc(r.numeroOF)} · ${esc(r.cliente || '')} — <b>${n(r.qtd)}</b> un ${ed ? `<button type="button" class="ghost" data-tira="${i}">tirar reserva</button>` : ''}</li>`).join('')}</ul>` : ''}
      ${
        ed
          ? `<fieldset><legend>Saída (baixa do estoque)</legend><div class="ch-2"><label>Quantidade<input name="q" type="number" inputmode="numeric" min="1" max="${l.quantidade}"></label><label>OF ou pedido<select name="of"><option value="">— sem OF —</option>${ofs.map((o) => `<option value="${o.id}">OF ${esc(o.numeroOF)} · ${esc(o.cliente)}${ofsRes.includes(o.id) ? ' (reservada)' : ''}</option>`).join('')}</select></label></div><label>Observação<input name="o"></label><button value="saida" class="primary ch-big">Baixar do estoque</button></fieldset>
      <details><summary>Ajustar contagem / outras ações</summary>${ehMdm(l) ? '<p class="mut">Este saldo vem do MDMBox: um ajuste aqui vale só até a próxima atualização. Corrija também no MDMBox.</p>' : ''}<div class="ch-2"><label>Quantidade contada no armazém<input name="aj" type="number" min="0" value="${l.quantidade}"></label><label>Motivo<input name="ajm" placeholder="ex.: inventário, avaria"></label></div><button value="ajuste">Salvar ajuste</button> <button value="reservar">Reservar para uma OF…</button> <button value="excluir" class="danger">Excluir lote (lançado errado)</button></details>`
          : ''
      }
      <h3>Movimentos</h3><div class="tw"><table><thead><tr><th>Quando</th><th>Tipo</th><th class="num">Qtd</th><th>OF / NF</th><th>Quem / obs.</th></tr></thead><tbody>${(
        l.movimentos || []
      )
        .slice()
        .reverse()
        .map(
          (m) =>
            `<tr><td>${U.fmtDateTime(m.em)}</td><td>${esc({ ENTRADA: 'Entrada', SAIDA: 'Saída', AJUSTE: 'Ajuste', RESERVA: 'Reserva' }[m.tipo] || m.tipo)}</td><td class="num">${m.tipo === 'SAIDA' ? '−' : m.tipo === 'AJUSTE' && m.qtd < 0 ? '' : '+'}${n(m.qtd)}</td><td>${m.numeroOF ? 'OF ' + esc(m.numeroOF) : m.nf ? 'NF ' + esc(m.nf) : ''}</td><td>${esc(m.usuario || '')}${m.obs ? ' · ' + esc(m.obs) : ''}${m.origem === 'programacao' ? ' · pela Programação' : m.origem === 'mdmbox' ? ' · <b>MDMBox</b>' : m.origem === 'inventario' ? ' · <b>Inventário</b>' : ''}</td></tr>`
        )
        .join('')}</tbody></table></div>
      <div class="actions"><button value="x" class="ghost" formnovalidate>Fechar</button></div></form>`);
    d.querySelectorAll('[data-tira]').forEach(
      (b) =>
        (b.onclick = async () => {
          const i = +b.dataset.tira,
            r = l.reservas[i],
            rs = l.reservas.filter((_, k) => k !== i);
          await mover(
            l,
            { reservas: rs, destino: rs.length ? l.destino : '' },
            { tipo: 'RESERVA', qtd: -r.qtd, numeroOF: r.numeroOF, obs: 'reserva retirada' },
            `Reserva da OF ${r.numeroOF} retirada do lote`
          );
          P.ui.close();
          render(root);
        })
    );
    d.onclose = async () => {
      const v = d.returnValue,
        f = d.querySelector('form');
      if (v === 'saida') {
        const q = Math.round(+f.q.value);
        if (!(q > 0) || q > l.quantidade) return P.ui.toast('Quantidade inválida.', 'err');
        await baixar(l, q, ctx.ped.get(f.of.value), f.o.value.trim());
        P.ui.toast(`Baixa de ${q} chapas.`);
        return render(root);
      }
      if (v === 'ajuste') {
        const q = Math.max(0, Math.round(+f.aj.value));
        if (q === l.quantidade) return;
        if (!f.ajm.value.trim()) return P.ui.toast('Informe o motivo do ajuste.', 'err');
        await mover(
          l,
          { quantidade: q },
          { tipo: 'AJUSTE', qtd: q - l.quantidade, obs: f.ajm.value.trim() },
          `Ajuste de contagem: ${l.quantidade} → ${q} (${f.ajm.value.trim()})`
        );
        return render(root);
      }
      if (v === 'reservar') {
        const x = await P.ui.prompt('Reservar para qual OF?', 'Número da OF');
        const o = x && ctx.pedidos.find((y) => String(y.numeroOF) === x.replace(/\D/g, ''));
        if (!o) return x && P.ui.toast('OF não encontrada.', 'err');
        return reservar(root, l, o, livre(l));
      }
      if (v === 'excluir') {
        if (
          !(await P.ui.confirm('Excluir lote', 'Excluir este lote? Use só se foi lançado errado (fica no histórico).'))
        )
          return;
        await P.repo(COL).update(
          l.id,
          { ativo: false },
          { motivo: 'Lote excluído (lançado errado)', acao: 'desconsiderado' }
        );
        return render(root);
      }
    };
  }
  async function reservar(root, l, o, sugestao) {
    const q0 = Math.min(livre(l), Math.max(1, sugestao || 0));
    const v = await P.ui.prompt(
      `Reservar chapas ${l.tipo} ${l.largura}×${l.comprimento} para a OF ${o.numeroOF}`,
      `Quantas chapas? (livres: ${livre(l)}; sugestão: ${q0})`
    );
    if (v == null) return;
    const q = Math.round(+String(v).replace(/\D/g, '') || q0);
    if (!(q > 0) || q > livre(l)) return P.ui.toast(`Só há ${livre(l)} chapas livres neste lote.`, 'err');
    const rs = [...(l.reservas || [])],
      i = rs.findIndex((r) => r.pedidoId === o.id);
    if (i >= 0) rs[i] = { ...rs[i], qtd: rs[i].qtd + q };
    else rs.push({ pedidoId: o.id, numeroOF: o.numeroOF, cliente: o.cliente, qtd: q, em: U.nowISO() });
    await mover(
      l,
      { reservas: rs, destino: l.destino || o.cliente },
      { tipo: 'RESERVA', qtd: q, numeroOF: o.numeroOF, pedidoId: o.id, obs: 'reservada para a OF' },
      `${q} chapas reservadas para a OF ${o.numeroOF}`
    );
    if (o.situacaoMaterial === 'AGUARDANDO_CHAPA' && (!P.auth || P.auth.podeGravar('pedidos')))
      await P.repo('pedidos').update(
        o.id,
        { situacaoMaterial: 'DISPONIVEL' },
        { motivo: 'Chapa reservada no estoque de chapas' }
      );
    P.ui.toast(`${q} chapas reservadas para a OF ${o.numeroOF}.`);
    render(root);
  }

  let raizAtual = null;
  if (window.addEventListener)
    window.addEventListener('pcp:chapas-mdmbox', () => {
      if (raizAtual && raizAtual.isConnected && /chapas/.test(location.hash) && !document.querySelector('dialog[open]'))
        render(raizAtual);
    });
  (P.modules = P.modules || {}).chapas = (root) => {
    raizAtual = root;
    return render(root);
  };
})();
