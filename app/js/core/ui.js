/* Helpers de interface: diálogos, formulários gerados a partir do esquema, selos de status/prioridade. */
(function () {
  const P = window.PCP,
    { esc } = P.util,
    $ = (s, r = document) => r.querySelector(s);
  function field(f, val) {
    const n = `name="${f.k}"`,
      req = (f.req ? ' required' : '') + (f.disabled ? ' disabled' : ''),
      help = f.help ? `<small>${esc(f.help)}</small>` : '';
    if (f.type === 'checks')
      return `<div class="wide checks"><span class="lbl">${esc(f.label)}</span><div class="chkrow">${f.options.map(([k, l]) => `<label class="chk"><input type="checkbox" name="${f.k}" value="${esc(k)}"${(val || []).includes(k) ? ' checked' : ''}> ${esc(l)}</label>`).join('')}</div>${help}</div>`;
    if (f.type === 'checkbox')
      return `<label class="chk"><input type="checkbox" ${n}${val ? ' checked' : ''}> ${esc(f.label)}</label>`;
    let c;
    if (f.type === 'select')
      c = `<select ${n}${req}><option value="">—</option>${f.options.map(([k, l]) => `<option value="${esc(k)}"${val === k ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else if (f.type === 'textarea') c = `<textarea ${n} rows="2">${esc(val)}</textarea>`;
    else
      c = `<input ${n} type="${f.type}"${f.type === 'number' ? ` step="${f.step || 'any'}" min="0"` : ''} value="${esc(val)}"${req}>`;
    return `<label class="${f.wide ? 'wide' : ''}">${esc(f.label)}${f.req ? ' *' : ''}${c}${help}</label>`;
  }
  P.ui = {
    $,
    toast(msg, type = 'ok') {
      const t = document.createElement('div');
      t.className = 'toast ' + type;
      t.textContent = msg;
      $('#toasts').append(t);
      setTimeout(() => t.remove(), type === 'err' ? 8000 : 3500);
    },
    open(html) {
      const d = $('#dlg');
      d.onclose = null;
      d.innerHTML = html;
      if (!d.open) d.showModal();
      return d;
    },
    close() {
      const d = $('#dlg');
      if (d.open) d.close();
    },
    prompt(title, label) {
      return new Promise((res) => {
        const d = P.ui.open(
          `<form method="dialog" class="dlg"><h2>${esc(title)}</h2><label>${esc(label)}<textarea name="t" rows="3" required></textarea></label><div class="actions"><button value="x" formnovalidate class="ghost">Cancelar</button><button value="ok" class="primary">Confirmar</button></div></form>`
        );
        d.onclose = () => res(d.returnValue === 'ok' ? d.querySelector('[name=t]').value.trim() || null : null);
      });
    },
    confirm(title, msg, okLabel = 'Confirmar') {
      return new Promise((res) => {
        const d = P.ui.open(
          `<form method="dialog" class="dlg"><h2>${esc(title)}</h2><p>${msg}</p><div class="actions"><button value="x" class="ghost">Cancelar</button><button value="ok" class="primary">${esc(okLabel)}</button></div></form>`
        );
        d.onclose = () => res(d.returnValue === 'ok');
      });
    },
    form(fields, v = {}) {
      let h = '',
        g = null;
      for (const f of fields) {
        if (f.group !== g) {
          if (g !== null) h += '</fieldset>';
          h += `<fieldset${f.only ? ` data-only="${f.only}"` : ''}><legend>${esc(f.group)}</legend>`;
          g = f.group;
        }
        h += field(f, v[f.k]);
      }
      return h + '</fieldset>';
    },
    readForm(form, fields) {
      const o = {};
      for (const f of fields) {
        if (f.type === 'checks') {
          o[f.k] = [...form.querySelectorAll(`input[type=checkbox][name="${f.k}"]`)]
            .filter((e) => e.checked)
            .map((e) => e.value);
          continue;
        }
        const el = form.elements[f.k];
        if (!el) continue;
        o[f.k] =
          f.type === 'checkbox'
            ? el.checked
            : f.type === 'number'
              ? el.value === ''
                ? null
                : Number(el.value)
              : el.value.trim();
      }
      return o;
    },
    errBox: (msgs) =>
      `<div class="errbox"><b>Corrija antes de salvar:</b><ul>${msgs.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>`,
    statusBadge: (s) => `<span class="st ${P.rules.slug(s)}">${esc(s)}</span>`,
    prioBadge: (p) => `<span class="pr ${esc(p)}" title="${esc(P.schema.PRIORIDADES[p] || '')}">${esc(p)}</span>`,
    grupoChip: (g) =>
      g ? `<span class="grp"><i style="background:hsl(${P.util.hue(g)} 45% 45%)"></i>${esc(g)}</span>` : '',
  };
})();
