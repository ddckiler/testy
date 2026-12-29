/**
 * «Зараз» для того, що програма ПОКАЗУЄ (за зразком Зерна). `TESTY_FIXED_NOW`
 * (ISO-момент) заморожує його для знімків екрана й e2e; у браузері тієї
 * змінної немає, там час ставить годинник Playwright. Моменти ЗАПИСУ
 * (`submittedAt`, `changedAt`…) беруть `new Date()` напряму.
 */
export function fixedNow(): string | null {
  const value = process.env.TESTY_FIXED_NOW;
  if (!value) return null;
  const moment = new Date(value);
  return Number.isNaN(moment.getTime()) ? null : moment.toISOString();
}

export function currentMoment(): Date {
  const fixed = fixedNow();
  return fixed ? new Date(fixed) : new Date();
}
