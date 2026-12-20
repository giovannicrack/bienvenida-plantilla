// Lo que se manda al navegador, en dos niveles:
//  - publicConfig(): va en el HTML de TODAS las páginas, así que lo ve cualquiera que
//    tenga el link. Sólo datos inofensivos (nombre de pila, fecha, textos).
//  - privateDetails(): dirección, mapa, notas, vuelo. Sólo para invitados APROBADOS
//    por el admin (viene en GET /api/guest). Nunca meterlo en publicConfig.
// (Nunca mandar la config entera: tiene las respuestas del quiz.)

import { baseVars, cfg, fill } from "./event";
import { eventTimes, googleCalendarUrl } from "./calendar";

/** "19:30 h (hora estimada)" y la versión corta "~19:30 h" (o la hora fija si no hay nota). */
export function timeLabels() {
  const t = `${cfg.event.startTime} h`;
  return cfg.event.timeNote ? { long: `${t} (${cfg.event.timeNote})`, short: `~${t}` } : { long: t, short: t };
}

/** Descripción del evento de calendario (Google y .ics). */
export function calendarDescription() {
  const note = cfg.event.timeNote ? `Hora estimada: ${cfg.event.startTime} h (puede cambiar según el vuelo).` : "";
  return [cfg.event.notes, note, cfg.event.mapsUrl].filter(Boolean).join("\n\n");
}

export function publicConfig() {
  const { start } = eventTimes();
  const vars = baseVars();
  const time = timeLabels();
  return {
    name: cfg.guestOfHonor.name,
    event: {
      date: cfg.event.date,
      weekdayLabel: cfg.event.weekdayLabel,
      startTime: cfg.event.startTime,
      timeLabel: time.long,
      timeShort: time.short,
      city: cfg.event.city,
      startMs: start,
      arrivalLabel: cfg.event.arrivalLabel,
    },
    pkg: {
      originCity: cfg.package.originCity,
      originCountry: cfg.package.originCountry,
      destinationCity: cfg.package.destinationCity,
      contents: cfg.package.contents,
    },
    texts: {
      inviteHeadline: fill(cfg.texts.inviteHeadline, vars),
      inviteSubline: fill(cfg.texts.inviteSubline, vars),
      siteTitle: fill(cfg.texts.siteTitle, vars),
    },
    quizTitle: cfg.quiz.title,
    quizEnabled: cfg.quiz.enabled,
    wall: { maxLength: cfg.wall.maxLength },
  };
}

export type PublicConfig = ReturnType<typeof publicConfig>;

export function privateDetails() {
  const { start, end } = eventTimes();
  const vars = baseVars();
  return {
    fullName: cfg.guestOfHonor.fullName,
    photoUrl: cfg.guestOfHonor.photoUrl,
    photoAlt: cfg.guestOfHonor.photoAlt,
    venueName: cfg.event.venueName,
    address: cfg.event.address,
    notes: cfg.event.notes,
    mapsUrl: cfg.event.mapsUrl,
    googleCalendarUrl: googleCalendarUrl({
      title: fill(cfg.texts.siteTitle, vars),
      description: calendarDescription(),
      location: `${cfg.event.venueName}, ${cfg.event.address}`,
      start,
      end,
    }),
  };
}

export type PrivateDetails = ReturnType<typeof privateDetails>;
