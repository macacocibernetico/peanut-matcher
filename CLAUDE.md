# CLAUDE.md — App Comercial - Latinut (antes Peanut Matcher)

App interna de un trader de maní (Córdoba, AR). Cruza demandas de clientes con
ofertas de proveedores, gestiona empresas, agenda y cotizaciones.

**Versión actual: 4.65.0**

---

## Reglas duras

Antes de proponer nada, leer esto.

1. **Es un solo archivo HTML.** `index.html`, ~4.500 líneas, con CSS y JS
   embebidos. No hay build, no hay npm, no hay framework.
2. **No convertir a React. No agregar bundler. No partir en módulos.** Es
   deliberado: se deploya arrastrando un ZIP a Netlify y se edita sin
   toolchain. Si una tarea parece pedir lo contrario, preguntar antes.
3. **JS estilo ES5**: `var`, `function`, concatenación de strings para el HTML.
   Mantener el estilo del archivo, no modernizarlo por gusto.
4. **Correr `./tools/check.sh` antes de dar nada por terminado.** No es
   opcional: es la única red de seguridad que hay.
5. **UI en español rioplatense** ("Cargá", "Guardá", "Actualizá").
6. **Nunca hardcodear un color.** Usar variables CSS o se rompe uno de los
   tres temas.

---

## Comandos

```bash
./tools/check.sh          # sintaxis + crosscheck + 112 tests. Correr SIEMPRE.
./tools/bump.sh 4.14.0    # sube la version en los 3 lugares que deben coincidir
./tools/package.sh        # arma el ZIP para app.netlify.com/drop

node tools/tests/precios.js   # una suite sola
```

`check.sh` hace lo que `node --check` no puede sobre un HTML monolítico:

- extrae el JS embebido a `/tmp/app.js` y lo valida
- verifica que **todo `onclick=` apunte a una función que existe** (el error más
  fácil de cometer acá: el JS es válido y el botón no hace nada)
- verifica que todo `getElementById('x')` tenga su `id` en el HTML
- verifica que las **tres versiones coincidan**
- detecta `esc()` usado dentro de un atributo (ver más abajo)
- corre las 5 suites de tests

---

## Deploy

Tres lugares con la versión, tienen que coincidir o el gate bloquea a los
usuarios: `var APP_VERSION`, la pastilla `id="ver-pill"`, y `version.json`.
`bump.sh` los toca a los tres.

```bash
./tools/bump.sh 4.14.0 && ./tools/check.sh && ./tools/package.sh
```

Después: arrastrar el ZIP a `app.netlify.com/drop`, refrescar con
Ctrl/Cmd+Shift+R, confirmar la pastilla. Al equipo le salta un cartel
bloqueante de actualización: es lo esperado.

---

## Datos

Google Sheets privado vía Sheets API v4. Auth con Google Identity Services
(token en memoria, no se persiste). Lectura y escritura.

Config en `localStorage` bajo `peanut_matcher_cfg`: `clientId`, `sheetId`,
`sheetName`, `calcSheetId`, `oppPct`, `oppUsd`. Se puede precargar con el link
`#cfg=` de Configuración (ver 4.38.0).

### Hojas

| Hoja | Objeto | Contenido |
|---|---|---|
| Database (`cfg.sheetName`) | `COL` / `allRows` | Empresas. Estado del cliente en col. AN |
| Follow up | `FU` / `fuRows` | Demandas. **Una fila por calibre** |
| Availability | `AV` / `availRows` | Ofertas de proveedores |
| Descartes | — / `descRows` | Oportunidades descartadas (se crea sola) |
| Agenda | `AGEV` / `agendaEvRows` | Calendario del equipo (se crea sola, A:H) |
| Database suppliers | — / `supRows` | Suppliers. Columnas libres: se usan los encabezados que tenga |
| Precios FOB / Fletes / Adicionales | — | Calculadora (puede ser otro Sheet) |

---

## Blindaje por encabezado — el patrón central

Las columnas **no** están fijadas por posición. Cada hoja tiene un spec que
mapea campo lógico → nombres de encabezado aceptados, y se resuelve el índice
real en cada carga.

```js
var AV_SPEC={PROV:['proveedor','supplier'],ORIGEN:['origen','origin'],
  PROD:['producto','product','calibre'], /* ... */
  PRICE:['price','precio','precio usd','usd','precio oferta']};
```

`normHdr()` normaliza, `mapHeaders()` / `resolveCol()` resuelven,
`refreshHeaderRow()` relee antes de escribir.

**Si agregás una columna, hacelo por spec, nunca por número fijo.**

### Índices estrictos (sin fallback)

`FU.CROP` y `AV.PRICE` son columnas agregadas después. Si el encabezado no
está, el índice queda en `-1` y el campo se **deshabilita con aviso**, en vez
de heredar una posición vieja y escribir en la columna equivocada.

```js
function applyAvPriceStrict(headerRow){
  var norm=(headerRow||[]).map(normHdr),idx=-1;
  for(var a=0;a<AV_SPEC.PRICE.length;a++){
    var p=norm.indexOf(normHdr(AV_SPEC.PRICE[a]));
    if(p>=0){idx=p;break;}
  }
  AV.PRICE=idx;
}
```

Hay que llamarlo en **todos** los puntos donde se mapea la hoja (carga y
`refreshHeaderRow` antes de guardar). Si agregás uno nuevo, no te lo olvides.

Síntoma típico de "el campo no anda": falta la columna en el Sheet.

---

## Trampas que ya mordieron

Están así por una razón. No las "simplifiques".

### `esc()` no escapa comillas

```js
function esc(s){return ((s==null?'':s)+'').trim().replace(/</g,'&lt;');}
function attrEsc(s){return ((s==null?'':s)+'').replace(/&/g,'&amp;')
  .replace(/</g,'&lt;').replace(/"/g,'&quot;');}
```

Contenido → `esc()`. **Dentro de un atributo HTML → `attrEsc()`**, o un
proveedor llamado `Peanut "Gold" SA` rompe el atributo y el botón deja de
funcionar. `crosscheck.py` detecta el caso `data-x="'+esc(`.

### Caché de estado del cliente: invalidación manual

```js
var _cliStCache=null,_cliStMemo=null;
function invalidateCliSt(){_cliStCache=null;_cliStMemo=null;}
function buildCliStIndex(){
  // Object.create(null): un cliente llamado "Constructor" o "ToString" no debe
  // matchear contra Object.prototype.
  var m=Object.create(null);
  /* ... */
}
```

Dos cosas:

- **`Object.create(null)`**: con un objeto normal, `'constructor' in mapa` da
  `true` por herencia y devuelve una función en vez de un estado.
- **Invalidar a mano** en los 4 puntos que tocan `allRows` (carga, alta,
  edición in-place, logout). Mirar `allRows.length` **no alcanza**: editar el
  Estado de una empresa existente no cambia la cantidad de filas.

### Precios: siempre por `priceNum()`

El Sheet devuelve strings con separadores locales. `parseFloat('1.780')` da
`1.78`, no `1780`.

```js
priceNum('1.780,50') // 1780.5
priceNum('1,780.50') // 1780.5
priceNum('USD 1780') // 1780
priceNum('a consultar') // null
```

`fmtPrice()` formatea para mostrar y, si no hay número pero sí texto
(`"a consultar"`), **devuelve el texto** en vez de comérselo.

### `persistCfg()` vs `saveConfig()`

Para guardar un valor suelto en `cfg` usar `persistCfg()`. `saveConfig()` es la
de la pantalla de Configuración: además reinicia el auth y salta de vista.

### No reusar la clase `.empty` para modificadores

`.empty` es el **estado vacío** ("Sin ofertas") con `padding:60px 24px`. Cualquier
elemento con esa clase hereda ese padding. El modificador "sin precio" se llamaba
`empty` (`cprice empty`) y por eso cada fila se estiraba ~150px. Los modificadores
de precio vacío usan `.np`, no `.empty`. Mismo cuidado con cualquier clase corta y
genérica: fijarse que no exista ya como componente.

---

## Secciones

`matcher · empresas · ofertas · demandas · oport · agenda · calc · config`

Cada una: `renderX()` pinta el chrome en `#content`, `renderXList()` pinta la
lista. Alta en `showView()`, en el dispatch de sincronización, en el nav y en
el tabbar (móvil).

### 📋 Demandas

Filas agrupadas en pedidos por `demGroupKey()` (cliente+fecha+puerto+país+
incoterm), porque un pedido de 3 calibres son 3 filas.

