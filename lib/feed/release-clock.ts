const hourMs = 3_600_000;
const dayMs = 24 * hourMs;
export const publicationJob = "publication";
export const releaseGapMs = 15 * 60_000;
export const featureHourMs = hourMs;
export const featuredCardLimit = 3;
export const featureLookbackMs = 12 * hourMs;
export const seniorTopic = "seniors_pensions";
export const seniorTopInterest = 4;

const prague = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Prague", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", hourCycle: "h23",
});

function localHour(instant: number) {
  const fields = Object.fromEntries(prague.formatToParts(instant).map(part => [part.type, Number(part.value)]));
  return Date.UTC(fields.year, fields.month - 1, fields.day, fields.hour);
}

// The local hours used here (00, 06, 23) occur once even on Prague's DST transition days.
function pragueInstant(local: number) {
  const estimate = local + (local - localHour(local));
  return estimate + (local - localHour(estimate));
}

function localMidnight(instant: number) {
  return Math.floor(localHour(instant) / dayMs) * dayMs;
}

export function pragueDay(instant: number) {
  const date = localMidnight(instant);
  return { start: pragueInstant(date), end: pragueInstant(date + dayMs) };
}

export function nextReleaseTime(instant: number) {
  const date = localMidnight(instant);
  const open = pragueInstant(date + 6 * hourMs);
  const close = pragueInstant(date + 23 * hourMs);
  return instant < close ? Math.max(open, instant) : pragueInstant(date + dayMs + 6 * hourMs);
}

export function eligibleReleaseAt(now: number, dueAt: number, lastReleasedAt: number | null, gap = releaseGapMs) {
  const afterGap = lastReleasedAt === null ? now : lastReleasedAt + gap;
  return nextReleaseTime(Math.max(now, dueAt, afterGap));
}
