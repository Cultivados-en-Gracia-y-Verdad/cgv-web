import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';

const source = process.env.CGV_CALENDAR_URL || 'https://p54-caldav.icloud.com/published/2/MTY3NDIzMTYyMTY3NDIzMdBOvOTUrbZbWBqHXXiuULFjPrxayuX0eUohjEdWPBws13Qoi81g0ZLn2JJjznb7xvDkFvO9fY5fqrnNQwrer9Y';
const output = new URL('../data/calendar_events.json', import.meta.url);

function decodeText(value = '') {
  return value.replace(/\\n/gi, ' ').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\').trim();
}

function parseLine(line) {
  const separator = line.indexOf(':');
  if (separator < 0) return null;
  const [name, ...parameterParts] = line.slice(0, separator).split(';');
  const parameters = {};
  for (const part of parameterParts) {
    const equal = part.indexOf('=');
    if (equal > 0) parameters[part.slice(0, equal).toUpperCase()] = part.slice(equal + 1);
  }
  return { name: name.toUpperCase(), parameters, value: line.slice(separator + 1) };
}

function first(event, name) {
  return event[name]?.[0];
}

function utcDate(value) {
  const match = String(value || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`;
}

function startDetails(property) {
  const value = property?.value || '';
  const date = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (date) return { start: `${date[1]}-${date[2]}-${date[3]}`, startLabel: `${date[3]}/${date[2]}/${date[1]} · Todo el día` };
  const dateTime = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!dateTime) return { start: value, startLabel: value };
  const zone = property.parameters.TZID ? ` · ${property.parameters.TZID}` : dateTime[7] ? ' · UTC' : '';
  return {
    start: `${dateTime[1]}-${dateTime[2]}-${dateTime[3]}T${dateTime[4]}:${dateTime[5]}:${dateTime[6]}${dateTime[7]}`,
    startLabel: `${dateTime[3]}/${dateTime[2]}/${dateTime[1]} · ${dateTime[4]}:${dateTime[5]}${zone}`,
  };
}

const response = await fetch(source, { headers: { 'User-Agent': 'CGV calendar RSS updater' } });
if (!response.ok) throw new Error(`No se pudo descargar el calendario CGV (${response.status}).`);
const calendar = await response.text();
const lines = calendar.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
const rawEvents = [];
let current = null;
for (const line of lines) {
  if (line === 'BEGIN:VEVENT') {
    current = {};
    continue;
  }
  if (line === 'END:VEVENT') {
    if (current) rawEvents.push(current);
    current = null;
    continue;
  }
  if (!current) continue;
  const property = parseLine(line);
  if (!property) continue;
  (current[property.name] ||= []).push(property);
}

const events = rawEvents
  .filter((event) => first(event, 'STATUS')?.value !== 'CANCELLED')
  .map((event) => {
    const uid = first(event, 'UID')?.value || `${first(event, 'SUMMARY')?.value}:${first(event, 'DTSTART')?.value}`;
    const updatedAt = utcDate(first(event, 'LAST-MODIFIED')?.value) || utcDate(first(event, 'DTSTAMP')?.value) || '1970-01-01T00:00:00Z';
    return {
      id: createHash('sha256').update(uid).digest('hex').slice(0, 24),
      sequence: Number(first(event, 'SEQUENCE')?.value || 0),
      title: decodeText(first(event, 'SUMMARY')?.value) || 'Actividad CGV',
      location: decodeText(first(event, 'LOCATION')?.value),
      ...startDetails(first(event, 'DTSTART')),
      recurring: Boolean(first(event, 'RRULE')),
      updatedAt,
    };
  })
  .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title, 'es'));

await fs.writeFile(output, `${JSON.stringify({ schema: 'cgv-calendar-events-v1', events }, null, 2)}\n`);
console.log(`${events.length} actividades del calendario preparadas para RSS.`);
