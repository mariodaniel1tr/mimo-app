// Mimo · Gestión — app estática (GitHub Pages). Los datos viven en el repo PRIVADO mimo-datos.
// El token de GitHub se guarda cifrado con la contraseña (AES-GCM + PBKDF2) en acceso.json.
(() => {
'use strict';
const CFG = { owner: 'mariodaniel1tr', repoDatos: 'mimo-datos', archivo: 'datos.json', repoApp: 'mimo-app', acceso: 'acceso.json', iter: 600000 };
const API = (() => { try { return localStorage.getItem('mimo_api') || 'https://api.github.com'; } catch { return 'https://api.github.com'; } })();
const $ = (s, c = document) => c.querySelector(s);
const app = $('#app');

// ---------- formato ----------
const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (n, d = 0) => Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: d, maximumFractionDigits: d });
const plata = n => { n = +n || 0; const d = Math.abs(n) < 100 && Math.abs(n - Math.round(n)) > .001 ? 2 : 0; return (n < 0 ? '-$' : '$') + nf(Math.abs(n), d); };
const num = n => { n = +n || 0; return Math.abs(n - Math.round(n)) > .001 ? nf(n, 2).replace(/,?0+$/, '') : nf(n); };
const pct = n => n == null ? '—' : nf(n) + '%';
const fecha = f => f ? f.split('-').reverse().map((x, i) => i === 2 ? x.slice(2) : x).join('/') : '—';
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dec = s => { s = String(s ?? '').trim(); if (!s) return 0;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return parseFloat(s) || 0; };
const masDias = (f, n) => { const [y, m, d] = f.split('-').map(Number); const x = new Date(y, m - 1, d + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const toast = (t, ms = 2600) => { const e = $('#toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, ms); };

// ---------- cifrado ----------
const b64 = buf => { let s = ''; const b = new Uint8Array(buf); for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function clave(pass, salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function cifrar(pass, texto) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await clave(pass, salt, CFG.iter), new TextEncoder().encode(texto));
  return { v: 1, iter: CFG.iter, salt: b64(salt), iv: b64(iv), ct: b64(ct) };
}
async function descifrar(pass, o) {
  const k = await clave(pass, unb64(o.salt), o.iter);
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, k, unb64(o.ct)));
}
async function hashClave(pass, saltB64, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: unb64(saltB64), iterations: iter, hash: 'SHA-256' }, base, 256));
}

// ---------- GitHub ----------
let TOKEN = null, SHA = null, D = null;
const utf8b64 = s => b64(new TextEncoder().encode(s));
const b64utf8 = s => new TextDecoder().decode(unb64(s.replace(/\n/g, '')));
async function gh(path, opt = {}) {
  const r = await fetch(API + path, { cache: 'no-store', ...opt, headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + TOKEN, 'X-GitHub-Api-Version': '2022-11-28', ...(opt.headers || {}) } });
  if (!r.ok) { const e = new Error('GitHub ' + r.status); e.status = r.status; try { e.body = await r.json(); } catch {} throw e; }
  return r.status === 204 ? null : r.json();
}
async function leerDatos() {
  const r = await gh(`/repos/${CFG.owner}/${CFG.repoDatos}/contents/${CFG.archivo}?t=${Date.now()}`);
  SHA = r.sha; const d = JSON.parse(b64utf8(r.content));
  if (!d.pagos) { d.pagos = []; d.pedidos.forEach(p => { if (+p.cobrado) d.pagos.push({ id: sigId(d, 'pagos'), pedido_id: p.id, fecha: p.fecha, monto: +p.cobrado, nota: 'Cobrado antes' }); }); }
  return d;
}
let cola = Promise.resolve();
function guardar(mensaje, cambio) {
  // cambio(d) modifica los datos. Si otro dispositivo guardó antes, se recarga y se aplica de nuevo.
  cola = cola.then(async () => {
    estado('guardando');
    for (let intento = 0; intento < 3; intento++) {
      const copia = structuredClone(D);
      const res = cambio(copia);
      copia.actualizado = new Date().toISOString();
      try {
        const r = await gh(`/repos/${CFG.owner}/${CFG.repoDatos}/contents/${CFG.archivo}`, { method: 'PUT',
          body: JSON.stringify({ message: mensaje, content: utf8b64(JSON.stringify(copia, null, 1)), sha: SHA }) });
        SHA = r.content.sha; D = copia; estado('ok'); render(); return res;
      } catch (e) {
        if (e.status === 409 || e.status === 422) { D = await leerDatos(); continue; }
        estado('error'); toast('No se pudo guardar (' + (e.status || 'sin conexión') + '). Probá de nuevo.', 5000); throw e;
      }
    }
    estado('error'); toast('Conflicto al guardar. Recargá la página.', 5000);
  });
  return cola;
}
function estado(s) { document.querySelectorAll('.estado').forEach(e => { e.className = 'estado ' + s; e.textContent = { guardando: 'Guardando…', ok: 'Guardado', error: 'Sin guardar' }[s] || ''; }); }

// ---------- reglas del negocio ----------
const ESTADOS = { presupuesto: 'Presupuesto', confirmado: 'Confirmado', en_produccion: 'En producción', listo: 'Listo', entregado: 'Entregado', cancelado: 'Cancelado' };
const CONSUMEN = ['en_produccion', 'listo', 'entregado'];
const TIPOS = { insumo: 'Insumo (suma stock)', equipo: 'Equipo / inversión', servicio: 'Servicio / tercerizado', otro: 'Otro gasto' };
const sigId = (d, t) => (d[t] || []).reduce((m, r) => Math.max(m, r.id), 0) + 1;
const por = (d, t, id) => (d[t] || []).find(r => r.id == id);

