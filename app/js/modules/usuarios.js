/* Tela Usuários (só administrador, modo servidor): criar acessos, liberar o que cada um pode alterar ou só visualizar. */
(function () {
  const P = window.PCP,
    { esc } = P.util;
  async function render(root) {
    const A = P.auth;
    if (!A || A.modo !== 'servidor') {
      root.innerHTML =
        '<h1>Usuários</h1><div class="warnbox">Login e usuários só existem quando o sistema roda pelo servidor da rede.</div>';
      return;
    }
    if (!A.usuario.admin) {
      root.innerHTML = '<h1>Usuários</h1><div class="errbox">Só o administrador gerencia usuários.</div>';
      return;
    }
    const r = await A.api('GET', 'api/usuarios');
    if (!r.ok) {
      root.innerHTML = `<div class="errbox">${esc(r.j.erro || 'Erro')}</div>`;
      return;
    }
    const us = Array.isArray(r.j) ? r.j : [],
      areas = A.areas;
    const sel = (u, a) =>
      `<select data-u="${esc(u.usuario)}" data-area="${a.id}"${u.admin ? ' disabled' : ''}>${A.NIVEIS.map(([v, l]) => `<option value="${v}"${(u.admin ? 'editar' : (u.permissoes || {})[a.id] || 'ver') === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    root.innerHTML = `<h1>Usuários e permissões</h1>
      <p class="sub">Cada pessoa entra com o próprio usuário e senha. Para cada área escolha: <b>Não vê</b> (some do menu), <b>Só visualiza</b> (vê e baixa o Excel, mas não altera) ou <b>Pode alterar</b>. O administrador tem acesso total. O servidor confere a permissão a cada gravação.</p>
      <div class="card"><h2>Novo usuário</h2><form id="nu" class="grid2">
        <label>Nome<input name="nome" required></label><label>Usuário (sem espaço e sem acento)<input name="usuario" required pattern="[a-zA-Z0-9._\\-]{2,30}"></label>
        <label>Senha provisória (mínimo 6)<input name="senha" type="text" required minlength="6" autocomplete="off"></label>
        <label class="chk" style="align-self:end"><input type="checkbox" name="admin"> Administrador (acesso total)</label>
        <div class="wide"><small class="mut">Permissões iniciais: todas as áreas como <b>Só visualiza</b>. Ajuste na tabela abaixo. No primeiro acesso a pessoa troca a senha provisória.</small></div>
        <div id="nuErr" class="wide"></div><div class="actions wide"><button class="primary">Criar usuário</button></div></form></div>
      <div class="card tw"><table><thead><tr><th>Usuário</th>${areas.map((a) => `<th>${esc(a.nome)}</th>`).join('')}<th>Admin</th><th>Ativo</th><th></th></tr></thead><tbody>
      ${us
        .map(
          (
            u
          ) => `<tr${u.ativo === false ? ' class="linha-cancelada"' : ''}><td><b>${esc(u.nome)}</b><br><small class="mut">${esc(u.usuario)}${u.trocarSenha ? ' · senha provisória' : ''}</small></td>${areas.map((a) => `<td>${sel(u, a)}</td>`).join('')}
        <td><input type="checkbox" data-admin="${esc(u.usuario)}"${u.admin ? ' checked' : ''}${u.usuario === A.usuario.usuario ? ' disabled title="Você não pode tirar o seu próprio acesso de administrador"' : ''}></td>
        <td><input type="checkbox" data-ativo="${esc(u.usuario)}"${u.ativo !== false ? ' checked' : ''}${u.usuario === A.usuario.usuario ? ' disabled' : ''}></td>
        <td><button data-reset="${esc(u.usuario)}">Nova senha</button></td></tr>`
        )
        .join('')}
      </tbody></table></div>
      <p class="mut">Telas Exportar Excel e Histórico são só de consulta e ficam abertas a todos. Sistema (backup/restauração) e Usuários são só do administrador.</p>`;
    const salvar = async (dados, msg) => {
      const x = await A.api('POST', 'api/usuarios', dados);
      if (!x.ok) {
        P.ui.toast(x.j.erro || 'Erro', 'err');
        return render(root);
      }
      if (msg) P.ui.toast(msg);
      if (dados.usuario === A.usuario.usuario) location.reload();
    };
    root.querySelectorAll('select[data-area]').forEach(
      (s) =>
        (s.onchange = async () => {
          const u = us.find((y) => y.usuario === s.dataset.u),
            perm = { ...(u.permissoes || {}) };
          perm[s.dataset.area] = s.value;
          u.permissoes = perm;
          await salvar({ usuario: u.usuario, permissoes: perm }, `Permissão de ${u.nome} atualizada.`);
        })
    );
    root.querySelectorAll('[data-admin]').forEach(
      (c) =>
        (c.onchange = async () => {
          await salvar({ usuario: c.dataset.admin, admin: c.checked }, 'Atualizado.');
          render(root);
        })
    );
    root.querySelectorAll('[data-ativo]').forEach(
      (c) =>
        (c.onchange = async () => {
          await salvar(
            { usuario: c.dataset.ativo, ativo: c.checked },
            c.checked ? 'Usuário reativado.' : 'Usuário desativado (não consegue mais entrar).'
          );
          render(root);
        })
    );
    root.querySelectorAll('[data-reset]').forEach(
      (b) =>
        (b.onclick = async () => {
          const s = await P.ui.prompt(
            `Nova senha para ${b.dataset.reset}`,
            'Senha provisória (mínimo 6 caracteres). A pessoa troca no próximo acesso.'
          );
          if (!s) return;
          if (s.length < 6) return P.ui.toast('A senha precisa ter pelo menos 6 caracteres.', 'err');
          await salvar({ usuario: b.dataset.reset, senha: s }, 'Senha provisória definida.');
          render(root);
        })
    );
    const f = root.querySelector('#nu');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const perm = {};
      areas.forEach((a) => (perm[a.id] = 'ver'));
      const x = await A.api('POST', 'api/usuarios', {
        nome: f.nome.value.trim(),
        usuario: f.usuario.value.trim().toLowerCase(),
        senha: f.senha.value,
        admin: f.admin.checked,
        permissoes: perm,
      });
      if (!x.ok) {
        root.querySelector('#nuErr').innerHTML = `<div class="errbox">${esc(x.j.erro || 'Erro')}</div>`;
        return;
      }
      P.ui.toast('Usuário criado.');
      render(root);
    };
  }
  (P.modules = P.modules || {}).usuarios = render;
})();