Abre en **vista compacta**. Acciones por fila: 📄 pedido, ✏️ editar,
🗑 eliminar. El punto de color abre el semáforo.

**Orden de dos niveles**: los pedidos **sin semáforo van siempre al fondo**,
sin importar la fecha; recién dentro de cada bloque manda la fecha.
"Inactivo" **es** un estado y no va al fondo.

Demanda nueva arranca en **"En conversación"** (`fuSemaforo='En conversación'`, por valor — el orden de SEMAFORO cambió en 4.25.0),
justamente para que no caiga al fondo apenas la cargás.

Filtro por **estado del cliente**: cruza Follow up → Database con
`statusOfCustomer()` (exacto → substring → Levenshtein ≥ 0.7, mismo criterio
que `findFU`). Hoy no se puede cargar una demanda de un cliente que no esté en
Database; los huérfanos son legado y caen en "Sin estado" a propósito.

### Generar pedido de texto

```
Cliente / Destino / Calibre (uno por línea) / Crop / Incoterm /
Precio / Shipment / Packaging / Pallet

Comentarios extras:
- <texto libre del shipment>
- <nota del pedido>
```

`fmtShipmentRange()` imprime el shipment en **MM/AA agrupando consecutivos**:
`Diciembre 2026, Enero 2027, Febrero 2027` → `12/26 - 02/27`. Ordena y
deduplica solo. **`Prompt` y cualquier texto que no pueda parsear pasan tal
cual** — nunca descarta información que no entiende.

### 💡 Oportunidades

Cruza **pedidos concretos contra ofertas concretas** por precio.

**No confundir con el Matcher.** El Matcher cruza una oferta contra el perfil
histórico de Database ("qué empresas compran este calibre"). Esto cruza Follow
up contra Availability y lo que manda es la plata.

Un cruce entra si: ambos tienen precio, el calibre se pisa (`sizeMatch`, por
solapamiento de rangos numéricos), el tipo es compatible (`typeMatch`; sin tipo
cargado no filtra), la oferta no está "No disponible", y la brecha no supera la
tolerancia.

```js
var gap=op-dp;                                 // >0: piden más de lo que paga
var limit=Math.max(tol.usd,dp*tol.pct/100);    // gana la más amplia
if(gap>limit)return;
```

Default 3% y 50 USD, editables desde el panel. Si la oferta es **más barata**
se marca "conviene" en verde y va primero.

**Descartes** en la pestaña `Descartes` del Sheet, para que los vea el equipo.
Se crea sola al primer descarte (`ensureDescTab`). La clave (`oppKey`) incluye
los dos precios **a propósito**: si alguno cambia, el descarte deja de aplicar
y la oportunidad vuelve. Un "no" a 1800 no es un "no" a 1750.

### 🧮 Calculadora

Lee de `cfg.calcSheetId` (o el principal): Precios FOB, Fletes, Adicionales.
FOB base → adicionales pre-flete → FOB ajustado → flete → adicionales
post-flete → total. La **etapa** de cada adicional define de qué lado del flete
entra. `CALC_STALE_DAYS=30` avisa si el flete está viejo. Las tablas se editan
desde la app.

---

## Convenciones

- `esc()` en contenido, `attrEsc()` en atributos.
- Deshacer al borrar (`showUndo()` con snapshot).
- `toast()` para feedback, `prog()` para la barra.
- Tras escribir en el Sheet, actualizar la caché en memoria en vez de recargar.
- Colores por variable CSS (`--bg`, `--text`, `--accent`, `--ok`, `--warn`,
  `--danger`, y sus `-light`). Tres temas: claro, sepia, oscuro.

---

## Checklist

- [ ] `./tools/check.sh` en verde
- [ ] `./tools/bump.sh <version>`
- [ ] Probado en tema claro **y** oscuro
- [ ] Probado en pantalla angosta (el flex de las filas compactas hace wrap)
- [ ] ZIP → Netlify → refrescar → confirmar la pastilla

---

## Historial

### 4.65.0 — Estado "Difundido" en Demandas
- Nuevo estado del semáforo `Difundido` (color `--tag-ct-fg`, violeta): la demanda ya se difundió a proveedores. Se elige en el modal de estado, en las líneas de la ficha y aparece en el filtro "Interés".
- Solo en Demandas (en Ofertas a clientes no se ofrece; si una fila lo tiene se sigue viendo). `semaforoOf` reconoce "difund…". Tests en `orden-demandas.js` (20).

### 4.64.0 — Pasada responsive completa
- Probador (`tools/responsive-harness.html`) ampliado: ERP (las 6 pestañas con datos de ejemplo vía `ERP._demo`), Empresas con filtros abiertos, ferias en la Agenda y modales de feria (nueva/editar), proveedor, notas y semáforo por calibre.
- Medido: 192 pantallas (12 anchos, 320→2560) + 128 modales (8 tamaños) + 64 en celular acostado: 0 desbordes, 0 texto <11px, 0 controles chicos en táctil.
- Tablets táctiles (pointer:coarse, ej. iPad 1024px): menú lateral, selects/inputs, botones de la barra y chips de Empresas a 40–44px.
- ERP: encabezados de la Tabla (ordenar) a 40×44px en celular/táctil (`erp/erp.css`). Flechita de "Filtros" en Empresas a 11px.

- **4.63.0** — **Ferias y eventos en el calendario de la Agenda**: días con fondo de color + referencia al costado.
  - Hoja nueva **"Ferias"** en la planilla principal (Desde, Hasta, Nombre, Lugar, Notas), se crea sola al
    guardar la primera (`ensureFeriaTab`). Se lee en la sincronización junto con la Agenda (`loadFerias`).
    Modal `#feria-modal` (`openFeria`/`saveFeria`/`deleteFeria`): nombre, desde/hasta (si "hasta" queda antes
    se empareja con `feriaDesdeCambio`), lugar y notas opcionales.
  - Calendario: cada día dentro de una feria lleva `.cal-cell.feria` con fondo suave del color de la feria y
    una franja `.cal-band` con "🏛 Nombre" el primer día y cada lunes (los demás días, franja sin texto).
    En celular la franja es una barrita de 5px del color (`--fc`).
  - Colores: 4 tonos del tema (info, tag-ct violeta, ok, warn) asignados por orden de inicio
    (`feriaArmarColores`), así dos ferias seguidas nunca comparten color.
  - Referencia `feriasRefHtml(y,mo)`: tarjeta "🏛 Ferias y eventos" con las ferias que tocan el mes (color,
    nombre, fechas "14–17 dic", lugar, notas, ✏️/🗑) y "+ Marcar". Al costado del calendario desde 1100px
    (`.cal-layout`), debajo en pantallas chicas. El panel del día elegido también muestra la feria.
  - Probador: 45 mediciones (5 tamaños) sin desbordes. Copia previa: `C:\pm-backup-v4.62.0`.
- **4.62.0** — **Filtros en Empresas (Clientes)**, además del buscador y "Comercial".
  - Panel `buildEmpFilters()` debajo de "Comercial": desplegables **País**, **Región**, **Calibre que compra**
    y **Tipo** (cada opción dice cuántas empresas quedarían con los otros filtros puestos), y chips **Estado**
    (Activo / Inactivo / Sin estado), **Follow up** (Con pedidos / Sin pedidos, vía `findFU`) y **🐦 Birdfood**.
    Tocar un chip ya marcado lo desmarca. "✕ Limpiar filtros (n)" borra también el de Comercial.
  - Estado en memoria `empF` (se conserva al ir y volver). `empPasa(row,except)` aplica todo; `empCals(row)`
    parte la columna Size por ";" y normaliza con `normSize` ("Any"/"Todos" → "Cualquier calibre").
    País/Región se comparan sin mayúsculas ni espacios de más (`empKey`).
  - Con filtros puestos no se muestran las empresas "Solo en Follow Up" (no tienen esos datos).
  - Celular (≤768px): el panel se pliega detrás de "🔎 Filtros (n)" (`empFOpen`); desplegables a 2 columnas
    (1 a ≤340px) con letra 16px (sin zoom en iPhone) y chips de 40px.
  - Probador: 54 mediciones (6 tamaños) sin desbordes. Copia previa: `C:\pm-backup-v4.61.0`.
