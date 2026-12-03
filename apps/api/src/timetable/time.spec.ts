import { dateRange, isoWeekday, isValidTimeZone, zonedTimeToUtc } from './time';

describe('timezone helpers', () => {
  it('converts IST wall-clock time to UTC', () => {
    expect(zonedTimeToUtc('2026-01-05', '10:00', 'Asia/Kolkata').toISOString()).toBe(
      '2026-01-05T04:30:00.000Z',
    );
  });

  it('handles DST zones on both sides of a transition', () => {
    // New York: EST (-5) in January, EDT (-4) in July.
    expect(zonedTimeToUtc('2026-01-15', '09:00', 'America/New_York').toISOString()).toBe(
      '2026-01-15T14:00:00.000Z',
    );
    expect(zonedTimeToUtc('2026-07-15', '09:00', 'America/New_York').toISOString()).toBe(
      '2026-07-15T13:00:00.000Z',
    );
  });

  it('computes ISO weekdays', () => {
    expect(isoWeekday('2026-01-05')).toBe(1); // Monday
    expect(isoWeekday('2026-01-11')).toBe(7); // Sunday
  });

  it('builds inclusive date ranges across month ends', () => {
    expect(dateRange('2026-01-30', '2026-02-02')).toEqual([
      '2026-01-30',
      '2026-01-31',
      '2026-02-01',
      '2026-02-02',
    ]);
  });

  it('validates time zones', () => {
    expect(isValidTimeZone('Asia/Kolkata')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});
