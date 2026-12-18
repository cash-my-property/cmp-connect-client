// Dubai time (UTC+4, no DST) helpers — RTO form ki date/time hamesha Dubai ki honi chahiye,
// browser ka time zone kuch bhi ho.
export const DUBAI_TZ = 'Asia/Dubai';

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: DUBAI_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

// ISO / Date → { date: 'YYYY-MM-DD', time: 'HH:mm' } in Dubai time (null if invalid)
export function toDubaiParts(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return null;
  const p = Object.fromEntries(partsFmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}

// Form date + time (Dubai) → ISO string with +04:00
export function dubaiIso(date, time = '10:00') {
  return `${date}T${time || '10:00'}:00+04:00`;
}

// Aaj ki Dubai date (YYYY-MM-DD), date input ke min ke liye
export function dubaiToday(offsetDays = 0) {
  return toDubaiParts(new Date(Date.now() + offsetDays * 86400000))?.date || '';
}

// Display helpers — hamesha Dubai time mein
export function formatDubaiDateTime(value, opts = {}) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', {
    timeZone: DUBAI_TZ,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    ...opts
  });
}

export function formatDubaiDate(value, opts = {}) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { timeZone: DUBAI_TZ, day: 'numeric', month: 'short', year: 'numeric', ...opts });
}

// Deal / close date (date input) → ISO the backend accepts ("future nahi").
// Aaj: 10 min pehle (device ki ghari thori aage ho to bhi), magar aaj ki Dubai date se peeche nahi.
// Pichli date: us din Dubai dopahar 12 baje.
export function dubaiDateToPastIso(date) {
  if (!date) return date;
  if (date === dubaiToday()) {
    const dayStart = new Date(`${date}T00:00:01+04:00`).getTime();
    return new Date(Math.max(dayStart, Date.now() - 10 * 60 * 1000)).toISOString();
  }
  return new Date(`${date}T12:00:00+04:00`).toISOString();
}
