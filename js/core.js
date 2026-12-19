// ═══════════════════════════════════════════════════════
//  ESTADO Y PERSISTENCIA
// ═══════════════════════════════════════════════════════
// Capturar token de Google Drive inmediatamente al cargar
(function() {
  const h = window.location.hash || '';
  if (h.includes('access_token')) {
    // Eliminar el # inicial y parsear
    const params = new URLSearchParams(h.substring(1));
    const tok = params.get('access_token');
    if (tok) {
      localStorage.setItem('gpgt_drive_token', tok);
      localStorage.setItem('gpgt_drive_pending', '1');
      history.replaceState(null, '', window.location.pathname);
    }
  }
})();

const LS = 'gpgt_v3';

let S = {
biz: { name:'Mi Negocio', sub:'', phone:'', addr:'', email:'', footer:'Cotización válida por 15 días.', emoji:'📦', logoData:'' },
products: [
{ id:1, name:'Thinner Laca', presentation:'Galón', unitLabel:'galón', unitSize:1,  basePrice:52.00 },
{ id:2, name:'Thinner Laca', presentation:'Tonel', unitLabel:'galón', unitSize:55, basePrice:52.00 },
{ id:3, name:'Agua pura',    presentation:'Litro', unitLabel:'litro', unitSize:1,  basePrice:5.00  },
],
nextPid: 4,
clients: [
{ id:1, name:'Juan García', phone:'5001-1234', address:'Zona 1, Guatemala' },
{ id:2, name:'María López', phone:'5002-5678', address:'Zona 10, Guatemala' },
],
nextCid: 3,
cp: {
1:{ 1:52.00, 2:52.00, 3:5.00 },
2:{ 1:50.00, 2:50.00, 3:4.50 },
},
orders: [],
nextOid: 1,
categories: [],
nextDeptId: 1,
municipios: [],
  rutasCliente: [],
nextMunId: 1,
  nextRutaClienteId: 1,
lastBk: null,
};

let ordItems    = [{ pid:'', qty:1, price:null }];
let ordComments = [''];
let ordConditions = [];
let _duplicatingFrom = null;
let _duplicatingData = null;
let _isDuplicateSession = false;
let editingOid  = null;
let ordBonusLines = []; // bonificaciones del pedido en edición