function moverStock(d, insumo_id, cant, motivo, ref_tipo = null, ref_id = null, f = null) {
  d.movimientos.push({ id: sigId(d, 'movimientos'), fecha: f || hoy(), insumo_id: +insumo_id, cantidad: cant, motivo, ref_tipo, ref_id });
  const i = por(d, 'insumos', insumo_id); if (i) i.stock = (+i.stock || 0) + cant;
}
function registrarCompra(d, c) {
  const id = sigId(d, 'compras'); const u = (c.paquetes || 1) * (c.unidades_por_paquete || 1);
  d.compras.push({ id, ...c });
  if (c.insumo_id) {
    if (c.tipo === 'insumo' || c.tipo === 'servicio') moverStock(d, c.insumo_id, u, 'Compra: ' + c.descripcion, 'compra', id, c.fecha);
    if (u > 0 && c.total > 0) { const i = por(d, 'insumos', c.insumo_id); i.costo_unitario = (c.total + (c.envio || 0)) / u; i.costo_estimado = 0; }
  }
  refrescarCostos(d);
}
function quitarMovs(d, tipo, id) {
  d.movimientos.filter(m => m.ref_tipo === tipo && m.ref_id == id).forEach(m => { const i = por(d, 'insumos', m.insumo_id); if (i) i.stock -= m.cantidad; });
  d.movimientos = d.movimientos.filter(m => !(m.ref_tipo === tipo && m.ref_id == id));
}
function costo(d, pid) {
  const p = por(d, 'productos', pid) || {};
  const lineas = d.recetas.filter(r => r.producto_id == pid).map(r => { const i = por(d, 'insumos', r.insumo_id) || {}; return { ...r, i, sub: r.cantidad * (i.costo_unitario || 0) }; })
    .sort((a, b) => (a.i.categoria || '').localeCompare(b.i.categoria || '') || (a.i.nombre || '').localeCompare(b.i.nombre || ''));
  const sub = lineas.reduce((s, l) => s + l.sub, 0), merma = sub * (+p.merma_pct || 0) / 100;
  return { lineas, sub, merma, total: sub + merma, faltan: lineas.filter(l => !(l.i.costo_unitario > 0)).length, estimado: lineas.some(l => l.i.costo_estimado || !(l.i.costo_unitario > 0)) };
}
const ganancia = (precio, c) => c > 0 ? (precio - c) / c * 100 : null;
const precioEscala = (p, n) => n >= 3 ? p.precio_3 : n == 2 ? p.precio_2 : p.precio_1;
const items = (d, pid) => d.items.filter(i => i.pedido_id == pid);
const pagos = (d, pid) => (d.pagos || []).filter(x => x.pedido_id == pid).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id);
const cobrado = (d, pid) => pagos(d, pid).reduce((s, x) => s + x.monto, 0);
function totales(d, pid) { const it = items(d, pid); return { venta: it.reduce((s, i) => s + i.cantidad * i.precio_unitario, 0), costo: it.reduce((s, i) => s + i.cantidad * i.costo_unitario, 0), u: it.reduce((s, i) => s + +i.cantidad, 0) }; }
function necesita(d, pid) {
  const m = {}; items(d, pid).forEach(it => d.recetas.filter(r => r.producto_id == it.producto_id).forEach(r => m[r.insumo_id] = (m[r.insumo_id] || 0) + r.cantidad * it.cantidad));
  return Object.entries(m).map(([id, n]) => ({ i: por(d, 'insumos', id), n })).filter(x => x.i).sort((a, b) => a.i.nombre.localeCompare(b.i.nombre));
}
function descontar(d, pid) { const p = por(d, 'pedidos', pid); if (!p || p.stock_descontado) return; necesita(d, pid).filter(x => !sinControl(x.i)).forEach(x => moverStock(d, x.i.id, -x.n, 'Pedido #' + pid, 'pedido', +pid)); p.stock_descontado = 1; }
function devolver(d, pid) { quitarMovs(d, 'pedido', pid); const p = por(d, 'pedidos', pid); if (p) p.stock_descontado = 0; }
function reDescontar(d, pid) { const p = por(d, 'pedidos', pid); if (p && p.stock_descontado) { devolver(d, pid); descontar(d, pid); } }
function refrescarCostos(d) {
  const abiertos = new Set(d.pedidos.filter(p => !['entregado', 'cancelado'].includes(p.estado)).map(p => p.id));
  d.items.forEach(it => { if (abiertos.has(it.pedido_id)) it.costo_unitario = costo(d, it.producto_id).total; });
}
const sinControl = i => i.controla_stock === 0;
const bajo = i => !sinControl(i) && ((i.stock_minimo > 0 && i.stock <= i.stock_minimo) || i.stock < 0);
const faltanPrecios = d => d.productos.filter(p => p.activo).some(p => costo(d, p.id).faltan);

// ---------- vistas ----------
const ICON = {
  inicio: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  pedidos: '<path d="M4 7l8-4 8 4v10l-8 4-8-4z"/><path d="M4 7l8 4 8-4M12 11v10"/>',
  compras: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  stock: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  insumos: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  clientes: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  proveedores: '<path d="M2 7h12v10H2zM14 10h4l4 4v3h-8z"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>',
  recargar: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  salir: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  costos: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6v2M12 16v2"/>',
};
const MENU = [['inicio', 'Inicio'], ['pedidos', 'Pedidos'], ['compras', 'Compras'], ['stock', 'Stock'], ['costos', 'Costos'], ['insumos', 'Insumos'], ['clientes', 'Clientes'], ['proveedores', 'Proveedores']];
const opciones = (filas, sel, vacio = '', campo = 'nombre') => (vacio ? `<option value="">${h(vacio)}</option>` : '') + filas.map(f => `<option value="${f.id}"${f.id == sel ? ' selected' : ''}>${h(f[campo])}</option>`).join('');
const tok = (a, extra = '') => `data-accion="${a}" ${extra}`;

function marco(actual, cuerpo) {
  const base = ruta()[0];
  const it = (k, n, attr = `href="#${k}"`, tag = 'a') => `<${tag} ${attr} class="${k === base ? 'activo' : ''}" title="${n}"><svg viewBox="0 0 24 24">${ICON[k]}</svg><span>${n}</span></${tag}>`;
  return `<aside class="lateral">
    <div class="lat-cab"><a href="#inicio" class="marca"><span class="m-larga"><img src="logo.svg" alt="mimo" class="logo"><span class="g">· Gestión</span></span><img src="logo-m.svg" alt="mimo" class="m-corta"></a>
      <button class="plegar" data-click="plegar" aria-label="Achicar o expandir menú"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg></button></div>
    <nav>${MENU.map(([k, n]) => it(k, n)).join('')}</nav>
    <nav class="lat-pie">${it('ajustes', 'Ajustes')}${it('recargar', 'Recargar datos', 'data-click="recargar"', 'button')}${it('salir', 'Salir', 'data-click="salir"', 'button')}</nav>
  </aside>
  <div class="velo" data-click="cerrarMenu"></div>
  <header class="top-cel"><button class="abrir" data-click="abrirMenu" aria-label="Menú"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
    <a href="#inicio" class="marca"><img src="logo.svg" alt="mimo" class="logo"><span class="g">· Gestión</span></a><span class="estado"></span></header>
  <div class="contenido"><div class="barra-estado"><span class="estado"></span></div><main>${cuerpo}</main></div>`;
}

const V = {};
V.inicio = d => {
  const validos = d.pedidos.filter(p => !['cancelado', 'presupuesto'].includes(p.estado));
  const t = validos.reduce((a, p) => { const x = totales(d, p.id); a.v += x.venta; a.c += x.costo; a.u += x.u; a.cob += cobrado(d, p.id); return a; }, { v: 0, c: 0, u: 0, cob: 0 });
  const inv = d.compras.reduce((s, c) => s + c.total + (c.envio || 0), 0), eq = d.compras.filter(c => c.tipo === 'equipo').reduce((s, c) => s + c.total + (c.envio || 0), 0);
  const gan = t.v - t.c, falt = faltanPrecios(d);
  const abiertos = d.pedidos.filter(p => !['entregado', 'cancelado'].includes(p.estado)).sort((a, b) => (a.fecha_entrega || '9999').localeCompare(b.fecha_entrega || '9999'));
  const bajos = d.insumos.filter(i => i.activo && bajo(i));
  const sinPrecio = d.insumos.filter(i => i.activo && (i.costo_estimado || !(i.costo_unitario > 0)));
  return `<h1>Resumen</h1>
  <div class="kpis">
    <div class="kpi"><small>Ventas en pedidos</small><b>${plata(t.v)}</b><span>${num(t.u)} agendas</span></div>
    <div class="kpi destacado"><small>Ganancia estimada</small><b>${plata(gan)}</b><span>${falt ? 'faltan precios de insumos' : pct(ganancia(t.v, t.c)) + ' sobre costo'}</span></div>
    <div class="kpi"><small>Por cobrar</small><b>${plata(t.v - t.cob)}</b><span>cobrado ${plata(t.cob)}</span></div>
    <div class="kpi"><small>Invertido en compras</small><b>${plata(inv)}</b><span>equipos ${plata(eq)}</span></div>
  </div>
  ${eq > 0 ? `<div class="caja"><h2>Recupero de la inversión en equipos <small style="margin-left:auto">${pct(Math.max(0, Math.min(100, gan / eq * 100)))}</small></h2><div class="barra"><i style="width:${Math.max(0, Math.min(100, gan / eq * 100))}%"></i></div><small>${plata(Math.max(0, gan))} de ${plata(eq)} con la ganancia de los pedidos.</small></div>` : ''}
  <div class="dos">
    <div class="caja"><h2>Pedidos en curso <a class="btn sec chico" href="#pedidos-nuevo">Nuevo</a></h2><div class="lista">
      ${abiertos.map(p => { const x = totales(d, p.id); return `<a class="fila" href="#pedido-${p.id}"><div><b>${h(por(d, 'clientes', p.cliente_id)?.nombre)}</b><small>${num(x.u)} u · entrega ${fecha(p.fecha_entrega)}</small></div><div class="der"><span>${plata(x.venta)}</span><span class="etq ${p.estado}">${ESTADOS[p.estado]}</span></div></a>`; }).join('') || '<p class="vacio">No hay pedidos abiertos.</p>'}
    </div></div>
    <div class="caja"><h2>Stock bajo <a class="link" style="margin-left:auto" href="#stock">Ver stock</a></h2><div class="lista">
      ${bajos.map(i => `<a class="fila" href="#stock-${i.id}"><div>${h(i.nombre)}</div><div class="der mal">${num(i.stock)} ${h(i.unidad)}<small>mín. ${num(i.stock_minimo)}</small></div></a>`).join('') || '<p class="vacio">Todo en orden.</p>'}
    </div></div>
  </div>
  <div class="caja"><h2>Costo y ganancia por agenda</h2><div class="scroll"><table>
    <thead><tr><th>Producto</th><th class="n">Costo</th><th class="n">1 u</th><th class="n">2 u c/u</th><th class="n">3+ c/u</th></tr></thead><tbody>
    ${d.productos.filter(p => p.activo).map(p => { const c = costo(d, p.id); return `<tr><td><a href="#costos-${p.id}">${h(p.nombre)}</a>${c.faltan ? `<small class="mal">faltan ${c.faltan} precios</small>` : ''}</td><td class="n"><b>${plata(c.total)}</b></td>${['precio_1', 'precio_2', 'precio_3'].map(k => `<td class="n">${plata(p[k])}<small class="bien">${pct(ganancia(p[k], c.total))}</small></td>`).join('')}</tr>`; }).join('')}
    </tbody></table></div><small>Ganancia calculada sobre el costo.</small></div>
  ${sinPrecio.length ? `<div class="caja aviso"><h2>Falta el precio real de ${sinPrecio.length} insumos</h2><small>Al cargar la compra en <a href="#compras-nuevo">Compras</a> el costo se actualiza solo.</small>
    <div class="lista">${sinPrecio.map(i => `<a class="fila" href="#insumo-${i.id}"><div>${h(i.nombre)}</div><div class="der tenue">${plata(i.costo_unitario)}/${h(i.unidad)}</div></a>`).join('')}</div></div>` : ''}`;
};

