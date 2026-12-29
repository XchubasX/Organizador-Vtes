// =====================================================================
// js/ventanas.js — VENTANAS Y AVISOS: formulario plegable, recordar nick/plataforma,
// ventana de "mesa creada", avisos breves (toasts), ventana genérica y links seguros.
// Parte del código de index.html (separado el 29 sep 2026, fase 2).
// =====================================================================

// ---------------------------------------------------------------------
// FORMULARIO PLEGABLE: la lista se ve primero; el formulario de
// creación solo se abre al pulsar "➕ Crear mesa / evento".
// ---------------------------------------------------------------------
async function openCreateForm() {
  if (!(await requireLogin())) return;
  document.getElementById('createFormPanel').classList.remove('hidden');
  document.getElementById('openCreateFormBtn').classList.add('hidden');
  prefillCreatorNick();
  document.getElementById('tableName').focus();
}

function closeCreateForm() {
  document.getElementById('createFormPanel').classList.add('hidden');
  document.getElementById('createCopyHint').classList.add('hidden');
  document.getElementById('openCreateFormBtn').classList.remove('hidden');
}

// ---------------------------------------------------------------------
// RECORDAR EL NICK
// El último nick usado se guarda solo en el navegador de cada persona
// (no se envía nada nuevo a Firebase) y se deja escrito al crear o
// unirse a una mesa. Siempre se puede cambiar.
// ---------------------------------------------------------------------
const LAST_NICK_KEY = 'vtes_last_nick';

function getSavedNick() {
  try { return localStorage.getItem(LAST_NICK_KEY) || ''; } catch (e) { return ''; }
}

function saveNick(nick) {
  try { if (nick) localStorage.setItem(LAST_NICK_KEY, nick); } catch (e) { /* sin almacenamiento: no pasa nada */ }
}

function prefillCreatorNick() {
  const input = document.getElementById('tableCreator');
  if (!input.value) input.value = getSavedNick();
  // También se deja elegida la última plataforma usada (LackeyCCG / Succubus Club)
  const platform = getSavedPlatform();
  const select = document.getElementById('tablePlatform');
  if (platform && [...select.options].some(o => o.value === platform)) select.value = platform;
  // Y el último formato usado (Standard (Legacy) / V5)
  const format = getSavedFormat();
  if (format === 'standard' || format === 'v5') document.getElementById('tableFormat').value = format;
  actualizarCamposPlataforma();
}

// ---------------------------------------------------------------------
// MEIA LUA COMO PLATAFORMA (1 dic 2026)
// Meia Lua (meialua.app.br) es un sitio brasileño para jugar VTES en línea.
// Con esa plataforma el formulario pide, si la mesa
// es privada, el enlace de invitación; Discord se queda y la contraseña de
// partida y el formato se esconden. El enlace solo lo ven en la tarjeta
// quienes se anotan (se esconde en la pantalla; la base de datos es de lectura pública).
// ---------------------------------------------------------------------
function esMeiaLua(platform) {
  return (platform || '').toLowerCase().includes('meia');
}

// Solo enlaces de mesa de Meia Lua: https://meialua.app.br/mesa?m=<código>
function esEnlaceMeiaLua(str) {
  return typeof str === 'string' && str.length < 80 && /^https:\/\/meialua\.app\.br\/mesa\?m=[A-Za-z0-9_-]{4,32}$/.test(str);
}

// Desde el 29 dic 2026 ya no se crean mesas Jyhad (en Meia Lua ya no se pueden
// reservar). La etiqueta queda solo para las que se crearon antes; vacío para las demás.
function meiaLuaTipoLabel(t) {
  if (!esMeiaLua(t && t.platform)) return '';
  return t.tipoMesa === 'jyhad' ? 'Jyhad (puntúa)' : '';
}

// Muestra u oculta los campos del formulario según la plataforma elegida
function actualizarCamposPlataforma() {
  const meia = esMeiaLua(document.getElementById('tablePlatform').value);
  document.getElementById('meiaLuaFields').classList.toggle('hidden', !meia);
  document.getElementById('tableFormatWrap').classList.toggle('hidden', meia);
  document.getElementById('tablePasswordWrap').classList.toggle('hidden', meia);
  document.getElementById('tableVotoWrap').classList.toggle('hidden', document.getElementById('tablePlatform').value !== A_DECIDIR);
  const privada = document.getElementById('tableAccesoPrivada').checked;
  document.getElementById('tableMeiaLinkWrap').classList.toggle('hidden', !(meia && privada));
}

