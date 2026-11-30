/**
 * AgendaTuCita · Backend (Google Apps Script) v3
 *
 * Acciones (campo "action" del JSON enviado por POST):
 *   create_event  → crear cita (también si no viene "action", por compatibilidad)
 *   verify_admin  → validar la clave del panel administrador
 *   cancel_event  → cancelar cita (requiere admin_key)
 *   block_date    → bloquear días (requiere admin_key)
 *   verify_activation → validar el código de la página Activar (propiedad ACTIVATION_KEY)
 *
 * CLAVES DEL PANEL (no van en el código ni en GitHub):
 *   Configuración del proyecto (⚙️) → Propiedades de la secuencia de comandos:
 *     ADMIN_KEY                    → clave general
 *     CLAVE_correo@gmail.com       → (opcional) clave propia de un profesional
 */

var TZ = 'America/Bogota';
var POLITICA = 'Si no puedes asistir, cancela con mínimo 2 días (48 horas) de anticipación para liberar ese horario.';
// Clave temporal: SOLO se escribe en el editor de Apps Script (nunca en GitHub).
// Se usa mientras no exista la propiedad ADMIN_KEY. Lo ideal es dejarla vacía y crear ADMIN_KEY.
var CLAVE_ANTERIOR = '';

function doPost(e) {
  try {
    var p = JSON.parse(e.postData.contents);
    // Código de activación de la página Activar (propiedad ACTIVATION_KEY; no va en el código público)
    if (p.action === 'verify_activation') {
      var codigo = PropertiesService.getScriptProperties().getProperty('ACTIVATION_KEY');
      var valido = !!codigo && !!p.code && String(p.code).trim() === String(codigo);
      return json({ success: valido, message: valido ? 'OK' : 'Código incorrecto' });
    }
    var calendarId = String(p.calendar_id || '').trim();
    if (!calendarId) return json({ success: false, message: 'Falta el calendario del profesional.' });
    var action = p.action || 'create_event';

    if (action === 'create_event') return crearCita(p, calendarId);
    if (action === 'verify_admin') {
      var ok = claveValida(calendarId, p.admin_key);
      if (ok) registrarCalendario(calendarId);
      return json({ success: ok, message: ok ? 'OK' : 'Clave incorrecta' });
    }

    if (action === 'cancel_event' || action === 'block_date') {
      if (!claveValida(calendarId, p.admin_key)) return json({ success: false, message: 'No autorizado: clave del panel incorrecta.' });
      return action === 'cancel_event' ? cancelarCita(p, calendarId) : bloquearDias(p, calendarId);
    }
    return json({ success: false, message: 'Acción no permitida: ' + action });
  } catch (err) {
    return json({ success: false, message: err.toString() });
  }
}

function doGet() {
  return json({ status: 'AgendaTuCita Backend v3.2 OK' });
}

// ─────────────────────────────────────────────────────────
function crearCita(p, calendarId) {
  var cal = CalendarApp.getCalendarById(calendarId);
  if (!cal) return json({ success: false, message: 'No tengo acceso al calendario ' + calendarId + '. Compártelo con permiso "Realizar cambios en los eventos".' });

  var startTime = fecha(p.start_time), endTime = fecha(p.end_time);
  if (!(startTime < endTime)) return json({ success: false, message: 'Horario inválido.' });
  if (startTime.getTime() < Date.now()) return json({ success: false, message: 'Ese horario ya pasó.' });

  // ¿Choca con algo? (se ignoran eventos marcados como "disponible")
  var choques = cal.getEvents(startTime, endTime).filter(function (ev) {
    try { return ev.getTransparency() !== CalendarApp.EventTransparency.TRANSPARENT; } catch (x) { return true; }
  });
  if (choques.length) return json({ success: false, message: 'Este horario ya no está disponible.' });

  var clientName = limpiar(p.client_name, 80) || 'Cliente';
  var empresa    = limpiar(p.client_empresa, 80);
  var emails     = String(p.client_email || '').split(/[;,]/).map(function (x) { return x.trim(); })
                     .filter(function (x) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x); });
  var direccion  = limpiar(p.client_address, 160);
  var gps        = /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(String(p.client_gps || '')) ? p.client_gps : '';
  var tipo       = p.meeting_type === 'Virtual' ? 'Virtual' : 'Presencial';
  var mapa       = gps ? 'https://www.google.com/maps/search/?api=1&query=' + gps
                 : (direccion ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(direccion) : '');

  var desc = [
    'Cliente: ' + clientName,
    empresa ? 'Empresa: ' + empresa : '',
    'Email: ' + emails.join(', '),
    'Teléfono: ' + (limpiar(p.client_phone, 30) || 'No proporcionado'),
    p.service_name ? 'Servicio: ' + limpiar(p.service_name, 40) : '',
    'Motivo: ' + (limpiar(p.meeting_reason, 500) || 'No especificado'),
    'Modalidad: ' + tipo,
    'Profesional: ' + (limpiar(p.owner_name, 80) || 'Profesional'),
    direccion ? 'Dirección: ' + direccion : '',
    gps ? 'GPS: ' + gps : '',
    mapa ? 'Mapa: ' + mapa : '',
    'Política de cancelación: ' + POLITICA,
    'RecordatorioEnviado: no'
  ].filter(Boolean).join('\n');

  var opciones = { description: desc, guests: emails.join(','), sendInvites: emails.length > 0 };
  if (direccion || gps) opciones.location = direccion || gps;

  var ev = cal.createEvent('Cita: ' + clientName + (empresa ? ' - ' + empresa : ''), startTime, endTime, opciones);
  try { ev.addEmailReminder(48 * 60); ev.addEmailReminder(60); } catch (x) {}
  registrarCalendario(calendarId);

  return json({ success: true, event_id: ev.getId(), message: '¡Cita agendada!' });
}