V.compras = (d, abrir) => {
  const comp = [...d.compras].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
  const tot = comp.reduce((s, c) => s + c.total + (c.envio || 0), 0);
  const tipos = {}; comp.forEach(c => tipos[c.tipo] = (tipos[c.tipo] || 0) + c.total + (c.envio || 0));
  const ins = [...d.insumos].filter(i => i.activo).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const cats = [...new Set(d.insumos.map(i => i.categoria))];
  return `<h1>Compras</h1>
  <div class="kpis"><div class="kpi"><small>Total invertido</small><b>${plata(tot)}</b><span>${comp.length} compras</span></div>
   ${Object.entries(tipos).map(([k, v]) => `<div class="kpi"><small>${TIPOS[k].split(' (')[0]}</small><b>${plata(v)}</b></div>`).join('')}</div>
  <details class="caja form" ${abrir ? 'open' : ''}><summary>Cargar compra</summary>
  <form class="grid" ${tok('compra')} data-calc>
    <label>Fecha<input type="date" name="fecha" value="${hoy()}" required></label>
    <label>Tipo<select name="tipo">${Object.entries(TIPOS).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
    <label class="ancho">Insumo<select name="insumo_id">${opciones(ins, '', '— Ninguno / nuevo —')}</select></label>
    <div class="ancho nuevo" data-nuevo><label>Insumo nuevo<input name="insumo_nuevo" placeholder="Ej.: Caja kraft A5"></label>
      <label>Unidad<input name="unidad_nueva" placeholder="unidad, hoja…"></label><label>Categoría<input name="categoria_nueva" list="cats"></label></div>
    <label class="ancho">Descripción<input name="descripcion" placeholder="Ej.: Anillos 22 mm x50"></label>
    <label>Paquetes<input name="paquetes" inputmode="decimal" value="1"></label>
    <label>Unidades por paquete<input name="unidades_por_paquete" inputmode="decimal" value="1"></label>
    <label>Total pagado $<input name="total" inputmode="decimal" required></label>
    <label>Envío $<input name="envio" inputmode="decimal"></label>
    <label>Proveedor<select name="proveedor_id">${opciones(d.proveedores, '', '—')}</select></label>
    <label>o proveedor nuevo<input name="proveedor_nuevo"></label>
    <label class="ancho">Notas<input name="notas"></label>
    <p class="ancho resumen" data-resumen></p>
    <button class="btn ancho">Guardar compra</button>
  </form><datalist id="cats">${cats.map(c => `<option value="${h(c)}">`).join('')}</datalist></details>
  <div class="caja"><h2>Historial</h2><div class="lista">
  ${comp.map(c => { const u = c.paquetes * c.unidades_por_paquete, i = por(d, 'insumos', c.insumo_id); return `<div class="fila"><div><b>${h(c.descripcion)}</b>
    <small>${fecha(c.fecha)} · ${h(por(d, 'proveedores', c.proveedor_id)?.nombre || 'sin proveedor')} · ${TIPOS[c.tipo]?.split(' (')[0] || c.tipo}</small>
    ${i ? `<small>+${num(u)} ${h(i.unidad)} → ${plata((c.total + (c.envio || 0)) / (u || 1))} c/u</small>` : ''}${c.notas ? `<small>${h(c.notas)}</small>` : ''}</div>
    <div class="der"><b>${plata(c.total + (c.envio || 0))}</b><button class="x" data-click="borrarCompra" data-id="${c.id}" title="Borrar">✕</button></div></div>`; }).join('') || '<p class="vacio">Sin compras.</p>'}
  </div></div>`;
};

V.stock = (d, id) => {
  const ins = d.insumos.filter(i => i.activo).sort((a, b) => (a.categoria || '').localeCompare(b.categoria || '') || a.nombre.localeCompare(b.nombre));
  const valor = ins.reduce((s, i) => s + Math.max(0, i.stock) * i.costo_unitario, 0);
  const ver = id && por(d, 'insumos', id);
  const alc = d.productos.filter(p => p.activo).map(p => { let n = null, lim = ''; d.recetas.filter(r => r.producto_id == p.id && r.cantidad > 0).forEach(r => { const i = por(d, 'insumos', r.insumo_id); if (sinControl(i)) return; const k = Math.floor(Math.max(0, i.stock) / r.cantidad); if (n === null || k < n) { n = k; lim = i.nombre; } }); return { p, n: n ?? 0, lim }; });
  let cat = null;
  return `<h1>Stock</h1>
  <div class="kpis"><div class="kpi"><small>Valor del stock</small><b>${plata(valor)}</b><span>a costo</span></div><div class="kpi"><small>Con stock bajo</small><b class="${ins.some(bajo) ? 'mal' : ''}">${ins.filter(bajo).length}</b><span>insumos</span></div></div>
  ${ver ? `<div class="caja"><h2>${h(ver.nombre)} · ${num(ver.stock)} ${h(ver.unidad)} <a class="link" style="margin-left:auto" href="#stock">Cerrar</a></h2>
    <form class="grid" ${tok('stock', `data-id="${ver.id}"`)}>
      <label>Qué pasó<select name="modo"><option value="contar">Conté y hay…</option><option value="restar">Usé / se rompió</option><option value="sumar">Entró (sin compra)</option></select></label>
      <label>Cantidad<input name="cantidad" inputmode="decimal" required></label>
      <label class="ancho">Motivo<input name="motivo" placeholder="Ej.: agenda de prueba"></label><button class="btn ancho">Actualizar</button></form>
    <h3>Movimientos</h3><div class="lista">${d.movimientos.filter(m => m.insumo_id == ver.id).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id).slice(0, 60).map(m => `<div class="fila"><div>${h(m.motivo)}<small>${fecha(m.fecha)}</small></div><div class="der ${m.cantidad < 0 ? 'mal' : 'bien'}">${m.cantidad > 0 ? '+' : ''}${num(m.cantidad)}</div></div>`).join('') || '<p class="vacio">Sin movimientos.</p>'}</div></div>` : ''}
  <div class="caja"><h2>¿Cuántas puedo armar con lo que hay?</h2><div class="lista">${alc.map(a => `<div class="fila"><div><b>${h(a.p.nombre)}</b>${a.lim ? `<small>limita: ${h(a.lim)}</small>` : ''}</div><div class="der grande">${num(a.n)}</div></div>`).join('')}</div></div>
  ${ins.map(i => { const head = i.categoria !== cat ? `${cat !== null ? '</div></div>' : ''}<div class="caja"><h2>${h(cat = i.categoria)}</h2><div class="lista">` : '';
    return head + `<a class="fila" href="#stock-${i.id}"><div><b>${h(i.nombre)}</b><small>mínimo ${num(i.stock_minimo)}</small></div><div class="der ${bajo(i) ? 'mal' : ''}">${sinControl(i) ? '<small>sin control de stock</small>' : `<b>${num(i.stock)}</b><small>${h(i.unidad)}</small>`}</div></a>`; }).join('')}${cat !== null ? '</div></div>' : ''}`;
};

