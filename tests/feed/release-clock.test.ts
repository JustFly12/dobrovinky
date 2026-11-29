import { expect, it } from "vitest";
import * as release from "../../lib/feed/release-clock";

it("opens at 06:00 and closes at 23:00 Prague on both DST transition days", () => {
  for (const [open, close, duration] of [
    ["2026-03-29T04:00:00Z", "2026-03-29T21:00:00Z", 23],
    ["2026-10-25T05:00:00Z", "2026-10-25T22:00:00Z", 25],
  ] as const) {
    const start = Date.parse(open);
    const end = Date.parse(close);
    expect(release.nextReleaseTime(start - 1)).toBe(start);
    expect(release.nextReleaseTime(start)).toBe(start);
    expect(release.nextReleaseTime(end - 1)).toBe(end - 1);
    expect(release.nextReleaseTime(end)).toBe(start + 86_400_000);
    const day = release.pragueDay(start);
    expect(day.end - day.start).toBe(duration * 3_600_000);
  }
});

it("rolls a late release gap forward to the next opening", () => {
  expect(release.nextReleaseTime(Date.parse("2026-03-28T21:55:00Z") + release.releaseGapMs))
    .toBe(Date.parse("2026-03-29T04:00:00Z"));
});
