// ═══════════════════════════════════════════════════════════════════
//  📊 REPORTES — filtro de pedidos por cliente(s), producto(s),
//  especificación(es), estado, fechas y origen (generales / de ruta).
//  Es independiente de la lista de Pedidos y de Rutas (no los modifica).
// ═══════════════════════════════════════════════════════════════════
var RP = window.RP = window.RP || {
  clientIds: [], prodIds: [], specKeys: [],           // specKeys: "productId:specId"
  origin: 'all',                                       // all | general | route
  statuses: ['Concluido'],                             // por defecto solo Concluido
  from: '', to: '',
  includeBonus: true, bonusFiltered: false,
  built: false
};

function rpEsc(t) { return String(t == null ? '' : t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'); }

// Id de especificación de una línea (los pedidos viejos sin specId usan la única que tenga el producto)
function rpLineSpecId(line, p) {
  if (line.specId != null) return Number(line.specId);
  if (p && p.specs && p.specs.length === 1) return Number(p.specs[0].id);
  return null;
}

// ¿La línea (venta o bonificación) cumple el filtro de producto/especificación?
function rpLineMatches(line, pid) {
  if (!RP.prodIds.length && !RP.specKeys.length) return true;
  pid = Number(pid);
  const p = S.products.find(x => x.id === pid);
  const keysOfPid = RP.specKeys.filter(k => Number(k.split(':')[0]) === pid);
  if (keysOfPid.length) return keysOfPid.includes(pid + ':' + rpLineSpecId(line, p));
  return RP.prodIds.includes(pid);
}

function rpFilteredOrders() {
  const prospectIds = new Set(S.clients.filter(c => c.isProspect).map(c => c.id));
  const hasProdFilter = RP.prodIds.length || RP.specKeys.length;
  let list = S.orders.filter(o => !o.cancelled && !prospectIds.has(Number(o.clientId)));
  if (RP.statuses.length) list = list.filter(o => RP.statuses.includes(o.status));
  else list = [];
  if (RP.origin === 'general') list = list.filter(o => !o.routeId);
  else if (RP.origin === 'route') list = list.filter(o => !!o.routeId);
  if (RP.clientIds.length) list = list.filter(o => RP.clientIds.includes(Number(o.clientId)));
  if (RP.from || RP.to) list = list.filter(o => { const d = toYMD(o.date); return (!RP.from || d >= RP.from) && (!RP.to || d <= RP.to); });
  if (hasProdFilter) {
    list = list.filter(o => {
      if ((o.items || []).some(it => rpLineMatches(it, it.productId || it.pid))) return true;
      if (!RP.includeBonus) return false;
      const bl = o.bonusLines || [];
      if (!bl.length) return false;
      return RP.bonusFiltered ? bl.some(b => rpLineMatches(b, b.productId)) : true;
    });
  }
  list.sort((a, b) => { const td = ordDateTs(b) - ordDateTs(a); return td !== 0 ? td : b.id - a.id; });
  return list;
}

function rpOrderWeightKg(o) {
  return (o.items || []).reduce((s, it) => {
    const p = S.products.find(x => x.id === Number(it.productId || it.pid));
    const w = it.specWeightKg != null ? it.specWeightKg : (p && p.weightKg);
    return s + (w ? Number(it.qty) * Number(w) : 0);
  }, 0);
}

// ── Pantalla ───────────────────────────────────────────────────────
function renderReports() {
  const page = document.getElementById('page-reports');
  if (!page) return;
  if (!RP.built) {
    page.innerHTML = `
    <div style="padding:12px 12px 0"><div class="sec" style="margin-bottom:8px;border:none">📊 Reportes</div></div>
    <div style="padding:0 12px 10px">
      <div style="background:#1e2236;border:1px solid #2a3050;border-radius:12px;padding:12px">

        <div style="font-size:11px;color:#94a3b8;font-weight:700;margin-bottom:4px">CLIENTE(S) <span style="font-weight:400;color:#64748b">(vacío = todos)</span></div>
        <div style="position:relative">
          <input id="rp-cli-q" class="inp" autocomplete="off" placeholder="🔍 Buscar cliente..." oninput="rpSuggest('cli')" onfocus="rpSuggest('cli')" onblur="setTimeout(()=>rpHideDrop('cli'),250)" style="margin:0"/>
          <div id="rp-cli-drop" class="ac-drop"></div>
        </div>
        <div id="rp-cli-chips" style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px"></div>

        <div style="font-size:11px;color:#94a3b8;font-weight:700;margin-bottom:4px">PRODUCTO(S) <span style="font-weight:400;color:#64748b">(vacío = todos)</span></div>
        <div style="position:relative">
          <input id="rp-prod-q" class="inp" autocomplete="off" placeholder="🔍 Buscar producto..." oninput="rpSuggest('prod')" onfocus="rpSuggest('prod')" onblur="setTimeout(()=>rpHideDrop('prod'),250)" style="margin:0"/>
          <div id="rp-prod-drop" class="ac-drop"></div>
        </div>
        <div id="rp-prod-chips" style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px"></div>

        <div style="font-size:11px;color:#94a3b8;font-weight:700;margin-bottom:4px">ESPECIFICACIÓN(ES) <span id="rp-spec-hint" style="font-weight:400;color:#64748b"></span></div>
        <div style="position:relative">
          <input id="rp-spec-q" class="inp" autocomplete="off" placeholder="🔍 Buscar especificación..." oninput="rpSuggest('spec')" onfocus="rpSuggest('spec')" onblur="setTimeout(()=>rpHideDrop('spec'),250)" style="margin:0"/>
          <div id="rp-spec-drop" class="ac-drop"></div>
        </div>
        <div id="rp-spec-chips" style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px"></div>

        <div style="font-size:11px;color:#94a3b8;font-weight:700;margin-bottom:4px">ESTADO</div>
        <div id="rp-status" style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px"></div>

        <div style="font-size:11px;color:#94a3b8;font-weight:700;margin-bottom:4px">ORIGEN DE LOS PEDIDOS</div>
        <div id="rp-origin" style="display:flex;flex-direction:column;gap:5px;margin-bottom:10px"></div>

        <div style="font-size:11px;color:#94a3b8;font-weight:700;margin-bottom:4px">FECHAS</div>
        <div style="display:flex;gap:6px;margin-bottom:6px">
          <input type="date" id="rp-from" class="inp" style="margin:0;flex:1;min-width:0" onchange="RP.from=this.value;rpRenderResults()"/>
          <input type="date" id="rp-to" class="inp" style="margin:0;flex:1;min-width:0" onchange="RP.to=this.value;rpRenderResults()"/>
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:10px">
          <button class="bs" style="font-size:11px;padding:4px 8px" onclick="rpPreset('hoy')">Hoy</button>
          <button class="bs" style="font-size:11px;padding:4px 8px" onclick="rpPreset('semana')">Esta semana</button>
          <button class="bs" style="font-size:11px;padding:4px 8px" onclick="rpPreset('mes')">Este mes</button>
          <button class="bs" style="font-size:11px;padding:4px 8px" onclick="rpPreset('mes_ant')">Mes anterior</button>
          <button class="bs" style="font-size:11px;padding:4px 8px;color:#ef4444;border-color:#ef4444" onclick="rpPreset('')">✕ Limpiar</button>
        </div>

        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:6px;padding:8px;background:#0d0f18;border-radius:8px;border:1px solid #2a3050">
          <input type="checkbox" id="rp-bonus" checked style="width:16px;height:16px;accent-color:#10b981" onchange="RP.includeBonus=this.checked;rpRenderResults()"/>
          <span style="font-size:12px;color:#f1f5f9">Incluir bonificaciones</span>
        </label>
        <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:10px;padding:8px;background:#0d0f18;border-radius:8px;border:1px solid #2a3050">
          <input type="checkbox" id="rp-bonus-f" style="width:16px;height:16px;accent-color:#10b981" onchange="RP.bonusFiltered=this.checked;rpRenderResults()"/>
          <span style="font-size:12px;color:#f1f5f9">Filtrar también las bonificaciones por producto/especificación</span>
        </label>
        <button class="bs" style="width:100%;font-size:12px;padding:8px" onclick="rpClearAll()">✕ Limpiar todos los filtros</button>
      </div>
    </div>
    <div id="rp-summary" style="padding:0 12px"></div>
    <div id="rp-results" style="padding:0 12px 20px"></div>`;
    RP.built = true;
  }
  rpRenderChips();
  rpRenderStatus();
  rpRenderOrigin();
  const f = document.getElementById('rp-from'), t = document.getElementById('rp-to');
  if (f) f.value = RP.from; if (t) t.value = RP.to;
  rpRenderResults();
}

function rpChip(label, onclick) {
  return `<span style="display:inline-flex;align-items:center;gap:6px;background:#1e3a5f;border:1px solid #3b82f6;color:#bfdbfe;border-radius:14px;padding:3px 6px 3px 10px;font-size:12px">${rpEsc(label)}<button onclick="${onclick}" style="background:none;border:none;color:#93c5fd;cursor:pointer;font-size:14px;padding:0 2px">✕</button></span>`;
}

function rpRenderChips() {
  const cl = document.getElementById('rp-cli-chips');
  if (cl) cl.innerHTML = RP.clientIds.map(id => { const c = S.clients.find(x => x.id === id); return rpChip(c ? c.name : '#'+id, `rpRemove('cli',${id})`); }).join('');
  const pr = document.getElementById('rp-prod-chips');
  if (pr) pr.innerHTML = RP.prodIds.map(id => { const p = S.products.find(x => x.id === id); return rpChip(p ? p.name : '#'+id, `rpRemove('prod',${id})`); }).join('');
  const sp = document.getElementById('rp-spec-chips');
  if (sp) sp.innerHTML = RP.specKeys.map(k => rpChip(rpSpecName(k), `rpRemove('spec','${k}')`)).join('');
  const hint = document.getElementById('rp-spec-hint');
  if (hint) hint.textContent = RP.prodIds.length ? '(sugeridas según los productos elegidos)' : '(vacío = todas)';
}

function rpSpecName(key) {
  const [pid, sid] = key.split(':').map(Number);
  const p = S.products.find(x => x.id === pid);
  const s = p && (p.specs || []).find(x => Number(x.id) === sid);
  return (p ? p.name : '#' + pid) + (s && s.label ? ' · ' + s.label : '');
}

function rpRemove(kind, v) {
  if (kind === 'cli')  RP.clientIds = RP.clientIds.filter(x => x !== Number(v));
  if (kind === 'prod') RP.prodIds   = RP.prodIds.filter(x => x !== Number(v));
  if (kind === 'spec') RP.specKeys  = RP.specKeys.filter(x => x !== v);
  rpRenderChips(); rpRenderResults();
}

function rpHideDrop(kind) { const d = document.getElementById('rp-' + kind + '-drop'); if (d) d.classList.remove('open'); }

// Sugerencias (clientes / productos / especificaciones)
function rpSuggest(kind) {
  const inp = document.getElementById('rp-' + kind + '-q');
  const drop = document.getElementById('rp-' + kind + '-drop');
  if (!inp || !drop) return;
  const q = normalizeStr(inp.value || '');
  let opts = [];
  if (kind === 'cli') {
    opts = S.clients.filter(c => !c.isProspect && !RP.clientIds.includes(c.id) && normalizeStr(c.name).includes(q))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es')).map(c => ({ label: c.name, act: `rpPick('cli',${c.id})` }));
  } else if (kind === 'prod') {
    opts = S.products.filter(p => !RP.prodIds.includes(p.id) && normalizeStr(p.name).includes(q))
      .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'es')).map(p => ({ label: p.name, act: `rpPick('prod',${p.id})` }));
  } else {
    // Especificaciones: solo las de los productos elegidos (o de todos si no hay ninguno)
    const prods = RP.prodIds.length ? S.products.filter(p => RP.prodIds.includes(p.id)) : S.products;
    prods.forEach(p => {
      ensureProductSpecs(p);
      const showAll = p.specs.length > 1;
      p.specs.forEach(s => {
        if (!showAll && !(s.label || '').trim()) return;     // producto de una sola especificación sin nombre: no aporta
        const key = p.id + ':' + s.id;
        const name = p.name + (s.label ? ' · ' + s.label : '');
        if (RP.specKeys.includes(key) || !normalizeStr(name).includes(q)) return;
        opts.push({ label: name + (s.weightKg ? ' · ' + s.weightKg + 'kg' : ''), act: `rpPick('spec','${key}')` });
      });
    });
    opts.sort((a, b) => a.label.localeCompare(b.label, 'es'));
  }
  drop.innerHTML = opts.slice(0, 60).map(o => `<div onmousedown="${o.act}" ontouchstart="${o.act}" style="padding:9px 12px;font-size:13px;color:#e2e8f0;border-bottom:1px solid #2a3050;cursor:pointer">${rpEsc(o.label)}</div>`).join('')
    || '<div style="padding:9px 12px;font-size:12px;color:#64748b">Sin resultados</div>';
  drop.classList.add('open');
}