V.costos = (d, id) => {
  const prods = [...d.productos].sort((a, b) => b.activo - a.activo || a.nombre.localeCompare(b.nombre));
  const p = id === 'nuevo' ? null : por(d, 'productos', id) || prods[0];
  const ins = [...d.insumos].filter(i => i.activo).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const e = p || { id: '', nombre: '', linea: '', hojas: 97, merma_pct: 5, precio_1: 45000, precio_2: 40000, precio_3: 36000, notas: '', activo: 1 };
  let cuerpo = '';
  if (p) { const c = costo(d, p.id);
    cuerpo = `<div class="kpis"><div class="kpi destacado"><small>Costo por unidad</small><b>${plata(c.total)}</b><span class="${c.faltan ? 'mal' : ''}">${c.faltan ? `faltan ${c.faltan} precios` : c.estimado ? 'con valores estimados' : 'precios reales'}</span></div>
      ${[['1 unidad', 'precio_1'], ['Llevando 2', 'precio_2'], ['Llevando 3+', 'precio_3']].map(([n, k]) => `<div class="kpi"><small>${n} · ${plata(p[k])} c/u</small><b>${plata(p[k] - c.total)}</b><span>ganancia · ${pct(ganancia(p[k], c.total))}</span></div>`).join('')}</div>
    <div class="caja"><h2>Qué lleva una ${h(p.nombre)}</h2><div class="scroll"><table><thead><tr><th>Insumo</th><th class="n">Cant.</th><th class="n solo-ancho">$ unidad</th><th class="n">Subtotal</th><th></th></tr></thead><tbody>
      ${c.lineas.map(l => `<tr><td>${h(l.i.nombre)} ${l.i.costo_estimado || !(l.i.costo_unitario > 0) ? '<span class="est">estimado</span>' : ''}<small>${plata(l.i.costo_unitario)}/${h(l.i.unidad)}${l.notas ? ' · ' + h(l.notas) : ''}</small></td>
        <td class="n"><input class="mini" inputmode="decimal" value="${num(l.cantidad)}" data-cambio="receta" data-id="${l.id}"></td><td class="n solo-ancho">${plata(l.i.costo_unitario)}</td><td class="n">${plata(l.sub)}</td>
        <td><button class="x" data-click="quitarReceta" data-id="${l.id}">✕</button></td></tr>`).join('')}
      <tr><td colspan="2" class="tenue">Merma ${num(p.merma_pct)}%</td><td class="solo-ancho"></td><td class="n tenue">${plata(c.merma)}</td><td></td></tr>
      <tr class="total"><td colspan="2">Costo total</td><td class="solo-ancho"></td><td class="n">${plata(c.total)}</td><td></td></tr></tbody></table></div>
      <form class="grid" style="margin-top:12px" ${tok('receta', `data-id="${p.id}"`)}><label class="ancho">Agregar insumo<select name="insumo_id" required>${opciones(ins, '', '— Elegí —')}</select></label>
        <label>Cantidad por agenda<input name="cantidad" inputmode="decimal" required></label><label>Nota<input name="notas"></label><button class="btn sec ancho">Agregar</button></form></div>`; }
  return `<h1>Costo por agenda</h1>
  <div class="chips">${prods.map(x => `<a class="chip ${p && x.id == p.id ? 'activo' : ''}" href="#costos-${x.id}">${h(x.nombre)}</a>`).join('')}<a class="chip" href="#costos-nuevo">+ Producto</a></div>
  ${cuerpo}
  <details class="caja form" ${p ? '' : 'open'}><summary>${p ? 'Datos y precios del producto' : 'Nuevo producto'}</summary>
  <form class="grid" ${tok('producto', `data-id="${e.id}"`)}>
    <label class="ancho">Nombre<input name="nombre" value="${h(e.nombre)}" required></label>
    <label>Línea<input name="linea" value="${h(e.linea)}"></label><label>Hojas (1 hoja = 2 páginas)<input name="hojas" inputmode="numeric" value="${h(e.hojas)}"></label>
    <label>Merma %<input name="merma_pct" inputmode="decimal" value="${num(e.merma_pct)}"></label>
    <label>Precio 1 u<input name="precio_1" inputmode="decimal" value="${num(e.precio_1)}"></label><label>Precio c/u llevando 2<input name="precio_2" inputmode="decimal" value="${num(e.precio_2)}"></label>
    <label>Precio c/u llevando 3+<input name="precio_3" inputmode="decimal" value="${num(e.precio_3)}"></label>
    ${p ? '' : `<label class="ancho">Copiar receta de<select name="copiar">${opciones(prods, '', '— No copiar —')}</select></label>`}
    <label class="check"><input type="checkbox" name="activo" ${e.activo ? 'checked' : ''}> Activo</label>
    <label class="ancho">Notas<textarea name="notas" rows="2">${h(e.notas)}</textarea></label><button class="btn ancho">Guardar</button></form></details>`;
};

V.pedidos = (d, arg) => {
  const prods = d.productos.filter(p => p.activo);
  if (arg && arg !== 'nuevo' && !['todos', 'entregados'].includes(arg)) return V.pedido(d, arg);
  const filtro = ['todos', 'entregados'].includes(arg) ? arg : 'curso';
  const lista = d.pedidos.filter(p => filtro === 'todos' || (filtro === 'entregados' ? p.estado === 'entregado' : !['entregado', 'cancelado'].includes(p.estado)))
    .sort((a, b) => (a.fecha_entrega || '9999').localeCompare(b.fecha_entrega || '9999') || b.id - a.id);
  return `<h1>Pedidos</h1>
  <div class="chips">${[['pedidos', 'En curso', 'curso'], ['pedidos-entregados', 'Entregados', 'entregados'], ['pedidos-todos', 'Todos', 'todos']].map(([hr, n, k]) => `<a class="chip ${filtro === k ? 'activo' : ''}" href="#${hr}">${n}</a>`).join('')}</div>
  <details class="caja form" ${arg === 'nuevo' ? 'open' : ''}><summary>Nuevo pedido</summary>
  <form class="grid" ${tok('pedido')} data-precio>
    <label class="ancho">Cliente<select name="cliente_id">${opciones([...d.clientes].sort((a, b) => a.nombre.localeCompare(b.nombre)), '', '— Cliente nuevo —')}</select></label>
    <label>Nombre (si es nuevo)<input name="cliente_nuevo"></label><label>Teléfono / Instagram<input name="telefono"></label>
    <label class="ancho">Producto<select name="producto_id" required>${opciones(prods, '', '— Elegí —')}</select></label>
    <label>Cantidad<input name="cantidad" inputmode="numeric" value="1"></label><label>Precio c/u (vacío = escala)<input name="precio" inputmode="decimal"></label>
    <label>Fecha<input type="date" name="fecha" value="${hoy()}" data-fecha-pedido></label><label>Entrega (7 días)<input type="date" name="fecha_entrega" value="${masDias(hoy(), 7)}"></label>
    <label>Seña cobrada $<input name="cobrado" inputmode="decimal"></label><label>Detalle<input name="detalle" placeholder="tapa, horizontal…"></label>
    <label class="ancho">Notas<textarea name="notas" rows="2"></textarea></label><p class="ancho resumen" data-resumen></p><button class="btn ancho">Crear pedido</button></form></details>
  <div class="caja"><div class="lista">${lista.map(p => { const x = totales(d, p.id); return `<a class="fila" href="#pedido-${p.id}"><div><b>#${p.id} · ${h(por(d, 'clientes', p.cliente_id)?.nombre)}</b><small>${num(x.u)} u · entrega ${fecha(p.fecha_entrega)} · cobrado ${plata(cobrado(d, p.id))} de ${plata(x.venta)}</small></div><div class="der"><b>${plata(x.venta)}</b><span class="etq ${p.estado}">${ESTADOS[p.estado]}</span></div></a>`; }).join('') || '<p class="vacio">No hay pedidos acá.</p>'}</div></div>`;
};