- **4.61.0** — **Demandas compactas con el formato de Disponibilidades** + letra y contraste más altos en las dos.
  - `demCompactRow` (un renglón por pedido) → `demCompactGroup`: bloque `.ofcgroup.dcg` por pedido. Franja
    (`.dcghead`): cliente, Birdfood, estado(s) del pedido (`.dcg-sem`, píldora con punto; tocar = `openSem`
    del pedido), país · incoterm/puerto · fecha (`.dcg-meta`), proveedores (`supPillsHtml`), "N cal. · X tn" y
    acciones (👥 chips, 📄 pedido, ⇄ mover, ✏️, 🗑). Debajo un renglón por calibre: punto de estado del
    calibre (`openSem(idx,true)`), calibre + grado, tipo, tn, precio (o "a cotizar") y su estado en texto.
    Se dejó de usar `.clist-boxed` para Demandas/Ofertas a clientes.
  - Listas compactas (`.ofcgroup`, también Disponibilidades): letra 14px en nombres/calibres, 13px en datos,
    textos secundarios `--text2` en vez de `--text3`, renglones más altos (8px), columnas alineadas
    (calibre 110 · tipo 96 · tn 78 · precio), botones 30px (40px en celular). Contraste mínimo medido:
    claro 4.99 / oscuro 5.36 (antes había textos en `--text3` y 9.5–10.5px); letra mínima 11px.
  - Estados del pedido en la franja: texto en `--text` con borde/punto del color (el texto de color daba 3.6:1).
  - Probador: 36 mediciones (320/375/768/1280) sin desbordes. Copia previa: `C:\pm-backup-v4.60.0`.
- **4.60.0** — **ERP Latinut integrado** como sección del menú lateral ("Mercado → 📊 ERP Latinut").
  - **De dónde viene**: el repo `macacocibernetico/latinut-erp` (index.html + app.js + datamar.js + app.css).
    Se integró, no se embebió: mismas funciones (Dashboard, Tabla, Ranking, Destinos, Calibres, Importar con
    Datamar, exportar a Excel, abrir un archivo local), reescrito como módulo.
  - **Archivos nuevos en `erp/`** (la app ya no es un solo archivo; hay que subirlos junto con index.html):
    `erp-core.js` (datos puros: columnas, `normPeriod`, `num`, `autoMap`, `toRecord`, `encode`, `parseValues`;
    UMD, testeable en Node), `datamar.js` (sin cambios), `erp.js` (interfaz, en un IIFE: solo expone
    `window.ERP`; ids con prefijo `erp-`, clases bajo `.erp`, eventos delegados en su contenedor
    `#erp-host`), `erp.css` (todo con las variables de color de la app: claro/oscuro).
  - **Carga bajo demanda** (`erpEnsure`, `renderErp` en index.html): al entrar a la sección se cargan
    `erp/*.js?v=APP_VERSION`, `erp.css` y Chart.js 4.4.1 (cdnjs). SheetJS 0.20.3 solo al importar o abrir un
    archivo (`ERP_HOST.lib('xlsx')`). Las otras secciones no cargan nada extra.
  - **Un solo login**: el ERP usa el token de la app (`window.ERP_HOST.token()` → `guardToken`); se eliminó su
    login propio (client ID y restricción de dominio del ERP viejo). Su planilla se guarda en
    `cfg.erpSheetId`/`cfg.erpTab` (Configuración → "📊 ERP Latinut", o la pantalla de la propia sección) y viaja
    en el link para el equipo (`CFG_SHARE_KEYS`). Si cambia la planilla, `ERP.resetConfig()`.
  - **Mejoras de paso**: filtros en memoria (se conservan al ir y volver de la sección) y aplicados al tocar,
    sin botón "Consultar"; todo texto de la planilla se escapa antes de ir al HTML (el ERP viejo no lo hacía);
    gráficos con paleta según tema (`pal()`) y se redibujan al cambiar de tema (`applyTheme` →
    `ERP.themeChanged()`); panel de detalle accesible (rol diálogo, Esc, foco); tabla ordenable con teclado.
  - **Responsive**: filtros a la izquierda desde 1101px, desplegables ("🔎 Filtros") debajo; grillas de
    gráficos a una columna ≤900px; KPIs 2×N ≤560px; panel de detalle a pantalla completa en el celular.
    Probador: 57 mediciones del ERP (10 tamaños × 6 pestañas + filtros abiertos) sin desbordes; comercial
    114 mediciones sin desbordes. Arreglado de paso: a 320px el botón "Hoy" de la Agenda se salía (título
    del mes con "…").
  - **Probador** (`tools/responsive-harness.html`): para el ERP usar `await win.erpEnsure(); win.ERP._demo(recs)`.
  - Test nuevo: `tools/tests/erp-core.js` (40: períodos, números, columnas, registros, Datamar).
    Copia previa: `C:\pm-backup-v4.59.0`. Código original del ERP: `C:\pm-erp-src\erp`.
- **4.59.0** — La app pasa a llamarse **App Comercial - Latinut** (antes Peanut Matcher).
  - Cambia el título de la pestaña del navegador, el nombre del menú lateral y su pie, y el texto del aviso
    de actualización. No cambian la URL (`macacocibernetico.github.io/peanut-matcher/`), el nombre del repo
    ni las claves de `localStorage` (`peanut_matcher_cfg`, etc.), para no perder configuraciones ni links.
  - `PRODUCT.md` y `apps-script/mail-diario.gs` actualizados (el script del mail diario hay que volver a
    pegarlo en Apps Script para que el remitente diga el nombre nuevo). Copia previa: `C:\pm-backup-v4.58.0`.
- **4.58.0** — Demandas / Ofertas a clientes: filtro por **proveedor al que se le ofreció o pidió cotización**.
  - Fila nueva "Proveedor:" en los filtros (debajo de Interés y Cliente) con un desplegable: **Todos los
    proveedores**, **Sin proveedor (todavía no se ofreció)** y la lista de los proveedores que aparecen en
    la sección actual (`buildDemFilters`). Filtra con `demProvMatch(g,f)` sobre `chipsEfectivos` (la lista de
    "Gestionar proveedores" + los pedidos viejos que solo tenían la columna Supplier): entra el pedido si
    ese proveedor está en su lista, con cualquier estado (pendiente, interesado o rechazado); sin
    distinguir mayúsculas. Cuenta en "✕ Limpiar (n)" (`demFilterProv`, `clearDemFilters`).
  - `setDemFilter` ahora redibuja la barra de filtros (`renderDemandas`): el filtro activo se marca (borde y
    fondo naranja) y aparece "✕ Limpiar" al elegir en cualquier desplegable (antes solo se actualizaba la
    lista y el botón no aparecía hasta otro redibujo).
  - **Responsive** (`.dem-prov-row`, `.dem-prov-sel`): en escritorio etiqueta + desplegable de hasta 420px en
    la misma fila; a ≤560px la etiqueta va arriba y el desplegable ocupa todo el ancho (44px de alto, 16px de
    letra para que iOS no haga zoom), sin quedar escondido al final de la fila deslizable. Medido con el
    probador: 108 mediciones (Demandas y Ofertas a clientes × 18 tamaños × 3 estados del filtro, con un
    proveedor de nombre larguísimo) sin desbordes.
  - Test nuevo: `tools/tests/filtro-proveedor.js` (12). Copia previa: `C:\pm-backup-v4.57.0`.
- **4.57.0** — Responsive en todas las pantallas (320px → 2560px+).
  - **Bug de raíz**: en pantallas de hasta 768px, **Demandas, Ofertas a clientes y Disponibilidades** se
    ensanchaban a 700–1100px (había que scrollear de costado). La fila de filtros (`overflow-x:auto`,
    `nowrap`) estiraba `.main` porque un hijo flex tiene `min-width:auto`. Fix: `.main,.content{min-width:0}`.
  - **Barra superior** (`.topbar-left`, `#sync-btn`): el título se corta con "…"; a ≤400px el botón Sincronizar
    queda solo con el ícono (44px) y se oculta la hora del último sync. (A 320px se salía de la pantalla.)
  - **Pantallas grandes**: `.content` con `max-width:1480px` centrado (1700px desde 2200px) y letra base
    14px desde 1700px / 15px desde 2200px, para que no se estire de punta a punta.
  - **Texto**: piso de 11px en etiquetas, pastillas y fechas que estaban en 9–10.5px (incl. vista compacta,
    que tiene reglas más específicas) y en el pie del menú; etiquetas de la barra inferior a 11px.
  - **Táctil**: campos de formulario a 44px de alto, botones a 40px (≤768px), ‹ › del calendario a 44px,
    menú lateral y chips más altos con `pointer:coarse` (iPad/tablets con el menú fijo).
  - **Teléfono acostado / ventanas bajas** (`max-height:500px`): barra superior no fija, barra inferior
    compacta en fila, modales hasta 96% del alto. **dvh**: menú y modales usan `100dvh`/`90dvh` para que la
    barra del navegador del celular no tape lo de abajo. Textos largos con `overflow-wrap:anywhere`.
  - **Cómo se probó**: `tools/responsive-harness.html` (herramienta de desarrollo, no se sube) carga la app en
    iframes de 20 tamaños (de 320×568 a 2560×1440, incl. horizontales de 568×320 a 932×430), le inyecta datos
    de ejemplo y mide desbordes/cortes/controles chicos en las 9 secciones y 10 ventanas: **380 mediciones, 0
    desbordes** (antes: Demandas 1080px a 360px de ancho). Se sirve con `python -m http.server` desde la
    carpeta del proyecto y se abre `/tools/responsive-harness.html`; `run([[w,h],...],'views'|'modals'|'both')`.
  - Copia previa: `C:\pm-backup-v4.56.0`.