// ---------------------------------------------------------------------
// PLATAFORMA «A DECIDIR» (24 dic 2026, idea de Terry)
// La mesa nace con platform 'A decidir' y votacion: true. Cada anotado guarda
// en signups/{llave}/voto las plataformas que puede usar (letras l, s, m).
// Se decide al haber 5 jugadores, o desde 15 minutos antes si hay 4. Gana la
// que sirva a más jugadores; empate: el voto del organizador y luego, en
// orden de llegada, los demás. Una vez guardada en platform, no cambia.
// La misma regla está en avisos-servidor.js (decidirPlataforma).
// ---------------------------------------------------------------------
const A_DECIDIR = 'A decidir';
const PLATAFORMAS_VOTO = [['l', 'Lackey', 'LackeyCCG'], ['s', 'Succubus Club', 'Succubus Club'], ['m', 'Meia Lua', 'Meia Lua']];

function porDecidir(t) {
  return !!t && t.modality !== 'presencial' && t.votacion === true && t.platform === A_DECIDIR;
}

function contarVotos(t) {
  const { players } = getRoster(t);
  return PLATAFORMAS_VOTO.map(([letra, valor, nombre]) => ({ letra, valor, nombre, votos: players.filter(p => (p.voto || '').includes(letra)).length }));
}

// Devuelve la plataforma que toca, o null si todavía no se decide
function decidirPlataforma(t, ahora = Date.now()) {
  if (!porDecidir(t)) return null;
  const { players } = getRoster(t);
  const cerca = Date.parse(t.utcTime) - ahora <= 15 * 60000;
  if (!(players.length >= MAX_PLAYERS || (players.length >= 4 && cerca))) return null;
  const conteo = contarVotos(t);
  const max = Math.max(...conteo.map(c => c.votos));
  let empatadas = conteo.filter(c => c.votos === max);
  const orden = [...players.filter(p => p.key === t.ownerUid), ...players.filter(p => p.key !== t.ownerUid)];
  for (const p of orden) {
    if (empatadas.length === 1) break;
    const suyas = empatadas.filter(c => (p.voto || '').includes(c.letra));
    if (suyas.length) empatadas = suyas;
  }
  return empatadas[0].valor;
}

// Si quien sale deja un lugar sin cubrir (no había suplente) y faltan más de
// 15 minutos, la mesa vuelve a «A decidir». El enlace de Meia Lua se conserva
// guardado (no se muestra) por si vuelve a ganar.
// La misma regla está en avisos-servidor.js (debeReabrir).
function debeReabrir(t, ahora = Date.now()) {
  if (!t || t.modality === 'presencial' || t.votacion !== true || t.platform === A_DECIDIR) return false;
  return getRoster(t).players.length < MAX_PLAYERS && Date.parse(t.utcTime) - ahora > 15 * 60000;
}

// Antes de dibujar: reabre la votación o pone la plataforma ya decidida y, si mi
// cuenta está en la mesa (o la organiza), lo deja guardado. El servidor de avisos
// hace lo mismo.
const votacionGuardada = new Set();
function aplicarVotaciones(mesas) {
  (mesas || []).forEach(t => {
    const cambio = debeReabrir(t) ? A_DECIDIR : decidirPlataforma(t);
    if (cambio) { t.platform = cambio; t.porGuardar = true; }
    if (!t.porGuardar) return;
    // Un intento por cada combinación de resultado y anotados (si se rechaza, no se repite sin fin)
    const marca = [t.id, t.platform, ...getRoster(t).players.map(p => (p.key || p.nick) + ':' + (p.at || ''))].join('|');
    if (votacionGuardada.has(marca)) return;
    const puedo = !!currentUser && !isBanned && (canManage(t) || !!(t.signups && t.signups[myUid()]));
    if (!puedo) return;
    votacionGuardada.add(marca);
    db.ref(`vtes_records/${t.id}/platform`).set(t.platform).catch(() => {});
  });
}

function votoMarcado(nombre) {
  return Array.from(document.querySelectorAll(`input[name="${nombre}"]:checked`)).map(c => c.value).join('');
}

// ---------------------------------------------------------------------
// SUCCUBUS CLUB: ENLACE AUTOMÁTICO A LA SALA (3 dic 2026)
// succubus-club.net/join/<nombre> entra a la sala con ese nombre y, si no existe,
// ofrece crearla. La sala se llama como la mesa. Elysium solo arma el enlace.
// ---------------------------------------------------------------------
function esSuccubus(platform) {
  return (platform || '').toLowerCase().includes('succubus');
}

