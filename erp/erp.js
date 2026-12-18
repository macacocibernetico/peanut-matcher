/* ERP Latinut dentro de la App Comercial.
   Viene del repo latinut-erp (index.html + app.js), adaptado para vivir como una sección:
   - usa el login de Google de la app (window.ERP_HOST.token()), no tiene login propio;
   - la planilla del ERP se configura en la app (cfg.erpSheetId / cfg.erpTab) y viaja en el link del equipo;
   - todo vive dentro de este IIFE: solo expone window.ERP. Ids con prefijo "erp-" y clases bajo .erp;
   - los filtros se guardan en memoria (no en el DOM): al salir y volver a la sección se conservan;
   - colores con las variables de la app (claro/oscuro) y gráficos que se redibujan al cambiar el tema.
   Necesita: erp/erp-core.js (window.ErpCore), erp/datamar.js (window.Datamar) y Chart.js. SheetJS solo para importar. */
(function () {
  'use strict';
  const C = window.ErpCore;
  const API = 'https://sheets.googleapis.com/v4/spreadsheets/';
  const host = () => window.ERP_HOST;

  // ── estado ───────────────────────────────────────────────────
  const EMPTY = {periods: [], oris: [], dsts: [], exps: [], imps: [], types: [], sizes: [], srcs: [], cosechas: [], rows: []};
  const S = {
    root: null, phase: 'idle',          // idle | loading | ok | error
    msg: '', mode: 'none',              // none | ok | missing-tab | local
    title: '', header: C.HEADER, keys: new Set(),
    D: EMPTY, filtered: [], tab: 'dashboard', page: 0, sort: {col: -1, asc: false},
    f: {src: new Set(), year: new Set(), month: new Set(), ori: new Set(), type: new Set(), size: new Set(), dst: new Set(), exp: new Set(), imp: new Set()},
    q: {dst: '', exp: '', imp: ''}, filtersOpen: false, pageRows: [],
  };
  let charts = {};
  const TBL_PAGE = 500;
  const MONTHS_ES = [['01', 'Enero'], ['02', 'Febrero'], ['03', 'Marzo'], ['04', 'Abril'], ['05', 'Mayo'], ['06', 'Junio'], ['07', 'Julio'], ['08', 'Agosto'], ['09', 'Septiembre'], ['10', 'Octubre'], ['11', 'Noviembre'], ['12', 'Diciembre']];
  const TYPE_ICONS = {RAW: '🥜', BLANCHED: '✨', 'SPLIT BL': '✂️', SPLIT: '✂️', OIL: '🫙', PASTE: '🧈', FLOUR: '🌾', ROASTED: '🔥', FRIED: '🍳', INSHELL: '🐚', OILCAKE: '📦', OTHER: '📦'};
  const FLAGS = {"NETHERLANDS":"🇳🇱","UNITED KINGDOM":"🇬🇧","CHINA":"🇨🇳","UNITED STATES":"🇺🇸","SPAIN":"🇪🇸","POLAND":"🇵🇱","AUSTRALIA":"🇦🇺","GERMANY":"🇩🇪","ITALY":"🇮🇹","GREECE":"🇬🇷","FRANCE":"🇫🇷","LITHUANIA":"🇱🇹","ALGERIA":"🇩🇿","RUSSIA":"🇷🇺","RUSSIAN FEDERATION":"🇷🇺","GERMANY, FEDERAL REPUBLIC":"🇩🇪","COLOMBIA":"🇨🇴","MEXICO":"🇲🇽","CANADA":"🇨🇦","TURKEY":"🇹🇷","INDIA":"🇮🇳","UKRAINE":"🇺🇦","ROMANIA":"🇷🇴","CZECHIA":"🇨🇿","BELGIUM":"🇧🇪","PORTUGAL":"🇵🇹","ARGENTINA":"🇦🇷","BRAZIL":"🇧🇷","URUGUAY":"🇺🇾","CHILE":"🇨🇱","PANAMA":"🇵🇦","ISRAEL":"🇮🇱","MALAYSIA":"🇲🇾","JAPAN":"🇯🇵","SOUTH AFRICA":"🇿🇦","EGYPT":"🇪🇬","SOUTH KOREA":"🇰🇷","VIETNAM":"🇻🇳","INDONESIA":"🇮🇩","THAILAND":"🇹🇭","MOROCCO":"🇲🇦","BULGARIA":"🇧🇬","SLOVAKIA":"🇸🇰","NORWAY":"🇳🇴","FINLAND":"🇫🇮","CYPRUS":"🇨🇾","CROATIA":"🇭🇷","REPUBLIC OF SERBIA":"🇷🇸","PARAGUAY":"🇵🇾","SWEDEN":"🇸🇪","IRELAND":"🇮🇪","AUSTRIA":"🇦🇹","SWITZERLAND":"🇨🇭","DENMARK":"🇩🇰","HUNGARY":"🇭🇺","KUWAIT":"🇰🇼","BELARUS":"🇧🇾","KENYA":"🇰🇪","TAIWAN":"🇹🇼"};
  const flag = c => FLAGS[c] || '🏳️';

  // ── utilidades ───────────────────────────────────────────────
  const $ = id => document.getElementById('erp-' + id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const fmtNum = v => Math.round(v).toLocaleString('es-AR');
  const fmtTn = v => v >= 1000 ? (v / 1000).toFixed(1) + 'K' : v.toFixed(1);
  const fmtFob = v => v >= 1e9 ? '$' + (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? '$' + (v / 1e6).toFixed(1) + 'M' : '$' + fmtNum(v);
  const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark';
  const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

  // Paletas de datos (la identidad verde-azulada + dorada del ERP), más claras en el tema oscuro
  function pal() {
    return isDark() ? {
      teal: ['#7cc3ca', '#63b0b8', '#4fa1a9', '#3e8c94', '#93d0d6', '#acdde1', '#5fb3bb', '#c3e8eb'],
      gold: ['#e8a869', '#e0913f', '#f0aa60', '#d4a040', '#f5c48a', '#c98a3a'],
      main: '#63b0b8', mainA: 'rgba(99,176,184,.7)', gold1: '#e8a869', goldA: 'rgba(232,168,105,.75)', goldFill: 'rgba(232,168,105,.15)',
      types: {BLANCHED: '#7cc3ca', RAW: '#4fa1a9', 'SPLIT BL': '#acdde1', SPLIT: '#93d0d6', OIL: '#e8a869', PASTE: '#f0aa60', FLOUR: '#f5c48a', ROASTED: '#e0913f', FRIED: '#f8d9b0', INSHELL: '#a89988', OILCAKE: '#cbbdac', OTHER: '#938473'},
      ori: ['#7cc3ca', '#e8a869', '#4fa1a9', '#f5c48a', '#acdde1', '#e0913f'],
    } : {
      teal: ['#0D4A4A', '#1A7A7A', '#2AAEAE', '#1f8f8f', '#3DBDBD', '#5CCFCF', '#136060', '#7FD8D8'],
      gold: ['#C8922A', '#B07A1A', '#D4A040', '#9a6a14', '#E0B055', '#ECCB75'],
      main: '#1A7A7A', mainA: 'rgba(26,122,122,.75)', gold1: '#B07A1A', goldA: 'rgba(200,146,42,.8)', goldFill: 'rgba(200,146,42,.15)',
      types: {BLANCHED: '#0D4A4A', RAW: '#1A7A7A', 'SPLIT BL': '#2AAEAE', SPLIT: '#3DBDBD', OIL: '#C8922A', PASTE: '#B07A1A', FLOUR: '#D4A040', ROASTED: '#9a6a14', FRIED: '#E0B055', INSHELL: '#6f8a8a', OILCAKE: '#5E7070', OTHER: '#8a9aa8'},
      ori: ['#0D4A4A', '#C8922A', '#2AAEAE', '#E0B055', '#1A7A7A', '#9a6a14'],
    };
  }
  const typeColor = t => pal().types[t] || (isDark() ? '#a89988' : '#8a9aa8');

  // ── Google Sheets (con el login de la app) ──────────────────
  async function api(path, opts) {
    opts = opts || {};
    const token = await host().token();
    if (!token) { const e = new Error('Conectate con Google para leer la planilla del ERP.'); e.auth = true; throw e; }
    const res = await fetch(API + path, Object.assign({}, opts, {headers: Object.assign({Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'}, opts.headers || {})}));
    const body = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error((body.error && body.error.message) || ('HTTP ' + res.status)); e.status = res.status; if (res.status === 401) e.auth = true; throw e; }
    return body;
  }
  const rangeOf = (tab, a1) => encodeURIComponent("'" + tab.replace(/'/g, "''") + "'" + (a1 ? '!' + a1 : ''));

  function applyValues(values) {
    const p = C.parseValues(values);
    S.keys = new Set(p.recs.map(r => r.periodo + '|' + r.origen));
    S.D = C.encode(p.recs);
    Object.keys(S.f).forEach(k => S.f[k].clear());
    S.page = 0; S.sort = {col: -1, asc: false};
    runQuery(true);
    return {count: p.recs.length, bad: p.bad};
  }

  async function loadFromSheet() {
    const cfg = host().cfg();
    const id = cfg.sheetId;
    S.phase = 'loading'; S.msg = 'Leyendo la planilla del ERP…'; render();
    try {
      const meta = await api(id + '?fields=properties.title,sheets.properties.title');
      S.title = meta.properties.title;
      const tabs = meta.sheets.map(s => s.properties.title);
      let tab = cfg.tab || 'Datos';
      if (tabs.indexOf(tab) < 0) {
        // buscar una pestaña cuyo encabezado sea el del ERP, aunque tenga otro nombre
        const heads = await api(id + '/values:batchGet?' + tabs.map(t => 'ranges=' + rangeOf(t, '1:1')).join('&'));
        const found = (heads.valueRanges || []).findIndex(v => {
          const m = C.autoMap(((v.values || [])[0] || []).map(String));
          return m.periodo != null && m.toneladas != null && m.exportador != null;
        });
        if (found >= 0) { tab = tabs[found]; host().saveCfg({sheetId: id, tab}); }
      }
      if (tabs.indexOf(tab) < 0) {
        S.mode = 'missing-tab'; S.header = C.HEADER;
        applyValues([C.HEADER]);
        S.phase = 'ok'; S.tab = 'importar'; render();
        return;
      }
      S.msg = 'Descargando datos de “' + S.title + '”…'; render();
      const res = await api(id + '/values/' + rangeOf(tab) + '?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER');
      const values = res.values || [];
      S.mode = 'ok';
      S.header = values.length ? values[0].map(String) : C.HEADER;
      S.msg = 'Procesando ' + Math.max(values.length - 1, 0).toLocaleString('es-AR') + ' filas…'; render();
      await new Promise(r => setTimeout(r, 20));
      const info = applyValues(values.length ? values : [C.HEADER]);
      S.phase = 'ok';
      if (!info.count) S.tab = 'importar';
      render();
    } catch (e) {
      let msg = e.message;
      if (e.status === 403) msg = 'Tu cuenta no tiene acceso a la planilla del ERP. Pedile al dueño que la comparta con vos (o con todo @latinutsa.com).';
      if (e.status === 404) msg = 'No se encontró la planilla del ERP. Revisá el link.';
      S.phase = 'error'; S.msg = msg; S.authErr = !!e.auth; render();
    }
  }

  // ── Modo local (abrir un archivo sin conectarse) ────────────
  async function readFileAsTable(file) {
    await host().lib('xlsx');
    const isText = /\.(csv|txt|tsv)$/i.test(file.name);
    return isText ? XLSX.read(await file.text(), {type: 'string', raw: true}) : XLSX.read(await file.arrayBuffer(), {type: 'array', cellDates: false});
  }
  const sheetRows = (wb, name) => XLSX.utils.sheet_to_json(wb.Sheets[name], {header: 1, raw: true, defval: ''});
  async function openLocal(file) {
    S.phase = 'loading'; S.msg = 'Leyendo ' + file.name + '…'; render();
    try {
      const wb = await readFileAsTable(file);
      const info = applyValues(sheetRows(wb, wb.SheetNames[0]));
      if (!info.count) throw new Error('No se encontraron filas válidas. El archivo debe tener las columnas: ' + C.HEADER.join(', '));
      S.mode = 'local'; S.title = file.name; S.phase = 'ok'; S.tab = 'dashboard'; render();
    } catch (e) { S.phase = 'error'; S.msg = e.message; render(); }
  }

  // ── Filtros y consulta ──────────────────────────────────────
  function runQuery(keepPage) {
    const D = S.D, f = S.f;
    S.filtered = D.rows.filter(r => {
      if (f.src.size && !f.src.has(r[7])) return false;
      if (f.year.size && !f.year.has(D.periods[r[0]].substring(0, 4))) return false;
      if (f.month.size && !f.month.has(D.periods[r[0]].substring(5, 7))) return false;
      if (f.ori.size && !f.ori.has(r[1])) return false;
      if (f.dst.size && !f.dst.has(r[2])) return false;
      if (f.exp.size && !f.exp.has(r[3])) return false;
      if (f.imp.size && !f.imp.has(r[4])) return false;
      if (f.type.size && !f.type.has(r[5])) return false;
      if (f.size.size && !f.size.has(r[6])) return false;
      return true;
    });
    if (!keepPage) S.page = 0;
  }
  const activeCount = () => Object.keys(S.f).reduce((a, k) => a + S.f[k].size, 0);
  function clearAll() { Object.keys(S.f).forEach(k => S.f[k].clear()); S.q = {dst: '', exp: '', imp: ''}; }
  function quickFilter(kind, val) {
    clearAll();
    if (kind === 'year') S.f.year.add(val);
    else if (kind === 'type') { const i = S.D.types.indexOf(val); if (i >= 0) S.f.type.add(i); }
    else if (kind === 'dst') { const i = S.D.dsts.indexOf(val); if (i >= 0) S.f.dst.add(i); }
  }
  function totals(rows) {
    let tn = 0, fcl = 0, fob = 0; const ex = new Set();
    rows.forEach(r => { tn += r[8] / 10; fcl += r[10] / 10; fob += r[9]; ex.add(r[3]); });
    return {ops: rows.length, tn, fcl, fob, exp: ex.size};
  }

  // ── Render: estructura ──────────────────────────────────────
  const TABS = [['dashboard', '📊 Dashboard'], ['tabla', '📋 Tabla'], ['ranking', '🏆 Ranking'], ['destinos', '🌍 Destinos'], ['calibres', '📐 Calibres'], ['importar', '⬆️ Importar']];

  function render() {
    const el = S.root; if (!el || !document.body.contains(el)) return;
    destroyCharts();
    const cfg = host().cfg();
    if (S.phase !== 'ok' && S.phase !== 'loading' && S.phase !== 'error') {
      if (!cfg.sheetId) { el.innerHTML = '<div class="erp">' + gateConfig() + '</div>'; return; }
      if (!host().hasToken()) { el.innerHTML = '<div class="erp">' + gateLogin() + '</div>'; return; }
      start(); return;
    }
    if (S.phase === 'loading') { el.innerHTML = '<div class="erp"><div class="erp-gate"><div class="erp-spinner" aria-hidden="true"></div><p role="status">' + esc(S.msg) + '</p></div></div>'; return; }
    if (S.phase === 'error') {
      el.innerHTML = '<div class="erp"><div class="erp-gate"><div class="erp-gate-t">No se pudo abrir el ERP</div><div class="erp-err">' + esc(S.msg) + '</div>' +
        '<div class="erp-gate-actions">' + (S.authErr ? '<button class="btn primary" data-act="connect">Conectar con Google</button>' : '<button class="btn primary" data-act="reload">↻ Reintentar</button>') +
        '<button class="btn" data-act="cfg">⚙ Cambiar planilla</button></div></div></div>';
      return;
    }
    const t = totals(S.filtered), n = activeCount();
    const years = [...new Set(S.D.periods.map(p => p.substring(0, 4)))].sort();
    el.innerHTML = '<div class="erp">' +
      '<div class="erp-head">' +
        '<div class="erp-head-txt"><div class="erp-title">📊 ERP Latinut</div>' +
          '<div class="erp-sub">' + (S.mode === 'local' ? '📄 ' + esc(S.title) + ' (archivo local)' : esc(S.title || 'Planilla del ERP')) + (years.length ? ' · ' + years[0] + '–' + years[years.length - 1] : '') + '</div></div>' +
        '<div class="erp-head-act">' +
          (S.mode !== 'local' ? '<button class="btn" data-act="reload" title="Volver a leer la planilla">↻ Recargar</button>' : '<button class="btn" data-act="reload" title="Volver a la planilla">↻ Planilla</button>') +
          '<button class="btn" data-act="cfg" title="Cambiar la planilla del ERP">⚙</button>' +
        '</div>' +
      '</div>' +
      '<div class="erp-tabs" role="tablist" aria-label="Vistas del ERP">' + TABS.map(([k, l]) => '<button type="button" role="tab" class="erp-tab' + (S.tab === k ? ' on' : '') + '" aria-selected="' + (S.tab === k) + '" data-tab="' + k + '">' + l + '</button>').join('') + '</div>' +
      (S.tab === 'importar' ? '<div class="erp-main erp-main-full" id="erp-main"></div>' :
        '<div class="erp-body' + (S.filtersOpen ? ' fopen' : '') + '">' +
          '<button type="button" class="erp-ftoggle" data-act="ftoggle" aria-expanded="' + S.filtersOpen + '" aria-controls="erp-filters">🔎 Filtros' + (n ? ' <span class="erp-badge">' + n + '</span>' : '') + '<span class="erp-ftoggle-car" aria-hidden="true">▾</span></button>' +
          '<aside class="erp-filters" id="erp-filters" aria-label="Filtros del ERP">' + filtersHtml(years) + '</aside>' +
          '<section class="erp-main" id="erp-main">' + (S.tab !== 'dashboard' ? summaryHtml(t) : '') + '</section>' +
        '</div>') +
      '<div class="erp-ovl" id="erp-ovl" data-act="closepanel"></div>' +
      '<aside class="erp-panel" id="erp-panel" role="dialog" aria-modal="true" aria-labelledby="erp-dp-title"><div class="erp-dp-head"><div><div class="erp-dp-title" id="erp-dp-title"></div><div class="erp-dp-sub" id="erp-dp-sub"></div></div><button type="button" class="btn" data-act="closepanel">✕ Cerrar</button></div><div class="erp-dp-body" id="erp-dp-body"></div></aside>' +
      '</div>';
    renderTab();
  }

  function gateConfig(msg) {
    const cfg = host().cfg();
    return '<div class="erp-gate"><div class="erp-gate-t">📊 Conectar el ERP</div>' +
      '<p>Pegá el link de la planilla de Google Sheets con los datos del ERP (la que tiene la pestaña “Datos”). Se guarda en la configuración de la app y viaja en el link para el equipo.</p>' +
      '<label class="erp-lbl" for="erp-cfg-url">Link de la planilla</label><input class="minput" id="erp-cfg-url" placeholder="https://docs.google.com/spreadsheets/d/…" value="' + esc(cfg.sheetId ? 'https://docs.google.com/spreadsheets/d/' + cfg.sheetId + '/edit' : '') + '">' +
      '<label class="erp-lbl" for="erp-cfg-tab">Pestaña con los datos</label><input class="minput" id="erp-cfg-tab" value="' + esc(cfg.tab || 'Datos') + '">' +
      (msg ? '<div class="erp-err">' + esc(msg) + '</div>' : '') +
      '<div class="erp-gate-actions"><button class="btn primary" data-act="cfgsave">Guardar y abrir</button>' + (S.phase === 'ok' ? '<button class="btn" data-act="cfgcancel">Cancelar</button>' : '') + '</div>' +
      '<button type="button" class="erp-link" data-act="local">Abrir un archivo local (CSV o Excel, sin conexión)</button>' +
      '<input type="file" id="erp-local" accept=".csv,.xlsx,.xls" hidden></div>';
  }
  function gateLogin() {
    return '<div class="erp-gate"><div class="erp-gate-t">📊 ERP Latinut</div><p>Conectate con Google (con tu cuenta de la empresa) para leer la planilla del ERP.</p>' +
      '<div class="erp-gate-actions"><button class="btn primary" data-act="connect">Conectar con Google</button></div>' +
      '<button type="button" class="erp-link" data-act="local">Abrir un archivo local (CSV o Excel, sin conexión)</button><input type="file" id="erp-local" accept=".csv,.xlsx,.xls" hidden></div>';
  }
  function summaryHtml(t) {
    return '<div class="erp-summary" aria-label="Totales de la selección"><span><b>' + fmtNum(t.ops) + '</b> operaciones</span><span><b>' + (t.tn / 1000).toFixed(1) + 'K</b> Tn</span><span><b>' + fmtNum(t.fcl) + '</b> FCLs</span><span><b>' + fmtFob(t.fob) + '</b> FOB</span><span><b>' + t.exp + '</b> exportadores</span></div>';
  }

  // ── Panel de filtros ────────────────────────────────────────
  function chk(g, v, label, cnt) {
    const on = S.f[g].has(v);
    return '<label class="erp-chk"><input type="checkbox" data-g="' + g + '" data-v="' + esc(v) + '"' + (on ? ' checked' : '') + '><span>' + label + '</span>' + (cnt != null ? '<span class="erp-cnt">' + cnt + '</span>' : '') + '</label>';
  }
  function grp(title, g, inner, tall) {
    return '<div class="erp-fg"><div class="erp-fl">' + title + (S.f[g].size ? '<button type="button" class="erp-fl-clear" data-act="clrg" data-g="' + g + '">limpiar</button>' : '') + '</div><div class="erp-chks' + (tall ? ' tall' : '') + '">' + inner + '</div></div>';
  }
  function filtersHtml(years) {
    const D = S.D;
    const sizeCounts = new Array(D.sizes.length).fill(0);
    D.rows.forEach(r => sizeCounts[r[6]]++);
    const topSizes = D.sizes.map((s, i) => ({s, i, c: sizeCounts[i]})).filter(x => x.s && x.c > 10).sort((a, b) => b.c - a.c).slice(0, 20);
    let h = '<div class="erp-fg"><div class="erp-fl">Acceso rápido</div><div class="erp-quick">' +
      years.slice().reverse().slice(0, 4).map(y => '<button type="button" class="erp-qb" data-act="quick" data-k="year" data-v="' + y + '">' + y + '</button>').join('') +
      '<button type="button" class="erp-qb" data-act="quick" data-k="type" data-v="RAW">RAW</button><button type="button" class="erp-qb" data-act="quick" data-k="type" data-v="BLANCHED">Blanched</button><button type="button" class="erp-qb" data-act="quick" data-k="type" data-v="OIL">Aceite</button><button type="button" class="erp-qb" data-act="quick" data-k="dst" data-v="NETHERLANDS">🇳🇱 NL</button>' +
      '</div></div>';
    if (D.srcs.length) h += grp('Base de datos', 'src', D.srcs.map((s, i) => chk('src', i, esc(s || '(sin dato)'))).join(''));
    h += grp('Año', 'year', years.map(y => chk('year', y, y)).join(''));
    h += grp('Mes', 'month', MONTHS_ES.map(([m, n]) => chk('month', m, n)).join(''), true);
    h += grp('País origen', 'ori', D.oris.map((o, i) => chk('ori', i, flag(o) + ' ' + esc(o))).join(''));
    h += grp('Tipo producto', 'type', D.types.map((t, i) => chk('type', i, (TYPE_ICONS[t] || '') + ' ' + esc(t))).join(''), true);
    h += grp('Calibre / tamaño', 'size', topSizes.map(x => chk('size', x.i, esc(x.s), sizeCounts[x.i])).join(''), true);
    h += searchList('dst', 'País destino', 'Buscar país…') + searchList('exp', 'Exportador', 'Buscar exportador…') + searchList('imp', 'Importador', 'Buscar importador…');
    h += '<div class="erp-factions"><button type="button" class="btn primary" data-act="export">📥 Exportar a Excel</button>' + (activeCount() ? '<button type="button" class="btn" data-act="clrall">✕ Limpiar filtros (' + activeCount() + ')</button>' : '') + '</div>';
    return h;
  }
  const listOf = k => k === 'dst' ? S.D.dsts : k === 'exp' ? S.D.exps : S.D.imps;
  function searchItems(k) {
    const arr = listOf(k), q = (S.q[k] || '').toLowerCase().trim(), out = [];
    for (let i = 0; i < arr.length && out.length < 50; i++) if (!q || String(arr[i]).toLowerCase().indexOf(q) >= 0) out.push(i);
    return out.map(i => chk(k, i, (k === 'dst' ? flag(arr[i]) + ' ' : '') + esc(arr[i] || '(vacío)'))).join('') || '<div class="erp-empty-s">Sin coincidencias</div>';
  }
  function searchList(k, title, ph) {
    const arr = listOf(k);
    const tags = [...S.f[k]].map(i => '<button type="button" class="erp-tag" data-act="untag" data-g="' + k + '" data-v="' + i + '" aria-label="Quitar ' + esc(arr[i]) + '">' + esc(arr[i] || '?') + ' <span aria-hidden="true">✕</span></button>').join('');
    return '<div class="erp-fg"><div class="erp-fl">' + title + (S.f[k].size ? '<button type="button" class="erp-fl-clear" data-act="clrg" data-g="' + k + '">limpiar</button>' : '') + '</div>' +
      '<input class="erp-search" type="search" data-sl="' + k + '" placeholder="' + ph + '" value="' + esc(S.q[k]) + '" aria-label="' + title + '">' +
      '<div class="erp-chks erp-sl" id="erp-sl-' + k + '">' + searchItems(k) + '</div>' +
      (tags ? '<div class="erp-tags">' + tags + '</div>' : '') + '</div>';
  }

  // ── Gráficos ────────────────────────────────────────────────
  function destroyCharts() { Object.keys(charts).forEach(k => { try { charts[k].destroy(); } catch (e) {} }); charts = {}; }
  function mk(id, cfg) {
    const cv = $(id); if (!cv || !window.Chart) return;
    Chart.defaults.color = cssVar('--text2') || '#5c4d3e';
    Chart.defaults.borderColor = cssVar('--border') || '#e8dfd2';
    Chart.defaults.font.family = cssVar('--font') || 'system-ui';
    charts[id] = new Chart(cv, cfg);
  }
  const hbar = (labels, data, colors, tickCb) => ({type: 'bar', data: {labels, datasets: [{data, backgroundColor: colors, borderWidth: 0}]}, options: {indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {x: {ticks: {callback: tickCb || (v => fmtTn(v)), font: {size: 11}}}, y: {ticks: {font: {size: 11}}}}}});
  const cut = (s, n) => s && s.length > n ? s.slice(0, n - 2) + '…' : s;
  const card = (id, title, sub, h, extra) => '<div class="erp-card' + (extra || '') + '"><div class="erp-ch-head"><div class="erp-ch-title">' + title + '</div>' + (sub ? '<div class="erp-ch-sub">' + sub + '</div>' : '') + '</div><div class="erp-chart" style="height:' + h + 'px"><canvas id="erp-' + id + '"></canvas></div></div>';

  function renderTab() {
    const main = $('main'); if (!main) return;
    const t = S.tab;
    if (t === 'dashboard') renderDashboard(main);
    else if (t === 'tabla') renderTable(main);
    else if (t === 'ranking') renderRankings(main);
    else if (t === 'destinos') renderDestinos(main);
    else if (t === 'calibres') renderCalibres(main);
    else if (t === 'importar') renderImport(main);
  }
  function noData(main) {
    if (S.filtered.length) return false;
    main.insertAdjacentHTML('beforeend', '<div class="erp-nores"><div class="erp-nores-i">🔎</div>' + (S.D.rows.length ? 'Ningún registro coincide con los filtros.' : 'La planilla todavía no tiene datos. Cargalos desde <b>⬆️ Importar</b>.') + '</div>');
    return true;
  }

  function renderDashboard(main) {
    const t = totals(S.filtered), P = pal(), D = S.D;
    main.innerHTML = '<div class="erp-kpis">' +
      kpi('📦', 'Operaciones', fmtNum(t.ops), '') + kpi('⚖️', 'Toneladas', fmtTn(t.tn), 'gold') + kpi('🚢', "FCLs 40'", fmtNum(t.fcl), '') + kpi('💰', 'FOB total USD', fmtFob(t.fob), 'grn') + kpi('🏭', 'Exportadores', t.exp, '') + '</div>';
    if (noData(main)) return;
    main.insertAdjacentHTML('beforeend',
      '<div class="erp-g erp-g-65">' + card('trend', '📈 Volumen mensual (Tn)', '', 220) + card('type', '🥜 Por tipo', 'Distribución Tn', 220) + '</div>' +
      '<div class="erp-g erp-g-35">' + card('ori', '🌍 Por origen', '', 200) + card('size', '📐 Top calibres', 'Toneladas por tamaño', 200) + '</div>' +
      '<div class="erp-g erp-g-2">' + card('exp', '🏭 Top 10 exportadores', 'por toneladas', 240) + card('imp', '🏪 Top 10 importadores', 'por toneladas', 240) + '</div>' +
      '<div class="erp-g erp-g-2">' + card('dst', '🌐 Top 15 destinos', 'Toneladas exportadas', 260) + card('fob', '💵 Tendencia FOB USD', 'Por mes', 260) + '</div>');
    const by = {m: {}, t: {}, o: {}, e: {}, i: {}, d: {}, fob: {}, s: {}};
    S.filtered.forEach(r => {
      const m = D.periods[r[0]], wt = r[8] / 10;
      by.m[m] = (by.m[m] || 0) + wt; by.fob[m] = (by.fob[m] || 0) + r[9];
      const ty = D.types[r[5]]; by.t[ty] = (by.t[ty] || 0) + wt;
      const o = D.oris[r[1]]; by.o[o] = (by.o[o] || 0) + wt;
      const e = D.exps[r[3]]; by.e[e] = (by.e[e] || 0) + wt;
      const im = D.imps[r[4]]; if (im) by.i[im] = (by.i[im] || 0) + wt;
      const d = D.dsts[r[2]]; by.d[d] = (by.d[d] || 0) + wt;
      const s = D.sizes[r[6]]; if (s) by.s[s] = (by.s[s] || 0) + wt;
    });
    const months = Object.keys(by.m).sort(), top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
    const bg = cssVar('--bg2') || '#fff';
    mk('trend', {type: 'bar', data: {labels: months, datasets: [{label: 'Tn', data: months.map(m => by.m[m]), backgroundColor: P.mainA, borderColor: P.main, borderWidth: 1}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {x: {ticks: {font: {size: 11}, maxRotation: 45}}, y: {ticks: {callback: v => fmtTn(v)}}}}});
    const tk = Object.keys(by.t).sort((a, b) => by.t[b] - by.t[a]);
    mk('type', {type: 'doughnut', data: {labels: tk, datasets: [{data: tk.map(k => by.t[k]), backgroundColor: tk.map(typeColor), borderWidth: 2, borderColor: bg}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {position: window.innerWidth < 600 ? 'bottom' : 'right', labels: {font: {size: 11}, boxWidth: 12}}}}});
    const ok = Object.keys(by.o).sort((a, b) => by.o[b] - by.o[a]);
    mk('ori', {type: 'doughnut', data: {labels: ok, datasets: [{data: ok.map(k => by.o[k]), backgroundColor: ok.map((_, i) => P.ori[i % P.ori.length]), borderWidth: 2, borderColor: bg}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {position: 'bottom', labels: {font: {size: 11}, boxWidth: 12}}}}});
    const ts = top(by.s, 12); mk('size', hbar(ts.map(x => x[0]), ts.map(x => x[1]), ts.map((_, i) => P.teal[i % P.teal.length])));
    const te = top(by.e, 10); mk('exp', hbar(te.map(x => cut(x[0], 25)), te.map(x => x[1]), P.mainA));
    const ti = top(by.i, 10); mk('imp', hbar(ti.map(x => cut(x[0], 25)), ti.map(x => x[1]), P.goldA));
    const td = top(by.d, 15); mk('dst', hbar(td.map(x => cut(x[0], 18)), td.map(x => x[1]), P.mainA));
    mk('fob', {type: 'line', data: {labels: months, datasets: [{label: 'FOB USD', data: months.map(m => by.fob[m] || 0), borderColor: P.gold1, backgroundColor: P.goldFill, fill: true, tension: .4, pointRadius: 3}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {x: {ticks: {font: {size: 11}, maxRotation: 45}}, y: {ticks: {callback: v => fmtFob(v)}}}}});
  }
  const kpi = (ic, l, v, cls) => '<div class="erp-kpi"><div class="erp-kpi-i" aria-hidden="true">' + ic + '</div><div class="erp-kpi-l">' + l + '</div><div class="erp-kpi-v ' + cls + '">' + v + '</div></div>';

  // ── Tabla ───────────────────────────────────────────────────
  const COLS = [['Período', 0], ['Origen', 1], ['Exportador', 2], ['Importador', 3], ['Destino', 4], ['Tipo', 5], ['Calibre', 6], ['Tn', 7, 1], ['FCLs', 8, 1], ['FOB USD', 9, 1], ['DB', 10]];
  function renderTable(main) {
    if (noData(main)) return;
    const D = S.D, rows = S.filtered, start = S.page * TBL_PAGE, end = Math.min(start + TBL_PAGE, rows.length);
    S.pageRows = rows.slice(start, end);
    const pages = Math.ceil(rows.length / TBL_PAGE);
    main.insertAdjacentHTML('beforeend', '<div class="erp-card erp-tcard"><div class="erp-ttool"><div class="erp-ch-title">📋 Detalle de operaciones</div><div class="erp-tmeta">Mostrando ' + (start + 1).toLocaleString('es-AR') + '–' + end.toLocaleString('es-AR') + ' de ' + rows.length.toLocaleString('es-AR') + '</div></div>' +
      '<div class="erp-tscroll"><table class="erp-table"><thead><tr>' + COLS.map(c => '<th scope="col"' + (c[2] ? ' class="num"' : '') + ' aria-sort="' + (S.sort.col === c[1] ? (S.sort.asc ? 'ascending' : 'descending') : 'none') + '"><button type="button" class="erp-th" data-sort="' + c[1] + '">' + c[0] + (S.sort.col === c[1] ? (S.sort.asc ? ' ↑' : ' ↓') : '') + '</button></th>').join('') + '</tr></thead><tbody>' +
      S.pageRows.map((r, i) => {
        const ty = D.types[r[5]], col = typeColor(ty);
        return '<tr data-row="' + i + '" tabindex="0"><td>' + esc(D.periods[r[0]]) + '</td><td>' + flag(D.oris[r[1]]) + ' ' + esc(D.oris[r[1]]) + '</td><td class="erp-ell" title="' + esc(D.exps[r[3]]) + '"><b>' + esc(D.exps[r[3]] || '—') + '</b></td><td class="erp-ell" title="' + esc(D.imps[r[4]]) + '">' + esc(D.imps[r[4]] || '—') + '</td><td>' + flag(D.dsts[r[2]]) + ' ' + esc(D.dsts[r[2]]) + '</td>' +
          '<td><span class="erp-pill" style="color:' + col + ';border-color:' + col + '">' + esc(ty) + '</span></td><td><b>' + esc(D.sizes[r[6]] || '—') + '</b></td><td class="num">' + (r[8] / 10).toFixed(1) + '</td><td class="num">' + (r[10] / 10).toFixed(1) + '</td><td class="num">' + (r[9] > 0 ? fmtFob(r[9]) : '—') + '</td><td class="erp-muted">' + esc(D.srcs[r[7]]) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' +
      (pages > 1 ? '<nav class="erp-pager" aria-label="Páginas">' + Array.from({length: Math.min(pages, 20)}, (_, i) => '<button type="button" class="btn' + (i === S.page ? ' primary' : '') + '" data-page="' + i + '"' + (i === S.page ? ' aria-current="page"' : '') + '>' + (i + 1) + '</button>').join('') + '</nav>' : ''));
  }
  function sortTable(col) {
    const asc = S.sort.col === col ? !S.sort.asc : true, D = S.D;
    S.sort = {col, asc};
    const g = r => { switch (col) { case 0: return D.periods[r[0]]; case 1: return D.oris[r[1]]; case 2: return D.exps[r[3]]; case 3: return D.imps[r[4]]; case 4: return D.dsts[r[2]]; case 5: return D.types[r[5]]; case 6: return D.sizes[r[6]] || ''; case 7: return r[8]; case 8: return r[10]; case 9: return r[9]; case 10: return D.srcs[r[7]]; default: return ''; } };
    S.filtered.sort((a, b) => { const va = g(a), vb = g(b); return va === vb ? 0 : (asc ? (va > vb ? 1 : -1) : (va < vb ? 1 : -1)); });
    S.page = 0;
  }

  // ── Ranking ─────────────────────────────────────────────────
  function renderRankings(main) {
    if (noData(main)) return;
    const D = S.D, by = {e: {}, i: {}, d: {}, o: {}};
    S.filtered.forEach(r => { const wt = r[8] / 10; by.e[r[3]] = (by.e[r[3]] || 0) + wt; by.i[r[4]] = (by.i[r[4]] || 0) + wt; by.d[r[2]] = (by.d[r[2]] || 0) + wt; by.o[r[1]] = (by.o[r[1]] || 0) + wt; });
    const rank = (title, obj, lbl) => {
      const s = Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 30), max = s[0] ? s[0][1] : 1;
      return '<div class="erp-card erp-rcard"><div class="erp-rhead">' + title + '</div><ol class="erp-rlist">' + s.map(([k, v], i) =>
        '<li class="erp-ritem"><span class="erp-rnum' + (i === 0 ? ' g' : i === 1 ? ' s' : i === 2 ? ' b' : '') + '">' + (i + 1) + '</span><span class="erp-rname" title="' + esc(lbl(k)) + '">' + esc(lbl(k)) + '</span><span class="erp-rbar"><span style="width:' + (v / max * 100).toFixed(0) + '%"></span></span><span class="erp-rval">' + fmtTn(v) + ' Tn</span></li>').join('') + '</ol></div>';
    };
    main.insertAdjacentHTML('beforeend', '<div class="erp-g erp-g-2">' + rank('🏭 Top exportadores (Tn)', by.e, k => D.exps[k] || '?') + rank('🏪 Top importadores (Tn)', by.i, k => D.imps[k] || '(sin dato)') +
      rank('🌍 Top países destino (Tn)', by.d, k => flag(D.dsts[k]) + ' ' + D.dsts[k]) + rank('🌱 Por país origen (Tn)', by.o, k => flag(D.oris[k]) + ' ' + D.oris[k]) + '</div>');
  }

  // ── Destinos ────────────────────────────────────────────────
  function renderDestinos(main) {
    if (noData(main)) return;
    const D = S.D, P = pal(), by = {}; let tot = 0;
    S.filtered.forEach(r => { const wt = r[8] / 10; tot += wt; by[r[2]] = (by[r[2]] || 0) + wt; });
    const sorted = Object.entries(by).sort((a, b) => b[1] - a[1]), top = sorted.slice(0, 15), max = top[0] ? top[0][1] : 1;
    main.insertAdjacentHTML('beforeend', card('dest', '🌍 Volumen por país de destino', '', 280) + '<div class="erp-dgrid">' + sorted.map(([k, wt]) =>
      '<button type="button" class="erp-dcard" data-act="dst" data-v="' + k + '" title="Filtrar por ' + esc(D.dsts[k]) + '"><span class="erp-dflag" aria-hidden="true">' + flag(D.dsts[k]) + '</span><span class="erp-dinfo"><span class="erp-dname">' + esc(D.dsts[k]) + '</span><span class="erp-dtn">' + fmtTn(wt) + ' Tn · ' + (wt / tot * 100).toFixed(1) + '%</span><span class="erp-dbar"><span style="width:' + (wt / max * 100).toFixed(0) + '%"></span></span></span></button>').join('') + '</div>');
    mk('dest', {type: 'bar', data: {labels: top.map(([k]) => cut(D.dsts[k], 14)), datasets: [{data: top.map(x => x[1]), backgroundColor: top.map((_, i) => P.teal[i % P.teal.length]), borderWidth: 0}]}, options: {responsive: true, maintainAspectRatio: false, plugins: {legend: {display: false}}, scales: {y: {ticks: {callback: v => fmtTn(v)}}, x: {ticks: {font: {size: 11}, maxRotation: 60}}}}});
  }

  // ── Calibres ────────────────────────────────────────────────
  function renderCalibres(main) {
    if (noData(main)) return;
    const D = S.D, P = pal(), tn = {}, fcl = {}, ops = {}, cross = {};
    S.filtered.forEach(r => {
      const s = D.sizes[r[6]] || ''; if (!s) return;
      const wt = r[8] / 10, t = D.types[r[5]];
      tn[s] = (tn[s] || 0) + wt; fcl[s] = (fcl[s] || 0) + r[10] / 10; ops[s] = (ops[s] || 0) + 1;
      (cross[s] = cross[s] || {})[t] = (cross[s][t] || 0) + wt;
    });
    const tot = Object.values(tn).reduce((a, b) => a + b, 0) || 1, sorted = Object.entries(tn).sort((a, b) => b[1] - a[1]), top = sorted.slice(0, 15);
    const types = [...new Set(S.filtered.map(r => D.types[r[5]]))].sort();
    main.insertAdjacentHTML('beforeend', '<div class="erp-g erp-g-2">' + card('caltn', '📐 Calibres — toneladas', '', 280) + card('calfcl', '📦 Calibres — FCLs', '', 280) + '</div>' +
      '<div class="erp-g erp-g-2"><div class="erp-card erp-rcard"><div class="erp-rhead">📊 Detalle por calibre</div><div class="erp-tscroll erp-tscroll-s"><table class="erp-table erp-ctable"><thead><tr><th scope="col">Calibre</th><th scope="col" class="num">Tn</th><th scope="col" class="num">FCLs</th><th scope="col" class="num">Ops</th><th scope="col" class="num">% Tn</th></tr></thead><tbody>' +
      sorted.map(([s, v]) => '<tr><td><b>' + esc(s) + '</b></td><td class="num">' + fmtTn(v) + '</td><td class="num">' + (fcl[s] || 0).toFixed(1) + '</td><td class="num">' + (ops[s] || 0) + '</td><td class="num">' + (v / tot * 100).toFixed(1) + '%</td></tr>').join('') + '</tbody></table></div></div>' +
      '<div class="erp-card erp-rcard"><div class="erp-rhead">🥜 Tipo × calibre (Tn)</div><div class="erp-tscroll erp-tscroll-s"><table class="erp-table erp-ctable"><thead><tr><th scope="col">Calibre</th>' + types.map(t => '<th scope="col" class="num">' + esc(t) + '</th>').join('') + '</tr></thead><tbody>' +
      sorted.slice(0, 10).map(([s]) => '<tr><td><b>' + esc(s) + '</b></td>' + types.map(t => '<td class="num">' + (cross[s] && cross[s][t] ? fmtTn(cross[s][t]) : '—') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div></div></div>');
    mk('caltn', hbar(top.map(x => x[0]), top.map(x => x[1]), top.map((_, i) => P.teal[i % P.teal.length])));
    mk('calfcl', hbar(top.map(x => x[0]), top.map(x => fcl[x[0]] || 0), top.map((_, i) => P.gold[i % P.gold.length]), v => fmtNum(v)));
  }

  // ── Panel de detalle ────────────────────────────────────────
  function openDetail(r) {
    const D = S.D, exp = D.exps[r[3]] || '?', imp = D.imps[r[4]] || '?';
    $('dp-title').textContent = exp; $('dp-sub').textContent = '→ ' + imp;
    const rel = D.rows.filter(x => x[3] === r[3] && x[4] === r[4]);
    let tot = 0, fob = 0; const byM = {}, byT = {};
    rel.forEach(x => { const wt = x[8] / 10; tot += wt; fob += x[9]; byM[D.periods[x[0]]] = (byM[D.periods[x[0]]] || 0) + wt; byT[D.types[x[5]]] = (byT[D.types[x[5]]] || 0) + wt; });
    const row = (k, v) => '<div class="erp-dp-row"><span>' + k + '</span><b>' + v + '</b></div>';
    $('dp-body').innerHTML = '<div class="erp-dp-kpis"><div><b>' + fmtTn(tot) + '</b><span>Total Tn</span></div><div><b>' + rel.length + '</b><span>Operaciones</span></div><div><b>' + fmtFob(fob) + '</b><span>FOB total</span></div></div>' +
      '<div class="erp-dp-sec">Por mes (últimos 12)</div>' + Object.entries(byM).sort().slice(-12).map(([m, v]) => row(esc(m), fmtTn(v) + ' Tn')).join('') +
      '<div class="erp-dp-sec">Por tipo de producto</div>' + Object.entries(byT).sort((a, b) => b[1] - a[1]).map(([t, v]) => row((TYPE_ICONS[t] || '') + ' ' + esc(t), fmtTn(v) + ' Tn')).join('') +
      '<div class="erp-dp-sec">Esta operación</div>' + row('Período', esc(D.periods[r[0]])) + row('Origen', flag(D.oris[r[1]]) + ' ' + esc(D.oris[r[1]])) + row('Destino', flag(D.dsts[r[2]]) + ' ' + esc(D.dsts[r[2]])) +
      row('Tipo', (TYPE_ICONS[D.types[r[5]]] || '') + ' ' + esc(D.types[r[5]])) + row('Calibre', esc(D.sizes[r[6]] || '—')) + row('Peso', (r[8] / 10).toFixed(1) + ' Tn') + row('FCLs', (r[10] / 10).toFixed(1)) + row('FOB', r[9] > 0 ? fmtFob(r[9]) : '—') + row('DB', esc(D.srcs[r[7]]));
    $('panel').classList.add('open'); $('ovl').classList.add('show');
    S.panelPrev = document.activeElement;
    setTimeout(() => { const b = $('panel') && $('panel').querySelector('button'); if (b) b.focus(); }, 50);
  }
  function closePanel() {
    if ($('panel')) $('panel').classList.remove('open');
    if ($('ovl')) $('ovl').classList.remove('show');
    if (S.panelPrev && S.panelPrev.focus && document.body.contains(S.panelPrev)) S.panelPrev.focus();
    S.panelPrev = null;
  }

  // ── Exportar a Excel (xlsx real, sin librerías) ─────────────
  const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const xS = v => '<c t="inlineStr"><is><t>' + xmlEsc(v == null ? '' : v) + '</t></is></c>';
  const xN = v => '<c><v>' + v + '</v></c>';
  const CRC = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  async function makeZip(files) {
    const enc = new TextEncoder(), canDeflate = typeof CompressionStream !== 'undefined', parts = [], central = []; let offset = 0;
    for (const f of files) {
      const data = enc.encode(f.text), nameB = enc.encode(f.name), crc = crc32(data);
      let method = 0, comp = data;
      if (canDeflate) { try { comp = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); method = 8; } catch (e) { comp = data; method = 0; } }
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(8, method, true); lh.setUint32(14, crc, true); lh.setUint32(18, comp.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nameB.length, true);
      parts.push(new Uint8Array(lh.buffer), nameB, comp);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(10, method, true); ch.setUint32(16, crc, true); ch.setUint32(20, comp.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nameB.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), nameB);
      offset += 30 + nameB.length + comp.length;
    }
    const cd = central.reduce((a, b) => a + b.length, 0), eocd = new DataView(new ArrayBuffer(22));
    eocd.setUint32(0, 0x06054b50, true); eocd.setUint16(8, files.length, true); eocd.setUint16(10, files.length, true); eocd.setUint32(12, cd, true); eocd.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(eocd.buffer)], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }
  function activeFilters() {
    const D = S.D, f = S.f, out = [], j = (set, fn) => [...set].map(fn).join(', ');
    if (f.src.size) out.push(['Base de datos', j(f.src, i => D.srcs[i])]);
    if (f.year.size) out.push(['Año', j(f.year, x => x)]);
    if (f.month.size) out.push(['Mes', j(f.month, m => (MONTHS_ES.find(x => x[0] === m) || [m, m])[1])]);
    if (f.ori.size) out.push(['País origen', j(f.ori, i => D.oris[i])]);
    if (f.type.size) out.push(['Tipo producto', j(f.type, i => D.types[i])]);
    if (f.size.size) out.push(['Calibre', j(f.size, i => D.sizes[i])]);
    if (f.dst.size) out.push(['País destino', j(f.dst, i => D.dsts[i])]);
    if (f.exp.size) out.push(['Exportador', j(f.exp, i => D.exps[i])]);
    if (f.imp.size) out.push(['Importador', j(f.imp, i => D.imps[i])]);
    return out;
  }
  async function exportExcel(btn) {
    const D = S.D;
    if (btn) { btn.disabled = true; btn.dataset.txt = btn.textContent; btn.textContent = '⏳ Generando…'; }
    await new Promise(r => setTimeout(r, 30));
    try {
      const head = ['Período', 'Origen', 'Exportador', 'Importador', 'Destino', 'Tipo', 'Calibre', 'Cosecha', 'Tn', 'FCLs', 'FOB USD', 'DB'], w = [10, 16, 34, 34, 20, 12, 12, 9, 9, 8, 13, 10];
      const rp = ['<row>' + head.map(xS).join('') + '</row>'];
      S.filtered.forEach(r => rp.push('<row>' + xS(D.periods[r[0]]) + xS(D.oris[r[1]]) + xS(D.exps[r[3]]) + xS(D.imps[r[4]]) + xS(D.dsts[r[2]]) + xS(D.types[r[5]]) + xS(D.sizes[r[6]]) + xS(D.cosechas[r[11]]) + xN((r[8] / 10).toFixed(1)) + xN((r[10] / 10).toFixed(1)) + xN(r[9]) + xS(D.srcs[r[7]]) + '</row>'));
      const sh1 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>' + w.map((x, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + x + '" customWidth="1"/>').join('') + '</cols><sheetData>' + rp.join('') + '</sheetData></worksheet>';
      const t = totals(S.filtered), fl = activeFilters(), d = new Date(), stamp = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      let fr = '<row>' + xS('Filtro') + xS('Selección') + '</row>' + (fl.length ? fl.map(([k, v]) => '<row>' + xS(k) + xS(v) + '</row>').join('') : '<row>' + xS('(sin filtros)') + xS('Todos los registros') + '</row>') + '<row/>';
      [['Registros', t.ops], ['Toneladas', t.tn.toFixed(1)], ['FCLs', t.fcl.toFixed(1)], ['FOB USD', Math.round(t.fob)]].forEach(([k, v]) => { fr += '<row>' + xS(k) + xN(v) + '</row>'; });
      fr += '<row>' + xS('Fecha export') + xS(stamp) + '</row>';
      const sh2 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="16" customWidth="1"/><col min="2" max="2" width="70" customWidth="1"/></cols><sheetData>' + fr + '</sheetData></worksheet>';
      const blob = await makeZip([
        {name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'},
        {name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
        {name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Datos" sheetId="1" r:id="rId1"/><sheet name="Filtros" sheetId="2" r:id="rId2"/></sheets></workbook>'},
        {name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/></Relationships>'},
        {name: 'xl/worksheets/sheet1.xml', text: sh1}, {name: 'xl/worksheets/sheet2.xml', text: sh2}]);
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'Latinut_ERP_Export_' + stamp + '.xlsx';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    } catch (e) { host().toast('Error al generar el Excel: ' + e.message); }
    finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = btn.dataset.txt; } }
  }

  // ── Importar ────────────────────────────────────────────────
  const IMP = {wb: null, sheet: null, values: null, headers: [], map: {}, fixed: {}, kg: false, autoFcl: true, recs: null, allowDup: false, msg: null, datamar: null, fileName: ''};
  function renderImport(main) {
    const cfg = host().cfg(), D = S.D, local = S.mode === 'local';
    const link = local ? esc(S.title) : '<a href="https://docs.google.com/spreadsheets/d/' + esc(cfg.sheetId) + '/edit" target="_blank" rel="noopener">' + esc(S.title || 'planilla') + '</a> · pestaña “' + esc(cfg.tab || 'Datos') + '”';
    let h = '<div class="erp-card erp-icard"><div class="erp-ch-title">📚 Base de datos conectada</div><div class="erp-isub">' + link + '</div>' +
      '<div class="erp-istats"><div><b>' + D.rows.length.toLocaleString('es-AR') + '</b><span>Registros</span></div><div><b>' + (D.periods[0] || '—') + '</b><span>Desde</span></div><div><b>' + (D.periods[D.periods.length - 1] || '—') + '</b><span>Último mes</span></div><div><b>' + (esc(D.oris.join(' · ')) || '—') + '</b><span>Orígenes</span></div></div>' +
      (S.mode === 'missing-tab' ? '<div class="erp-warn">La planilla no tiene la pestaña “' + esc(cfg.tab || 'Datos') + '”. Creala con el encabezado correcto para empezar a cargar datos.<br><br><button type="button" class="btn primary" data-act="inittab">Crear pestaña “' + esc(cfg.tab || 'Datos') + '”</button></div>' : '') +
      (local ? '<div class="erp-warn">Estás viendo un archivo local. Para importar a la planilla, volvé a la planilla con “↻ Planilla”.</div>' : '') + '</div>';
    if (!local && S.mode === 'ok') {
      h += '<div class="erp-card erp-icard"><div class="erp-ch-title">⬆️ Agregar datos nuevos</div><div class="erp-isub">Subí el Excel o CSV del mes. Las columnas se detectan solas; revisá la asignación y la vista previa antes de confirmar. <button type="button" class="erp-link erp-link-in" data-act="tpl">Descargar plantilla</button></div>' +
        '<div class="erp-irow"><input type="file" id="erp-imp-file" accept=".xlsx,.xls,.csv" aria-label="Archivo a importar">' +
        (IMP.wb && IMP.wb.SheetNames.length > 1 ? '<label class="erp-ilbl">Hoja: <select class="mselect" id="erp-imp-sheet">' + IMP.wb.SheetNames.map(n => '<option' + (n === IMP.sheet ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select></label>' : '') +
        '</div><div id="erp-imp-map"></div></div><div id="erp-imp-preview"></div>';
    }
    main.innerHTML = h;
    if (IMP.values) { renderMapping(); renderPreview(); }
    else if (IMP.msg && $('imp-preview')) $('imp-preview').innerHTML = IMP.msg;
  }
  async function pickFile(f) {
    if (!f) return;
    try { IMP.wb = await readFileAsTable(f); } catch (e) { host().toast('No se pudo leer el archivo: ' + e.message); return; }
    IMP.fileName = f.name; IMP.msg = null; pickSheet(IMP.wb.SheetNames[0]);
  }
  function pickSheet(name) {
    IMP.sheet = name;
    const all = sheetRows(IMP.wb, name);
    let h = all.findIndex(r => r.filter(c => c !== '').length >= 3); if (h < 0) h = 0;
    IMP.headers = (all[h] || []).map(c => String(c).trim());
    IMP.values = all.slice(h + 1).filter(r => r.some(c => c !== '' && c != null));
    IMP.fixed = {}; IMP.datamar = null;
    if (window.Datamar && Datamar.isDatamar(IMP.headers)) {
      const res = Datamar.convert(IMP.headers, IMP.values);
      IMP.datamar = res; IMP.headers = C.HEADER.slice(); IMP.values = res.records.map(r => C.HEADER.map(k => r[k])); IMP.fixed = {fuente: '2025-26'};
    }
    IMP.map = C.autoMap(IMP.headers);
    IMP.kg = !IMP.datamar && IMP.map.toneladas != null && /\bkg|kilo/.test(C.normH(IMP.headers[IMP.map.toneladas]));
    IMP.allowDup = false;
    renderTab();
  }
  function renderMapping() {
    const opts = sel => '<option value="">— no está en el archivo —</option>' + IMP.headers.map((h, i) => '<option value="' + i + '"' + (sel === i ? ' selected' : '') + '>' + esc(h || '(columna ' + (i + 1) + ')') + '</option>').join('');
    $('imp-map').innerHTML = '<div class="erp-tscroll erp-tscroll-s erp-mt"><table class="erp-table erp-maptable"><thead><tr><th scope="col">Campo del ERP</th><th scope="col">Columna del archivo</th><th scope="col">Valor fijo (si no hay columna)</th><th scope="col">Ejemplo</th></tr></thead><tbody>' +
      C.FIELDS.map(f => {
        const i = IMP.map[f.k], ex = i != null && IMP.values[0] ? IMP.values[0][i] : '';
        return '<tr><td>' + f.l + (f.req ? ' <span class="erp-req">*</span>' : '') + '</td><td><select class="mselect" data-map="' + f.k + '" aria-label="Columna para ' + f.l + '">' + opts(i) + '</select></td>' +
          '<td><input class="minput" data-fixed="' + f.k + '" value="' + esc(IMP.fixed[f.k] || '') + '" aria-label="Valor fijo para ' + f.l + '"' + (i != null ? ' disabled placeholder="—"' : ' placeholder="ej: ' + (f.k === 'origen' ? 'ARGENTINA' : f.k === 'fuente' ? '2025-26' : f.k === 'periodo' ? '2026-10' : '') + '"') + '></td><td class="erp-muted">' + esc(ex) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<div class="erp-irow erp-mt"><label class="erp-ilbl"><input type="checkbox" id="erp-imp-kg"' + (IMP.kg ? ' checked' : '') + '> El peso viene en <b>kilos</b> (convertir a toneladas)</label>' +
      '<label class="erp-ilbl"><input type="checkbox" id="erp-imp-fcl"' + (IMP.autoFcl ? ' checked' : '') + '> Si falta FCL, calcularlo (Tn ÷ 25; aceite ÷ 22)</label></div>';
  }
  function renderPreview() {
    const D = S.D, round1 = C.round1;
    const recs = IMP.values.map(r => C.toRecord(r, {map: IMP.map, fixed: IMP.fixed, kg: IMP.kg, autoFcl: IMP.autoFcl}));
    const ok = recs.filter(r => !r._err), bad = recs.filter(r => r._err);
    IMP.recs = ok;
    const sum = {};
    ok.forEach(r => { const k = r.periodo + '|' + r.origen; sum[k] = sum[k] || {n: 0, tn: 0, dup: S.keys.has(k)}; sum[k].n++; sum[k].tn += r.toneladas; });
    const dups = Object.keys(sum).filter(k => sum[k].dup);
    const newVals = (k, arr) => [...new Set(ok.map(r => r[k]).filter(v => v && arr.indexOf(v) < 0))];
    const nT = newVals('tipo', D.types), nD = newVals('destino', D.dsts), nO = newVals('origen', D.oris), nE = newVals('exportador', D.exps);
    const missing = C.FIELDS.filter(f => f.req && IMP.map[f.k] == null && !IMP.fixed[f.k]).map(f => f.l);
    const totTn = ok.reduce((a, r) => a + r.toneladas, 0);
    let h = '<div class="erp-card erp-icard"><div class="erp-ch-title">👀 Vista previa</div><div class="erp-istats"><div><b>' + ok.length.toLocaleString('es-AR') + '</b><span>Filas válidas</span></div><div><b class="' + (bad.length ? 'erp-bad' : '') + '">' + bad.length.toLocaleString('es-AR') + '</b><span>Con errores (se omiten)</span></div><div><b>' + round1(totTn).toLocaleString('es-AR') + '</b><span>Toneladas</span></div></div>';
    if (IMP.datamar) {
      const dm = IMP.datamar, ex = Object.entries(dm.excluded).sort((a, b) => b[1].tn - a[1].tn), exN = ex.reduce((a, x) => a + x[1].n, 0), exTn = ex.reduce((a, x) => a + x[1].tn, 0);
      h += '<div class="erp-ok">📦 <b>Formato Datamar detectado.</b> Se tomaron <b>' + dm.records.length.toLocaleString('es-AR') + '</b> filas de maní y derivados y se descartaron <b>' + exN.toLocaleString('es-AR') + '</b> filas de otros productos (' + round1(exTn).toLocaleString('es-AR') + ' tn). Tipo, calibre y cosecha se sacan de la descripción del BL.</div>' +
        '<details class="erp-mt"><summary>Ver productos descartados</summary><div class="erp-tscroll erp-tscroll-s"><table class="erp-table"><thead><tr><th scope="col">Posición</th><th scope="col" class="num">Filas</th><th scope="col" class="num">Tn</th><th scope="col">Ejemplo</th></tr></thead><tbody>' +
        ex.map(([k, v]) => '<tr><td>' + esc(k) + '</td><td class="num">' + v.n + '</td><td class="num">' + round1(v.tn).toLocaleString('es-AR') + '</td><td class="erp-muted">' + esc(v.ej) + '</td></tr>').join('') + '</tbody></table></div></details>' +
        (dm.byDesc.length ? '<div class="erp-warn">Incluidas por la descripción, aunque la posición arancelaria no es de maní (revisalas):<br>' + dm.byDesc.map(r => '• ' + esc(r._desc.slice(0, 110)) + ' (' + r.toneladas + ' tn)').join('<br>') + '</div>' : '');
    }
    if (missing.length) h += '<div class="erp-errbox">Faltan campos obligatorios: <b>' + missing.join(', ') + '</b>. Elegí la columna o escribí un valor fijo.</div>';
    h += '<div class="erp-tscroll erp-tscroll-s erp-mt"><table class="erp-table"><thead><tr><th scope="col">Período</th><th scope="col">Origen</th><th scope="col" class="num">Filas</th><th scope="col" class="num">Tn</th><th scope="col"></th></tr></thead><tbody>' +
      Object.keys(sum).sort().map(k => { const p = k.split('|'), s = sum[k]; return '<tr><td>' + esc(p[0]) + '</td><td>' + esc(p[1]) + '</td><td class="num">' + s.n + '</td><td class="num">' + round1(s.tn).toLocaleString('es-AR') + '</td><td>' + (s.dup ? '<b class="erp-dup">⚠ ya existe</b>' : '<span class="erp-new">nuevo</span>') + '</td></tr>'; }).join('') + '</tbody></table></div>';
    if (dups.length) h += '<div class="erp-warn"><b>Atención:</b> ' + dups.length + ' combinación(es) período/origen ya tienen datos en la planilla (' + dups.map(x => esc(x.replace('|', ' '))).join(', ') + '). Si subís igual, se van a <b>duplicar</b>. Si querés reemplazarlas, borrá primero esas filas en la planilla.<label class="erp-ilbl erp-mt"><input type="checkbox" id="erp-imp-dup"' + (IMP.allowDup ? ' checked' : '') + '> Entiendo, agregar igual</label></div>';
    const nv = [];
    if (nO.length) nv.push('<b>Orígenes:</b> ' + nO.map(esc).join(', '));
    if (nT.length) nv.push('<b>Tipos:</b> ' + nT.map(esc).join(', '));
    if (nD.length) nv.push('<b>Destinos:</b> ' + nD.map(esc).join(', '));
    if (nE.length) nv.push('<b>Exportadores nuevos:</b> ' + nE.length + ' (' + nE.slice(0, 8).map(esc).join(', ') + (nE.length > 8 ? '…' : '') + ')');
    if (nv.length && D.rows.length) h += '<div class="erp-warn">Valores que no existían antes: revisá que no sean errores de tipeo (p. ej. “ESTADOS UNIDOS” vs “UNITED STATES”):<br>' + nv.join('<br>') + '</div>';
    h += '<div class="erp-tscroll erp-mt"><table class="erp-table erp-prev"><thead><tr>' + C.HEADER.map(k => '<th scope="col">' + k + '</th>').join('') + '<th scope="col">error</th></tr></thead><tbody>' +
      recs.slice(0, 200).map(r => '<tr class="' + (r._err ? 'bad' : '') + '">' + C.HEADER.map(k => '<td>' + esc(r[k]) + '</td>').join('') + '<td>' + (r._err ? 'falta ' + esc(r._err) : '') + '</td></tr>').join('') + '</tbody></table></div>' +
      (recs.length > 200 ? '<div class="erp-isub">Mostrando 200 de ' + recs.length + ' filas.</div>' : '') +
      '<div class="erp-irow erp-mt"><button type="button" class="btn primary" id="erp-imp-go" data-act="upload"' + (!ok.length || missing.length || (dups.length && !IMP.allowDup) ? ' disabled' : '') + '>Subir ' + ok.length.toLocaleString('es-AR') + ' filas a la planilla</button><button type="button" class="btn" id="erp-imp-cancel" data-act="impcancel">Cancelar</button></div>' +
      '<div class="erp-progress" id="erp-imp-prog" hidden><div></div></div><div id="erp-imp-result"></div></div>';
    $('imp-preview').innerHTML = h;
  }
  async function uploadRecords() {
    const cfg = host().cfg(), id = cfg.sheetId, tab = cfg.tab || 'Datos', recs = IMP.recs;
    const hmap = C.autoMap(S.header), width = S.header.length;
    const rows = recs.map(r => { const a = new Array(width).fill(''); C.FIELDS.forEach(f => { if (hmap[f.k] != null) a[hmap[f.k]] = r[f.k]; }); return a; });
    $('imp-go').disabled = true; $('imp-cancel').disabled = true;
    const prog = $('imp-prog'); prog.hidden = false;
    const CH = 5000;
    try {
      for (let i = 0; i < rows.length; i += CH) {
        await api(id + '/values/' + rangeOf(tab, 'A1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', {method: 'POST', body: JSON.stringify({values: rows.slice(i, i + CH)})});
        prog.firstElementChild.style.width = Math.min(100, (i + CH) / rows.length * 100) + '%';
      }
      const periods = [...new Set(recs.map(r => r.periodo))].sort();
      Object.assign(IMP, {wb: null, values: null, recs: null, allowDup: false, msg: '<div class="erp-card erp-icard"><div class="erp-ok">✅ Se agregaron ' + rows.length.toLocaleString('es-AR') + ' filas (' + esc(periods.join(', ')) + ') a la planilla.</div></div>'});
      await loadFromSheet(); S.tab = 'importar'; render();
    } catch (e) {
      $('imp-result').innerHTML = '<div class="erp-errbox">Error al subir: ' + esc(e.message) + '. Revisá la planilla: puede que se hayan subido algunas filas antes del error.</div>';
      $('imp-cancel').disabled = false;
    }
  }
  async function initTab() {
    const cfg = host().cfg(), id = cfg.sheetId, tab = cfg.tab || 'Datos';
    try {
      await api(id + ':batchUpdate', {method: 'POST', body: JSON.stringify({requests: [{addSheet: {properties: {title: tab, gridProperties: {frozenRowCount: 1}}}}]})});
      await api(id + '/values/' + rangeOf(tab, 'A1') + '?valueInputOption=RAW', {method: 'PUT', body: JSON.stringify({values: [C.HEADER]})});
      await loadFromSheet(); S.tab = 'importar'; render();
    } catch (e) { host().toast('No se pudo crear la pestaña: ' + e.message); }
  }
  function downloadTemplate() {
    const ex = ['2026-10', 'ARGENTINA', 'NETHERLANDS', 'EXPORTADOR SA', 'IMPORTER BV', 'BLANCHED', '38/42', '2025-26', 25.0, 52000, 1, '2026'];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + C.HEADER.join(',') + '\n' + ex.join(',') + '\n'], {type: 'text/csv'}));
    a.download = 'plantilla_latinut_erp.csv'; document.body.appendChild(a); a.click(); a.remove();
  }

  // ── Eventos (delegados en la raíz) ──────────────────────────
  function onClick(e) {
    const b = e.target.closest('[data-act],[data-tab],[data-sort],[data-page],tr[data-row]');
    if (!b || !S.root.contains(b)) return;
    if (b.dataset.tab) { S.tab = b.dataset.tab; closePanel(); render(); return; }
    if (b.dataset.sort != null) { sortTable(+b.dataset.sort); render(); return; }
    if (b.dataset.page != null) { S.page = +b.dataset.page; render(); const m = $('main'); if (m) m.scrollIntoView({block: 'start'}); return; }
    if (b.dataset.row != null && b.tagName === 'TR') { const r = S.pageRows[+b.dataset.row]; if (r) openDetail(r); return; }
    const a = b.dataset.act;
    if (a === 'reload') { S.phase = 'idle'; S.mode = 'none'; render(); }
    else if (a === 'cfg') { S.root.innerHTML = '<div class="erp">' + gateConfig() + '</div>'; }
    else if (a === 'cfgcancel') render();
    else if (a === 'cfgsave') {
      const id = C.sheetIdFrom($('cfg-url').value);
      if (!id) { S.root.innerHTML = '<div class="erp">' + gateConfig('El link no parece una planilla de Google Sheets.') + '</div>'; return; }
      host().saveCfg({sheetId: id, tab: ($('cfg-tab').value || '').trim() || 'Datos'});
      S.phase = 'idle'; S.mode = 'none'; render();
    }
    else if (a === 'connect') { S.phase = 'idle'; S.mode = 'none'; host().connect(); }
    else if (a === 'local') { const f = $('local'); if (f) f.click(); }
    else if (a === 'ftoggle') { S.filtersOpen = !S.filtersOpen; const body = S.root.querySelector('.erp-body'); if (body) body.classList.toggle('fopen', S.filtersOpen); b.setAttribute('aria-expanded', S.filtersOpen); }
    else if (a === 'quick') { quickFilter(b.dataset.k, b.dataset.v); runQuery(); render(); }
    else if (a === 'clrg') { S.f[b.dataset.g].clear(); runQuery(); render(); }
    else if (a === 'clrall') { clearAll(); runQuery(); render(); }
    else if (a === 'untag') { S.f[b.dataset.g].delete(+b.dataset.v); runQuery(); render(); }
    else if (a === 'export') exportExcel(b);
    else if (a === 'dst') { clearAll(); S.f.dst.add(+b.dataset.v); runQuery(); S.tab = 'dashboard'; render(); }
    else if (a === 'closepanel') closePanel();
    else if (a === 'tpl') downloadTemplate();
    else if (a === 'inittab') initTab();
    else if (a === 'upload') uploadRecords();
    else if (a === 'impcancel') { Object.assign(IMP, {wb: null, values: null, recs: null, msg: null}); renderTab(); }
  }
  function onChange(e) {
    const t = e.target;
    if (t.dataset.g && t.type === 'checkbox') {
      const g = t.dataset.g, v = (g === 'year' || g === 'month') ? t.dataset.v : +t.dataset.v;
      if (t.checked) S.f[g].add(v); else S.f[g].delete(v);
      runQuery();
      // redibuja sin perder el scroll del panel de filtros
      const fp = $('filters'), st = fp ? fp.scrollTop : 0;
      render();
      const fp2 = $('filters'); if (fp2) fp2.scrollTop = st;
      return;
    }
    if (t.id === 'erp-local') { if (t.files[0]) openLocal(t.files[0]); return; }
    if (t.id === 'erp-imp-file') { pickFile(t.files[0]); return; }
    if (t.id === 'erp-imp-sheet') { pickSheet(t.value); return; }
    if (t.dataset.map) { const v = t.value; if (v === '') delete IMP.map[t.dataset.map]; else IMP.map[t.dataset.map] = +v; renderMapping(); renderPreview(); return; }
    if (t.dataset.fixed) { IMP.fixed[t.dataset.fixed] = t.value; renderPreview(); return; }
    if (t.id === 'erp-imp-kg') { IMP.kg = t.checked; renderPreview(); return; }
    if (t.id === 'erp-imp-fcl') { IMP.autoFcl = t.checked; renderPreview(); return; }
    if (t.id === 'erp-imp-dup') { IMP.allowDup = t.checked; renderPreview(); return; }
  }
  function onInput(e) {
    const t = e.target;
    if (t.dataset.sl) { S.q[t.dataset.sl] = t.value; const box = $('sl-' + t.dataset.sl); if (box) box.innerHTML = searchItems(t.dataset.sl); }
  }
  function onKey(e) {
    if (e.key === 'Escape' && $('panel') && $('panel').classList.contains('open')) { e.preventDefault(); e.stopPropagation(); closePanel(); return; }
    const tr = e.target.closest && e.target.closest('tr[data-row]');
    if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); const r = S.pageRows[+tr.dataset.row]; if (r) openDetail(r); }
  }

  // ── API pública ─────────────────────────────────────────────
  function start() {
    if (S.phase === 'loading') return;
    S.phase = 'idle';
    loadFromSheet();
  }
  function mount(el) {
    if (S.root !== el) {
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('input', onInput);
      el.addEventListener('keydown', onKey, true);
    }
    S.root = el;
    render();
  }
  window.ERP = {
    mount,
    themeChanged() { if (S.root && document.body.contains(S.root) && S.phase === 'ok') render(); },
    resetConfig() { S.phase = 'idle'; S.mode = 'none'; S.D = EMPTY; S.filtered = []; },
    // Solo para pruebas (probador de pantallas): carga registros de ejemplo sin Google
    _demo(recs) { S.mode = 'local'; S.title = 'datos de ejemplo'; applyValues([C.HEADER].concat(recs)); S.phase = 'ok'; },
    _state: S,
  };
})();
