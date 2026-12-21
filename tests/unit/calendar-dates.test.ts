import { calculateCoverage, inclusiveDays, isIsoDate, monthlyRanges } from '../../src/main/core/accounting/calendarDates';

it.each([
  ['2024-02-29', true], ['2000-02-29', true], ['1900-02-29', false], ['2026-02-29', false],
  ['2026-04-30', true], ['2026-04-31', false], ['2026-00-01', false], ['2026-01-00', false],
  ['2026-01-01T00:00:00Z', false], ['2026-1-01', false],
])('validates date-only value %s', (value, valid) => {
  expect(isIsoDate(value)).toBe(valid);
});

it('clips monthly ranges on partial months and includes leap day', () => {
  const year = { startDate: '2024-01-20', endDate: '2024-03-02' };
  const ranges = monthlyRanges(year);
  expect(ranges).toEqual([
    { name: 'January 2024', startDate: '2024-01-20', endDate: '2024-01-31' },
    { name: 'February 2024', startDate: '2024-02-01', endDate: '2024-02-29' },
    { name: 'March 2024', startDate: '2024-03-01', endDate: '2024-03-02' },
  ]);
  expect(calculateCoverage(year, ranges)).toEqual({
    totalDays: 43, coveredDays: 43, uncoveredDays: 0, coveragePercentage: 100, missingRanges: [],
  });
  expect(monthlyRanges({ startDate: '0099-12-30', endDate: '0100-01-01' })).toHaveLength(2);
  expect(monthlyRanges({ startDate: '9999-12-31', endDate: '9999-12-31' })).toHaveLength(1);
});

it('counts single days and multiple gaps across a non-calendar fiscal year', () => {
  const year = { startDate: '2023-07-01', endDate: '2024-06-30' };
  const single = { startDate: '2024-02-29', endDate: '2024-02-29' };
  const coverage = calculateCoverage(year, [single, { startDate: '2024-03-01', endDate: '2024-03-05' }]);
  expect(inclusiveDays(single)).toBe(1);
  expect(coverage).toEqual({
    totalDays: 366, coveredDays: 6, uncoveredDays: 360, coveragePercentage: 6 / 366 * 100,
    missingRanges: [
      { startDate: '2023-07-01', endDate: '2024-02-28' }, { startDate: '2024-03-06', endDate: '2024-06-30' },
    ],
  });
  expect(calculateCoverage(year, []).missingRanges).toEqual([year]);
});