// ─────────────────────────────────────────────────────────
function cancelarCita(p, calendarId) {
  var cal = CalendarApp.getCalendarById(calendarId);
  if (!cal) return json({ success: false, message: 'Calendario no encontrado.' });

  var ev = null;
  if (p.event_id) {
    var id = String(p.event_id);
    try { ev = cal.getEventById(id.indexOf('@') > 0 ? id : id + '@google.com'); } catch (x) {}
    if (!ev) { try { ev = cal.getEventById(id); } catch (x) {} }
  }
  if (!ev && p.event_start && p.event_end) {
    var lista = cal.getEvents(new Date(p.event_start), new Date(p.event_end));
    ev = lista.filter(function (x) { return x.getTitle() === p.event_title; })[0] || null;
  }
  if (!ev) return json({ success: false, message: 'No se encontró la cita (puede que ya estuviera cancelada).' });

  var evStart = ev.getStartTime(), evEnd = ev.getEndTime();
  ev.deleteEvent();

  var ownerName  = p.owner_name || 'Profesional';
  var ownerEmail = p.owner_email || calendarId;
  var clientName = p.client_name || 'Cliente';
  var motivo     = limpiar(p.cancel_reason, 300) || 'Sin motivo especificado';
  var fechaStr   = Utilities.formatDate(evStart, TZ, "EEEE d 'de' MMMM 'de' yyyy");
  var hI = Utilities.formatDate(evStart, TZ, 'HH:mm'), hF = Utilities.formatDate(evEnd, TZ, 'HH:mm');

  if (p.client_email) {
    try {
      MailApp.sendEmail({
        to: p.client_email,
        subject: '❌ Tu cita ha sido cancelada — ' + fechaStr,
        body: 'Hola ' + clientName + ',\n\nTu cita del ' + fechaStr + ' de ' + hI + ' a ' + hF + ' ha sido cancelada.\n\n' +
              'Motivo: ' + motivo + '\n\nPara reagendar, comunícate con ' + ownerName + '.\n\nAgendaTuCita · Sistema de agendamiento profesional'
      });
    } catch (x) { Logger.log('Correo cliente: ' + x); }
  }
  try {
    MailApp.sendEmail({
      to: ownerEmail,
      subject: '❌ Cita cancelada — ' + clientName + ' · ' + fechaStr,
      body: 'Hola ' + ownerName + ',\n\nSe canceló la siguiente cita:\n\nCliente: ' + clientName + '\nFecha: ' + fechaStr +
            '\nHora: ' + hI + ' – ' + hF + '\nMotivo: ' + motivo + '\n\nAgendaTuCita · Sistema de agendamiento profesional'
    });
  } catch (x) { Logger.log('Correo profesional: ' + x); }

  return json({ success: true, message: 'Cita cancelada' });
}

// ─────────────────────────────────────────────────────────
function bloquearDias(p, calendarId) {
  var cal = CalendarApp.getCalendarById(calendarId);
  if (!cal) return json({ success: false, message: 'Calendario no encontrado.' });
  var motivo = limpiar(p.reason, 100) || 'No disponible';
  var sH = num(p.block_start_hour, 6), eH = num(p.block_end_hour, 23), eM = num(p.block_end_min, 59);
  var cur = fecha(p.start_date + 'T00:00:00'), fin = fecha((p.end_date || p.start_date) + 'T00:00:00');
  if (fin < cur) return json({ success: false, message: 'Rango de fechas inválido.' });
  var n = 0;
  while (cur <= fin && n < 120) {
    var dia = Utilities.formatDate(cur, TZ, 'yyyy-MM-dd');
    cal.createEvent('BLOQUEADO - ' + motivo, fecha(dia + 'T' + dos(sH) + ':00:00'), fecha(dia + 'T' + dos(eH) + ':' + dos(eM) + ':00'));
    n++;
    cur = new Date(cur.getTime() + 24 * 3600 * 1000);
  }
  return json({ success: true, message: n + ' día(s) bloqueado(s)' });
}