V.pedido = (d, id) => {
  const p = por(d, 'pedidos', id); if (!p) return '<p class="vacio">Pedido no encontrado.</p>';
  const x = totales(d, p.id), falt = faltanPrecios(d);
  return `<p><a href="#pedidos">← Pedidos</a></p><h1>#${p.id} · ${h(por(d, 'clientes', p.cliente_id)?.nombre)} <span class="etq ${p.estado}">${ESTADOS[p.estado]}</span></h1>
  <div class="kpis"><div class="kpi"><small>Total</small><b>${plata(x.venta)}</b><span>${num(x.u)} unidades</span></div>
    <div class="kpi destacado"><small>Ganancia</small><b>${plata(x.venta - x.costo)}</b><span>${falt ? 'faltan precios · ' : pct(ganancia(x.venta, x.costo)) + ' · '}costo ${plata(x.costo)}</span></div>
    <div class="kpi"><small>Cobrado</small><b>${plata(cobrado(d, p.id))}</b><span>${x.venta - cobrado(d, p.id) > 0 ? 'falta ' + plata(x.venta - cobrado(d, p.id)) : 'pagado completo'}</span></div>
    <div class="kpi"><small>Entrega</small><b>${fecha(p.fecha_entrega)}</b><span>pedido ${fecha(p.fecha)}</span></div></div>
  <div class="caja"><h2>Estado</h2><div class="botonera">${Object.entries(ESTADOS).map(([k, n]) => `<button class="chip ${k === p.estado ? 'activo' : ''}" data-click="estado" data-id="${p.id}" data-estado="${k}">${n}</button>`).join('')}</div>
    <small>Al pasar a En producción se descuentan del stock los insumos de la receta (una sola vez). Si volvés a Confirmado o Cancelado, se devuelven.</small></div>
  <div class="caja"><h2>Qué lleva</h2><div class="scroll"><table><thead><tr><th>Producto</th><th class="n">Cant.</th><th class="n">Precio c/u</th><th class="n">Subtotal</th><th></th></tr></thead><tbody>
    ${items(d, p.id).map(it => `<tr><td><b>${h(por(d, 'productos', it.producto_id)?.nombre)}</b><small>costo ${plata(it.costo_unitario)} c/u${it.detalle ? ' · ' + h(it.detalle) : ''}</small></td>
      <td class="n"><input class="mini" style="width:56px!important" inputmode="numeric" value="${num(it.cantidad)}" data-cambio="itemCant" data-id="${it.id}"></td>
      <td class="n"><input class="mini" style="width:92px!important" inputmode="decimal" value="${num(it.precio_unitario)}" data-cambio="itemPrecio" data-id="${it.id}"></td>
      <td class="n"><b>${plata(it.cantidad * it.precio_unitario)}</b></td><td><button class="x" data-click="quitarItem" data-id="${it.id}">✕</button></td></tr>`).join('')}
    <tr class="total"><td>Total</td><td class="n">${num(x.u)}</td><td></td><td class="n">${plata(x.venta)}</td><td></td></tr></tbody></table></div>
    <small>Tocá la cantidad o el precio para cambiarlos.</small>
    <form class="grid" style="margin-top:10px" ${tok('item', `data-id="${p.id}"`)} data-precio><label class="ancho">Agregar producto<select name="producto_id" required>${opciones(d.productos.filter(q => q.activo), '', '— Elegí —')}</select></label>
      <label>Cantidad<input name="cantidad" inputmode="numeric" value="1"></label><label>Precio c/u (vacío = escala)<input name="precio" inputmode="decimal"></label>
      <label class="ancho">Detalle<input name="detalle"></label><button class="btn sec ancho">Agregar</button></form></div>
  <div class="caja"><h2>Insumos que necesita ${p.stock_descontado ? '<small class="bien">ya descontados</small>' : ''}</h2><div class="scroll"><table><thead><tr><th>Insumo</th><th class="n">Necesita</th><th class="n">En stock</th></tr></thead><tbody>
    ${necesita(d, p.id).map(n => { const f = !sinControl(n.i) && !p.stock_descontado && n.n > n.i.stock; return `<tr><td>${h(n.i.nombre)}</td><td class="n">${num(n.n)} ${h(n.i.unidad)}</td><td class="n ${f ? 'mal' : ''}">${sinControl(n.i) ? '—' : num(n.i.stock)}${f ? ` · faltan ${num(n.n - n.i.stock)}` : ''}</td></tr>`; }).join('')}</tbody></table></div></div>
  <div class="caja"><h2>Pagos <small style="margin-left:auto">saldo ${plata(x.venta - cobrado(d, p.id))}</small></h2>
    <div class="barra" style="margin-bottom:8px"><i style="width:${x.venta > 0 ? Math.min(100, cobrado(d, p.id) / x.venta * 100) : 0}%"></i></div>
    <div class="lista">${pagos(d, p.id).map((g, n) => `<div class="fila"><div>Pago ${n + 1}${g.nota ? ' · ' + h(g.nota) : ''}<small>${fecha(g.fecha)}</small></div><div class="der"><b>${plata(g.monto)}</b><button class="x" data-click="borrarPago" data-id="${g.id}" title="Borrar pago">✕</button></div></div>`).join('') || '<p class="vacio">Todavía no hay pagos.</p>'}</div>
    <form class="grid" style="margin-top:10px" ${tok('pago', `data-id="${p.id}"`)}><label>Monto $<input name="monto" inputmode="decimal" required></label><label>Fecha<input type="date" name="fecha" value="${hoy()}"></label>
      <label class="ancho">Nota<input name="nota" placeholder="Ej.: seña, cuota 2 de 3, transferencia"></label><button class="btn sec ancho">Registrar pago</button></form></div>
  <div class="caja"><h2>Datos del pedido</h2>
    <form class="grid" ${tok('datosPedido', `data-id="${p.id}"`)}><label>Fecha del pedido<input type="date" name="fecha" value="${h(p.fecha || '')}"></label><label>Entrega<input type="date" name="fecha_entrega" value="${h(p.fecha_entrega || '')}"></label>
      <label class="ancho">Notas (acuerdos de pago, detalles)<textarea name="notas" rows="3">${h(p.notas)}</textarea></label><button class="btn sec ancho">Guardar datos</button></form>
    <button class="link mal" data-click="borrarPedido" data-id="${p.id}">Borrar pedido</button></div>`;
};

