/* ERP Latinut — núcleo de datos (sin DOM): columnas, períodos, números, detección de columnas,
   normalización de registros y codificación compacta para la interfaz.
   Viene de app.js del repo latinut-erp. Funciona en el navegador (window.ErpCore) y en Node (tests). */
(function (root) {
  'use strict';

  // Columnas canónicas de la hoja "Datos" (en este orden se crea el encabezado)
  const FIELDS = [
    {k:'periodo',    l:'Período (mes)',  req:1, syn:['periodo','period','mes','month','fecha','date','yyyymm','ano mes','año mes']},
    {k:'origen',     l:'País origen',    req:1, syn:['origen','origin','pais origen','pais de origen','country of origin','origin country']},
    {k:'destino',    l:'País destino',   req:1, syn:['destino','destination','pais destino','pais de destino','country of destination','destination country']},
    {k:'exportador', l:'Exportador',     req:1, syn:['exportador','exporter','shipper','exportadora']},
    {k:'importador', l:'Importador',     req:0, syn:['importador','importer','consignee','consignatario']},
    {k:'tipo',       l:'Tipo producto',  req:1, syn:['tipo','type','producto','product','tipo producto','tipo de producto']},
    {k:'calibre',    l:'Calibre',        req:0, syn:['calibre','size','caliber','calibre tamano','tamano']},
    {k:'fuente',     l:'Base de datos',  req:0, syn:['fuente','db','source','base','base de datos']},
    {k:'toneladas',  l:'Peso',           req:1, syn:['toneladas','tn','tons','tonnes','ton','weight','peso','peso neto','net weight','kg','kilos','kgs']},
    {k:'fob_usd',    l:'FOB USD',        req:0, syn:['fob_usd','fob usd','fob','valor fob','fob value','value usd','usd','fob us$']},
    {k:'fcl',        l:'FCLs',           req:0, syn:['fcl','fcls','containers','contenedores','contenedor']},
    {k:'cosecha',    l:'Cosecha',        req:0, syn:['cosecha','crop','harvest','crop year','campana']},
  ];
  const HEADER = FIELDS.map(f => f.k);

  const normH = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[_\-\.\/()]+/g, ' ').replace(/\s+/g, ' ').trim();
  const normCat = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toUpperCase();
  const round1 = v => Math.round(v * 10) / 10;

  // Link o ID de una planilla de Google → ID (o null)
  function sheetIdFrom(u) {
    u = String(u || '').trim();
    const m = u.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    return /^[a-zA-Z0-9_-]{25,}$/.test(u) ? u : null;
  }

  const MONTHS = {ene:1,jan:1,feb:2,mar:3,abr:4,apr:4,may:5,jun:6,jul:7,ago:8,aug:8,sep:9,set:9,oct:10,nov:11,dic:12,dec:12};
  // "2026-10", "15/10/2026", "10/2026", "202610", "oct-26", fecha serial de Excel → "2026-10"
  function normPeriod(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date && !isNaN(v)) return v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0');
    if (typeof v === 'number') {
      if (v > 190001 && v < 210013 && v % 100 >= 1 && v % 100 <= 12) return Math.floor(v / 100) + '-' + String(v % 100).padStart(2, '0');
      if (v > 20000 && v < 80000) { // serial de Excel/Sheets
        const d = new Date(Math.round((v - 25569) * 86400000));
        return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
      }
      return null;
    }
    const s = String(v).trim().toLowerCase();
    let m;
    const mk = (y, mo) => (mo >= 1 && mo <= 12 && y >= 1990 && y <= 2100) ? y + '-' + String(mo).padStart(2, '0') : null;
    if ((m = s.match(/^(\d{4})[-\/. ](\d{1,2})(?:[-\/. ]\d{1,2})?/))) return mk(+m[1], +m[2]);
    if ((m = s.match(/^(\d{1,2})[-\/. ](\d{1,2})[-\/. ](\d{4})/))) return mk(+m[3], +m[2]);   // dd/mm/aaaa
    if ((m = s.match(/^(\d{1,2})[-\/. ](\d{4})$/))) return mk(+m[2], +m[1]);                  // mm/aaaa
    if ((m = s.match(/^(\d{4})(\d{2})$/))) return mk(+m[1], +m[2]);                            // aaaamm
    if ((m = s.match(/^([a-z]{3})[a-z]*[-\/. ]+(\d{2,4})$/)) && MONTHS[m[1]]) {
      const y = m[2].length === 2 ? 2000 + +m[2] : +m[2]; return mk(y, MONTHS[m[1]]);
    }
    return null;
  }

  // "25.100", "1.234,5", "1,234.5", 25100 → número
  function num(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    let s = String(v).replace(/[^\d.,\-]/g, '');
    if (!s) return 0;
    const lc = s.lastIndexOf(','), ld = s.lastIndexOf('.');
    if (lc >= 0 && ld >= 0) s = lc > ld ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lc >= 0) s = (s.split(',').length === 2 && s.split(',')[1].length !== 3) ? s.replace(',', '.') : s.replace(/,/g, '');
    // "25.100" o "1.250.000" → separador de miles (formato argentino)
    else if (ld >= 0 && (s.split('.').length > 2 || /^-?\d{1,3}\.\d{3}$/.test(s))) s = s.replace(/\./g, '');
    const n = parseFloat(s);
    return isFinite(n) ? n : 0;
  }

  // Encuentra qué columna del archivo corresponde a cada campo canónico
  function autoMap(headers) {
    const nh = headers.map(normH);
    const map = {};
    const used = new Set();
    const pass = test => FIELDS.forEach(f => {
      if (map[f.k] != null) return;
      const i = nh.findIndex((h, j) => !used.has(j) && h && test(h, f));
      if (i >= 0) { map[f.k] = i; used.add(i); }
    });
    pass((h, f) => h === normH(f.k));
    pass((h, f) => f.syn.some(s => h === normH(s)));
    pass((h, f) => f.syn.some(s => normH(s).length > 3 && h.includes(normH(s))));
    return map;
  }

  // Convierte una fila cruda en un registro normalizado. opts: {map, fixed, kg, autoFcl}
  function toRecord(row, opts) {
    const g = k => {
      const i = opts.map[k];
      if (i != null && i !== '' && i >= 0) { const v = row[i]; if (v !== '' && v != null) return v; }
      return opts.fixed && opts.fixed[k] != null ? opts.fixed[k] : '';
    };
    const r = {
      periodo: normPeriod(g('periodo')),
      origen: normCat(g('origen')),
      destino: normCat(g('destino')),
      exportador: normCat(g('exportador')),
      importador: normCat(g('importador')),
      tipo: normCat(g('tipo')),
      calibre: String(g('calibre') ?? '').trim().toUpperCase(),
      fuente: String(g('fuente') ?? '').trim(),
      toneladas: num(g('toneladas')) / (opts.kg ? 1000 : 1),
      fob_usd: Math.round(num(g('fob_usd'))),
      fcl: num(g('fcl')),
      cosecha: String(g('cosecha') ?? '').trim(),
    };
    r.toneladas = round1(r.toneladas);
    if (!r.fcl && opts.autoFcl && r.toneladas > 0) r.fcl = round1(r.toneladas / (r.tipo === 'OIL' ? 22 : 25));
    r.fcl = round1(r.fcl);
    const errs = [];
    if (!r.periodo) errs.push('período');
    if (!r.origen) errs.push('origen');
    if (!r.destino) errs.push('destino');
    if (!r.exportador) errs.push('exportador');
    if (!r.tipo) errs.push('tipo');
    if (!(r.toneladas > 0)) errs.push('peso');
    r._err = errs.join(', ');
    return r;
  }

  // Registros → estructura compacta que usa la interfaz.
  // row: [periodo_i, origen_i, destino_i, exportador_i, importador_i, tipo_i, calibre_i, fuente_i, tn*10, fob, fcl*10, cosecha_i]
  function encode(recs) {
    const cat = k => [...new Set(recs.map(r => r[k]))].sort();
    const D = {
      periods: cat('periodo'), oris: cat('origen'), dsts: cat('destino'), exps: cat('exportador'),
      imps: cat('importador'), types: cat('tipo'), sizes: cat('calibre'), srcs: cat('fuente'), cosechas: cat('cosecha'),
    };
    const ix = a => new Map(a.map((v, i) => [v, i]));
    const P = ix(D.periods), O = ix(D.oris), DS = ix(D.dsts), E = ix(D.exps), I = ix(D.imps), T = ix(D.types), S = ix(D.sizes), F = ix(D.srcs), C = ix(D.cosechas);
    D.rows = recs.map(r => [P.get(r.periodo), O.get(r.origen), DS.get(r.destino), E.get(r.exportador), I.get(r.importador), T.get(r.tipo), S.get(r.calibre), F.get(r.fuente), Math.round(r.toneladas * 10), r.fob_usd, Math.round(r.fcl * 10), C.get(r.cosecha)]);
    return D;
  }

  // Valores de la hoja (con encabezado) → {recs, bad, header, map}. Al leer la base solo se
  // descartan las filas sin período válido.
  function parseValues(values) {
    const header = (values[0] || []).map(String);
    const map = autoMap(header);
    const recs = [];
    let bad = 0;
    for (let i = 1; i < values.length; i++) {
      const row = values[i];
      if (!row || !row.some(c => c !== '' && c != null)) continue;
      const r = toRecord(row, {map});
      if (!r.periodo) { bad++; continue; }
      recs.push(r);
    }
    return {recs, bad, header, map};
  }

  const api = {FIELDS, HEADER, normH, normCat, round1, sheetIdFrom, normPeriod, num, autoMap, toRecord, encode, parseValues};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ErpCore = api;
})(this);