// ── RECORDATORIO 2 DÍAS ANTES (cliente + profesional) ─────
// Lo ejecuta un activador cada hora. Envía el recordatorio a las citas que empiezan
// dentro de las próximas 24–48 horas y que todavía tienen "RecordatorioEnviado: no".
function enviarRecordatorios() {
  var cals = JSON.parse(PropertiesService.getScriptProperties().getProperty('CALENDARIOS') || '[]');
  var desde = new Date(Date.now() + 24 * 3600 * 1000), hasta = new Date(Date.now() + 48 * 3600 * 1000);
  cals.forEach(function (calId) {
    var cal = CalendarApp.getCalendarById(calId);
    if (!cal) return;
    cal.getEvents(desde, hasta).forEach(function (ev) {
      var d = ev.getDescription() || '';
      if (d.indexOf('RecordatorioEnviado: no') < 0) return;
      if (ev.getStartTime() < desde) return;           // ya había empezado el rango
      var get = function (k) { var m = d.match(new RegExp(k + ':\\s*(.+)')); return m ? m[1].trim() : ''; };
      var cliente = get('Cliente') || 'Cliente', prof = get('Profesional') || 'tu profesional';
      var correos = get('Email').split(/[;,]/).map(function (x) { return x.trim(); }).filter(function (x) { return x.indexOf('@') > 0; });
      var fechaStr = Utilities.formatDate(ev.getStartTime(), TZ, "EEEE d 'de' MMMM 'de' yyyy");
      var hI = Utilities.formatDate(ev.getStartTime(), TZ, 'h:mm a'), hF = Utilities.formatDate(ev.getEndTime(), TZ, 'h:mm a');
      var lugar = get('Modalidad') === 'Virtual' ? 'Virtual' : (get('Dirección') || get('GPS') || 'Por confirmar');
      var mapa = get('Mapa');
      var detalle = [
        'Fecha: ' + fechaStr,
        'Hora: ' + hI + ' – ' + hF,
        'Modalidad: ' + (get('Modalidad') || 'Presencial'),
        'Lugar: ' + lugar,
        mapa ? 'Mapa: ' + mapa : ''
      ].filter(Boolean).join('\n');
      var pie = '\n\nAgendaTuCita · Sistema de agendamiento profesional';
      if (correos.length) {
        try {
          MailApp.sendEmail({
            to: correos.join(','),
            subject: '⏰ Recordatorio: tu cita es en 2 días — ' + fechaStr,
            body: 'Hola ' + cliente + ',\n\nTe recordamos tu cita con ' + prof + ':\n\n' + detalle + '\n\n' + POLITICA + pie
          });
        } catch (x) { Logger.log('Recordatorio cliente: ' + x); }
      }
      try {
        MailApp.sendEmail({
          to: calId,
          subject: '⏰ Recordatorio: cita con ' + cliente + ' en 2 días — ' + fechaStr,
          body: 'Hola ' + prof + ',\n\nTienes esta cita en 2 días:\n\n' +
                ['Cliente: ' + cliente, get('Empresa') ? 'Empresa: ' + get('Empresa') : '', 'Teléfono: ' + get('Teléfono')].filter(Boolean).join('\n') +
                '\n' + detalle + '\nMotivo: ' + get('Motivo') + pie
        });
      } catch (x) { Logger.log('Recordatorio profesional: ' + x); }
      ev.setDescription(d.replace('RecordatorioEnviado: no', 'RecordatorioEnviado: sí'));
    });
  });
}

// Ejecutar UNA VEZ desde el editor (botón ▶ Ejecutar) para activar el recordatorio automático.
function instalarRecordatorios() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'enviarRecordatorios') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('enviarRecordatorios').timeBased().everyHours(1).create();
  enviarRecordatorios();
}

function registrarCalendario(calId) {
  var props = PropertiesService.getScriptProperties();
  var lista = JSON.parse(props.getProperty('CALENDARIOS') || '[]');
  if (lista.indexOf(calId) < 0) { lista.push(calId); props.setProperty('CALENDARIOS', JSON.stringify(lista)); }
}

// ── utilidades ──────────────────────────────────────────
function claveValida(calendarId, clave) {
  if (!clave) return false;
  var props = PropertiesService.getScriptProperties();
  var propia = props.getProperty('CLAVE_' + calendarId);
  var general = props.getProperty('ADMIN_KEY');
  // Mientras no se configure ADMIN_KEY se acepta la clave anterior del sistema (cambiarla pronto)
  var esperada = propia || general || CLAVE_ANTERIOR;
  return !!esperada && String(clave) === String(esperada);
}
function fecha(s) {
  s = String(s || '');
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    return Utilities.parseDate(s.length === 16 ? s + ':00' : s, TZ, "yyyy-MM-dd'T'HH:mm:ss");
  }
  return new Date(s);
}
function limpiar(v, max) { return String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, max); }
function num(v, d) { var n = parseInt(v, 10); return isNaN(n) ? d : n; }
function dos(n) { return (n < 10 ? '0' : '') + n; }
function json(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