// Misma transformación que usa Succubus para sus enlaces (src/shared/multiplayer/roomSlug.ts):
// quita acentos y apóstrofos, y cambia lo que no sea letra o número por un guion.
function nombreSalaSuccubus(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

// Vacío si el nombre no tiene ninguna letra ni número (no hay enlace posible)
function enlaceSalaSuccubus(name) {
  const slug = nombreSalaSuccubus(name);
  return slug ? 'https://succubus-club.net/join/' + encodeURIComponent(slug) : '';
}

// Succubus bloquea el juego en celulares; se detecta igual que lo hace su sitio
// (agente del navegador, o pantalla táctil pequeña aunque se pida "sitio de escritorio").
function esCelularParaSuccubus() {
  if (navigator.userAgentData && navigator.userAgentData.mobile) return true;
  if (/Android.+Mobile|iPhone|iPod|Windows Phone|Mobi/i.test(navigator.userAgent)) return true;
  return window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
}

async function copiarEnlaceSala(url) {
  try {
    await navigator.clipboard.writeText(url);
    showToast('🔗 Enlace de la sala copiado');
  } catch (e) {
    showToast('No se pudo copiar. El enlace es: ' + url, 'error');
  }
}

async function compartirEnlaceSala(url) {
  if (!navigator.share) return copiarEnlaceSala(url);
  try {
    await navigator.share({ title: 'Sala de Succubus Club', url });
  } catch (e) {
    if (e && e.name !== 'AbortError') copiarEnlaceSala(url);
  }
}

// ---------------------------------------------------------------------
// RECORDAR LA ÚLTIMA PLATAFORMA (solo en el navegador de cada persona)
// ---------------------------------------------------------------------
const LAST_PLATFORM_KEY = 'vtes_last_platform';

function getSavedPlatform() {
  try { return localStorage.getItem(LAST_PLATFORM_KEY) || ''; } catch (e) { return ''; }
}

const LAST_FORMAT_KEY = 'vtes_last_format';
function getSavedFormat() {
  try { return localStorage.getItem(LAST_FORMAT_KEY) || ''; } catch (e) { return ''; }
}
function saveFormat(format) {
  try { if (format) localStorage.setItem(LAST_FORMAT_KEY, format); } catch (e) { /* sin almacenamiento: no pasa nada */ }
}

// Notas de la mesa: texto libre corto, visible para todos y editable por cualquiera
const NOTES_MAX = 150;
// Nick: máximo 24 caracteres (las reglas de Firebase lo revisan también)
const NICK_MAX = 24;

function savePlatform(platform) {
  try { if (platform) localStorage.setItem(LAST_PLATFORM_KEY, platform); } catch (e) { /* sin almacenamiento: no pasa nada */ }
}

// ---------------------------------------------------------------------
// VENTANA DE CONFIRMACIÓN: MESA / EVENTO CREADO CON ÉXITO
// Aparece solo cuando Firebase confirma que se guardó. Al cerrarla,
// la página baja hasta la tarjeta nueva y la resalta unos segundos.
// ---------------------------------------------------------------------
let lastCreatedId = null;
let lastCreatedVirtual = false;

function showCreatedModal(newId, recordData) {
  lastCreatedId = newId;
  lastCreatedVirtual = recordData.modality !== 'presencial';
  const isPresencial = recordData.modality === 'presencial';
  const f = formatPresencialDateTime(recordData.utcTime, recordData.originTz, { weekday: 'long', day: 'numeric', month: 'long' }, { hour: '2-digit', minute: '2-digit' });
  document.getElementById('createdModalTitle').textContent = isPresencial ? '¡Evento creado con éxito!' : '¡Mesa creada con éxito!';
  document.getElementById('createdModalName').textContent = recordData.name;
  const night = nightOfName(recordData.utcTime, recordData.originTz);
  const weekly = recordData.recurrence === 'weekly' ? ` · se repite cada ${weekdayInZone(recordData.utcTime, recordData.originTz)}` : '';
  document.getElementById('createdModalWhen').textContent = `${f.date} - ${f.time}${night ? ` (noche del ${night})` : ''}${isPresencial ? ` · ${recordData.venue}, ${recordData.city}` : ` · ${recordData.platform}`}${weekly}`;
  document.getElementById('createdModal').classList.remove('hidden');
}

function closeCreatedModal() {
  document.getElementById('createdModal').classList.add('hidden');
  if (lastCreatedId) highlightCard(lastCreatedId);
  if (lastCreatedVirtual) ofrecerAvisos(); // «¿Te avisamos?» una sola vez por aparato, solo mesas virtuales (js/avisos.js)
  lastCreatedId = null;
}

function highlightCard(tableId, { desplegar = false } = {}) {
  // Enlace directo a una mesa privada: se despliega. Al crearla se queda plegada
  // (como la ven todos) y solo se resalta.
  const t = currentGlobalData.find(item => item.id === tableId);
  if (desplegar && t && t.privada === true && !mesasDesplegadas.has(tableId)) {
    mesasDesplegadas.add(tableId);
    renderAll(currentGlobalData);
  }
  const card = document.getElementById(`card-custom-${tableId}`);
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  card.classList.add('ring-2', 'ring-green-400');
  setTimeout(() => card.classList.remove('ring-2', 'ring-green-400'), 4000);
}

// ---------------------------------------------------------------------
// AVISOS BREVES (toasts)
// showToast('✅ Te uniste a la mesa')           → verde
// showToast('❌ PIN incorrecto', 'error')        → rojo
// ---------------------------------------------------------------------
function showToast(message, kind = 'success') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  const styles = kind === 'error'
    ? 'bg-red-950 border-red-600 text-red-200'
    : 'bg-green-950 border-green-600 text-green-200';
  toast.className = `pointer-events-auto border ${styles} text-sm font-semibold px-4 py-2.5 rounded-xl shadow-2xl text-center transition-opacity duration-300`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; }, kind === 'error' ? 4500 : 2800);
  setTimeout(() => toast.remove(), kind === 'error' ? 4900 : 3200);
}

