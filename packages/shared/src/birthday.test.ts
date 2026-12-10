import { describe, expect, it } from 'vitest';
import { isBirthdayToday, validBirthday } from './index';

describe('birthday', () => {
  it('matches day and month only', () => {
    expect(isBirthdayToday(10, 12, new Date(2026, 11, 10, 9))).toBe(true);
    expect(isBirthdayToday(10, 12, new Date(1999, 11, 10, 23, 59))).toBe(true);
    expect(isBirthdayToday(11, 12, new Date(2026, 11, 10))).toBe(false);
    expect(isBirthdayToday(null, null, new Date(2026, 11, 10))).toBe(false);
  });
  it('celebrates 29 Feb on 28 Feb in other years', () => {
    expect(isBirthdayToday(29, 2, new Date(2027, 1, 28))).toBe(true);
    expect(isBirthdayToday(29, 2, new Date(2028, 1, 28))).toBe(false);
    expect(isBirthdayToday(29, 2, new Date(2028, 1, 29))).toBe(true);
  });
  it('rejects impossible dates', () => {
    expect(validBirthday(29, 2)).toBe(true);
    expect(validBirthday(30, 2)).toBe(false);
    expect(validBirthday(31, 4)).toBe(false);
    expect(validBirthday(31, 12)).toBe(true);
    expect(validBirthday(0, 1)).toBe(false);
  });
});
