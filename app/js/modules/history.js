(function () {
  const P = window.PCP,
    { esc } = P.util,
    F = { q: '', ent: '' };
  async function render(root) {
    const all = await P.history.list();
    root.innerHTML = `<h1>Histórico de alterações</h1><p class="sub">Registro permanente: toda criação, alteração, importação e mudança de reserva fica aqui.</p>
      <div class="bar"><input id="q" type="search" placeholder="Buscar registro, usuário, motivo" value="${esc(F.q)}"><select id="e"><option value="">Todas as entidades</option>${['pedidos', 'maquinas', 'config'].map((x) => `<option${F.ent === x ? ' selected' : ''}>${x}</option>`).join('')}</select><span class="grow"></span><span id="cnt" class="mut"></span></div>
      <div class="tw"><table class="card-tbl"><thead><tr><th>Data/hora</th><th>Usuário</th><th>Registro</th><th>Ação</th><th>Alterações</th><th>Motivo</th></tr></thead><tbody id="hb"></tbody></table></div>`;
    const draw = () => {
      const q = P.util.norm(F.q),
        l = all.filter(
          (h) =>
            (!F.ent || h.entidade === F.ent) &&
            (!q || P.util.norm([h.rotulo, h.usuario, h.motivo, h.acao].join(' ')).includes(q))
        );
      root.querySelector('#cnt').textContent = `${Math.min(l.length, 500)} de ${l.length}`;
      root.querySelector('#hb').innerHTML =
        l
          .slice(0, 500)
          .map(
            (
              h
            ) => `<tr><td data-l="Data/hora">${P.util.fmtDateTime(h.ts)}</td><td data-l="Usuário">${esc(h.usuario)}</td><td data-l="Registro"><b>${esc(h.rotulo)}</b></td><td data-l="Ação">${esc(h.acao)}</td>
        <td data-l="Alterações">${(h.campos || []).map((c) => `<span class="mut">${esc(c.campo)}:</span> ${esc(P.history.short(c.de))} → ${esc(P.history.short(c.para))}`).join('<br>')}</td><td data-l="Motivo">${esc(h.motivo)}</td></tr>`
          )
          .join('') || '<tr><td colspan="6" class="mut">Sem registros.</td></tr>';
    };
    draw();
    root.querySelector('#q').oninput = (e) => {
      F.q = e.target.value;
      draw();
    };
    root.querySelector('#e').onchange = (e) => {
      F.ent = e.target.value;
      draw();
    };
  }
  (P.modules = P.modules || {}).historico = render;
})();