// ---------------------------------------------------------------------
// VENTANA GENÉRICA (reemplaza prompt / confirm / alert del navegador)
// Devuelve una promesa:
//   - con campo de texto: el texto escrito, o null si canceló
//   - sin campo:          true si aceptó, o null si canceló
// "validate" (opcional) revisa lo escrito ANTES de cerrar: si regresa un
// mensaje, se muestra en rojo y la ventana sigue abierta para corregir.
// ---------------------------------------------------------------------
let uiDialogResolve = null;
let uiDialogValidate = null;

function uiDialog({ title, message = '', input = null, confirmLabel = 'Aceptar', cancelLabel = 'Cancelar', danger = false, validate = null }) {
  if (uiDialogResolve) uiDialogResolve(null); // cierra cualquier ventana anterior
  const dlg = document.getElementById('uiDialog');
  const group = document.getElementById('uiDialogInputGroup');
  const field = document.getElementById('uiDialogInput');
  const errorEl = document.getElementById('uiDialogError');
  const confirmBtn = document.getElementById('uiDialogConfirm');

  document.getElementById('uiDialogTitle').textContent = title;
  const msgEl = document.getElementById('uiDialogMessage');
  msgEl.textContent = message;
  msgEl.classList.toggle('hidden', !message);
  errorEl.classList.add('hidden');

  if (input) {
    group.classList.remove('hidden');
    document.getElementById('uiDialogLabel').textContent = input.label || '';
    field.type = input.type === 'pin' ? 'password' : (input.type || 'text');
    field.inputMode = input.type === 'pin' ? 'numeric' : (input.type === 'url' ? 'url' : 'text');
    field.maxLength = input.type === 'pin' ? 4 : (input.maxLength || 500);
    field.placeholder = input.placeholder || '';
    field.value = input.value || '';
    field.classList.toggle('font-mono', input.type === 'pin');
  } else {
    group.classList.add('hidden');
  }

  confirmBtn.textContent = confirmLabel;
  document.getElementById('uiDialogCancel').textContent = cancelLabel;
  confirmBtn.classList.toggle('bg-red-700', danger);
  confirmBtn.classList.toggle('hover:bg-red-600', danger);
  confirmBtn.classList.toggle('bg-wine-600', !danger);
  confirmBtn.classList.toggle('hover:bg-wine-500', !danger);

  uiDialogValidate = validate;
  dlg.classList.remove('hidden');
  setTimeout(() => (input ? field : confirmBtn).focus(), 50);

  return new Promise(resolve => {
    uiDialogResolve = (value) => {
      uiDialogResolve = null;
      uiDialogValidate = null;
      dlg.classList.add('hidden');
      resolve(value);
    };
  });
}

// ---------------------------------------------------------------------
// LINKS SEGUROS: solo se aceptan links que empiezan con http:// o https://
// ---------------------------------------------------------------------
function isValidHttpUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