V.insumos = (d, id) => {
  const e = (id && id !== 'nuevo' && por(d, 'insumos', id)) || null;
  const v = e || { id: '', nombre: '', categoria: '', unidad: 'unidad', costo_unitario: '', costo_estimado: 1, stock_minimo: '', proveedor_id: '', notas: '', activo: 1 };
  const lista = [...d.insumos].sort((a, b) => b.activo - a.activo || (a.categoria || '').localeCompare(b.categoria || '') || a.nombre.localeCompare(b.nombre));
  let cat = null;
  return `<h1>Insumos <a class="btn sec chico" href="#insumo-nuevo">Nuevo</a></h1><small>El costo se actualiza solo con cada compra. Acá lo podés corregir a mano.</small><div style="height:10px"></div>
  ${(e || id === 'nuevo') ? `<div class="caja"><h2>${e ? 'Editar ' + h(e.nombre) : 'Nuevo insumo'} <a class="link" style="margin-left:auto" href="#insumos">Cerrar</a></h2><form class="grid" ${tok('insumo', `data-id="${v.id}"`)}>
    <label class="ancho">Nombre<input name="nombre" value="${h(v.nombre)}" required></label><label>Categoría<input name="categoria" value="${h(v.categoria)}" list="cats2"></label>
    <label>Unidad<input name="unidad" value="${h(v.unidad)}"></label><label>Costo por unidad $<input name="costo_unitario" inputmode="decimal" value="${v.costo_unitario === '' ? '' : num(v.costo_unitario)}"></label>
    <label>Stock mínimo<input name="stock_minimo" inputmode="decimal" value="${v.stock_minimo === '' ? '' : num(v.stock_minimo)}"></label>
    ${e ? '' : '<label>Stock que ya tenés<input name="stock_inicial" inputmode="decimal"></label>'}
    <label>Proveedor<select name="proveedor_id">${opciones(d.proveedores, v.proveedor_id, '—')}</select></label>
    <label class="check"><input type="checkbox" name="costo_estimado" ${v.costo_estimado ? 'checked' : ''}> Costo estimado</label><label class="check"><input type="checkbox" name="activo" ${v.activo ? 'checked' : ''}> Activo</label>
    <label class="check"><input type="checkbox" name="controla_stock" ${v.controla_stock === 0 ? '' : 'checked'}> Controlar stock</label>
    <label class="ancho">Notas<textarea name="notas" rows="2">${h(v.notas)}</textarea></label><button class="btn ancho">Guardar</button></form>
    <datalist id="cats2">${[...new Set(d.insumos.map(i => i.categoria))].map(c => `<option value="${h(c)}">`).join('')}</datalist></div>` : ''}
  ${lista.map(i => { const head = i.categoria !== cat ? `${cat !== null ? '</div></div>' : ''}<div class="caja"><h2>${h(cat = i.categoria)}</h2><div class="lista">` : '';
    return head + `<a class="fila" href="#insumo-${i.id}" style="${i.activo ? '' : 'opacity:.5'}"><div><b>${h(i.nombre)}</b><small>${h(por(d, 'proveedores', i.proveedor_id)?.nombre || 'sin proveedor')}</small></div><div class="der"><b>${plata(i.costo_unitario)}</b><small>por ${h(i.unidad)} ${i.costo_estimado ? '<span class="est">estimado</span>' : ''}</small></div></a>`; }).join('')}${cat !== null ? '</div></div>' : ''}`;
};

const simple = (tabla, titulo, campos, extra) => (d, id) => {
  const e = (id && id !== 'nuevo' && por(d, tabla, id)) || null;
  return `<h1>${titulo} <a class="btn sec chico" href="#${tabla}-nuevo">Nuevo</a></h1>
  ${(e || id === 'nuevo') ? `<div class="caja"><h2>${e ? 'Editar' : 'Nuevo'} <a class="link" style="margin-left:auto" href="#${tabla}">Cerrar</a></h2><form class="grid" ${tok('simple', `data-tabla="${tabla}" data-id="${e?.id || ''}"`)}>
    ${campos.map(([k, n, ancho]) => `<label class="${ancho ? 'ancho' : ''}">${n}<input name="${k}" value="${h(e?.[k] || '')}" ${k === 'nombre' ? 'required' : ''}></label>`).join('')}<button class="btn ancho">Guardar</button></form></div>` : ''}
  <div class="caja"><div class="lista">${[...d[tabla]].sort((a, b) => a.nombre.localeCompare(b.nombre)).map(r => `<a class="fila" href="#${tabla}-${r.id}"><div><b>${h(r.nombre)}</b><small>${h(campos.slice(1).map(([k]) => r[k]).filter(Boolean).join(' · '))}</small></div><div class="der">${extra(d, r)}</div></a>`).join('') || '<p class="vacio">Vacío.</p>'}</div></div>`;
};
V.clientes = simple('clientes', 'Clientes', [['nombre', 'Nombre'], ['telefono', 'Teléfono / Instagram'], ['notas', 'Notas', 1]], (d, c) => {
  const ps = d.pedidos.filter(p => p.cliente_id == c.id && !['cancelado', 'presupuesto'].includes(p.estado)); return `<b>${plata(ps.reduce((s, p) => s + totales(d, p.id).venta, 0))}</b><small>${ps.length} pedidos</small>`; });
V.proveedores = simple('proveedores', 'Proveedores', [['nombre', 'Nombre'], ['contacto', 'Contacto'], ['link', 'Link', 1], ['notas', 'Notas', 1]], (d, p) =>
  `<b>${plata(d.compras.filter(c => c.proveedor_id == p.id).reduce((s, c) => s + c.total + (c.envio || 0), 0))}</b><small>comprado</small>`);

V.ajustes = d => `<h1>Ajustes</h1>
  <div class="caja"><h2>Respaldo</h2><p class="chico">Cada cambio queda guardado como un commit en el repo privado <b>${CFG.repoDatos}</b>, así que hay historial completo. Igual podés bajar una copia.</p>
  <button class="btn sec" data-click="respaldo">Descargar respaldo (JSON)</button></div>
  <div class="caja"><h2>Este dispositivo</h2><p class="chico">${localStorage.getItem('mimo_recordar') ? 'Está recordado: entra sin contraseña hasta ' + new Date(+JSON.parse(localStorage.getItem('mimo_recordar')).hasta).toLocaleDateString('es-AR') + '.' : 'Pide la contraseña cada vez que abrís la app.'}</p>
  <button class="btn sec" data-click="salir">Salir y olvidar este dispositivo</button></div>
  <div class="caja"><h2>Datos</h2><p class="chico">Última actualización: ${d.actualizado ? new Date(d.actualizado).toLocaleString('es-AR') : '—'}</p></div>`;

// ---------- router ----------
function ruta() {
  const [v, ...r] = (location.hash.slice(1) || 'inicio').split('-'); const arg = r.join('-');
  const mapa = { pedido: ['pedidos', arg], insumo: ['insumos', arg] };
  return mapa[v] || [V[v] ? v : 'inicio', arg];
}
function render() {
  if (!D) return;
  const [v, arg] = ruta();
  const abrir = arg === 'nuevo';
  app.innerHTML = marco(location.hash.slice(1) || 'inicio', V[v](D, v === 'compras' ? abrir : arg));
  enlazarAyudas();
}
addEventListener('hashchange', () => { document.body.classList.remove('menu-abierto'); render(); scrollTo(0, 0); });
try { if (localStorage.getItem('mimo_plegado')) document.body.classList.add('plegado'); } catch {}

