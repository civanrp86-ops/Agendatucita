/* ═══════════════════════════════════════════════════════════
   AgendaTuCita · utilidades compartidas
   (festivos, fechas, colores, escape HTML, envío a Apps Script)
   ═══════════════════════════════════════════════════════════ */
(function (global) {
  'use strict';

  var ATC = {};

  // ── Valores por defecto (un solo lugar para cambiarlos) ──
  ATC.DEFAULTS = {
    api_key:     'AIzaSyDVynTeTFMHDi1VB-7DouJSLAsRAZ9S7JA',
    apps_script: 'https://script.google.com/macros/s/AKfycbxpQuKx1AEXob52aMiWQF9dZ_PVkJCd-fhs1hUUU4TTtY0C1YZAUu6laqlQ0PqEQcV8/exec'
  };

  // ── Texto seguro para innerHTML ──
  ATC.esc = function (s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  };

  // ── Fechas ──
  ATC.DIAS  = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  ATC.MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  ATC.cap = function (s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; };
  ATC.pad = function (n) { return (n < 10 ? '0' : '') + n; };
  ATC.toDateStr = function (d) { return d.getFullYear() + '-' + ATC.pad(d.getMonth() + 1) + '-' + ATC.pad(d.getDate()); };
  ATC.fechaLarga = function (d) {
    return ATC.cap(ATC.DIAS[d.getDay()]) + ', ' + d.getDate() + ' de ' + ATC.MESES[d.getMonth()] + ' de ' + d.getFullYear();
  };
  ATC.hora12 = function (hhmm) {
    var p = hhmm.split(':'), h = parseInt(p[0], 10), suf = h >= 12 ? 'p. m.' : 'a. m.';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + p[1] + ' ' + suf;
  };
  ATC.minutos = function (hhmm) { var p = hhmm.split(':'); return parseInt(p[0], 10) * 60 + parseInt(p[1], 10); };
  ATC.hhmm = function (mins) { return ATC.pad(Math.floor(mins / 60)) + ':' + ATC.pad(mins % 60); };

  // ── Festivos de Colombia (Ley 51 de 1983, «Ley Emiliani»), cualquier año ──
  function pascua(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4,
        f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3),
        h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4,
        l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
        mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
    return new Date(y, mes - 1, dia);
  }
  function sumar(d, n) { var r = new Date(d); r.setDate(r.getDate() + n); return r; }
  function aLunes(d) { var dow = d.getDay(); return dow === 1 ? d : sumar(d, (8 - dow) % 7); }

  var cacheFestivos = {};
  ATC.festivosCO = function (y) {
    if (cacheFestivos[y]) return cacheFestivos[y];
    var f = {}, P = pascua(y);
    function put(d, n) { f[ATC.toDateStr(d)] = n; }
    put(new Date(y, 0, 1), 'Año Nuevo');
    put(aLunes(new Date(y, 0, 6)), 'Reyes Magos');
    put(aLunes(new Date(y, 2, 19)), 'San José');
    put(sumar(P, -3), 'Jueves Santo');
    put(sumar(P, -2), 'Viernes Santo');
    put(new Date(y, 4, 1), 'Día del Trabajo');
    put(sumar(P, 43), 'Ascensión del Señor');
    put(sumar(P, 64), 'Corpus Christi');
    put(sumar(P, 71), 'Sagrado Corazón');
    put(aLunes(new Date(y, 5, 29)), 'San Pedro y San Pablo');
    put(new Date(y, 6, 20), 'Independencia de Colombia');
    put(new Date(y, 7, 7), 'Batalla de Boyacá');
    put(aLunes(new Date(y, 7, 15)), 'Asunción de la Virgen');
    put(aLunes(new Date(y, 9, 12)), 'Día de la Raza');
    put(aLunes(new Date(y, 10, 1)), 'Todos los Santos');
    put(aLunes(new Date(y, 10, 11)), 'Independencia de Cartagena');
    put(new Date(y, 11, 8), 'Inmaculada Concepción');
    put(new Date(y, 11, 25), 'Navidad');
    return (cacheFestivos[y] = f);
  };
  ATC.esFestivo = function (dateOrStr) {
    var s = typeof dateOrStr === 'string' ? dateOrStr : ATC.toDateStr(dateOrStr);
    return ATC.festivosCO(parseInt(s.slice(0, 4), 10))[s] || null;
  };

  // ── Colores ──
  ATC.lighten = function (c, p) {
    var n = parseInt(String(c).replace('#', ''), 16);
    if (isNaN(n)) return c;
    var a = Math.round(2.55 * p),
        R = Math.min(255, Math.max(0, (n >> 16) + a)),
        G = Math.min(255, Math.max(0, (n >> 8 & 255) + a)),
        B = Math.min(255, Math.max(0, (n & 255) + a));
    return '#' + (0x1000000 + R * 0x10000 + G * 0x100 + B).toString(16).slice(1);
  };
  ATC.darken = function (c, p) { return ATC.lighten(c, -p); };
  ATC.rgb = function (hex) { var n = parseInt(String(hex).replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(','); };
  ATC.colorValido = function (c, def) { return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : def; };

  ATC.aplicarColores = function (primary, accent, gold) {
    var r = document.documentElement.style;
    r.setProperty('--primary', primary);
    r.setProperty('--primary-lt', ATC.lighten(primary, 18));
    r.setProperty('--primary-dk', ATC.darken(primary, 12));
    r.setProperty('--primary-rgb', ATC.rgb(primary));
    r.setProperty('--accent', accent);
    r.setProperty('--accent-dk', ATC.darken(accent, 12));
    r.setProperty('--accent-rgb', ATC.rgb(accent));
    r.setProperty('--gold', gold);
  };

  // ── Envío a Google Apps Script ──
  // Devuelve { ok: true|false|null, data, error }
  //   ok = true  → el servidor respondió y no reportó error
  //   ok = false → error seguro (sin conexión, HTTP o error devuelto)
  //   ok = null  → la petición salió pero el navegador no dejó leer la respuesta
  //                (el script no habilita CORS). Hay que verificar por otro medio.
  // Nunca reenvía automáticamente, para no duplicar citas.
  ATC.enviarAScript = async function (url, payload) {
    if (navigator.onLine === false) return { ok: false, error: 'Sin conexión a internet.' };
    try {
      var r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        redirect: 'follow'
      });
      var txt = await r.text(), data = null;
      try { data = JSON.parse(txt); } catch (e) { /* respuesta no JSON */ }
      if (!r.ok) return { ok: false, error: 'El servidor respondió con error (' + r.status + ').' };
      if (data && (data.status === 'error' || data.result === 'error' || data.success === false || data.ok === false)) {
        return { ok: false, data: data, error: data.message || data.error || 'El servidor rechazó la solicitud.' };
      }
      return { ok: true, data: data };
    } catch (e) {
      return { ok: navigator.onLine === false ? false : null, error: 'No se pudo leer la respuesta del servidor.' };
    }
  };

  ATC.esperar = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  // ── Eventos de Google Calendar (API pública) ──
  ATC.cargarEventos = async function (apiKey, calendarId, desde, hasta, extra) {
    var url = 'https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendarId) +
      '/events?key=' + encodeURIComponent(apiKey) +
      '&timeMin=' + encodeURIComponent(desde.toISOString()) +
      '&timeMax=' + encodeURIComponent(hasta.toISOString()) +
      '&singleEvents=true&orderBy=startTime&maxResults=2500' + (extra || '');
    var r = await fetch(url, { cache: 'no-store' });
    var data = await r.json().catch(function () { return {}; });
    if (!r.ok) {
      var msg = (data.error && data.error.message) || ('HTTP ' + r.status);
      var err = new Error(msg); err.status = r.status; throw err;
    }
    return data.items || [];
  };

  // Intervalo [inicio, fin) de un evento, incluyendo eventos de día completo
  ATC.intervaloEvento = function (ev) {
    if (!ev.start) return null;
    if (ev.start.dateTime) {
      var s = new Date(ev.start.dateTime);
      var e = ev.end && ev.end.dateTime ? new Date(ev.end.dateTime) : new Date(s.getTime() + 3600000);
      return { inicio: s, fin: e, diaCompleto: false };
    }
    if (ev.start.date) {
      var p = ev.start.date.split('-'), q = (ev.end && ev.end.date ? ev.end.date : ev.start.date).split('-');
      var ini = new Date(+p[0], +p[1] - 1, +p[2]);
      var fin = new Date(+q[0], +q[1] - 1, +q[2]);
      if (fin <= ini) fin = sumar(ini, 1);
      return { inicio: ini, fin: fin, diaCompleto: true };
    }
    return null;
  };

  global.ATC = ATC;
})(window);