function rpPick(kind, v) {
  if (kind === 'cli'  && !RP.clientIds.includes(Number(v))) RP.clientIds.push(Number(v));
  if (kind === 'prod' && !RP.prodIds.includes(Number(v)))   RP.prodIds.push(Number(v));
  if (kind === 'spec' && !RP.specKeys.includes(v))          RP.specKeys.push(v);
  const inp = document.getElementById('rp-' + kind + '-q'); if (inp) inp.value = '';
  rpHideDrop(kind); rpRenderChips(); rpRenderResults();
}

function rpRenderStatus() {
  const el = document.getElementById('rp-status'); if (!el) return;
  const defs = [['Cotización','📄','#2a3050','#cbd5e1'], ['Confirmado','✅','#1e3a5f','#60a5fa'], ['Concluido','✔','#052e16','#10b981']];
  el.innerHTML = defs.map(([st, ic, bg, fg]) => {
    const on = RP.statuses.includes(st);
    return `<button onclick="rpToggleStatus('${st}')" style="padding:7px 12px;border-radius:8px;cursor:pointer;font-size:12px;font-weight:700;background:${on ? bg : 'transparent'};color:${on ? fg : '#64748b'};border:1px solid ${on ? fg : '#2a3050'}">${on ? '☑' : '☐'} ${ic} ${st}</button>`;
  }).join('');
}
function rpToggleStatus(st) {
  RP.statuses = RP.statuses.includes(st) ? RP.statuses.filter(x => x !== st) : [...RP.statuses, st];
  rpRenderStatus(); rpRenderResults();
}

