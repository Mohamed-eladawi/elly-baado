// Sums for offices: opening hours, appointment times, papers and the quiet hour.
// supabase/update-services.sql follows the same rules for real places.
window.SQ = window.SQ || {};

SQ.BOOKING_DAYS = 14;   // how far ahead people can book

// Hours are { days: [0 is Sunday], from, to, every }, in minutes after midnight.
SQ.isOpen = function (place, now) {
  if (!place.open || !place.hours) return Boolean(place.open);
  const d = new Date(now), minute = d.getHours() * 60 + d.getMinutes();
  return place.hours.days.includes(d.getDay()) && minute >= place.hours.from && minute < place.hours.to;
};

// Every appointment in the coming days that has not started and is not taken.
SQ.slotTimes = function (hours, now, taken = [], days = SQ.BOOKING_DAYS) {
  const today = new Date(now), used = new Set(taken), slots = [];
  for (let d = 0; d < days; d++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d);
    if (!hours.days.includes(date.getDay())) continue;
    for (let m = hours.from; m + hours.every <= hours.to; m += hours.every) {
      const at = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, m).getTime();
      if (at > now && !used.has(at)) slots.push(at);
    }
  }
  return slots;
};

// How long people waited in each hour of the day.
SQ.waitByHour = function (tickets) {
  const hours = {};
  for (const t of tickets) {
    if (!t.called || t.moved) continue;
    const at = new Date(t.joined), h = (hours[at.getHours()] ||= { people: 0, wait: 0, days: new Set() });
    h.people++; h.wait += (t.called - t.joined) / 60000; h.days.add(at.toDateString());
  }
  return Object.entries(hours).map(([hour, h]) => ({ hour: Number(hour), people: h.people, days: h.days.size, wait: h.wait / h.people }));
};
// The hour with the shortest wait. Says nothing until there is enough to go on.
SQ.quietHour = function (rows) {
  const known = rows.filter((r) => r.days >= 3 && r.people >= 10).sort((a, b) => a.wait - b.wait);
  return known.length >= 2 && known.at(-1).wait - known[0].wait >= 2 ? known[0] : null;
};

// Papers, email rules and a shared page are for universities and offices. A shop never needs to see them.
SQ.isOffice = (place) => Boolean(place.domain || (place.group && !place.group.own) || typeof place.help === "string" || place.services?.some((s) => s.papers.length));

// One office's last 30 days, for whoever runs all of them. Counts only, never names.
SQ.officeReport = function (tickets) {
  const s = SQ.sumUp(tickets.filter((t) => !t.moved));
  return { people: tickets.length, average: s.average, stars: s.stars, rated: s.rated, absent: s.absent };
};

// A calendar file. Its title says nothing about the place, because others may see the calendar.
SQ.calendarFile = function ({ at, every, id, title }) {
  const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Elly Baado//EN", "BEGIN:VEVENT", `UID:${id}@elly-baado`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(at)}`, `DTEND:${stamp(at + every * 60000)}`,
    `SUMMARY:${title}`, "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${title}`, "TRIGGER:-PT1H", "END:VALARM", "END:VEVENT", "END:VCALENDAR", ""].join("\r\n");
};