// ---------- acciones ----------
const val = (f, k) => (f.elements[k]?.value ?? '').trim();
const A = {
  compra: f => guardar('Compra: ' + (val(f, 'descripcion') || val(f, 'insumo_nuevo')), d => {
    let prov = +val(f, 'proveedor_id') || null;
    if (!prov && val(f, 'proveedor_nuevo')) { prov = sigId(d, 'proveedores'); d.proveedores.push({ id: prov, nombre: val(f, 'proveedor_nuevo'), contacto: '', link: '', notas: '' }); }
    let ins = +val(f, 'insumo_id') || null;
    if (!ins && val(f, 'insumo_nuevo') && val(f, 'tipo') !== 'equipo') { ins = sigId(d, 'insumos');
      d.insumos.push({ id: ins, nombre: val(f, 'insumo_nuevo'), categoria: val(f, 'categoria_nueva') || 'Otros', unidad: val(f, 'unidad_nueva') || 'unidad', costo_unitario: 0, costo_estimado: 1, stock: 0, stock_minimo: 0, proveedor_id: prov, notas: '', activo: 1 }); }
    registrarCompra(d, { fecha: val(f, 'fecha') || hoy(), tipo: val(f, 'tipo'), insumo_id: ins, descripcion: val(f, 'descripcion') || val(f, 'insumo_nuevo') || 'Compra',
      paquetes: dec(val(f, 'paquetes')) || 1, unidades_por_paquete: dec(val(f, 'unidades_por_paquete')) || 1, total: dec(val(f, 'total')), envio: dec(val(f, 'envio')), proveedor_id: prov, notas: val(f, 'notas') });
  }).then(() => { toast('Compra guardada'); location.hash = 'compras'; }),
  stock: f => guardar('Ajuste de stock', d => { const i = por(d, 'insumos', f.dataset.id); let c = dec(val(f, 'cantidad'));
    if (val(f, 'modo') === 'contar') c = c - i.stock; else if (val(f, 'modo') === 'restar') c = -c;
    if (Math.abs(c) > 1e-4) moverStock(d, i.id, c, (val(f, 'modo') === 'contar' ? 'Conteo: ' : '') + (val(f, 'motivo') || (c > 0 ? 'Ingreso manual' : 'Uso / merma'))); }).then(() => toast('Stock actualizado')),
  receta: f => guardar('Receta: agregar insumo', d => { d.recetas.push({ id: sigId(d, 'recetas'), producto_id: +f.dataset.id, insumo_id: +val(f, 'insumo_id'), cantidad: dec(val(f, 'cantidad')), notas: val(f, 'notas') }); refrescarCostos(d); }),
  producto: f => { let nuevo; return guardar('Producto: ' + val(f, 'nombre'), d => {
    const datos = { nombre: val(f, 'nombre'), linea: val(f, 'linea'), hojas: +val(f, 'hojas') || null, merma_pct: dec(val(f, 'merma_pct')), precio_1: dec(val(f, 'precio_1')), precio_2: dec(val(f, 'precio_2')), precio_3: dec(val(f, 'precio_3')), notas: val(f, 'notas'), activo: f.elements.activo.checked ? 1 : 0 };
    if (f.dataset.id) Object.assign(por(d, 'productos', f.dataset.id), datos);
    else { nuevo = sigId(d, 'productos'); d.productos.push({ id: nuevo, ...datos }); const base = +val(f, 'copiar');
      if (base) d.recetas.filter(r => r.producto_id == base).forEach(r => d.recetas.push({ ...r, id: sigId(d, 'recetas'), producto_id: nuevo })); }
    refrescarCostos(d); }).then(() => { toast('Producto guardado'); if (nuevo) location.hash = 'costos-' + nuevo; }); },
  pedido: f => { let id; return guardar('Nuevo pedido', d => {
    let cli = +val(f, 'cliente_id');
    if (!cli) { cli = sigId(d, 'clientes'); d.clientes.push({ id: cli, nombre: val(f, 'cliente_nuevo') || 'Sin nombre', telefono: val(f, 'telefono'), notas: '' }); }
    id = sigId(d, 'pedidos'); const fp = val(f, 'fecha') || hoy();
    d.pedidos.push({ id, cliente_id: cli, fecha: fp, fecha_entrega: val(f, 'fecha_entrega') || masDias(fp, 7), estado: 'confirmado', stock_descontado: 0, notas: val(f, 'notas') });
    if (dec(val(f, 'cobrado'))) { d.pagos = d.pagos || []; d.pagos.push({ id: sigId(d, 'pagos'), pedido_id: id, fecha: fp, monto: dec(val(f, 'cobrado')), nota: 'Seña' }); }
    agregarItem(d, id, f); }).then(() => { toast('Pedido creado'); location.hash = 'pedido-' + id; }); },
  item: f => guardar('Pedido: agregar producto', d => { agregarItem(d, +f.dataset.id, f); reDescontar(d, +f.dataset.id); }),
  pago: f => guardar('Pago pedido #' + f.dataset.id, d => { d.pagos = d.pagos || []; d.pagos.push({ id: sigId(d, 'pagos'), pedido_id: +f.dataset.id, fecha: val(f, 'fecha') || hoy(), monto: dec(val(f, 'monto')), nota: val(f, 'nota') }); }).then(() => toast('Pago registrado')),
  datosPedido: f => guardar('Datos de pedido', d => Object.assign(por(d, 'pedidos', f.dataset.id), { fecha: val(f, 'fecha') || hoy(), fecha_entrega: val(f, 'fecha_entrega') || null, notas: val(f, 'notas') })).then(() => toast('Guardado')),
  insumo: f => guardar('Insumo: ' + val(f, 'nombre'), d => {
    const datos = { nombre: val(f, 'nombre'), categoria: val(f, 'categoria') || 'Otros', unidad: val(f, 'unidad') || 'unidad', costo_unitario: dec(val(f, 'costo_unitario')), costo_estimado: f.elements.costo_estimado.checked ? 1 : 0, stock_minimo: dec(val(f, 'stock_minimo')), proveedor_id: +val(f, 'proveedor_id') || null, notas: val(f, 'notas'), activo: f.elements.activo.checked ? 1 : 0, controla_stock: f.elements.controla_stock.checked ? 1 : 0 };
    if (f.dataset.id) Object.assign(por(d, 'insumos', f.dataset.id), datos);
    else { const id = sigId(d, 'insumos'); d.insumos.push({ id, stock: 0, ...datos }); const s = dec(val(f, 'stock_inicial')); if (s) moverStock(d, id, s, 'Stock inicial'); }
    refrescarCostos(d); }).then(() => { toast('Insumo guardado'); location.hash = 'insumos'; }),
  simple: f => guardar(f.dataset.tabla + ': ' + val(f, 'nombre'), d => {
    const datos = Object.fromEntries([...f.elements].filter(e => e.name).map(e => [e.name, e.value.trim()]));
    if (f.dataset.id) Object.assign(por(d, f.dataset.tabla, f.dataset.id), datos); else d[f.dataset.tabla].push({ id: sigId(d, f.dataset.tabla), ...datos }); }).then(() => { toast('Guardado'); location.hash = f.dataset.tabla; }),
};
function agregarItem(d, pid, f) {
  const pr = por(d, 'productos', val(f, 'producto_id')); const n = Math.max(1, parseInt(val(f, 'cantidad')) || 1);
  d.items.push({ id: sigId(d, 'items'), pedido_id: pid, producto_id: pr.id, cantidad: n, precio_unitario: val(f, 'precio') ? dec(val(f, 'precio')) : precioEscala(pr, n), costo_unitario: costo(d, pr.id).total, detalle: val(f, 'detalle') });
}
const C = {
  borrarCompra: b => confirmar('¿Borrar esta compra? También se resta del stock.') && guardar('Borrar compra', d => { quitarMovs(d, 'compra', b.dataset.id); d.compras = d.compras.filter(c => c.id != b.dataset.id); }),
  quitarReceta: b => guardar('Receta: quitar insumo', d => { d.recetas = d.recetas.filter(r => r.id != b.dataset.id); refrescarCostos(d); }),
  estado: b => guardar('Pedido #' + b.dataset.id + ': ' + ESTADOS[b.dataset.estado], d => { const p = por(d, 'pedidos', b.dataset.id); p.estado = b.dataset.estado;
    if (CONSUMEN.includes(p.estado)) descontar(d, p.id); else devolver(d, p.id); }).then(() => toast(CONSUMEN.includes(b.dataset.estado) ? 'Insumos descontados del stock' : 'Estado actualizado')),
  borrarPago: b => confirmar('¿Borrar este pago?') && guardar('Borrar pago', d => { d.pagos = d.pagos.filter(x => x.id != b.dataset.id); }),
  quitarItem: b => guardar('Pedido: quitar producto', d => { const it = por(d, 'items', b.dataset.id); d.items = d.items.filter(i => i.id != it.id); reDescontar(d, it.pedido_id); }),
  borrarPedido: b => confirmar('¿Borrar el pedido completo?') && guardar('Borrar pedido', d => { devolver(d, b.dataset.id); d.pagos = (d.pagos || []).filter(x => x.pedido_id != b.dataset.id); d.items = d.items.filter(i => i.pedido_id != b.dataset.id); d.pedidos = d.pedidos.filter(p => p.id != b.dataset.id); }).then(() => location.hash = 'pedidos'),
  respaldo: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' })); a.download = `mimo-respaldo-${hoy()}.json`; a.click(); },
  plegar: () => { const v = !document.body.classList.contains('plegado'); document.body.classList.toggle('plegado', v); try { localStorage.setItem('mimo_plegado', v ? '1' : ''); } catch {} },
  abrirMenu: () => document.body.classList.add('menu-abierto'),
  cerrarMenu: () => document.body.classList.remove('menu-abierto'),
  recargar: async () => { D = await leerDatos(); render(); toast('Datos actualizados'); },
  salir: () => { sessionStorage.removeItem('mimo_t'); localStorage.removeItem('mimo_recordar'); TOKEN = null; D = null; pantallaEntrar(); },
};
const confirmar = t => window.confirm(t);
document.addEventListener('submit', e => { const f = e.target, a = f.dataset.accion; if (!A[a]) return; e.preventDefault();
  const b = f.querySelector('button:not([type=button])'); if (b) b.disabled = true; Promise.resolve(A[a](f)).finally(() => { if (b) b.disabled = false; }); });
