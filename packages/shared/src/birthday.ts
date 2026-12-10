// Birthdays are kept as day + month only (no year).

/** Last valid day of a month for a birthday; February allows 29. */
export function maxBirthDay(month: number): number {
  return month === 2 ? 29 : [4, 6, 9, 11].includes(month) ? 30 : 31;
}

export function validBirthday(day: number, month: number): boolean {
  return Number.isInteger(day) && Number.isInteger(month) && month >= 1 && month <= 12 && day >= 1 && day <= maxBirthDay(month);
}

/** True when `now` (local time) is the birthday. 29 February is celebrated on 28 February in other years. */
export function isBirthdayToday(day: number | null | undefined, month: number | null | undefined, now: Date = new Date()): boolean {
  if (!day || !month) return false;
  const d = now.getDate();
  const m = now.getMonth() + 1;
  if (day === d && month === m) return true;
  if (day === 29 && month === 2 && m === 2 && d === 28) {
    const leap = new Date(now.getFullYear(), 1, 29).getMonth() === 1;
    return !leap;
  }
  return false;
}