- **4.56.0** — El grado del texto del pedido ya NO se asume: sin grado cargado, no hay línea de grado.
  - Se revierte la parte de 4.53.0 que ponía `Grado: A` cuando el pedido no tenía grado. Ahora `gradoPedido(g)`
    devuelve `''` si no hay grado y `generarPedido` **omite la línea**. Si hay grado, sigue igual: sale A, B o C
    (1, 2, 3 = A, B, C; "G2" → `Grado: B`; varios → `A / B`; texto no reconocido sale tal cual).
    Ej: "Split Blanched G2" → `Calibre: Split (Blanched)…` + `Grado: B`; "Split Blanched" sin grado → sin línea.
    Aplica a Demandas y a Ofertas a clientes (misma función; es el único generador de texto oferta/demanda,
    la calculadora tiene el suyo y no maneja grado). Test actualizado: `tools/tests/pedido-grado.js` (25).
    Copia previa: `C:\pm-backup-v4.55.0`.
- **4.55.0** — Los proveedores de una demanda se manejan SOLO en la ficha ("👥 Gestionar proveedores").
  - **Se sacó el campo "Proveedor (Supplier)" del formulario de agregar/editar pedido** (y todo su código:
    `fuSupInit`, `renderFuSup`, `addFuSup`…). En su lugar hay un aviso que manda a la ficha. Al guardar
    un pedido ya no se toca la columna Supplier: al editar se conserva la de la planilla (sale del
    `carry`, ya no está en `formIdx`), igual que Proveedores ofrecidos. "Más datos" pasa a 12 campos.
  - **La ficha es el único lugar**: `chipsEfectivos(g)` = lista de "Proveedores ofrecidos" + los que solo
    estaban en la columna Supplier (pedidos viejos), que aparecen como **Pendientes** (no se pierden). Al
    guardar en el modal se escriben `Proveedores ofrecidos` **y** la columna Supplier como espejo
    (`A; B`), que usan la vista compacta (ahora toma los proveedores de `chipsEfectivos`) y las búsquedas.
  - **Solo proveedores que existan** (Database suppliers, con su escritura exacta) al agregar en
    "Gestionar proveedores" (`addChipFromInput`); si todavía no hay lista cargada no se puede validar y se
    deja pasar. La ficha ya no repite el campo "Proveedor" (lo muestran los chips con su estado y precio).
  - Test nuevo: `tools/tests/proveedores-ficha.js` (10). Copia previa: `C:\pm-backup-v4.54.0`.
- **4.54.0** — Motivo (opcional) al pasar una demanda a Inactiva.
  - **Estado de la demanda** (`openSem`/`pickSem`/`saveSem`): al tocar "Inactivo" y antes no lo estaba, el
    modal pasa a un paso con un campo "¿Por qué pasa a inactiva? (opcional)" y los botones Atrás / Pasar a
    Inactivo. Vacío = se pasa igual, sin nada más. Con texto, se **suma a la nota del pedido**
    (`FU.OBS`, la misma "🗒 nota" de la tarjeta) como `Inactivo (dd/mm/aaaa): motivo` en una línea nueva, sin
    pisar la nota que ya hubiera (`motivoNota`). La nota es de todo el pedido: se escribe en todas sus
    filas aunque el estado se cambie solo de un calibre (en ese caso se verifica el pedido completo con
    `fuResolve`). Si falla guardar el motivo, el estado igual queda y se avisa.
  - **Formulario del pedido** (editar/agregar): si un calibre pasa a Inactivo (y no lo estaba) aparece el
    mismo campo (`#fu-motivo`, `fuMotivoNeeded`) y se suma al Comentario al guardar.
  - No pregunta si ya estaba Inactivo ni al pasar a otros estados. Aplica a Demandas y a Ofertas a clientes.
  - Test nuevo: `tools/tests/motivo-inactivo.js` (8). Copia previa: `C:\pm-backup-v4.53.0`.
- **4.53.0** — El texto del pedido (WhatsApp, "Generar pedido") ahora incluye el **Grado**.
  - `gradoPedido(g)`: línea `Grado: X` justo antes de Crop/Incoterm. Sin grado cargado = **A**;
    con grado, sale A, B o C. **1, 2, 3 equivalen a A, B, C** (también "G1", "Grado 2", "grado b",
    "Grade C"). Si el pedido trae varios ("A, B", "1/2") salen juntos ordenados: `A / B`. Si el texto
    no se entiende ("Premium") sale tal cual en vez de inventar un grado. Si la planilla no tiene la
    columna Grado, también A. Aplica a Demandas y a Ofertas a clientes (misma función).
  - Test nuevo: `tools/tests/pedido-grado.js` (25). Copia previa: `C:\pm-backup-v4.52.0`.
- **4.52.0** — Precio de cada proveedor ofrecido, por calibre.
  - En "Proveedores ofrecidos" (modal `chips-modal`), cada proveedor tiene un campo **USD por tn por cada
    calibre del pedido** (`chipCalKeys`, `setChipPrecio`). Cambiar el estado no pierde los precios.
  - **Formato en la celda "Proveedores ofrecidos"** (retrocompatible): `NOMBRE:estado#calibre=precio;calibre=precio||OTRO:estado`.
    La parte `#…` es opcional: las celdas viejas (`NOMBRE:estado`) se leen y se reescriben idénticas
    (`parseChips`/`serializeChips`). La clave del calibre es `normSize + tipo` ("40/50 Raw"; si se repite,
    "40/50 Raw (2)"; sin calibre, "Pedido"). OJO: si después se edita el calibre de un pedido, los precios
    guardados bajo la clave vieja dejan de mostrarse (siguen en la celda).
  - **Chip de la tarjeta**: `GRUPO CKOOS · USD 1.150`, `USD 1.150–1.180` si cotiza distinto por calibre, o
    `USD 1.300 (1/2)` si falta algún calibre; el tooltip lista el precio de cada calibre.
  - Test nuevo: `tools/tests/chips-precios.js` (22). Copia previa: `C:\pm-backup-v4.51.0`.
- **4.51.0** — Botón "Buscar matches" más liviano.
  - Se sacó la barra fija de 4.47/4.50 (era alta y ocupaba mucha pantalla). Ahora el botón es normal
    (≈41px de alto), va en el flujo al final de "Nueva Oferta" y no queda fijo. En escritorio es de
    ancho normal (≈200px); en celular ocupa todo el ancho. El resumen de lo que se busca
    ("Raw · 38/50 + Split", `matchSummary`) pasó a una línea chica arriba del botón (`.match-sum`,
    `aria-live`). Se borraron las reglas `.form-actions.sticky`, `.btn-search.has-sub` y
    `.btn-search small`. El ancho compacto aplica solo al matcher (`.match-sum + .form-actions`);
    "+ Cargar disponibilidad" y "+ Agregar pedido" siguen a todo el ancho.
    Copia previa de seguridad: `C:\pm-backup-v4.50.0`.