function rpRenderOrigin() {
  const el = document.getElementById('rp-origin'); if (!el) return;
  const defs = [['all', 'Incluir todos los pedidos (generales y de ruta)'], ['general', 'Incluir solo los pedidos generales'], ['route', 'Incluir solo los pedidos de ruta']];
  el.innerHTML = defs.map(([v, t]) => `<label style="display:flex;align-items:center;gap:8px;cursor:pointer;padding:8px;background:#0d0f18;border-radius:8px;border:1px solid ${RP.origin === v ? '#10b981' : '#2a3050'}">
      <input type="radio" name="rp-origin" ${RP.origin === v ? 'checked' : ''} onchange="RP.origin='${v}';rpRenderOrigin();rpRenderResults()" style="width:16px;height:16px;accent-color:#10b981"/>
      <span style="font-size:12px;color:#f1f5f9">${t}</span></label>`).join('');
}

function rpPreset(p) {
  const n = new Date(); const ymd = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  let a = '', b = '';
  if (p === 'hoy') { a = b = ymd(n); }
  else if (p === 'semana') { const d = new Date(n); const dow = (d.getDay() + 6) % 7; d.setDate(d.getDate() - dow); a = ymd(d); const e = new Date(d); e.setDate(e.getDate() + 6); b = ymd(e); }
  else if (p === 'mes') { a = ymd(new Date(n.getFullYear(), n.getMonth(), 1)); b = ymd(new Date(n.getFullYear(), n.getMonth() + 1, 0)); }
  else if (p === 'mes_ant') { a = ymd(new Date(n.getFullYear(), n.getMonth() - 1, 1)); b = ymd(new Date(n.getFullYear(), n.getMonth(), 0)); }
  RP.from = a; RP.to = b;
  const f = document.getElementById('rp-from'), t = document.getElementById('rp-to');
  if (f) f.value = a; if (t) t.value = b;
  rpRenderResults();
}

