(function () {
  const P = window.PCP,
    U = P.ui,
    stamp = () => P.util.today().replace(/-/g, '');
  const inRange = (v, de, ate) => (!de || v >= de) && (!ate || v <= ate);
  async function render(root) {
    root.innerHTML = `<h1>Exportar para Excel</h1><p class="sub">O arquivo de pedidos exportado pode ser reimportado. Programação, paradas, produção e estoque serão exportados nos próximos blocos.</p>${P.excel.aviso()}
      <div class="grid2"><div class="card"><h2>Pedidos</h2><div class="bar"><label>Prazo de <input type="date" id="pd"></label><label>até <input type="date" id="pa"></label></div><button class="primary" data-x="ped">Exportar pedidos</button></div>
      <div class="card"><h2>Máquinas</h2><p class="mut">Cadastro completo, incluindo campos técnicos ainda não configurados.</p><button class="primary" data-x="maq">Exportar máquinas</button></div>
      <div class="card"><h2>Histórico de alterações</h2><div class="bar"><label>De <input type="date" id="hd"></label><label>até <input type="date" id="ha"></label></div><button class="primary" data-x="his">Exportar histórico</button></div></div>`;
    root.onclick = async (e) => {
      const b = e.target.closest('[data-x]');
      if (!b) return;
      try {
        const [orders, machines] = [await P.repo('pedidos').list(), await P.repo('maquinas').list()],
          v = (id) => root.querySelector(id).value;
        if (b.dataset.x === 'ped') {
          const l = orders.filter((o) => inRange(o.prazoEntrega || '', v('#pd'), v('#pa')));
          P.excel.save([['Pedidos', P.excel.ordersAoa(l, machines)]], `pedidos_${stamp()}.xlsx`);
          U.toast(`${l.length} pedido(s) exportado(s).`);
        }
        if (b.dataset.x === 'maq') {
          P.excel.save([['Máquinas', P.excel.machinesAoa(machines)]], `maquinas_${stamp()}.xlsx`);
          U.toast(`${machines.length} máquina(s) exportada(s).`);
        }
        if (b.dataset.x === 'his') {
          const l = (await P.history.list()).filter((h) => inRange(h.ts.slice(0, 10), v('#hd'), v('#ha')));
          P.excel.save([['Histórico', P.excel.historyAoa(l)]], `historico_${stamp()}.xlsx`);
          U.toast(`${l.length} registro(s) exportado(s).`);
        }
      } catch (err) {
        U.toast(err.message, 'err');
      }
    };
  }
  (P.modules = P.modules || {}).exportar = render;
})();