- **4.50.0** — Celular: formulario de pedido sin cortes y barra inferior completa (segunda crítica, 2 P1).
  - **Renglón de calibre** (modal de pedido): a ≤560px, desde/hasta van en una fila (`1fr auto 1fr`),
    Split en su propia línea y Tns/Precio en dos columnas iguales (`.fu-line-r1`/`.fu-line-r2`,
    `min-width:0`). Antes "Precio por tn" se salía del modal a 375px.
  - **Barra inferior de 5**: Matches, Demandas, Disponib., Agenda y **Más** (abre el menú lateral con
    Empresas, Ofertas a clientes, Calculadora y Configuración). Antes eran 7 y Calc quedaba cortada
    (`scrollWidth` 420 contra 375). "Más" se resalta cuando la vista actual no tiene pestaña propia
    (`showView`). Etiquetas de 9.5px → 11px.
  - **Botón fijo "Buscar matches"** como barra propia (fondo sólido + borde superior) para que no
    parezca un render roto cuando tapa opciones al scrollear.
  - **Controles a 44px** en celular: hamburguesa, tema, Sincronizar, chips de tipo, × de los modales y
    borrar calibre; con `pointer:coarse`, `chip-est`/`chip-del` de proveedores con más área.
    El thumb del slider sigue en 26px a propósito (uno de 44px sería enorme).
  - Medido a 375px: 0 campos fuera del modal, tabbar `scrollWidth`=`clientWidth`=375.
    Copia previa de seguridad: `C:\pm-backup-v4.49.0`.
- **4.49.0** — Contraste de colores (crítica de diseño, paso 3).
  - **Token `--on-accent`** (claro `#fff`, oscuro `#1b120a`): el texto sobre fondos de acento ya no es
    blanco fijo. En el tema oscuro "Buscar matches", el menú activo, las etiquetas de calibre y los
    chips seleccionados pasan de 2.53:1 a 7.29:1. Se reemplazó en `.btn-search`, `.nav-item.active`,
    `.btn.primary`, `.chip.selected`, `.sl-badge`, `.shipcal-m.on`, `.fu-badge`, `.agenda-subtab.on`,
    `.cal-cell.hoy`, `.viewtog`, `.rpill.dk`, `#update-gate .ug-btn`, `#undo-bar button`, etc., y en los
    chips de estado de proveedor (JS, `setChipEstado`).
  - **`--text3`** (texto secundario) claro `#7f7060`→`#6b5d4e` (era 4.12:1 sobre `--bg3`, ahora 5.47)
    y oscuro `#938473`→`#a89988`. **`--accent`** claro `#a85d17`→`#9d5514` (4.40→4.99 sobre
    `--accent-light`; blanco sobre acento 4.95→5.61); `--accent-dim` `#7d420e`; la flecha SVG de los
    selects usa el mismo color.
  - **`--warn-fg`** (texto de aviso, claro `#9a5a0e`, 2.65→4.98) y **`--on-warn`** para los globitos
    sobre `--warn`. `--warn` sigue igual para rellenos y bordes.
  - Medido en el navegador: 0 de 66 textos visibles bajo 4.5:1 en claro; en oscuro los textos
    sobre acento 7.29:1. OJO al medir en oscuro: las transiciones de tema dan falsos positivos
    si no se espera o se desactivan (`*{transition:none!important}`).
- **4.48.0** — Accesibilidad y teclado (crítica de diseño, paso 2).
  - **Capa de accesibilidad** (`a11yInit`/`a11yScan`, bloque "ACCESIBILIDAD" antes de
    `window.onload`): todo `div`/`span` con `onclick` pasa a `role="button"` + `tabindex="0"` y
    se activa con Enter/Espacio; los contenedores con controles adentro se saltean. Un
    `MutationObserver` aplica lo mismo a lo que se renderiza después. Mantiene `aria-pressed`
    en chips/toggles (`chip`, `sem-opt`, `tog`) y `aria-current` en el menú según las clases que
    ya usa la app. Nombre accesible: `title`, "Cerrar" en los ×, "Abrir menú" en la hamburguesa.
  - **Campos**: los inputs/selects/textarea sin etiqueta la toman de su `.mfield-label` (se asocia
    con `for`/`id` si hay un solo campo) o del placeholder.
  - **Modales**: `role="dialog"` + `aria-modal` + `aria-labelledby`; Esc cierra (en un campo con
    texto el primer Esc solo sale del campo, para no perder lo escrito); Tab queda dentro del
    modal; el foco va al primer campo al abrir y vuelve al botón que lo abrió al cerrar.
  - **Foco visible** global (`:focus-visible`, naranja de marca); `#toast`/`#undo-bar` con
    `aria-live`; landmarks con nombre (aside/nav). **Zoom permitido** (se sacó
    `maximum-scale`/`user-scalable=no`); en celular los campos de texto van a 16px para que iOS no
    haga auto-zoom al tocarlos. Se quitaron los `onkeydown` inline que dejó 4.47 en chips/toggles
    (los resuelve la capa global). Contador "Más datos" ahora con `addEventListener`.
  - Medido en el navegador: 0 clickeables sin teclado, 0 botones sin nombre, 0 campos sin etiqueta
    (antes: 45 / 3 / 47); 13/13 modales con `role="dialog"`.
- **4.47.0** — Velocidad en llamada (resultado de la crítica de diseño, paso 1).
  - **Matcher**: Split pasa de dos interruptores que se pisaban ("Incluir Split" / "Solo Split")
    a una sola elección de tres con explicación: "Solo el rango de calibre", "Rango +
    clientes de Split", "Solo clientes de Split" (`splitMode`/`setSplitMode`; siguen siendo
    `withSplit`/`soloSplit`). Europa y Birdfood quedan en "Más filtros" con contador
    (`toggleMatchFilters`, se abre solo si hay alguno activo). El botón "Buscar matches" queda
    fijo abajo (sobre la barra de pestañas en celular) y repite lo que se busca
    (`matchSummary`). Marcas del slider: 5 en pantallas angostas (antes se pisaban).
  - **Modal de pedido**: visibles solo empresa, calibres (cada uno con su estado) y, con 2+
    calibres, el atajo de estado. El resto (13 campos) va en "Más datos" agrupado en
    Producto / Envío / Contactos / Notas, con contador (`fuMoreCount`, `toggleFuMore`); se
    abre solo al editar un pedido que ya tiene datos ahí. Mismos ids, el guardado no cambió.
  - Chips de tipo y opciones: con `role`/`aria-*` y operables con teclado. Test nuevo:
    `tools/tests/matcher-split.js`. Copia previa de seguridad: `C:\pm-backup-v4.46.0`.
- **4.46.0** — Fix: demandas "Inactivas" que volvían a activas solas.
  - **Causa**: los pedidos nuevos se insertan ARRIBA (fila 2) de Follow up y cada sesión
    guarda el `_sheetRow` de cuando sincronizó. Si otra persona cargaba un pedido, las
    filas bajaban y las escrituras por número de fila (estado, nota, chips, mover, borrar)
    caían en OTRO pedido; además, editar un pedido con datos viejos reescribía el estado
    viejo (y los chips) por encima del cambio de otro.
  - **Fix**: `fuResolve(rows)` relee Follow up y re-ubica cada fila por contenido
    (`fuRowId`: cliente+fecha+calibre+tipo+tn+precio) antes de escribir o borrar; si el
    pedido cambió o no está, aborta con aviso ("tocá Sync"). Se usa en `saveSem`,
    `saveChips`, `saveNota`, `moverClase`, `deleteDemanda` y en la edición del pedido, que
    además toma de la planilla las columnas que el formulario no toca y el estado de los
    calibres que no se tocaron (`l.sem0`). Test nuevo: `tools/tests/escrituras-seguras.js`.
- **4.45.0** — Estado por calibre y puertos nuevos en Demandas.
  - **Estado por calibre**: antes el semáforo era uno por pedido (`semDe` tomaba el
    primero). Ahora cada fila de Follow up (calibre) guarda su propio Estado: en el
    modal cada línea tiene sus chips de estado (`l.sem`, `setLineSem`), y "Estado de
    todos los calibres" queda como atajo (`toggleSem`). En la ficha cada calibre
    tiene un punto clickeable (`openSem(idx,true)`, solo esa fila); el badge del
    encabezado muestra los estados distintos (`semsDe`) y cambia todo el pedido. En
    compacta, un punto por estado. El filtro por estado matchea si algún calibre lo tiene.
  - **Puertos/países nuevos**: los selects `fu-port`/`fu-country` tenían solo valores ya
    cargados; se agregó la opción "➕ Nuevo puerto…/país…" (`onFuNewOpt`).