// Link de Google Maps válido para un evento presencial: https, de Google Maps
// (maps.app.goo.gl, share.google, g.co/kgs, g.page, google.com/maps, maps.google.com) y de máximo 300 caracteres.
// Los links largos o de otro tipo (por ejemplo una búsqueda de Google) hacían que
// WhatsApp en iPhone descartara el resto de la invitación (probado 9 dic 2026).
const MAPS_LINK_MAX = 300;
function isGoogleMapsUrl(str) {
  if (!str || str.length > MAPS_LINK_MAX) return false;
  let u;
  try { u = new URL(str); } catch (e) { return false; }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  // Links cortos que genera el botón Compartir de Google (Maps, app de Google, ficha de negocio)
  if (host === 'maps.app.goo.gl' || host === 'share.google' || host === 'g.page') return true;
  if (host === 'g.co') return u.pathname.startsWith('/kgs/');
  if (host === 'goo.gl') return u.pathname.startsWith('/maps');
  if (/^maps\.google\.(com|com?\.[a-z]{2}|[a-z]{2})$/.test(host)) return true;
  if (/^google\.(com|com?\.[a-z]{2}|[a-z]{2})$/.test(host)) return u.pathname === '/maps' || u.pathname.startsWith('/maps/');
  return false;
}
const MAPS_LINK_ERROR = 'Pega un link de Google Maps: en Maps toca Compartir → Copiar enlace (empieza con https://maps.app.goo.gl/… o https://share.google/…).';

// Texto seguro para usar dentro de onclick="miFuncion('...')"
// (evita que un nick con apóstrofe, como D'Artagnan, rompa el botón)
function escapeJsAttr(str) {
  return escapeHtml(String(str || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'"));
}

// ---------------------------------------------------------------------
// AVISO «¿DESPERTANDO DEL TORPOR?» (8 oct 2026). Sale una sola vez por
// aparato, cuando la persona llega desde la dirección vieja de GitHub
// (mudanza.js deja la marca pendiente). «Cómo agregarla» abre los pasos
// para iPhone o Android (en computadora, los dos). Cualquiera de los dos
// botones lo cierra para siempre en ese aparato.
// ---------------------------------------------------------------------
function mostrarAvisoTorpor() {
  const aviso = document.getElementById('avisoTorpor');
  if (!aviso) return;
  let pendiente = typeof mudanzaLlegoDeGithub !== 'undefined' && mudanzaLlegoDeGithub, visto = false;
  try {
    pendiente = pendiente || localStorage.getItem(MUDANZA_TORPOR_PENDIENTE_KEY) === '1';
    visto = localStorage.getItem(MUDANZA_TORPOR_VISTO_KEY) === '1';
  } catch (e) { /* sin almacenamiento */ }
  aviso.classList.toggle('hidden', !pendiente || visto);
}

function cerrarAvisoTorpor() {
  try { localStorage.setItem(MUDANZA_TORPOR_VISTO_KEY, '1'); localStorage.removeItem(MUDANZA_TORPOR_PENDIENTE_KEY); } catch (e) { /* solo se oculta ahora */ }
  if (typeof mudanzaLlegoDeGithub !== 'undefined') mudanzaLlegoDeGithub = false;
  const aviso = document.getElementById('avisoTorpor');
  if (aviso) aviso.classList.add('hidden');
}

function guiaAgregarElysium() {
  cerrarAvisoTorpor();
  const paso = (n, t, d) => `<div class="flex gap-3"><span class="w-6 h-6 rounded-full bg-wine-600 text-white font-extrabold text-xs flex items-center justify-center shrink-0">${n}</span><span class="text-zinc-300"><b class="text-white">${t}</b><br>${d}</span></div>`;
  const viejo = paso(3, 'Borra el ícono viejo', 'el que abría la dirección de antes.');
  const iphone = `<div id="guiaAgregarIPhone" class="space-y-3"><div class="text-base font-bold">📱 Agrega Elysium a tu iPhone</div>
    ${paso(1, 'Toca Compartir', 'el cuadrito con la flecha, abajo en Safari.')}
    ${paso(2, '«Agregar a pantalla de inicio»', 'y luego «Agregar».')}${viejo}</div>`;
  const android = `<div id="guiaAgregarAndroid" class="space-y-3"><div class="text-base font-bold">📱 Agrega Elysium a tu Android</div>
    ${paso(1, 'Toca el menú ⋮', 'arriba a la derecha en Chrome.')}
    ${paso(2, '«Agregar a la pantalla principal»', '(o «Instalar app») y confirma.')}${viejo}</div>`;
  const tipo = tipoAparato();
  const pasos = tipo === 'iphone' ? iphone : tipo === 'android' ? android : iphone + '<div class="border-t border-zinc-700"></div>' + android;
  ventanaAvisos(`<div id="guiaAgregarElysium" class="space-y-3">${pasos}
    <div class="text-xs text-zinc-400">La primera vez entra con Google: es la misma cuenta.</div>
    <button type="button" onclick="cerrarVentanaAvisos()" class="${BOTON_AVISOS}">Entendido</button></div>`);
}