function rpClearAll() {
  RP.clientIds = []; RP.prodIds = []; RP.specKeys = []; RP.origin = 'all'; RP.statuses = ['Concluido'];
  RP.from = ''; RP.to = ''; RP.includeBonus = true; RP.bonusFiltered = false;
  RP.built = false; renderReports();
}

function rpRenderResults() {
  const sum = document.getElementById('rp-summary'), res = document.getElementById('rp-results');
  if (!sum || !res) return;
  const list = rpFilteredOrders();
  window._rpIds = list.map(o => o.id);
  const tot = list.reduce((s, o) => s + orderTotalWithIva(o), 0);
  const kg  = list.reduce((s, o) => s + rpOrderWeightKg(o), 0);
  const nRoute = list.filter(o => o.routeId).length;
  sum.innerHTML = `<div style="background:#0d1a2e;border:1px solid #3b82f6;border-radius:10px;padding:10px 12px;margin-bottom:10px">
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:12px;color:#93c5fd">
      <span>Pedidos: <strong style="color:#f1f5f9">${list.length}</strong> <span style="color:#64748b">(${list.length - nRoute} generales · ${nRoute} de ruta)</span></span>
      <span>Total: <strong style="color:#f1f5f9">${Q(tot)}</strong></span>
      <span>Peso: <strong style="color:#f1f5f9">${kg.toLocaleString('es-GT', { maximumFractionDigits: 2 })} kg</strong></span>
    </div>
    <button onclick="rpGenerateReport()" ${list.length ? '' : 'disabled'} style="width:100%;margin-top:8px;padding:10px;background:${list.length ? '#10b981' : '#334155'};color:#fff;border:none;border-radius:8px;font-size:13px;font-weight:800;cursor:pointer">📄 Generar informe (${list.length})</button>
  </div>`;
  if (!list.length) { res.innerHTML = '<div style="text-align:center;color:#64748b;padding:30px">Sin pedidos con estos filtros.</div>'; return; }
  const routeName = id => { const r = (S.routes || []).find(x => x.id === id); return r ? (r.name || 'Ruta') : 'Ruta'; };
  const MAX = 150;
  res.innerHTML = list.slice(0, MAX).map(o => {
    const sapCalc = o.sapMode ? getSapCalcForOrder(o) : null;
    const col = o.status === 'Concluido' ? '#4ade80' : o.status === 'Confirmado' ? '#60a5fa' : '#f1f5f9';
    const badge = o.routeId ? `<span style="font-size:10px;background:#1e3a5f;color:#93c5fd;border-radius:4px;padding:1px 7px">🚚 ${rpEsc(routeName(o.routeId))}</span>` : `<span style="font-size:10px;background:#1e2333;color:#94a3b8;border-radius:4px;padding:1px 7px">📋 General</span>`;
    return `<div class="card" style="border-left:3px solid ${col}">
      <div style="margin-bottom:4px">${badge}</div>
      ${orderInfoHtml(o, { showName: true, delivery: true })}
      ${orderBodyHtml(o, sapCalc, { statusPill: true, buttons: [] })}
    </div>`;
  }).join('') + (list.length > MAX ? `<div style="text-align:center;color:#64748b;font-size:12px;padding:10px">Se muestran los primeros ${MAX} pedidos. El informe incluye los ${list.length}.</div>` : '');
}

// Genera el informe con los pedidos filtrados (mismo informe que ya usa la app)
function rpGenerateReport() {
  const ids = window._rpIds || [];
  if (!ids.length) { toast('Sin pedidos para el filtro seleccionado', '#f59e0b'); return; }
  generateOrderReport(ids, true);
}