- **4.44.0** — Interés (semáforo) por apartado.
  - **Demandas**: "En conversación" pasa a **"Demanda auténtica"** (`SEMAFORO` val
    `Demanda auténtica`). Los pedidos que ya dicen "En conversación" en la planilla
    se siguen reconociendo (`semaforoOf` acepta `conversa`/`autentic`, sin tildes) y se
    reescriben con el nombre nuevo recién cuando se les cambia el estado.
  - **Ofertas a clientes**: ya no ofrece "Consulta de precios", y en vez de "Demanda
    auténtica" usa **"En conversación"** (una oferta no es una "demanda"). Se hace con
    `semVariant`/`semOpts` según `view==='ofcli'`; los 3 lugares que listan opciones
    (filtro, modal de estado `openSem`, picker del form `renderSemPick`) usan
    `semOpts()`. Una fila vieja con "Consulta de precios" se sigue viendo, solo que
    no se puede elegir.
  - `semaforoOf` ahora depende de `view` (global) además de `SEMAFORO`: el test
    `orden-demandas.js` define `view` y evalúa `semVariant`/`semOpts`.
- **4.43.0** — Chips de proveedores ofrecidos: el estado verde "Cerrado" pasa a
  **"Interesado"** (`CHIP_ESTADOS`, val `interesado`), porque "cerrado" ya significa
  otra cosa en el semáforo de la demanda. Estados: Pendiente (amarillo) / Rechazado
  (rojo) / Interesado (verde). `parseChips` convierte los `:cerrado` ya guardados en
  la columna "Proveedores ofrecidos" a `interesado` al leerlos (se reescriben así
  la próxima vez que se guarde ese pedido; no hace falta tocar la planilla).
- **4.42.0** — Proveedores = solo Database suppliers, con su escritura original.
  - `provNamesList()` ya NO mira Availability: devuelve únicamente los de
    `supRows` (columna nombre, ej. "Company"), tal cual están escritos ahí
    (mayúsculas incluidas). Lo usan el campo Supplier de Demandas (4.41), los
    chips "Proveedores ofrecidos" (4.26) y la empresa tipo Proveedor de la Agenda.
  - Lo que se guarda es siempre el nombre de la Database: si alguien escribe
    "villa franca" queda "VILLA FRANCA". Un pedido viejo con "Villa Franca" se
    convierte a "VILLA FRANCA" al abrirlo y guardarlo.
  - Un proveedor que solo está en Availability ya no es válido hasta cargarlo en
    Empresas → Suppliers (➕ Pasar a Database).
- **4.41.0** — Demandas: "Proveedor (Supplier)" pasa a varios chips validados.
  - El input libre es ahora chips + input con `<datalist>` + "+ Agregar" (Enter también).
    Solo entran nombres que existen en `provNamesList()` (Availability + Database
    suppliers), comparados con `normHdr` (sin mayúsculas/tildes) y guardados con el
    nombre canónico. Elegir del desplegable lo agrega solo (`checkFuSup(event)`).
    Estado en `fuSupSel` ([{name,ok}]), índice `fuSupIdx` armado al abrir el modal.
  - Se guarda en `FU.SUPPLIER` separado por `"; "` (`supSplit` lo parte). Los datos
    viejos "A, B" / "A / B" se separan solos si cada parte existe.
  - Un proveedor viejo de texto libre que no existe en la lista se muestra en rojo y
    **bloquea el guardado** hasta quitarlo (✕) o cambiarlo. Si no hay lista cargada
    (no sincronizó) no se puede validar y esos se dejan pasar.
  - Texto escrito sin agregar: al guardar, si es válido se agrega; si no, bloquea.
  - Ficha: `dFieldHtml` + `supPillsHtml` (pastillas). Compacta: `.csup` con hasta 2
    pastillas + "+N" y tooltip con todos.
  - `.crow` ahora tiene `flex-wrap`: en escritorio sigue en una línea (~31 px); si el
    ancho no alcanza, baja precio/acciones a una segunda línea en vez de cortar el
    nombre del cliente (`.cname{min-width:110px}`).
- **4.40.0** — Logo de Latinut en lugar del 🥜.
  - Isotipo (globo con flecha) recortado del logo oficial, cuadrado, PNG con fondo
    transparente, embebido en base64: 128 px en `.logo-img` (se muestra a 40×40,
    nítido en retina) y como `apple-touch-icon`; 64 px como favicon. Título de la
    pestaña: "Peanut Matcher · Latinut".
  - En `[data-theme="dark"]` lleva `filter:brightness(1.35) saturate(1.1)` porque la
    punta bordó de la flecha se perdía contra el fondo oscuro.
  - Para cambiarlo: reemplazar los tres `data:image/png;base64,...` (favicon,
    apple-touch-icon y `.logo-img`). El logo completo con "LATINUT AGRO FOODS" no
    entra legible en ese espacio: por eso va solo el isotipo.