function load() {
try {
// Intentar clave actual
let d = localStorage.getItem(LS);
// Migrar desde versiones anteriores si no hay datos nuevos
if (!d) {
for (const old of ['gpgt_v2','gpgt_v1','gestorpedidos_gt_v1']) {
const prev = localStorage.getItem(old);
if (prev) { d = prev; localStorage.setItem(LS, prev); localStorage.removeItem(old); break; }
}
}
if (d) S = JSON.parse(d);
} catch(e) {}
// Garantizar campos nuevos en datos antiguos
if (!S.biz) S.biz = { name:'Mi Negocio', sub:'', phone:'', addr:'', email:'', footer:'Cotización válida por 15 días.', emoji:'📦', logoData:'' };
if (!S.biz.emoji)    S.biz.emoji    = '📦';
if (!S.biz.logoData) S.biz.logoData = '';
if (!S.biz.footer)   S.biz.footer   = 'Cotización válida por 15 días.';
if (!S.savedConditions) S.savedConditions = [];
// Textos del cuerpo del correo de rutas (antes se guardaba suelto en el teléfono, fuera del respaldo)
if (!Array.isArray(S.routeEmailTexts)) {
  S.routeEmailTexts = [];
  try {
    const oldBody = (localStorage.getItem('route_email_body') || '').trim();
    if (oldBody) { S.routeEmailTexts.push({ id:1, name:'Texto 1', body:oldBody }); S.routeEmailActiveId = 1; }
  } catch(e) {}
}
if (S.routeEmailActiveId === undefined) S.routeEmailActiveId = null;
if (!S.cp)           S.cp           = {};
if (!S.nextOid)      S.nextOid      = (S.orders ? S.orders.length : 0) + 1;
if (!S.depts)   S.depts   = [];
if (!S.nextDeptId)    S.nextDeptId    = (S.depts.length ? Math.max(...S.depts.map(c=>c.id)) + 1 : 1);
if (!S.municipios)    S.municipios    = [];
if (!S.nextMunId)     S.nextMunId     = (S.municipios.length ? Math.max(...S.municipios.map(m=>m.id)) + 1 : 1);
if (!S.nextRutaClienteId) S.nextRutaClienteId = ((S.rutasCliente||[]).length ? Math.max(...S.rutasCliente.map(r=>r.id)) + 1 : 1);
// Migrar routeId de clientes a deptId si existía antes
if (S.clients) S.clients.forEach(c => { if (c.routeId && !c.deptId) { c.deptId = c.routeId; delete c.routeId; } });
if (S.products) S.products.forEach(p => {
if (!p.unitLabel) p.unitLabel = 'unidad';
if (!p.unitSize)  p.unitSize  = 1;
});
// Migrar familias y prioridades ya usadas en texto libre a las listas maestras de Configuración
if (!S.familyList) {
  S.familyList = [...new Set((S.products||[]).map(p=>(p.family||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
}
if (!S.priorityList) {
  S.priorityList = [...new Set((S.clients||[]).map(c=>(c.priority||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'es'));
}
// Migrar priorityList de lista de textos a lista de objetos {name, color}, para poder asignar un color a cada prioridad
if (S.priorityList.length && typeof S.priorityList[0] === 'string') {
  const defaultPalette = ['#ef4444','#f59e0b','#10b981','#3b82f6','#a855f7','#ec4899','#14b8a6','#84cc16'];
  S.priorityList = S.priorityList.map((name, i) => ({ name, color: defaultPalette[i % defaultPalette.length] }));
}
// Migrar rutaId (uno solo) / deptId (uno solo) a rutaIds / deptIds (listas), permitiendo múltiples padres
(S.depts||[]).forEach(d => {
  if (!d.rutaIds) {
    d.rutaIds = d.rutaId ? [d.rutaId] : [];
    delete d.rutaId;
  }
});
(S.municipios||[]).forEach(m => {
  if (!m.deptIds) {
    m.deptIds = m.deptId ? [m.deptId] : [];
    delete m.deptId;
  }
});
}

let _driveSyncTimer = null;
function save() {
  try { localStorage.setItem(LS, JSON.stringify(S)); } catch(e) {}
  // Sincronizar con Drive con debounce de 5 segundos
  if (_driveSyncTimer) clearTimeout(_driveSyncTimer);
  _driveSyncTimer = setTimeout(() => {
    if (typeof driveSaveBackup === 'function' && _driveToken) driveSaveBackup(false);
  }, 5000);
  // Sincronizar clientes con Google Sheets, mismo patrón de espera
  if (_sheetsSyncTimer) clearTimeout(_sheetsSyncTimer);
  _sheetsSyncTimer = setTimeout(() => {
    if (typeof syncClientsToSheets === 'function' && _driveToken) syncClientsToSheets(false);
  }, 5000);
}

// Genera un ID único basado en el momento exacto de creación (en vez de un contador simple).
// Esto evita que dos dispositivos que crean un registro nuevo al mismo tiempo, sin haberse
// sincronizado todavía, terminen usando el mismo número de ID por coincidencia.
function genId() {
  return Date.now() * 1000 + Math.floor(Math.random() * 1000);
}


// ═══════════════════════════════════════════════════════
//  UTILIDADES
// ═══════════════════════════════════════════════════════
function fmtEntrega(val) {
  if (!val) return '';
  // YYYY-MM-DD → dd/mm/yyyy
  if (val.match(/^\d{4}-\d{2}-\d{2}$/)) {
    const [y,m,d] = val.split('-');
    return `${d}/${m}/${y}`;
  }
  // d/m/yyyy → dd/mm/yyyy
  if (val.includes('/')) {
    const parts = val.split(',')[0].split('/');
    if (parts.length === 3) {
      return `${parts[0].padStart(2,'0')}/${parts[1].padStart(2,'0')}/${parts[2].trim()}`;
    }
  }
  return val;
}

// Formatear fecha de pedido (d/m/yyyy,... → dd/mm/yyyy)
function fmtOrdDate(dateStr) {
  if (!dateStr) return '';
  const raw = String(dateStr).split(',')[0].trim();
  const parts = raw.split('/');
  if (parts.length === 3) {
    return `${parts[0].padStart(2,'0')}/${parts[1].padStart(2,'0')}/${parts[2].trim()}`;
  }
  return raw;
}

// ── Calendario de rango de fechas ────────────────────────────────
let _drpFrom = null, _drpTo = null, _drpStep = 'from'; // 'from' o 'to'
let _drpViewYear, _drpViewMonth;

function toggleDateRangePicker() {
  const picker = document.getElementById('date-range-picker');
  if (picker.style.display === 'none') {
    const now = new Date();
    _drpViewYear  = now.getFullYear();
    _drpViewMonth = now.getMonth();
    renderDrpCalendar();
    picker.style.display = 'block';
    setTimeout(() => document.addEventListener('click', closeDrpOutside), 100);
  } else {
    picker.style.display = 'none';
    document.removeEventListener('click', closeDrpOutside);
  }
}

function closeDrpOutside(e) {
  const picker = document.getElementById('date-range-picker');
  const inp    = document.getElementById('date-range-display');
  if (picker && !picker.contains(e.target) && e.target !== inp) {
    picker.style.display = 'none';
    document.removeEventListener('click', closeDrpOutside);
  }
}

function drpSelectDay(ds) {
  if (_drpStep === 'from') {
    _drpFrom = ds; _drpTo = null; _drpStep = 'to';
    renderDrpCalendar();
  } else {
    if (ds < _drpFrom) { _drpTo = _drpFrom; _drpFrom = ds; }
    else _drpTo = ds;
    _drpStep = 'from';
    applyDateRange();
  }
}

function renderDrpCalendar() {
  const cal = document.getElementById('drp-calendar');
  const state = document.getElementById('drp-state');
  if (!cal) return;

  const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  const DIAS  = ['D','L','M','X','J','V','S'];
  const y = _drpViewYear, m = _drpViewMonth;
  const firstDay = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m+1, 0).getDate();

  const pad = n => String(n).padStart(2,'0');
  const toStr = d => `${y}-${pad(m+1)}-${pad(d)}`;

  state.textContent = _drpStep === 'from' ? 'Selecciona fecha inicio' :
    `Inicio: ${fmtEntrega(_drpFrom)} — Selecciona fecha fin`;
  state.style.color = _drpStep === 'from' ? '#f59e0b' : '#60a5fa';

  let html = `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
    <button onclick="drpPrevMonth()" style="background:none;border:none;color:#f1f5f9;font-size:16px;cursor:pointer;padding:4px 8px">‹</button>
    <span style="font-size:13px;font-weight:700;color:#f1f5f9">${MESES[m]} ${y}</span>
    <button onclick="drpNextMonth()" style="background:none;border:none;color:#f1f5f9;font-size:16px;cursor:pointer;padding:4px 8px">›</button>
  </div>
  <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;text-align:center">`;

  DIAS.forEach(d => { html += `<div style="font-size:10px;color:#64748b;padding:2px">${d}</div>`; });

  for (let i = 0; i < firstDay; i++) html += '<div></div>';

  for (let d = 1; d <= daysInMonth; d++) {
    const ds = toStr(d);
    const isFrom = ds === _drpFrom;
    const isTo   = ds === _drpTo;
    const inRange = _drpFrom && _drpTo && ds > _drpFrom && ds < _drpTo;
    const todayNow = new Date(); const todayDsNow = `${todayNow.getFullYear()}-${String(todayNow.getMonth()+1).padStart(2,'0')}-${String(todayNow.getDate()).padStart(2,'0')}`;
    const isToday = ds === todayDsNow;
    const bg = isFrom||isTo ? '#f59e0b' : inRange ? '#2a3050' : 'transparent';
    const color = isFrom||isTo ? '#000' : isToday ? '#f59e0b' : '#f1f5f9';
    const fw = isFrom||isTo||isToday ? '700' : '400';
    const brd = isToday&&!isFrom&&!isTo ? '1px solid #f59e0b' : 'none';
    html += `<div onclick="drpSelectDay('${ds}')" style="padding:5px 2px;border-radius:5px;cursor:pointer;background:${bg};color:${color};font-size:12px;font-weight:${fw};border:${brd}">${d}</div>`;
  }

  html += '</div>';
  cal.innerHTML = html;
}

function drpPrevMonth() {
  if (_drpViewMonth === 0) { _drpViewMonth = 11; _drpViewYear--; }
  else _drpViewMonth--;
  renderDrpCalendar();
}
function drpNextMonth() {
  if (_drpViewMonth === 11) { _drpViewMonth = 0; _drpViewYear++; }
  else _drpViewMonth++;
  renderDrpCalendar();
}

function applyDateRange() {
  const fi = document.getElementById('f-date-from');
  const ti = document.getElementById('f-date-to');
  const disp = document.getElementById('date-range-display');
  if (fi) fi.value = _drpFrom || '';
  if (ti) ti.value = _drpTo   || '';
  if (disp) disp.value = _drpFrom && _drpTo
    ? `${fmtEntrega(_drpFrom)} → ${fmtEntrega(_drpTo)}`
    : _drpFrom ? fmtEntrega(_drpFrom) : '';
  renderList();
  if (_drpFrom && _drpTo) {
    document.getElementById('date-range-picker').style.display = 'none';
    document.removeEventListener('click', closeDrpOutside);
  }
}

function setDateRangePreset(preset) {
  const today = new Date();
  const pad = n => String(n).padStart(2,'0');
  const fmt = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
  if (preset === 'hoy') { _drpFrom = fmt(today); _drpTo = fmt(today); }
  else if (preset === 'semana') {
    const s = new Date(today); s.setDate(today.getDate() - today.getDay());
    _drpFrom = fmt(s); _drpTo = fmt(today);
  } else if (preset === 'mes') {
    const s = new Date(today.getFullYear(), today.getMonth(), 1);
    _drpFrom = fmt(s); _drpTo = fmt(today);
  } else if (preset === 'mes_ant') {
    const s = new Date(today.getFullYear(), today.getMonth()-1, 1);
    const e = new Date(today.getFullYear(), today.getMonth(), 0);
    _drpFrom = fmt(s); _drpTo = fmt(e);
  }
  _drpStep = 'from';
  applyDateRange();
  renderDrpCalendar();
  document.getElementById('date-range-picker').style.display = 'none';
}

function clearDateRange() {
  _drpFrom = null; _drpTo = null; _drpStep = 'from';
  const fi = document.getElementById('f-date-from');
  const ti = document.getElementById('f-date-to');
  const disp = document.getElementById('date-range-display');
  if (fi) fi.value = '';
  if (ti) ti.value = '';
  if (disp) disp.value = '';
  renderList();
  document.getElementById('date-range-picker').style.display = 'none';
}

function clientNameColor(o) {
  if (isOrderBlocked(o)) return '#a855f7';
  const status = o && o.status;
  if (status === 'Confirmado') return '#60a5fa';
  if (status === 'Concluido')  return '#4ade80';
  return '#f1f5f9'; // Cotización = blanco
}

// Orden dentro de un mismo día: el que el usuario fijó a mano (dayOrder) o, si no, el de creación (id)
function ordDayKey(o) { return o.dayOrder != null ? Number(o.dayOrder) : 1e9 + Number(o.id || 0); }
// Comparador de pedidos: por fecha y, dentro del mismo día, por el orden fijado a mano / de creación
function ordSortCmp(asc) {
  return (a, b) => {
    const td = ordDateTs(a) - ordDateTs(b);
    if (td !== 0) return asc ? td : -td;
    const kd = ordDayKey(a) - ordDayKey(b);
    return asc ? kd : -kd;
  };
}

// Dentro de una lista ya ordenada (por ruta, alfabético, etc.), reacomoda SOLO los pedidos de un mismo día
// según el orden fijado a mano, usando los mismos huecos que ya ocupaban. asc=true: orden cronológico del día.
function ordApplyDayOrder(list, asc) {
  const byDay = new Map();
  list.forEach((o, i) => { const k = ordDateTs(o); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(i); });
  const out = list.slice();
  byDay.forEach(idxs => {
    const grp = idxs.map(i => list[i]);
    if (grp.length < 2 || !grp.some(o => o.dayOrder != null)) return;
    const sorted = grp.slice().sort((a, b) => asc ? ordDayKey(a) - ordDayKey(b) : ordDayKey(b) - ordDayKey(a));
    idxs.forEach((pos, n) => { out[pos] = sorted[n]; });
  });
  return out;
}
// Flechas ▲ ▼ para ordenar pedidos del mismo día (pos: lugar en su día, total: cuántos hay ese día)
function ordArrowsHtml(oid, scope, pos, total) {
  const sc = scope ? `,'${scope}'` : '';
  const dis = (c) => c ? 'disabled' : '';
  const op  = (c) => c ? 'opacity:.3;' : '';
  return `<div onclick="event.stopPropagation()" style="display:flex;justify-content:flex-end;align-items:center;gap:6px;margin-bottom:6px;padding-bottom:6px;border-bottom:1px dashed #2a3050">
  <span style="font-size:10px;color:#94a3b8">Orden dentro del día (${pos+1} de ${total})</span>
  <button onclick="event.stopPropagation();moveOrderInDay(${oid},-1${sc})" ${dis(pos===0)} style="background:#1e293b;border:1px solid #475569;border-radius:6px;color:#f1f5f9;padding:4px 12px;font-size:14px;cursor:pointer;${op(pos===0)}">▲</button>
  <button onclick="event.stopPropagation();moveOrderInDay(${oid},1${sc})" ${dis(pos===total-1)} style="background:#1e293b;border:1px solid #475569;border-radius:6px;color:#f1f5f9;padding:4px 12px;font-size:14px;cursor:pointer;${op(pos===total-1)}">▼</button>
</div>`;
}

function ordDateTs(o) {
  // Parsear fecha del pedido en formato "d/m/yyyy, ..." o "d/m/yyyy"
  const raw = (o.date||'').split(',')[0].trim();
  const parts = raw.split('/');
  if (parts.length === 3) {
    const d = parseInt(parts[0]), m = parseInt(parts[1]), y = parseInt(parts[2]);
    return new Date(y, m-1, d).getTime();
  }
  return 0;
}

// Un pedido está "bloqueado" si su fecha de pedido está configurada después de la fecha real de hoy

// Regla única para decidir si un pedido puede avanzar de estado (a "Confirmado" o a "Concluido").
// Centraliza aquí cualquier condición nueva que se agregue a futuro,
// para que los 5 puntos donde se puede avanzar un pedido (switch, ciclo de
// estado, y los 3 gestos de deslizar) usen siempre la misma regla.

// Muestra el aviso correspondiente cuando canConfirmOrder() rechaza un pedido

function goEditOrderAndFocusDate(id) {
  const modal = document.getElementById('confirm-modal');
  if (modal) modal.style.display = 'none';
  startEditOrder(id);
  setTimeout(() => {
    const dateInp = document.getElementById('ord-date');
    if (dateInp) {
      dateInp.focus();
      if (typeof dateInp.showPicker === 'function') {
        try { dateInp.showPicker(); } catch(e) {}
      }
    }
  }, 250);
}

function showOrderBlockedAlert(oid) {
  const modal = document.getElementById('confirm-modal');
  const inner = modal.querySelector('div');
  inner.innerHTML = `
    <div style="font-size:28px;margin-bottom:8px">🔒</div>
    <div style="font-size:15px;font-weight:700;color:#f1f5f9;margin-bottom:6px">Pedido bloqueado</div>
    <div style="font-size:12px;color:#94a3b8;margin-bottom:18px">Actualiza la fecha o espera a que esta se cumpla.</div>
    <div style="display:flex;gap:10px">
      <button onclick="document.getElementById('confirm-modal').style.display='none'" style="flex:1;padding:10px;border-radius:9px;border:1px solid #475569;background:transparent;color:#f1f5f9;font-weight:700;cursor:pointer;font-size:13px">Cancelar</button>
      <button onclick="goEditOrderAndFocusDate(${oid})" style="flex:1;padding:10px;border-radius:9px;border:none;background:#a855f7;color:#fff;font-weight:800;cursor:pointer;font-size:13px">📅 Actualizar fecha</button>
    </div>`;
  modal.style.display = 'flex';
}

function Q(n) {
return 'Q' + Number(n||0).toLocaleString('es-GT', { minimumFractionDigits:2, maximumFractionDigits:2 });
}

function cliPrice(cid, pid, base) {
const cp = S.cp[cid] || S.cp[String(cid)];
if (cp && cp[pid] != null)        return cp[pid];
if (cp && cp[String(pid)] != null) return cp[String(pid)];
return base;
}

function lineTotal(cid, pid, qty, customPrice, specId, snapshotUnitSize) {
const p = S.products.find(x => x.id === Number(pid));
if (!p) return 0;
const pr = (customPrice != null) ? customPrice : cliPrice(cid, p.id, p.basePrice);
let unitSize;
if (snapshotUnitSize != null) {
  unitSize = Number(snapshotUnitSize);
} else {
  unitSize = Number(p.unitSize) || 1;
  ensureProductSpecs(p);
  const spec = historicalSpec({ specId }, p);
  if (spec && spec.unitSize != null) unitSize = Number(spec.unitSize);
}
return pr * unitSize * Number(qty);
}

function orderTotal(items, cid) {
return items.reduce((s, it) => s + lineTotal(cid, it.productId||it.pid, it.qty, it.customPrice != null ? it.customPrice : null, it.specId, it.specUnitSize), 0);
}

// Total de un pedido CON IVA, tal como se debe mostrar y cobrar. Es el
// único lugar donde se decide esto (antes se repetía a mano en ~16 sitios):
//  - modo SAP: el total recalculado con precios sin IVA truncados
//  - "los precios ya incluyen IVA": el total tal cual
//  - "agregar IVA": el total + 12%
//  - sin IVA: el total tal cual
// Si quien llama ya calculó getSapCalcForOrder(o), puede pasarlo (sapCalc)
// para no calcularlo dos veces.
function orderTotalWithIva(o, sapCalc) {
  if (!o) return 0;
  const sc = sapCalc !== undefined ? sapCalc : (o.sapMode ? getSapCalcForOrder(o) : null);
  if (sc) return sc.totalConIva;
  const t = orderTotal(o.items || [], o.clientId);
  if (o.pricesIncIva) return t;
  return o.applyIva ? t * 1.12 : t;
}

// Resumen de un grupo de pedidos: "• Total: Qxxx  • Total: xxx kilos" y,
// debajo, cada producto con su cantidad y sus kilos, 2 por fila. Una sola
// versión compartida por los 4 lugares que lo usan: seleccionados en
// Pedidos generales, seleccionados en Rutas, seleccionados en la ficha
// del cliente, y el resumen por mes de la ficha del cliente.
function ordersSummaryHtml(orders, opt) {
  opt = opt || {};
  let totalMoney = 0, totalKilos = 0;
  const prodTotals = {};
  (orders || []).forEach(o => {
    totalMoney += orderTotalWithIva(o);
    (o.items || []).forEach(it => {
      const p = S.products.find(x => x.id === (it.productId || Number(it.pid)));
      if (!p) return;
      const spec = historicalSpec(it, p);
      const w = it.specWeightKg != null ? it.specWeightKg : (spec ? spec.weightKg : p.weightKg);
      const lineKilos = w ? Number(it.qty) * Number(w) : 0;
      totalKilos += lineKilos;
      // opt.lineFilter (Reportes): en la lista por producto solo se cuentan las líneas que cumplen el filtro
      if (opt.lineFilter && !opt.lineFilter(it, it.productId || Number(it.pid))) return;
      const key = (it.productId || it.pid) + (opt.bySpec ? ':' + (it.specId != null ? it.specId : (spec ? spec.id : '')) : '');
      if (!prodTotals[key]) prodTotals[key] = { name: p.name + (opt.bySpec && spec && spec.label ? ' · ' + spec.label : ''), qty: 0, kilos: 0 };
      prodTotals[key].qty += Number(it.qty);
      prodTotals[key].kilos += lineKilos;
    });
  });
  const totalsLine = `<div style="color:#f59e0b;font-weight:700;font-size:11px;margin-bottom:5px">• Total: ${Q(totalMoney)} &nbsp;&nbsp;&nbsp; • Total: ${_sfFmtKilos(totalKilos)} Kg</div>`;
  const entries = Object.values(prodTotals).map(t => {
    const kilosTxt = t.kilos ? ` (${_sfFmtKilos(t.kilos)} Kg)` : '';
    return `<span style="color:#f1f5f9;font-size:10px;margin-right:10px">• ${t.name}: <strong style="color:#10b981">${t.qty}</strong>${kilosTxt}</span>`;
  });
  let rows = '';
  for (let i = 0; i < entries.length; i += 2) rows += `<div style="margin-bottom:3px">${entries.slice(i, i+2).join('')}</div>`;
  return totalsLine + rows;
}

// Congela el precio de cualquier pedido guardado que aún no lo tenga
// (pedidos de antes de que el precio quedara "congelado" por línea).
// Sin esto, esas líneas leían el precio de lista EN VIVO, así que
// cambiar la lista de precios (por ejemplo al deslizar en el formulario
// de pedidos) alteraba el total de pedidos ya guardados. Se ejecuta una
// sola vez por sesión y no hace nada si ya no queda ninguno pendiente.
function migrateFreezeOrderPrices() {
  if (!S.orders || window._freezePricesDone) return;
  window._freezePricesDone = true;
  let changed = false;
  S.orders.forEach(o => {
    (o.items||[]).forEach(it => {
      if (it.customPrice == null) {
        const p = S.products.find(x=>x.id===Number(it.productId||it.pid));
        it.customPrice = cliPrice(o.clientId, it.productId||it.pid, p?.basePrice||0);
        changed = true;
      }
    });
    (o.bonusLines||[]).forEach(bl => {
      if (bl.price == null) {
        const p = S.products.find(x=>x.id===Number(bl.productId));
        bl.price = cliPrice(o.clientId, bl.productId, p?.basePrice||0);
        changed = true;
      }
    });
  });
  if (changed) save();
}

// La especificación con el id más bajo que todavía exista en el producto.
// Los ids nunca se reutilizan (cada nueva especificación recibe
// maxId+1), así que la de id más bajo es siempre la más antigua, aunque
// se hayan borrado otras desde entonces.
function oldestSpec(p) {
  const specs = (p && p.specs) || [];
  return specs.reduce((oldest, s) => (!oldest || Number(s.id) < Number(oldest.id)) ? s : oldest, null);
}

// La especificación que mejor corresponde a una línea de pedido cuando no
// quedó "congelada": si en su momento se eligió una (it.specId) y
// todavía existe, esa misma — aunque hoy esté inactiva. Si nunca se
// eligió ninguna (pedidos de antes de que el producto tuviera varias
// especificaciones), la MÁS ANTIGUA, no la que esté activa hoy, porque
// esas fueron las que se agregaron después.
function historicalSpec(it, p) {
  if (!p) return null;
  const specs = p.specs || [];
  if (it && it.specId != null) {
    return specs.find(s => String(s.id) === String(it.specId)) || null;
  }
  return oldestSpec(p);
}

// Unidades por especificación a usar para mostrar una línea de pedido: la
// que quedó "congelada" en el pedido (it.specUnitSize); si no la tiene
// (pedidos de antes de esto), la de la especificación histórica (ver
// historicalSpec); si tampoco, la del producto (comportamiento de siempre).
function itemUnitSizeFor(it, p) {
  if (it && it.specUnitSize != null) return Number(it.specUnitSize);
  if (it && p) {
    ensureProductSpecs(p);
    const spec = historicalSpec(it, p);
    if (spec && spec.unitSize != null) return Number(spec.unitSize);
  }
  return Number(p?.unitSize) || 1;
}

function toast(msg, col) {
const t = document.getElementById('toast');
t.textContent = msg;
t.style.background = col || '#10b981';
t.classList.add('show');
setTimeout(() => t.classList.remove('show'), 2600);
}


// ═══════════════════════════════════════════════════════
//  PROSPECTOS (clientes potenciales)
// ═══════════════════════════════════════════════════════







function goTab(name, _fromPop) {
// 'bizinfo' y 'backup' viven ahora dentro de Configuración: redirigir y abrir su tarjeta
if (name === 'bizinfo' || name === 'backup') {
  window._configMainOpenKey = name;
  name = 'config';
}
document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
document.querySelectorAll('#nav button').forEach(b => b.classList.remove('active'));
const pageEl = document.getElementById('page-'+name);
if (pageEl) pageEl.classList.add('active');
// Nuevo orden del nav: list, clients, products, routes, prospects, quotes
const tabs = ['list','clients','products','routes','prospects','quotes','reports'];
const idx  = tabs.indexOf(name);
if (idx >= 0) {
  const btns = document.querySelectorAll('#nav button');
  if (btns[idx]) btns[idx].classList.add('active');
}
if (name==='order')    renderOrderPage();
if (name==='list')     renderList();
if (name==='clients')  { renderClients(); renderDeptList(); renderMunList(); }
if (name==='products') { renderProducts(); renderPriceLists(); }
if (name==='routes')   renderRoutes();
if (name==='prospects') renderProspects();
if (name==='quotes')    renderQuotesList();
if (name==='reports')   renderReports();
if (name==='config')    renderConfig();
// Registrar en el historial del navegador para el botón Atrás de Android
if (!_fromPop) {
  _currentTab = name;
  if (_navHistory[_navHistory.length - 1] !== name) {
    _navHistory.push(name);
    if (_navHistory.length > 20) _navHistory.shift();
  }
  history.pushState({ tab: name }, '', '#' + name);
}
}

// Botón Atrás de Android — usando hash para que Chrome registre el historial
var _currentTab = 'list';
var _navHistory = ['list'];

window.addEventListener('popstate', function(e) {
  if (_navHistory.length > 1) {
    _navHistory.pop();
    var prev = _navHistory[_navHistory.length - 1];
    _currentTab = prev;
    goTab(prev, true);
  } else {
    // Al límite: re-push para no salir
    history.pushState({ tab: _currentTab }, '', '#' + _currentTab);
  }
});

// Estado inicial
history.replaceState({ tab: 'list' }, '', '#list');





// ── Trasladado desde el bloque "MODAL DE CONFIRMACIÓN" (mal etiquetado) ──
let _confirmCb = null;
function askConfirm(msg, sub, cb, btnText, btnColor, icon) {
  const inner = document.querySelector('#confirm-modal > div');
  if (inner && !document.getElementById('confirm-msg')) {
    inner.innerHTML = `
      <div id="confirm-icon" style="font-size:28px;margin-bottom:8px">🗑</div>
      <div id="confirm-msg" style="font-size:15px;font-weight:700;color:#f1f5f9;margin-bottom:6px"></div>
      <div id="confirm-sub" style="font-size:12px;color:#94a3b8;margin-bottom:18px"></div>
      <div style="display:flex;gap:10px">
        <button onclick="confirmDel(false)" style="flex:1;padding:10px;border-radius:9px;border:1px solid #475569;background:transparent;color:#f1f5f9;font-weight:700;cursor:pointer;font-size:14px">Cancelar</button>
        <button id="confirm-ok-btn" onclick="confirmDel(true)" style="flex:1;padding:10px;border-radius:9px;border:none;background:#ef4444;color:#fff;font-weight:800;cursor:pointer;font-size:14px">Eliminar</button>
      </div>`;
  }
  document.getElementById('confirm-msg').textContent = msg;
  document.getElementById('confirm-sub').textContent = sub || '';
  const btn = document.getElementById('confirm-ok-btn');
  if (btn) { btn.textContent = btnText || 'Eliminar'; btn.style.background = btnColor || '#ef4444'; }
  const iconEl = document.getElementById('confirm-icon');
  if (iconEl) iconEl.textContent = icon || '🗑';
  document.getElementById('confirm-modal').style.display = 'flex';
  _confirmCb = cb;
}

function bonusAlertConfirm() {
  // Si falta algo por elegir (por ejemplo la especificación), el aviso queda abierto para completarlo
  if (window._bonusAlertConfirmCb && window._bonusAlertConfirmCb() === false) return;
  window._bonusAlertConfirmCb=null; window._bonusAlertCancelCb=null;
}
function bonusAlertCancel() {
  // Pide confirmación: "No agregar" hace que las unidades de este pedido dejen de contar para la meta
  const cb = window._bonusAlertCancelCb;
  askConfirm('¿No agregar la bonificación?', 'Las unidades de este pedido dejarán de contar para la meta. Si fue un error, lo recuperas con el botón 🎁 Agregar a un pedido.', () => {
    if (cb) cb();
    window._bonusAlertConfirmCb = null; window._bonusAlertCancelCb = null;
  }, 'Sí, no agregar', '#f59e0b', '🎁');
}



function confirmDel(yes) {
  document.getElementById('confirm-modal').style.display = 'none';
  const btn = document.getElementById('confirm-ok-btn');
  if (btn) { btn.style.background='#ef4444'; btn.textContent='Eliminar'; }
  if (yes && _confirmCb) _confirmCb();
  _confirmCb = null;
  window._bonusOnCancel = null;
}


// ── Especificaciones de producto (peso/SKU por variante) ───────────────
// Cada producto puede tener varias "especificaciones" (antes solo tenía un
// campo de Presentación y un Peso). Cada especificación tiene su propio
// peso y SKU, y puede marcarse activa/inactiva. Esto migra productos
// antiguos (que solo tenían presentation/weightKg sueltos) hacia esa
// estructura la primera vez que se necesitan, sin perder sus datos.
function ensureProductSpecs(p) {
  if (!p) return [];
  if (!p.specs || !Array.isArray(p.specs) || !p.specs.length) {
    p.specs = [{
      id: 1,
      label: p.presentation || '',
      weightKg: p.weightKg != null ? p.weightKg : null,
      unitSize: p.unitSize != null ? p.unitSize : 1,
      active: true
    }];
  }
  // Migración: especificaciones creadas antes de que existiera "unitSize"
  // propio por especificación heredan el del producto.
  p.specs.forEach(s => { if (s.unitSize == null) s.unitSize = p.unitSize != null ? p.unitSize : 1; });
  return p.specs;
}

// Mantiene p.presentation / p.weightKg / p.unitSize como espejo del
// producto: si hay una sola especificación activa, usa esa; si hay
// varias, usa la primera activa. Esto es solo para que las pantallas que
// aún muestran esos campos (listas, buscadores, autocompletados de
// productos sin pedido asociado) sigan funcionando sin cambios, mostrando
// un valor representativo.
// Especificación "exclusiva": tiene clientIds con uno o más clientes. Solo sale para ellos.
function specIsExclusive(s) { return !!(s && Array.isArray(s.clientIds) && s.clientIds.length); }
function curOrdCid() { return Number(document.getElementById('ord-cli')?.value) || 0; }
// Especificaciones que se pueden elegir para un cliente:
//  - las activas de la lista general (no exclusivas)
//  - las exclusivas de ese cliente (aunque estén desactivadas en la lista general)
function activeSpecsFor(p, cid) {
  if (!p) return [];
  const specs = p.specs || [];
  const n = Number(cid);
  let out = specs.filter(s => specIsExclusive(s) ? s.clientIds.map(Number).includes(n) : s.active);
  if (!out.length) { const g = specs.find(s => !specIsExclusive(s)) || specs[0]; out = g ? [g] : []; }
  return out;
}
function syncProductPrimarySpec(p) {
  if (!p) return;
  const specs = p.specs || [];
  const active = specs.filter(s => s.active && !specIsExclusive(s));
  const primary = active[0] || specs.find(s => !specIsExclusive(s)) || specs[0] || null;
  p.presentation = primary ? (primary.label || '') : (p.presentation || '');
  p.weightKg = primary ? primary.weightKg : (p.weightKg != null ? p.weightKg : null);
  if (primary && primary.unitSize != null) p.unitSize = primary.unitSize;
}


// Etiqueta de especificación a mostrar para una línea de pedido: usa la que
// quedó "congelada" en el pedido al momento de venderse (it.specLabel).
// Si el pedido es de antes de que existiera eso, usa historicalSpec():
// si SÍ se había elegido una (it.specId) y todavía existe, esa misma,
// aunque hoy esté inactiva; si ya no existe (se borró del producto), no
// se sustituye por otra — mejor no mostrar ninguna que mostrar una
// equivocada; y si nunca se eligió ninguna (pedidos de antes de que el
// producto tuviera más de una), la MÁS ANTIGUA, porque esa fue la que
// existía en ese momento — no la que esté activa hoy, ya que las demás
// se agregaron después.
function itemSpecLabel(it, p) {
  if (it && it.specLabel) return it.specLabel;
  if (!p) return '';
  const spec = historicalSpec(it, p);
  return spec ? (spec.label || '') : '';
}

// ── Redondeo a 2 decimales para SAP, a prueba del "ruido" de la computadora.
// Las computadoras guardan los decimales en binario: 35 ÷ 1.12 da
// 31.249999999999996 en vez de 31.25, y al cortar los decimales quedaba
// 31.24 (se perdía un centavo). Primero se limpia ese ruido y luego se
// corta (truncar) o se redondea.
function sapClean(n) { return Math.round(Number(n) * 1e9) / 1e9; }
function sapFloor2(n) { return Math.floor(sapClean(n) * 100 + 1e-6) / 100; }
function sapRound2(n) { return Math.round(sapClean(n) * 100 + 1e-6) / 100; }

// ── Cálculo de UNA línea para SAP (compartido por la vista del pedido y
// por getSapCalcForOrder). Devuelve cantidad SAP (kilos si el producto se
// factura por kilo, si no su unidad normal) y precio sin IVA redondeado
// con la función que se le pase (truncar o redondeo normal).
function sapCalcLine(p, qty, priceWithIva, weightKgPerQty, unitSizePerQty, roundFn) {
  if (!p || !qty || priceWithIva == null) return null;
  const unitSize = unitSizePerQty != null ? Number(unitSizePerQty) : (Number(p.unitSize) || 1);
  const totalUnits = Number(qty) * unitSize;
  const lineTotalWithIva = totalUnits * Number(priceWithIva);
  let sapQty, sapUnitLabel;
  if (p.facturaPorKilo) {
    const w = weightKgPerQty != null ? Number(weightKgPerQty) : Number(p.weightKg || 0);
    sapQty = Number(qty) * w;
    sapUnitLabel = 'Kilo';
  } else {
    sapQty = totalUnits;
    sapUnitLabel = p.unitLabel || 'unidad';
  }
  if (!sapQty) return null;
  const sapPriceWithIva = lineTotalWithIva / sapQty;
  const sapPriceNoIva = roundFn(sapPriceWithIva / 1.12);
  const sapLineTotalWithIva = sapQty * sapPriceNoIva * 1.12;
  const sapLineTotalNoIva = sapQty * sapPriceNoIva;
  return { sapQty, sapUnitLabel, sapPriceNoIva, sapLineTotalWithIva, sapLineTotalNoIva };
}

// ── Fechas: helpers compartidos (antes repetidos en pedidos y bonificaciones) ──
// dd/mm/yyyy (o "dd/mm/yyyy, hora") o yyyy-mm-dd  →  yyyy-mm-dd
function toYMD(d) {
  if (!d) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(d))) return d;
  const p = String(d).split(',')[0].split('/');
  return p.length===3 ? `${p[2].trim()}-${p[1].padStart(2,'0')}-${p[0].padStart(2,'0')}` : d;
}
// Cualquiera de los dos formatos  →  dd/mm/yyyy  ('—' si está vacía)
function fmtD(d) {
  if (!d) return '—';
  if (String(d).includes('/')) {
    const parts = String(d).split(',')[0].split('/');
    if (parts.length===3) return `${parts[0].padStart(2,'0')}/${parts[1].padStart(2,'0')}/${parts[2].trim()}`;
    return String(d).split(',')[0];
  }
  const p = String(d).split('-');
  return p.length===3 ? `${p[2]}/${p[1]}/${p[0]}` : d;
}

// ═══════════════════════════════════════════════════════════════════
//  TARJETA DE PEDIDO — UNA SOLA para todas las vistas
//  (Pedidos, Ficha de cliente, Rutas y Buscador). Cada vista pone solo lo
//  suyo (casilla de selección, arrastre, colapsar, gestos) y usa estas
//  funciones para TODO lo demás. Un ajuste aquí se ve en todas.
//
//    orderInfoHtml      → cliente, fecha, Cot · OC, entrega
//    orderBodyHtml      → líneas, notas, totales, bonificación, estado, botones
//    (y las piezas que usan: orderLinesHtml, orderBonusHtml, orderTotalsHtml,
//     orderStatusRowHtml, orderButtonsHtml)
//
//  REGLA DEL IVA en las líneas: el monto de cada línea va SIN IVA (junto a
//  la etiqueta "+IVA" cuando el precio es sin IVA); el TOTAL es el que
//  carga el IVA. Vale para "Agregar IVA" y para el modo SAP.
// ═══════════════════════════════════════════════════════════════════

// Líneas de venta ya resueltas para mostrar. En modo SAP usa los valores
// convertidos (sapCalc); si no, los reales del pedido.
//   subtotal = monto de la línea SIN IVA (precio × cantidad)
function orderLinesData(o, sapCalc) {
  if (sapCalc) return sapCalc.items.map(r => ({
    qty: r.qty, name: r.name, specLabel: r.specLabel,
    price: r.sapPriceNoIva, unit: r.sapUnitLabel,
    subtotal: r.sapLineTotalNoIva, ivaTag: true, missing: false
  }));
  return (o.items || []).map(it => {
    const p   = S.products.find(x => x.id === (it.productId || Number(it.pid)));
    const pr  = (it.customPrice != null) ? it.customPrice : cliPrice(o.clientId, it.productId || it.pid, p?.basePrice || 0);
    return {
      qty: it.qty, name: p ? p.name : 'Eliminado', specLabel: itemSpecLabel(it, p),
      price: pr, unit: p?.unitLabel || 'unidad',
      subtotal: pr * it.qty * itemUnitSizeFor(it, p),
      ivaTag: !!o.applyIva, missing: !p
    };
  });
}

// Bonificaciones ya resueltas para mostrar (mismo criterio de modo SAP).
function orderBonusData(o, sapCalc) {
  if (!o.bonusLines || !o.bonusLines.length) return [];
  if (sapCalc) return sapCalc.bonusLines.map(r => ({
    qty: r.qty, name: r.name, specLabel: r.specLabel, ruleName: r.ruleName,
    price: r.sapPriceNoIva, unit: r.sapUnitLabel, ivaTag: true,
    subtotalNoIva: r.sapLineTotalNoIva
  }));
  return o.bonusLines.map(bl => {
    const p = S.products.find(x => x.id === Number(bl.productId));
    const unitSize = itemUnitSizeFor(bl, p);
    return {
      qty: bl.qty, name: p ? p.name : '—', specLabel: itemSpecLabel(bl, p), ruleName: bl.ruleName,
      price: bl.price || 0, unit: p?.unitLabel || 'unidad', ivaTag: !!o.applyIva,
      subtotalNoIva: (bl.price || 0) * bl.qty * unitSize
    };
  });
}

// HTML de las líneas de venta de un pedido.
function orderLinesHtml(o, sapCalc) {
  return orderLinesData(o, sapCalc).map(l => {
    const iva = l.ivaTag ? ` <span style="font-size:9px;color:#facc15">+IVA</span>` : '';
    return `<div style="padding:3px 0;border-bottom:1px solid #1e2640">
<div style="display:flex;justify-content:space-between;align-items:baseline;gap:4px;font-size:12px">
  <span style="color:#f1f5f9;font-weight:600;flex:1;min-width:0">${l.qty} ${l.name} × ${Q(l.price)}/${l.unit}${iva}</span>
  <span style="color:#f1f5f9;font-weight:700;flex-shrink:0">${Q(l.subtotal)}</span>
</div>
${specTagLineHtml(l.specLabel)}
</div>`;
  }).join('');
}

// Insignia de la bonificación: ✅ Meta 100% / 🎗️ Excepcional / ⚠️ Sin verificar
function bonusBadgeHtml(o) {
  const allVerified    = o.bonusLines.every(bl => bl.fromRuleId != null);
  const allExceptional = o.bonusLines.every(bl => bl.exceptional);
  return allVerified
    ? '<span style="font-size:9px;background:#052e16;color:#10b981;padding:1px 6px;border-radius:6px;font-weight:700;margin-left:6px">✅ Meta 100%</span>'
    : allExceptional
      ? '<span style="font-size:9px;background:#2a1f00;color:#f59e0b;padding:1px 6px;border-radius:6px;font-weight:700;margin-left:6px">🎗️ Excepcional</span>'
      : '<span style="font-size:9px;background:#2d0f0f;color:#ef4444;padding:1px 6px;border-radius:6px;font-weight:700;margin-left:6px">⚠️ Sin verificar</span>';
}

// HTML del bloque "🎁 BONIFICACIÓN" (la especificación va como etiqueta aparte, igual que en las ventas).
function orderBonusHtml(o, sapCalc) {
  const list = orderBonusData(o, sapCalc);
  if (!list.length) return '';
  const lines = list.map(b => {
    const iva = b.ivaTag ? ` <span style="font-size:9px;color:#facc15">+IVA</span>` : '';
    return `<div style="padding:2px 0;border-bottom:1px solid #1e2640">
<div style="font-size:11px;color:#f1f5f9;font-weight:600">${b.qty} ${b.name} × ${Q(b.price)}/${b.unit}${iva}</div>
${specTagLineHtml(b.specLabel)}
</div>`;
  }).join('');
  return `<div style="margin-top:6px"><div style="font-size:11px;color:#10b981;font-weight:700;margin-bottom:3px">🎁 BONIFICACIÓN${bonusBadgeHtml(o)}</div><div style="background:#0d0f18;border-radius:5px;padding:4px 6px">${lines}</div></div>`;
}

// Estado que se muestra (etiqueta y color característico)
function orderStatusInfo(o) {
  return o.cancelled ? { label:'Cancelado',  color:'#ef4444' }
    : isOrderBlocked(o) ? { label:'Bloqueado',  color:'#a855f7' }
    : o.status === 'Concluido'  ? { label:'Concluido',  color:'#4ade80' }
    : o.status === 'Confirmado' ? { label:'Confirmado', color:'#60a5fa' }
    : { label:'Cotización', color:'#94a3b8' };
}

// Entrega y fecha de entrega
function orderDeliveryHtml(o) {
  return (o.delivery  ? `<div style="font-size:11px;color:#3b82f6;margin-top:1px">📍 Entrega: ${o.delivery}</div>` : '')
       + (o.quoteNote ? `<div style="font-size:11px;color:#38bdf8;font-weight:700;margin-top:1px">📅 Fecha de entrega: ${fmtEntrega(o.quoteNote)}</div>` : '');
}

// Identificación del pedido: cliente / fecha / bloqueado / Cot · OC (en la misma línea) / entrega.
//   opt.showName  → mostrar el nombre del cliente (con enlace a su ficha)
//   opt.prefix    → texto antes del nombre (ej. "#3 " en Rutas)
//   opt.nameSize  → tamaño del nombre en px (15 por defecto)
//   opt.delivery  → incluir entrega y fecha de entrega
//   opt.link      → false = nombre sin enlace a la ficha (Buscador, donde tocar la fila abre el pedido)
//   opt.hl        → función para resaltar coincidencias (Buscador)
function orderInfoHtml(o, opt) {
  opt = opt || {};
  const h = opt.hl || (t => t);
  const size = opt.nameSize || 15;
  const parts = [];
  if (opt.showName) {
    const link = opt.link !== false;
    parts.push(`<div style="font-weight:800;font-size:${size}px;color:${clientNameColor(o)};${link ? 'cursor:pointer;text-decoration:underline' : ''}"${link ? ` onclick="event.stopPropagation();openClientCard(${o.clientId})"` : ''}>${opt.prefix ? `<span style="color:#f1f5f9;text-decoration:none;display:inline-block">${opt.prefix}</span>` : ''}${h(o.clientName)}</div>`);
  }
  parts.push(`<div style="font-size:10px;color:#64748b">${fmtOrdDate(o.date)}${o.editedAt ? ' · Editado: ' + fmtOrdDate(o.editedAt) : ''}</div>`);
  if (isOrderBlocked(o)) parts.push(`<div style="font-size:11px;color:#a855f7;font-weight:700;margin-top:1px">🔒 Bloqueado (fecha futura)</div>`);
  const refs = [
    o.quote ? `Cot: <strong style="color:#2dd4bf">${h(o.quote)}</strong>` : '',
    o.oc    ? `OC: <strong style="color:#818cf8">${h(o.oc)}</strong>`    : ''
  ].filter(Boolean).join(' · ');
  if (refs) parts.push(`<div style="font-size:11px;color:#94a3b8;margin-top:1px">${refs}</div>`);
  if (opt.delivery) parts.push(orderDeliveryHtml(o));
  return parts.join('\n');
}

// Desglose + TOTAL (con insignias IVA incl. / SAP y, si se pide, el estado)
function orderTotalsHtml(o, sapCalc, statusPill) {
  const tot = orderTotal(o.items, o.clientId);
  const sub = t => `<div style="font-size:11px;color:#64748b;margin-bottom:2px">${t}</div>`;
  const breakdown = sapCalc ? sub(`Sin IVA: ${Q(sapCalc.subtotalSinIva)} &nbsp;+&nbsp; IVA 12%: ${Q(sapCalc.ivaMonto)}`)
    : o.pricesIncIva ? sub(`Sin IVA: ${Q(tot/1.12)} &nbsp;+&nbsp; IVA 12%: ${Q(tot - tot/1.12)}`)
    : o.applyIva     ? sub(`Subtotal: ${Q(tot)} &nbsp;+&nbsp; IVA 12%: ${Q(tot*0.12)}`)
    : '';
  const sCls = o.status === 'Concluido' ? 'bp-fact' : o.status === 'Cotización' ? 'bp-quot' : 'bp-pend';
  return `<div style="margin-top:8px">
${breakdown}
<div style="font-weight:800;font-size:15px;color:#f1f5f9;display:flex;align-items:center;gap:6px;flex-wrap:wrap">TOTAL ${Q(orderTotalWithIva(o, sapCalc))}
${(sapCalc || o.pricesIncIva || o.applyIva) ? '<span style="font-size:10px;font-weight:600;color:#facc15;background:#1e3a5f;padding:1px 6px;border-radius:4px">IVA incl.</span>' : ''}
${sapCalc ? '<span style="font-size:10px;font-weight:700;color:#fff;background:#7c3aed;padding:1px 7px;border-radius:4px">🧮 SAP</span>' : ''}
${statusPill ? `<span class="${sCls}" style="margin-left:auto">${o.status}</span>` : ''}</div>
</div>`;
}

const SALESFORCE_BTN_STYLE = 'background:#0f1e3a;border:1px solid #3b82f6;border-radius:7px;color:#60a5fa;font-size:11px;font-weight:700;padding:6px 10px;cursor:pointer;white-space:nowrap';

// Fila de estado (etiqueta + botón Salesforce) y, si se pide, "Asignar a ruta"
function orderStatusRowHtml(o, routeSelect) {
  const info = orderStatusInfo(o);
  const sel = routeSelect ? `
<select class="sel" style="margin:0;flex:1;font-size:12px" onchange="assignOrderToRoute(${o.id},this)">
<option value="">🗺️ ${o.routeId ? '✔ ' + (S.routes.find(r => r.id === o.routeId) || { name: 'Ruta' }).name : 'Asignar a ruta...'}</option>
${S.routes.slice().reverse().map(r => `<option value="${r.id}" ${o.routeId === r.id ? 'selected' : ''}>${r.name}</option>`).join('')}
${o.routeId ? '<option value="__remove__">✕ Quitar de ruta</option>' : ''}
</select>` : '';
  return `<div class="two">
<div style="display:flex;align-items:center;gap:8px;flex:1;background:#161929;border-radius:9px;padding:8px 12px;border:1px solid #2a3050">
  <span style="font-size:12px;font-weight:800;color:${info.color}">${info.label}</span>
  <button onclick="event.stopPropagation();openSalesforceModal(${o.id})" style="margin-left:auto;${SALESFORCE_BTN_STYLE}">☁️ Salesforce</button>
</div>${sel}
</div>`;
}

// Botones de acción con el mismo aspecto en todas las vistas.
//   items = [['duplicate','duplicateOrder(5)'], ['quote', ...], ['edit', ...], ['cancel', ...], ['del', ...], ['removeRoute', ...]]
const ORDER_BUTTONS = {
  duplicate:   { cls:'bv', label:'📋 Duplicar', title:'Duplicar pedido' },
  quote:       { cls:'bb', label:'📄 Cotizar' },
  edit:        { cls:'bs', label:'✏️ Editar' },
  cancel:      { cls:'bs', label:'🚫 Cancelar', style:'color:#f59e0b;border-color:#f59e0b' },
  removeRoute: { cls:'br', label:'✕ Quitar', title:'Quitar de la ruta' },
  del:         { cls:'br', label:'🗑', fixed:true }
};
function orderButtonsHtml(items, compact) {
  if (!items || !items.length) return '';
  // compact = para tarjetas anidadas y más angostas (Rutas, ficha del cliente)
  const size = compact ? ';font-size:11px;padding:5px 2px' : '';
  return `<div style="display:flex;gap:6px;margin-top:6px" onclick="event.stopPropagation()">` + items.map(([kind, js]) => {
    const b = ORDER_BUTTONS[kind];
    return `<button class="${b.cls}" style="${b.fixed ? 'flex:0' : 'flex:1'}${size}${b.style ? ';' + b.style : ''}" onclick="${js}"${b.title ? ` title="${b.title}"` : ''}>${b.label}</button>`;
  }).join('') + `</div>`;
}

// CUERPO de la tarjeta (todo lo que va debajo de la identificación).
//   opt.statusPill   → estado como etiqueta al lado del TOTAL
//   opt.statusRow    → fila de estado + Salesforce (si no, Salesforce va suelto)
//   opt.routeSelect  → incluir "Asignar a ruta"
//   opt.buttons      → botones de acción (ver orderButtonsHtml)
//   opt.compact      → botones más angostos, para tarjetas anidadas (Rutas, ficha del cliente)
//   opt.extra        → HTML adicional al final (ej. "Reactivar pedido")
function orderBodyHtml(o, sapCalc, opt) {
  opt = opt || {};
  const cmts = (o.comments && o.comments.length ? o.comments : (o.note ? [o.note] : [])).filter(c => c && String(c).trim());
  const comments = cmts.map(c => `<div style="font-size:11px;color:#f97316;margin-top:4px">💬 ${c}</div>`).join('');
  const salesforce = opt.statusRow ? ''
    : `<div style="margin-top:6px"><button onclick="event.stopPropagation();openSalesforceModal(${o.id})" style="${SALESFORCE_BTN_STYLE}">☁️ Salesforce</button></div>`;
  return `${orderLinesHtml(o, sapCalc) || '<div style="font-size:11px;color:#64748b">Sin productos</div>'}
${comments}
${orderTotalsHtml(o, sapCalc, opt.statusPill)}
${orderBonusHtml(o, sapCalc)}
${opt.statusRow ? orderStatusRowHtml(o, opt.routeSelect) : salesforce}
${orderButtonsHtml(opt.buttons, opt.compact)}
${opt.extra || ''}`;
}

// ═══════════════════════════════════════════════════════════════════
//  TEXTOS PARA COMPARTIR (WhatsApp/correo) — piezas compartidas.
//  Las 4 funciones que arman estos textos (correo de 1 pedido, WhatsApp
//  de cotización, y las 3 variantes de "Enviar seleccionados") tienen
//  formatos y públicos distintos a propósito y NO se unifican en una
//  sola función. Lo que sí estaba copiado igual en varios lugares son
//  estas 3 piezas — y en 2 de esos lugares, sin darse cuenta del modo
//  SAP (mostraban el precio real en vez del convertido). Quedan
//  centralizadas aquí, ya corregidas.
// ═══════════════════════════════════════════════════════════════════

// Líneas de producto en el formato "》cant nombre\n(spec)\nPrecio: ...",
// usado en el correo de un pedido y en "Enviar seleccionados".
function orderProdLinesText(o, sapCalc) {
  const sc = sapCalc !== undefined ? sapCalc : (o.sapMode ? getSapCalcForOrder(o) : null);
  return orderLinesData(o, sc).map(l => {
    const specLine = l.specLabel ? `\n(${l.specLabel})` : '';
    const iva = l.ivaTag ? ' + IVA' : '';
    return `》${l.qty} ${l.name}${specLine}\nPrecio: ${Q(l.price)}/${l.unit}${iva}`;
  }).join('\n');
}

// Bloque "》BONIFICACIÓN《" con sus líneas, mismo formato que orderProdLinesText.
//   opts.leadingNewline → agrega un salto de línea antes del título (según lo necesite quien llama)
function orderBonusBlockText(o, sapCalc, opts) {
  opts = opts || {};
  const sc = sapCalc !== undefined ? sapCalc : (o.sapMode ? getSapCalcForOrder(o) : null);
  const list = orderBonusData(o, sc);
  if (!list.length) return '';
  const lines = list.map(b => {
    const specLine = b.specLabel ? `\n(${b.specLabel})` : '';
    const iva = b.ivaTag ? ' +IVA' : '';
    const comment = b.ruleName ? `\n${b.ruleName}` : '';
    return `${b.qty} ${b.name}${specLine}\nPrecio: ${Q(b.price)}/${b.unit}${iva}${comment}`;
  }).join('\n');
  return `${opts.leadingNewline ? '\n' : ''}》BONIFICACIÓN《\n${lines}`;
}

// Bloque "NOTAS:\n• comentario" (sin salto de línea al final; quien llama
// agrega el espaciado que le convenga alrededor).
function notasBlockText(cmts) {
  const list = (cmts || []).filter(c => c && String(c).trim());
  return list.length ? `NOTAS:\n` + list.map(c => `• ${c}`).join('\n') : '';
}

// ── Modo SAP: cálculo compartido para mostrar un pedido convertido ─────
// Un pedido marcado o.sapMode=true guarda sus datos reales intactos
// (cantidad, precio con IVA, unidad de venta normal) — esta función NO
// modifica nada, solo calcula, para mostrar, la cantidad y precio como se
// deben capturar en SAP: en kilos + precio por kg sin IVA cuando el
// producto está marcado "Se factura por kilo"; en la unidad de venta
// normal + precio sin IVA en caso contrario. El redondeo (truncar hacia
// abajo o normal) usa el que se guardó en el pedido al momento de
// confirmarlo, para que el resultado no cambie si luego cambia la
// preferencia por defecto.
function getSapCalcForOrder(o) {
  if (!o || !o.sapMode) return null;
  const roundMode = o.sapRoundMode || 'floor';
  const roundFn = (n) => roundMode === 'round' ? sapRound2(n) : sapFloor2(n);

  const calcLine = (p, qty, priceWithIva, weightKgPerQty, unitSizePerQty) =>
    sapCalcLine(p, qty, priceWithIva, weightKgPerQty, unitSizePerQty, roundFn);

  const items = (o.items||[]).map(it => {
    const p = S.products.find(x=>x.id===Number(it.productId));
    if (!p) return null;
    ensureProductSpecs(p);
    const spec = historicalSpec(it, p);
    const r = calcLine(p, it.qty, it.customPrice, spec?spec.weightKg:null, spec?spec.unitSize:(it.specUnitSize!=null?it.specUnitSize:null));
    if (!r) return null;
    return { ...r, productId: p.id, name: p.name, specLabel: spec?spec.label:(it.specLabel||''), qty: it.qty };
  }).filter(Boolean);

  const bonusLines = (o.bonusLines||[]).map(bl => {
    const p = S.products.find(x=>x.id===Number(bl.productId));
    if (!p) return null;
    ensureProductSpecs(p);
    const spec = historicalSpec(bl, p);
    const r = calcLine(p, bl.qty, bl.price, spec?spec.weightKg:null, spec?spec.unitSize:null);
    if (!r) return null;
    return { ...r, productId: p.id, name: p.name, specLabel: spec?spec.label:'', qty: bl.qty, ruleName: bl.ruleName, exceptional: bl.exceptional };
  }).filter(Boolean);

  const subtotalSinIva = items.reduce((s,x)=>s+x.sapLineTotalNoIva,0);
  const ivaMonto        = items.reduce((s,x)=>s+(x.sapLineTotalWithIva - x.sapLineTotalNoIva),0);
  const totalConIva     = subtotalSinIva + ivaMonto;

  return { items, bonusLines, subtotalSinIva, ivaMonto, totalConIva };
}

// ── Modal "Salesforce": prepara cantidades en kilos y precio por kilo
// sin IVA para pegar en Salesforce (independiente del checkbox "Se
// factura por kilo", que solo aplica a facturación SAP). Aquí SIEMPRE se
// calcula en kilos, para todas las líneas, usando el peso ya congelado
// (o el de la especificación en vivo si el pedido es de antes de eso).
function openSalesforceModal(oid) {
  const o = S.orders.find(x=>x.id===oid);
  if (!o) return;
  window._sfOrderId = oid;
  window._sfPriceCid = null;
  if (!window._sfRoundMode) window._sfRoundMode = 'none'; // 'none' | 'floor' | 'round'
  const overlay = document.createElement('div');
  overlay.id = 'sf-modal-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto';
  overlay.innerHTML = `<div style="background:#1e2236;border:1px solid #2a3050;border-radius:14px;padding:16px;max-width:420px;width:100%;max-height:90vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
      <div style="font-size:15px;font-weight:800;color:#f1f5f9">☁️ Salesforce</div>
      <button onclick="document.getElementById('sf-modal-overlay').remove()" style="background:#2a3050;border:none;border-radius:6px;color:#94a3b8;width:28px;height:28px;font-size:16px;cursor:pointer">✕</button>
    </div>
    <div style="display:flex;gap:6px;margin-bottom:14px">
      <div style="flex:1;background:#161929;border:1px solid #2a3050;border-radius:8px;padding:8px 10px;display:flex;align-items:center;gap:6px;min-width:0">
        <span style="font-size:12px;color:#94a3b8;white-space:nowrap">Cotización:</span>
        <input id="sf-quote-inp" value="${o.quote||''}" placeholder="Q-..." style="flex:1;min-width:0;background:transparent;border:none;color:#f1f5f9;font-size:13px;font-weight:700;outline:none"/>
      </div>
      <button onclick="saveSfQuote()" style="background:#ef4444;border:none;border-radius:8px;color:#fff;font-weight:700;font-size:12px;padding:0 14px;cursor:pointer">Guardar</button>
    </div>
    <div style="font-size:11px;color:#64748b;margin-bottom:6px">Precio por kilo sin IVA:</div>
    <div style="display:flex;background:#161929;border:1px solid #2a3050;border-radius:8px;overflow:hidden;margin-bottom:14px" id="sf-round-tabs">
      ${['none','floor','round'].map(m => `<button data-mode="${m}" onclick="setSfRoundMode('${m}')" style="flex:1;padding:9px 4px;border:none;font-size:11px;font-weight:700;cursor:pointer;background:${window._sfRoundMode===m?'#3b82f6':'transparent'};color:${window._sfRoundMode===m?'#fff':'#94a3b8'}">${m==='none'?'Sin redondeo':m==='floor'?'Truncar':'Redondeo normal'}</button>`).join('')}
    </div>
    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:11px">
        <thead><tr style="border-bottom:1px solid #2a3050">
          <th style="text-align:left;padding:6px 4px;color:#64748b">Kilos</th>
          <th style="text-align:left;padding:6px 4px;color:#64748b">Producto</th>
          <th style="text-align:right;padding:6px 4px;color:#64748b">Precio Unidad</th>
          <th style="text-align:right;padding:6px 4px;color:#64748b">Precio kilo sin IVA</th>
        </tr></thead>
        <tbody id="sf-table-body"></tbody>
      </table>
    </div>
    <div style="font-size:10px;color:#64748b;margin-top:8px">Toca un valor de "Kilos" o "Precio kilo sin IVA" para copiarlo.</div>
  </div>`;
  document.body.appendChild(overlay);
  renderSfTable();
}

// ── Salesforce desde la lista de precios de un cliente ──
// Misma ventana y mismo cálculo que en los pedidos, pero sin cantidades ni
// cotización: es el precio por kilo sin IVA de cada producto de la lista
// (una fila por cada especificación activa que tenga peso).
function openSalesforcePriceList(cid) {
  const c = S.clients.find(x=>Number(x.id)===Number(cid));
  if (!c) return;
  window._sfOrderId = null;
  window._sfPriceCid = Number(cid);
  if (!window._sfRoundMode) window._sfRoundMode = 'none';
  const old = document.getElementById('sf-modal-overlay'); if (old) old.remove();
  const overlay = document.createElement('div');
  overlay.id = 'sf-modal-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto';
  overlay.innerHTML = `<div style="background:#1e2236;border:1px solid #2a3050;border-radius:14px;padding:16px;max-width:420px;width:100%;max-height:90vh;overflow-y:auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
      <div style="font-size:15px;font-weight:800;color:#f1f5f9">☁️ Precios Salesforce</div>
      <button onclick="document.getElementById('sf-modal-overlay').remove()" style="background:#2a3050;border:none;border-radius:6px;color:#94a3b8;width:28px;height:28px;font-size:16px;cursor:pointer">✕</button>
    </div>
    <div style="font-size:12px;color:#94a3b8;margin-bottom:14px">${String(c.name||'').replace(/&/g,'&amp;').replace(/</g,'&lt;')}</div>
    <div style="font-size:11px;color:#64748b;margin-bottom:6px">Precio por kilo sin IVA:</div>
    <div style="display:flex;background:#161929;border:1px solid #2a3050;border-radius:8px;overflow:hidden;margin-bottom:14px" id="sf-round-tabs">
      ${['none','floor','round'].map(m => `<button data-mode="${m}" onclick="setSfRoundMode('${m}')" style="flex:1;padding:9px 4px;border:none;font-size:11px;font-weight:700;cursor:pointer;background:${window._sfRoundMode===m?'#3b82f6':'transparent'};color:${window._sfRoundMode===m?'#fff':'#94a3b8'}">${m==='none'?'Sin redondeo':m==='floor'?'Truncar':'Redondeo normal'}</button>`).join('')}
    </div>
    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:11px">
        <thead><tr style="border-bottom:1px solid #2a3050">
          <th style="text-align:left;padding:6px 4px;color:#64748b">Producto</th>
          <th style="text-align:right;padding:6px 4px;color:#64748b">Precio Unidad</th>
          <th style="text-align:right;padding:6px 4px;color:#64748b">Precio kilo sin IVA</th>
        </tr></thead>
        <tbody id="sf-table-body"></tbody>
      </table>
    </div>
    <div style="font-size:10px;color:#64748b;margin-top:8px">Toca un valor de "Precio kilo sin IVA" para copiarlo.</div>
  </div>`;
  document.body.appendChild(overlay);
  renderSfTable();
}

function _sfFmtPrice(n, mode) {
  if (mode === 'floor') return sapFloor2(n).toFixed(2);
  if (mode === 'round') return sapRound2(n).toFixed(2);
  // Sin redondeo: precisión completa, pero limpiando el ruido de punto
  // flotante propio de cómo las computadoras guardan decimales en binario
  // (ej. 1.31×18 puede dar 23.580000000000002 en vez de 23.58 exacto).
  return String(Math.round(n * 1e8) / 1e8);
}
function _sfFmtKilos(n) {
  const cleaned = Math.round(n * 1e6) / 1e6;
  return (Math.abs(cleaned - Math.round(cleaned)) < 0.005) ? String(Math.round(cleaned)) : String(cleaned);
}

function renderSfTable() {
  const tbody = document.getElementById('sf-table-body');
  if (!tbody) return;
  const mode = window._sfRoundMode || 'none';
  // Desde la lista de precios de un cliente (sin cantidades ni cotización)
  if (window._sfPriceCid != null) {
    const cid = window._sfPriceCid;
    const cp = S.cp[cid] || S.cp[String(cid)] || {};
    const visible = cp._visible && cp._visible.length ? cp._visible : null;
    const esc = t => String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;');
    const out = [];
    S.products.forEach(p => {
      if (visible && !visible.includes(p.id) && !visible.includes(String(p.id))) return;
      ensureProductSpecs(p);
      const specs = activeSpecsFor(p, cid);
      const price = cliPrice(cid, p.id, p.basePrice||0);
      specs.forEach(sp => {
        const w = Number(sp.weightKg != null ? sp.weightKg : p.weightKg) || 0;
        if (!w) return;   // sin peso no hay precio por kilo
        const unitSize = sp.unitSize != null ? Number(sp.unitSize) : (Number(p.unitSize) || 1);
        const priceKiloNoIva = (price * unitSize / w) / 1.12;
        const pStr = _sfFmtPrice(priceKiloNoIva, mode);
        out.push(`<tr style="border-bottom:1px solid #1e2640">
          <td style="padding:6px 4px;color:#f1f5f9">${esc(p.name)}${sp.label?`<div style="margin-top:2px"><span style="font-size:9px;color:#94a3b8;background:#1e2333;border:1px solid #334155;border-radius:4px;padding:1px 6px">${esc(sp.label)}</span></div>`:''}</td>
          <td style="padding:6px 4px;text-align:right;color:#94a3b8;white-space:nowrap">${Q(price)}/${esc(p.unitLabel||'unidad')}</td>
          <td onclick="copySfValue('${pStr}')" style="padding:6px 4px;text-align:right;color:#f1f5f9;cursor:pointer" title="Toca para copiar">${pStr}</td>
        </tr>`);
      });
    });
    tbody.innerHTML = out.join('') || '<tr><td colspan="3" style="padding:10px;color:#64748b;text-align:center">Sin productos con peso definido.</td></tr>';
    return;
  }
  const o = S.orders.find(x=>x.id===window._sfOrderId);
  if (!o) return;
  const rows = (o.items||[]).map(it => {
    const p = S.products.find(x=>x.id===Number(it.productId));
    if (!p) return null;
    ensureProductSpecs(p);
    const spec = historicalSpec(it, p);
    const weightPerQty = it.specWeightKg != null ? it.specWeightKg : (spec ? spec.weightKg : p.weightKg);
    const w = Number(weightPerQty) || 0;
    const kilos = Number(it.qty) * w;
    if (!kilos) return null;
    const unitSize = itemUnitSizeFor(it, p);
    const totalUnits = Number(it.qty) * unitSize;
    const priceRegular = it.customPrice != null ? it.customPrice : cliPrice(o.clientId, it.productId, p.basePrice||0);
    const lineTotalWithIva = priceRegular * totalUnits;
    const priceKiloNoIva = (lineTotalWithIva / kilos) / 1.12;
    const specLbl = itemSpecLabel(it, p);
    return { name: p.name, specLbl, kilos, priceRegular, priceKiloNoIva, unitLabel: p.unitLabel||'unidad' };
  }).filter(Boolean);

  tbody.innerHTML = rows.map(r => {
    const kilosStr = _sfFmtKilos(r.kilos);
    const priceStr = _sfFmtPrice(r.priceKiloNoIva, mode);
    return `<tr style="border-bottom:1px solid #1e2640">
    <td onclick="copySfValue('${kilosStr}')" style="padding:6px 4px;color:#f1f5f9;cursor:pointer" title="Toca para copiar">${kilosStr}</td>
    <td style="padding:6px 4px;color:#f1f5f9">${r.name}${r.specLbl?`<div style="margin-top:2px"><span style="font-size:9px;color:#94a3b8;background:#1e2333;border:1px solid #334155;border-radius:4px;padding:1px 6px">${r.specLbl}</span></div>`:''}</td>
    <td style="padding:6px 4px;text-align:right;color:#94a3b8;white-space:nowrap">${Q(r.priceRegular)}/${r.unitLabel}</td>
    <td onclick="copySfValue('${priceStr}')" style="padding:6px 4px;text-align:right;color:#f1f5f9;cursor:pointer" title="Toca para copiar">${priceStr}</td>
  </tr>`;
  }).join('') || '<tr><td colspan="4" style="padding:10px;color:#64748b;text-align:center">Sin productos con peso definido.</td></tr>';
}

function setSfRoundMode(mode) {
  window._sfRoundMode = mode;
  document.querySelectorAll('#sf-round-tabs button').forEach(b => {
    const active = b.dataset.mode === mode;
    b.style.background = active ? '#3b82f6' : 'transparent';
    b.style.color = active ? '#fff' : '#94a3b8';
  });
  renderSfTable();
}

function copySfValue(val) {
  const done = () => toast('📋 Copiado: '+val, '#10b981');
  const fail = () => toast('No se pudo copiar', '#ef4444');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(String(val)).then(done).catch(fail);
  } else { fail(); }
}

function saveSfQuote() {
  const o = S.orders.find(x=>x.id===window._sfOrderId);
  if (!o) return;
  const inp = document.getElementById('sf-quote-inp');
  o.quote = inp ? inp.value.trim() : o.quote;
  save();
  document.getElementById('sf-modal-overlay')?.remove();
  toast('✔ Cotización actualizada');
  if (typeof renderList === 'function' && document.getElementById('lst-body')) renderList();
  if (typeof renderClients === 'function' && document.getElementById('cli-list')) renderClients();
  if (typeof renderRoutes === 'function' && document.getElementById('routes-list')) renderRoutes();
}

// Etiqueta de especificación en su propia línea, debajo del nombre del
// producto (usada en las tarjetas de pedido y en el modal Salesforce).
// Devuelve '' si no hay especificación que mostrar.
function specTagLineHtml(label) {
  return label ? `<div style="font-size:10px;color:#94a3b8;margin-top:1px"><span style="background:#1e2333;border:1px solid #334155;border-radius:4px;padding:1px 6px">${label}</span></div>` : '';
}