document.addEventListener('click', e => { const b = e.target.closest('[data-click]'); if (b && C[b.dataset.click]) { e.preventDefault(); C[b.dataset.click](b); } });
document.addEventListener('change', e => { const i = e.target;
  if (i.dataset.cambio === 'itemCant' || i.dataset.cambio === 'itemPrecio') return guardar('Pedido: editar línea', d => { const it = por(d, 'items', i.dataset.id);
    if (i.dataset.cambio === 'itemCant') { it.cantidad = Math.max(1, parseInt(i.value) || 1); reDescontar(d, it.pedido_id); } else it.precio_unitario = dec(i.value); });
  if (i.dataset.cambio === 'receta') guardar('Receta: cantidad', d => { por(d, 'recetas', i.dataset.id).cantidad = dec(i.value); refrescarCostos(d); }); });

function enlazarAyudas() {
  document.querySelectorAll('form[data-calc]').forEach(f => { const res = $('[data-resumen]', f), nuevo = $('[data-nuevo]', f);
    const act = () => { nuevo.hidden = !!f.elements.insumo_id.value || f.elements.tipo.value === 'equipo';
      const i = por(D, 'insumos', f.elements.insumo_id.value), u = i?.unidad || f.elements.unidad_nueva.value || 'unidades';
      const n = dec(f.elements.paquetes.value) * dec(f.elements.unidades_por_paquete.value), t = dec(f.elements.total.value) + dec(f.elements.envio.value);
      res.textContent = n && t && (i || f.elements.insumo_nuevo.value) ? `Entran ${num(n)} ${u} · ${plata(t / n)} cada una` : t ? `Total ${plata(t)}` : ''; };
    f.addEventListener('input', act); act(); });
  document.querySelectorAll('[data-fecha-pedido]').forEach(i => i.addEventListener('change', () => { if (i.value) i.form.elements.fecha_entrega.value = masDias(i.value, 7); }));
  document.querySelectorAll('form[data-precio]').forEach(f => { const res = $('[data-resumen]', f);
    const act = () => { const p = por(D, 'productos', f.elements.producto_id.value); if (!p) { if (res) res.textContent = ''; return; }
      const n = parseInt(f.elements.cantidad.value) || 1, auto = precioEscala(p, n); f.elements.precio.placeholder = plata(auto) + ' (escala)';
      const pu = dec(f.elements.precio.value) || auto; if (res) res.textContent = `${n} × ${plata(pu)} = ${plata(n * pu)} · costo aprox. ${plata(n * costo(D, p.id).total)}`; };
    f.addEventListener('input', act); f.addEventListener('change', act); act(); });
}

// ---------- entrar / configurar ----------
async function cargarAcceso() { try { const r = await fetch(CFG.acceso + '?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? r.json() : null; } catch { return null; } }
async function cargarVerificador() { const r = await fetch('verificador.json', { cache: 'no-store' }); return r.json(); }

async function pantallaEntrar(msg = '') {
  const acceso = await cargarAcceso();
  app.innerHTML = `<div class="entrar"><span class="marca"><img src="logo.svg" alt="mimo" class="logo"><span class="g">· Gestión</span></span><p class="chico">${acceso ? 'Panel privado' : 'Configuración inicial (una sola vez)'}</p>
  <form id="f-entrar" class="caja">
    <label>Contraseña<input type="password" name="clave" required autocomplete="current-password" autofocus></label>
    ${acceso ? '' : `<label>Token de GitHub<input type="password" name="token" required autocomplete="off" placeholder="github_pat_…"></label>
      <small>Se guarda cifrado con la contraseña. Después solo vas a necesitar la contraseña, en cualquier dispositivo.</small>`}
    <label class="check"><input type="checkbox" name="recordar" checked> Recordar este dispositivo 30 días</label>
    <p class="error-txt" id="err">${h(msg)}</p><button class="btn">${acceso ? 'Entrar' : 'Configurar y entrar'}</button></form></div>`;
  $('#f-entrar').addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, b = f.querySelector('button'); b.disabled = true; b.textContent = 'Verificando…'; const err = $('#err'); err.textContent = '';
    try {
      const pass = f.elements.clave.value;
      const ver = await cargarVerificador();
      if (await hashClave(pass, ver.salt, ver.iter) !== ver.hash) throw new Error('Contraseña incorrecta.');
      if (acceso) TOKEN = await descifrar(pass, acceso);
      else {
        TOKEN = f.elements.token.value.trim();
        await gh(`/repos/${CFG.owner}/${CFG.repoDatos}`).catch(() => { throw new Error('El token no tiene acceso al repo ' + CFG.repoDatos + '.'); });
        const enc = await cifrar(pass, TOKEN);
        let sha; try { sha = (await gh(`/repos/${CFG.owner}/${CFG.repoApp}/contents/${CFG.acceso}`)).sha; } catch {}
        await gh(`/repos/${CFG.owner}/${CFG.repoApp}/contents/${CFG.acceso}`, { method: 'PUT', body: JSON.stringify({ message: 'Acceso cifrado', content: utf8b64(JSON.stringify(enc)), sha }) })
          .catch(() => { throw new Error('El token tiene que poder escribir también en ' + CFG.repoApp + '.'); });
      }
      sessionStorage.setItem('mimo_t', TOKEN);
      if (f.elements.recordar.checked) localStorage.setItem('mimo_recordar', JSON.stringify({ t: TOKEN, hasta: Date.now() + 30 * 864e5 })); else localStorage.removeItem('mimo_recordar');
      await iniciar();
    } catch (x) { TOKEN = null; err.textContent = x.name === 'OperationError' ? 'Contraseña incorrecta.' : x.message; b.disabled = false; b.textContent = 'Entrar'; }
  });
}
async function iniciar() {
  try { D = await leerDatos(); render(); }
  catch (e) { if (e.status === 401) { C.salir(); return pantallaEntrar('El acceso venció. Entrá de nuevo.'); } app.innerHTML = `<main><p class="error-txt">No se pudieron leer los datos (${h(e.status || e.message)}). <a href="">Reintentar</a></p></main>`; }
}
(async () => {
  try { const r = JSON.parse(localStorage.getItem('mimo_recordar') || 'null'); if (r && r.hasta > Date.now()) TOKEN = r.t; else localStorage.removeItem('mimo_recordar'); } catch {}
  TOKEN = TOKEN || sessionStorage.getItem('mimo_t');
  if (TOKEN) iniciar(); else pantallaEntrar();
})();
})();