- **4.39.0** — Oportunidades sale del menú (nav lateral y tabbar móvil).
  - `showView('oport')` redirige a Demandas. `updateOppBadge` quedó vacía (no hay
    contador) y así tampoco se recalculan los cruces en cada sync.
  - **El motor sigue en el código** (`computeOpps`, `renderOportunidades`,
    Descartes, `tools/tests/oportunidades.js`) por si se vuelve a usar: para
    reactivar, restaurar `nav-oport`/`tab-oport` con sus contadores
    (`opp-count`/`tab-opp-count`) y el cuerpo de `updateOppBadge`.
  - Deploy: desde 4.38 la app vive en GitHub Pages
    (https://macacocibernetico.github.io/peanut-matcher/). Netlify quedó con un
    redirect (`_redirects` 301 + `version.json` min 99.0.0). Se publica subiendo
    `index.html` + `version.json` al repo; ya no se arrastra ZIP a Netlify.
- **4.38.0** — Link de configuración para el equipo (Configuración → 🔗 Link para el equipo).
  - `cfgShareLink()` arma `origen+ruta#cfg=<base64url(JSON)>` con `CFG_SHARE_KEYS`
    (clientId, sheetId, sheetName, calcSheetId, oppPct, oppUsd). Va en el **hash**:
    el navegador no lo manda a ningún servidor. No lleva tokens ni contraseñas (el
    token de Google no se persiste nunca; cada uno se conecta con su cuenta).
  - Al cargar la app, un IIFE justo después de armar `cfg` lee `#cfg=`, aplica esas
    claves, guarda en localStorage, borra el hash (`history.replaceState`) y avisa
    con un toast (`cfgDesdeLink`). Corre antes de `initGoogleAuth`.
  - El link usa `location.origin`: hay que copiarlo desde la URL donde lo van a
    usar (GitHub Pages), no desde otra.
  - `crosscheck.py` marca como handler roto cualquier `onclick="this.metodo()"`
    (lo lee como una función global que no existe). Usar una función propia.
- **4.37.0** — Agenda: calendario mensual, Seguimientos con eventos, borrar eventos.
  - Calendario del equipo es una grilla mensual lun→dom estilo Google Calendar
    (`renderAgendaEventos`): ‹ › cambia de mes (`agendaMesMove`), "Hoy"
    (`agendaMesHoy`). Cada celda muestra hasta 3 eventos + "+N más"; en celular
    (<768px) solo puntitos de color. Tocar un día (`agendaSelDia`) lista abajo sus
    eventos con ✏️ y 🗑 (`agendaEvFila`). Los eventos se agrupan una vez por
    render (`agendaEvPorDia`). Color fijo por persona (`persColor`, variables).
  - Pestañas: Calendario a la izquierda y por defecto (`agendaSub='eventos'`),
    Seguimientos a la derecha.
  - Seguimientos = fechas de Database + eventos de la Agenda (`agendaEvCard`).
    Del calendario entran hoy en adelante y, de los pasados, solo los que tienen 🔔
    de los últimos 7 días. El filtro por persona también aplica acá.
  - `deleteAgendaEv(idx)` acepta el índice (🗑 desde listas) además del modal.
  - Fix: `getTabGid` cacheaba `null` si la pestaña todavía no existía (Agenda,
    Descartes se crean solas) y el borrado fallaba con "No pude ubicar la hoja"
    hasta recargar. Ahora solo cachea cuando la encuentra.
- **4.36.0** — Suppliers: diagnóstico cuando no cargan + rango con comillas.
  - `loadSuppliers` deja en `supDiag` qué pasó (no pudo abrir el archivo / no
    encontró la pestaña, listando las que ve / encontró la pestaña pero no la pudo
    leer, con el HTTP). `renderSuppliers` lo muestra en un cartel con
    "↻ Reintentar" (`reloadSuppliers`, recarga solo suppliers). El título muestra
    cuántas filas leyó.
  - El rango va con el nombre de la pestaña entre comillas (`supA1()` →
    `'Database suppliers'!A1:AZ3000`), en la lectura, el alta y la edición. El
    borrado usa el `sheetId` que ya vino en la carga (`supGid`).
  - `supSheetId()` = `cfg.sheetId`: "Database suppliers" vive en el mismo archivo
    que la Database (confirmado por el usuario).
- **4.35.0** — Disponibilidades muestran el grado (Split A/B/C) al lado del calibre.
  - `mapHeaders` pide el encabezado exacto; si en Availability la columna no se llamaba
    justo "Grado"/"Grade" quedaba la posición por defecto y la ficha no mostraba el
    grado. `applyAvGradoLoose` (en los 3 puntos donde se mapea AV) busca también por
    cómo empieza el encabezado: grado*, grade*, calidad*, quality*.
  - `ofProdGrado(r)`: "Split" + "A" → **Split A**; si el grado ya dice "Split B", usa
    eso; si el producto es un calibre (38/42) el grado va en una pastilla "Grado A".
    Se usa en la ficha (`ofItemHtml`, sale de la línea gris de meta) y en la compacta
    (`ofCompactRow`, que antes no mostraba el grado).
- **4.34.0** — Empresas con pestañas Clientes / Suppliers + eliminar empresas.
  - `empSub` ('cli' | 'sup'), `setEmpSub`, `empSubTabsHtml`. `renderEmpresas`
    despacha a `renderSuppliers` si está en Suppliers.
  - **Hoja de suppliers**: `loadSuppliers` busca la pestaña llamada
    "Database suppliers" (o, si no, la primera cuyo nombre tenga supplier/proveedor
    y no sea Availability) → `supTab`. **No hay columnas fijas**: `supHeaders` =
    fila 1 y el formulario (`openSupModal`) se arma con esos encabezados, igual que
    la edición de la calculadora. La columna nombre se detecta con `SUP_NAME_HDR`
    (si no reconoce ninguna, usa la 1ra). Se carga en cada sincronización.
  - Lista de suppliers con búsqueda, ✏️ editar (PUT de la fila), + Agregar
    (append), duplicados bloqueados por `normHdr`. Abajo "Solo en Availability":
    proveedores de Availability que no están en la Database, con ➕ Pasar a
    Database (abre el alta con el nombre ya puesto).
  - `provNamesList` ahora suma los de la Database suppliers (Agenda y chips).
  - **Eliminar** (clientes: botón en el modal de edición → `deleteDbCompany`;
    suppliers: en su modal → `deleteSupplier`). `confirmarBorrado`: dos `confirm`
    + `prompt` donde hay que escribir "confirmar" (sin importar mayúsculas).
    Borra la fila con `deleteDimension`. En clientes se saca del caché, se corre
    `_sheetRow` de las filas de abajo y se llama `invalidateCliSt`.
  - Fix: `var(--bg1)` no existe (es `--bg`); lo usaban las tarjetas de eventos
    de la Agenda (4.28) y quedaban sin fondo.
- **4.33.0** — Agenda: la empresa tiene que ser real. Si elegiste Cliente o
  Proveedor, `saveAgendaEv` no guarda hasta que el nombre coincida con uno de la
  lista de ese tipo. `agevEmpresaReal` compara con `normHdr` (sin mayúsculas ni
  tildes) contra `agevIdx` y devuelve el nombre **tal cual figura en la planilla**,
  que es lo que se guarda. Campo vacío con tipo elegido tampoco guarda (hay que
  elegir o desmarcar el tipo). Aviso en vivo debajo del campo (`checkAgevEmpresa`,
  `#agev-emp-hint`: ✓ nombre / ✗ no existe). Cambiar de tipo limpia el campo.
  Un evento viejo con una empresa que ya no existe abre con ✗ y hay que corregirla
  para volver a guardarlo.
- **4.32.0** — Agenda: fecha con calendario, hora con reloj y empresa opcional.
  - `agev-fecha` es `<input type="date">` y `agev-hora` es `<input type="time">`
    (los dos también se pueden tipear). El date trabaja en AAAA-MM-DD:
    `dmyToIso`/`isoToDmy` convierten y en la planilla siempre queda DD/MM/YYYY.
    `normHora` pasa horas viejas ("15hs", "9.30") a HH:MM para el reloj.
  - La vista semanal compara con `parseDMY`+`fmtDMY`, así que un evento viejo
    escrito "25/9/2026" igual cae en su día.
  - Empresa opcional: primero chip 👤 Cliente / 📦 Proveedor (`setAgevTipo`,
    `agevTipo`), recién ahí se habilita un input con `<datalist>` (se puede elegir
    o escribir). La lista se arma una vez por cambio de tipo (`agevEmpresas`):
    clientes de Database (`COL.COMPANY`, si no `COL.CLIENT`), proveedores de
    Availability (`provNamesList`). Tocar el mismo chip otra vez lo desmarca.
  - Hoja Agenda pasa de 6 a 8 columnas: + `Tipo empresa`, `Empresa` (A:H). Si la
    hoja es vieja (6 encabezados), al guardar se reescribe la fila 1 con los 8
    (`agendaEvHdrOk`). La tarjeta del evento muestra la empresa.
  - Fix: no existía una clase `.hidden` global (solo `.modal-overlay.hidden` y
    `.ac-list.hidden`). Por eso el botón Eliminar salía en eventos nuevos y el
    input "Nuevo valor" de la calculadora (4.27) se veía siempre. Agregada
    `.hidden{display:none !important;}`.
- **4.31.0** — Aviso de "precio dudoso": celda de precio con más de un número
  (varios calibres con su precio, o un rango tipo `1780-1800`). `priceNum` usa solo
  el primero, así que ahora se avisa:
  - `priceAmbiguo(v)`: saca calibres (mismo patrón que `priceNum`) y da `true` si
    quedan 2+ números. `precioWarn(v)` devuelve el ⚠ con tooltip.
  - ⚠ al lado del precio en Demandas (compacta y ficha) y en Disponibilidades
    (compacta y ficha), y un banner arriba de la lista de Demandas con la cantidad.
  - Oportunidades: `computeOpps` agrega `dudoso`; banner arriba con la cantidad y,
    en cada tarjeta afectada, una línea con lo que dice la celda.
  - Al abrir ✏️ un pedido con precio dudoso sale un `alert` que lista los calibres.
  - Los formularios de la app ya son numéricos: esto entra solo si se escribe
    directo en la planilla.
  - El patrón de calibre va inline en `priceNum` y `priceAmbiguo` (no en una var
    global) porque los tests cargan las funciones sueltas.
- **4.30.0** — `priceNum`: el filtro de calibres era de 2 dígitos (`\d{2}/\d{2}`) y no
  sacaba `80/100` ni `100/120` (con `"80/100: 1820"` leía 80). Ahora es
  `\d{2,3}\s*[/-]\s*\d{2,3}`: 2 o 3 dígitos de cada lado, con barra o guion.
  Los precios tienen 4 dígitos, así que `1780/1800` o `1820 / 50/60` no se confunden.
- **4.29.0** — Fix precios millonarios en Oportunidades + Agenda detecta al usuario por mail.
  - `priceNum` ahora saca los calibres tipo `40/50` antes de leer el número y toma el
    primer número que queda. Antes `"40/50: 1.820"` se leía 40.501.820 (se pegaban
    los dígitos del calibre) y eso inflaba Oportunidades. Tests agregados en precios.js.
  - Scope nuevo `userinfo.email`: al conectar Google se lee el mail (`loadUserEmail`,
    `userEmail`). `personaDeEmail` mapea adol*→Adol, manu*→Manu, feli*→Feli; si no,
    usa la parte antes del @. `yoPersona()` se usa como persona por defecto en la
    Agenda y como "Usuario" en Descartes. Cada uno tiene que volver a conectar Google
    una vez (pide el permiso nuevo de mail).
- **4.28.0** — Calendario del equipo dentro de Agenda (ítem 4). Nuevo sub-tab
  "🗓 Calendario del equipo" al lado de "📋 Seguimientos" (`agendaSub`,
  `setAgendaSub`, `agendaSubTabsHtml`). Datos en una hoja nueva **"Agenda"**
  (se crea sola al guardar el primer evento, como Descartes): columnas Fecha,
  Hora, Persona, Título, Notas, Recordatorio (`AGEV_TAB`, `AGEV_HDR`, `AGEV`,
  `loadAgendaEv`, `ensureAgendaEvTab`, `saveAgendaEv`, `deleteAgendaEv`).
  - Vista semanal (próximos 7 días) con un "+" por día para cargar evento.
  - Persona por defecto al abrir el modal: `cfg.userName` (la config existente
    de "Descartes"); lista de personas = Adol/Feli/Manu + cualquier otro
    nombre ya usado (`agendaPersonasList`).
  - Filtro por persona (chips "Todos"/cada nombre) para ver el calendario de
    uno o de todos juntos.
  - Recordatorio es un checkbox (Sí/No en la planilla) que agrega 🔔 al
    evento; no dispara notificaciones push, es solo visual por ahora.
- **4.27.0** — Calculadora/Fletes: histórico + fecha automática + desplegables.
  - `saveCalcRow` ya NO pisa la fila al "editar": siempre hace `calcAppendRow`
    (fila nueva al final), y completa la columna Fecha con hoy (`fmtDMY`)
    automáticamente — la fila vieja queda de histórico en la planilla.
  - `fobRowFor`/`fleteRowFor`/`adicGroups` ahora recorren de atrás para
    adelante (o reemplazan por la última coincidencia), así la fila más nueva
    es la que gana en el cálculo, no la más vieja.
  - Agregado `FECHA` a `ADI_SPEC` (Adicionales no la tenía).
  - En el modal "Editar tablas de precios" (`openCalcRow`), todos los campos
    pasan a ser desplegables con los valores ya cargados en esa columna
    (+ opción "Nuevo valor..." con texto libre), **excepto** la columna de
    precio de cada tabla (FOB.PRECIO / FLE.VALOR / ADI.VALOR) que sigue
    siendo texto libre, y la columna Fecha que ya no se muestra (es automática).
- **4.26.0** — Chips de proveedores ofrecidos en Demandas/Ofertas a clientes.
  Nueva columna agregada en Follow up ("Proveedores ofrecidos"), formato
  compacto `Nombre:estado||Nombre2:estado2` (`FU.CHIPS`, `applyFuChipsStrict`,
  `parseChips`/`serializeChips`). Desde la ficha (👥 + Gestionar proveedores) se
  agrega un proveedor (autocompleta con los de Availability) y cada chip tiene
  3 estados clickeables: Pendiente (amarillo) / Rechazado (rojo) / Interesado
  (verde, antes "Cerrado"). Se guarda en todas las filas del pedido (mismo patrón que la nota).
  La vista compacta muestra un contador 👥N si el pedido tiene chips cargados.
  Como CROP/CLASE: sin la columna en la hoja, queda deshabilitado (avisa).
- **4.25.0** — Dos fixes/features en Demandas:
  1. **Bug de toneladas millonarias**: `groupOf`/lista de Demandas agrupaban
     pedidos solo por `cliente+fecha+puerto+país+incoterm`; con esos campos
     vacíos (carga rápida), pedidos DISTINTOS del mismo cliente colisionaban en
     la misma clave y se mezclaban — de ahí toneladas infladas en la vista
     compacta/Oportunidades y ficha vacía (mostraba la primera fila del grupo
     mezclado). Fix: solo se agrupan filas **contiguas** en la hoja con la
     misma clave (los calibres de un pedido se cargan uno debajo del otro), y
     una fila sin cliente nunca se mezcla con otras.
  2. **Nuevo estado "Consulta de precios"**: agregado a `SEMAFORO`, ubicado
     entre Inactivo y En conversación. `semaforoOf` ahora busca por valor
     (`semByVal`) en vez de por índice fijo, para poder reordenar el array sin
     romper nada.
- **4.24.0** — Texto del pedido (`generarPedido`) refleja el **precio que ya nos
  pasó el cliente** (columna Price de Follow up) en vez de decir siempre "A cotizar".
  Sin precio → "Precio: A cotizar"; un solo precio → "Precio: X USD/Tn"; precios
  distintos por calibre → cada línea Calibre muestra `@ X USD/Tn` y el resumen dice
  "según calibre (ver detalle arriba)".
- **4.23.0** — Botón ⇄ en cada pedido (compacta y ficha) para **mover** entre
  Demandas y Ofertas a clientes (`moverClase`): cambia la columna Clase en todas
  las filas del pedido vía `updateFuCell`, actualiza caché y re-renderiza.
  Reversible. Pide la columna Clase; confirma antes de mover.
- **4.22.0** — Nueva sección **Ofertas a clientes** (lo que ofrecemos nosotros),
  separada de Demandas (pedidos del cliente). NO es hoja nueva: una columna
  **Clase** (Demanda / Oferta a cliente) en Follow up, resuelta estricta
  (`applyFuClaseStrict`, `claseDe`, `activeClase`). Reusa TODO el motor de
  Demandas (form, semáforo, embarque, filtros); `renderDemandas`/`List`/filtros
  y la sección se dispatchan con `view==='ofcli'`. Sin la columna, todo cae en
  "demanda". Oportunidades cruza ambas clases (ya usaba `fuRows`) y marca las que
  vienen de una Oferta a cliente.
- **4.21.0** — La sección "Ofertas" pasa a llamarse **Disponibilidades** (labels
  visibles; la key interna sigue siendo `ofertas`/AV/availRows). **Fix**: `sumTn`
  usaba `parseFloat` ingenuo y leía "3.000" (miles) como 3; ahora pasa por
  `priceNum`.
- **4.20.0** — Compacta estilo lista (Ofertas y Demandas): cada exportador es un
  bloque con borde + banda accent y renglones finos separados por hairline
  (`.ofcgroup`, `.clist-boxed`), filas ~31px. **Fix**: el `s/precio` usaba la
  clase `empty`, que choca con `.empty{padding:60px 24px}` del estado vacío y
  estiraba cada fila a ~150px; renombrado a `.np` (ver Trampas).
- **4.19.0** — Exportador (proveedor) más notorio en Ofertas: banda con fondo
  accent, borde y label "Exportador" arriba de cada ficha (`ofg-head`), y header
  del grupo compacto con banda accent y borde izquierdo.
- **4.18.0** — Vista compacta más densa (menos padding/fuente, `.crow`) en Ofertas
  y Demandas. Sub-fila de Ofertas al set "Media" (calibre · tipo · tns · precio ·
  origen); estado + fecha quedan en el `title` (tooltip) en vez de ocupar columna.
- **4.17.0** — Ofertas: la vista **compacta** también agrupa por proveedor
  (`ofCompactGroup`): header del proveedor + sub-filas por disponibilidad
  (calibre · tipo · tns · precio · origen · estado · fecha).
- **4.16.0** — Ofertas: ficha agrupada **por proveedor** (`ofGroupKey`/`ofGroupCard`/
  `ofItemHtml`), una disponibilidad por ítem con calibre/tipo/precio/estado;
  comentario por disponibilidad (reusa AV.OBS, modal `ofnota`); "sin precio"
  minimalista; filtros por calibre y tipo. Demandas: type completo al lado del
  calibre en compacta, badge/chip **Birdfood** (`isBirdfood`), filtros por tipo y
  por **país de la empresa** (`countryOfCustomer`, cruza Database con matcheo
  tolerante como el estado).
- **4.15.0** — Embarque en el pedido y la ficha con mes en 3 letras español
  (`DIC 26 - FEB 27`) en vez de MM/AA. En Demandas, el incoterm muestra el puerto
  cuando es CFR/CIF (`incoWithPort`) y el campo Destino pasa a mostrar solo el país.
- **4.14.0** — Contador de oportunidades vivas en el nav y el tabbar (verde si
  alguna conviene), para que el panel se anuncie solo. Precio por calibre más
  explícito al cargar la demanda. Precio de la fila compacta de Demandas movido
  a la derecha, minimalista (sin fondo). Pastillas/columnas de precio más
  grandes en fichas de Demandas y Availability.
- **4.13.0** — Columna Price en Availability. Precio más visible. Panel
  Oportunidades con descartes compartidos.
- **4.12.0** — Sin estado al fondo del orden; vista compacta por defecto;
  eliminar desde la compacta; demanda nueva en "En conversación".
- **4.11.0** — Shipment MM/AA; comentarios extras como apartado; 📄 en compacta.
- **4.10.0** — Filtro por estado del cliente en Demandas.
- **4.9.0** — Calculadora de cotizaciones.
- **4.4.0** — Blindaje por encabezado, multi-calibre, semáforo, deshacer, gate.
