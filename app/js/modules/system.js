(function () {
  const P = window.PCP,
    U = P.ui,
    { esc } = P.util;
  async function render(root) {
    const dump = await P.storage.dump();
    const demos = await P.seed.pedidosDemonstracao();
    root.innerHTML = `<h1>Sistema</h1><p class="sub">Usuário (usado no histórico), backup local e dados TESTE.</p>
      <div class="card"><h2>Usuário atual</h2><div class="bar"><input id="u" value="${esc(P.session.usuario())}" maxlength="60"><button id="su">Salvar nome</button></div><p class="mut">Sem login nesta versão: o nome só identifica quem fez cada alteração.</p></div>
      <div class="card"><h2>Backup (JSON)</h2><p class="mut">${dump.pedidos.length} pedidos · ${dump.maquinas.length} máquinas · ${dump.historico.length} registros de histórico</p><div class="bar"><button id="bk">Baixar backup</button><input type="file" id="rs" accept=".json"></div></div>
      <div class="card"><h2>Limpar pedidos de demonstração</h2><p class="mut">Encontrados <b>${demos.length} pedido(s) fictício(s) da demonstração inicial</b>. Esta limpeza não afeta OFs importadas, pedidos reais, máquinas ou configurações. O histórico de alterações é preservado.</p>
      ${
        demos.length
          ? `<details><summary>Conferir pedidos que serão removidos</summary><ul>${demos.map((o) => `<li>Pedido ${esc(o.numero)} — ${esc(o.cliente)} — ${esc(o.produto)} ${o.status === 'Cancelado' ? '(cancelado)' : ''}</li>`).join('')}</ul></details>
      <label class="chk" style="margin:12px 0"><input type="checkbox" id="backup-ok"> Já baixei um backup em Sistema → Baixar backup.</label><button class="danger" id="clean-demo" disabled>Remover ${demos.length} pedidos de TESTE</button>`
          : '<p class="mut">Nenhum pedido fictício da demonstração inicial restante.</p>'
      }
      </div>
      <details class="card"><summary><b>Ferramentas de demonstração (avançado)</b></summary><p class="mut">Atenção: substitui todas as máquinas e pedidos atuais por registros fictícios de demonstração, inclusive os importados. Não utilize após iniciar a operação real.</p><button class="danger" id="seed">Recarregar dados TESTE</button></details>`;
    root.querySelector('#su').onclick = () => {
      P.session.setUsuario(root.querySelector('#u').value.trim() || 'PCP (TESTE)');
      P.app.who();
      U.toast('Usuário salvo.');
    };
    root.querySelector('#bk').onclick = async () =>
      P.util.download(
        new Blob([JSON.stringify(await P.storage.dump(), null, 1)], { type: 'application/json' }),
        `backup_pcp_${P.util.today()}.json`
      );
    root.querySelector('#rs').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const o = JSON.parse(await f.text());
        if (!Array.isArray(o.pedidos) || !Array.isArray(o.maquinas)) throw new Error('arquivo não é um backup do PCP.');
        if (
          !(await U.confirm(
            'Restaurar backup',
            P.auth && P.auth.modo === 'servidor'
              ? 'Isto substitui TODOS os dados do servidor (para todos os usuários) pelo conteúdo do arquivo. Usuários e senhas não mudam.'
              : 'Isto substitui todos os dados locais pelo conteúdo do arquivo.',
            'Restaurar'
          ))
        )
          return;
        await P.storage.restore(o);
        await P.seed.migrate();
        U.toast('Backup restaurado.');
        P.app.refresh();
      } catch (err) {
        U.toast('Backup inválido: ' + err.message, 'err');
      }
    };
    if (demos.length) {
      const btn = root.querySelector('#clean-demo'),
        agree = root.querySelector('#backup-ok');
      agree.onchange = () => {
        btn.disabled = !agree.checked;
      };
      btn.onclick = async () => {
        if (!agree.checked) return;
        const atuais = await P.seed.pedidosDemonstracao();
        const ids = demos.map((o) => o.id).filter((id) => atuais.some((a) => a.id === id));
        if (!ids.length) {
          U.toast('Os pedidos de teste já foram removidos.');
          P.app.refresh();
          return;
        }
        const msg = `Serão removidos definitivamente <b>${ids.length} pedidos fictícios da demonstração</b>. Os <b>${dump.pedidos.length - demos.length} outros pedidos</b> e as máquinas não serão apagados. O histórico permanecerá. Esta ação não pode ser desfeita sem restaurar backup.`;
        if (!(await U.confirm('Remover pedidos TESTE?', msg, 'Remover pedidos de teste'))) return;
        try {
          const n = await P.seed.removerPedidosDemonstracao(ids);
          U.toast(`${n} pedido(s) de demonstração removido(s).`);
          P.app.refresh();
        } catch (e) {
          U.toast('Erro na limpeza: ' + e.message, 'err');
        }
      };
    }
    root.querySelector('#seed').onclick = async () => {
      if (
        await U.confirm(
          'Recarregar dados TESTE',
          'Máquinas e pedidos atuais serão substituídos pelos dados fictícios. Deseja continuar?',
          'Recarregar'
        )
      ) {
        await P.seed.load();
        U.toast('Dados TESTE carregados.');
        P.app.refresh();
      }
    };
  }
  (P.modules = P.modules || {}).sistema = render;
})();
