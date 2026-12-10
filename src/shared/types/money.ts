/**
 * Money value object type definitions.
 * Monetary values are stored as integer minor currency units (e.g. 100.50 EGP = 10050).
 * All monetary calculations MUST use integer arithmetic only.
 */

export type CurrencyCode = 'EGP' | 'USD' | 'EUR' | 'GBP';

export interface MoneyProps {
  readonly amount: number; // minor currency units (integer)
  readonly currency: CurrencyCode;
}

export interface Money {
  readonly amount: number;
  readonly currency: CurrencyCode;
  readonly isZero: boolean;
  readonly isPositive: boolean;
  readonly isNegative: boolean;
  add(other: Money): Money;
  subtract(other: Money): Money;
  negate(): Money;
  abs(): Money;
  equals(other: Money): boolean;
  greaterThan(other: Money): boolean;
  greaterThanOrEqual(other: Money): boolean;
  lessThan(other: Money): boolean;
  lessThanOrEqual(other: Money): boolean;
  toMajorUnits(): number; // e.g. 10050 -> 100.50 (for display only)
  toString(): string;
  format(options?: Intl.NumberFormatOptions): string;
}

/**
 * Result of a money operation that may fail.
 */
export interface MoneyResult<T> {
  readonly ok: boolean;
  readonly value?: T;
  readonly error?: string;
}

export const MAX_SAFE_MONEY_AMOUNT = Number.MAX_SAFE_INTEGER;

/**
 * Create a Money value object from minor units.
 * Throws if amount is not a finite integer or exceeds safe integer range.
 */
export function createMoney(amount: number, currency: CurrencyCode): Money {
  if (!Number.isFinite(amount)) {
    throw new Error(`Money amount must be a finite number, got ${amount}`);
  }
  if (!Number.isInteger(amount)) {
    throw new Error(`Money amount must be an integer minor unit, got ${amount}`);
  }
  if (Math.abs(amount) > MAX_SAFE_MONEY_AMOUNT) {
    throw new Error(`Money amount ${amount} exceeds safe integer range`);
  }

  const isZero = amount === 0;
  const isPositive = amount > 0;
  const isNegative = amount < 0;

  return {
    amount,
    currency,
    isZero,
    isPositive,
    isNegative,
    add(other: Money): Money {
      if (this.currency !== other.currency) {
        throw new Error(
          `Cannot add money with different currencies: ${this.currency} and ${other.currency}`,
        );
      }
      return createMoney(this.amount + other.amount, this.currency);
    },
    subtract(other: Money): Money {
      if (this.currency !== other.currency) {
        throw new Error(
          `Cannot subtract money with different currencies: ${this.currency} and ${other.currency}`,
        );
      }
      return createMoney(this.amount - other.amount, this.currency);
    },
    negate(): Money {
      return createMoney(-this.amount, this.currency);
    },
    abs(): Money {
      return createMoney(Math.abs(this.amount), this.currency);
    },
    equals(other: Money): boolean {
      return this.currency === other.currency && this.amount === other.amount;
    },
    greaterThan(other: Money): boolean {
      if (this.currency !== other.currency) {
        throw new Error(
          `Cannot compare money with different currencies: ${this.currency} and ${other.currency}`,
        );
      }
      return this.amount > other.amount;
    },
    greaterThanOrEqual(other: Money): boolean {
      if (this.currency !== other.currency) {
        throw new Error(
          `Cannot compare money with different currencies: ${this.currency} and ${other.currency}`,
        );
      }
      return this.amount >= other.amount;
    },
    lessThan(other: Money): boolean {
      if (this.currency !== other.currency) {
        throw new Error(
          `Cannot compare money with different currencies: ${this.currency} and ${other.currency}`,
        );
      }
      return this.amount < other.amount;
    },
    lessThanOrEqual(other: Money): boolean {
      if (this.currency !== other.currency) {
        throw new Error(
          `Cannot compare money with different currencies: ${this.currency} and ${other.currency}`,
        );
      }
      return this.amount <= other.amount;
    },
    toMajorUnits(): number {
      // Default: 2 decimal places. Extensible via currency precision config.
      return this.amount / 100;
    },
    toString(): string {
      const sign = this.amount < 0 ? '-' : '';
      const abs = Math.abs(this.amount);
      const major = Math.floor(abs / 100);
      const minor = abs % 100;
      return `${sign}${major}.${String(minor).padStart(2, '0')} ${this.currency}`;
    },
    format(options?: Intl.NumberFormatOptions): string {
      return new Intl.NumberFormat('en-EG', {
        style: 'currency',
        currency: this.currency,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        ...options,
      }).format(this.toMajorUnits());
    },
  };
}

/**
 * Create a Money value object from a displayed major-units value (e.g. 100.50).
 * Converts to minor units with explicit rounding (half away from zero).
 * Does NOT silently truncate.
 */
export function moneyFromMajorUnits(value: number, currency: CurrencyCode): Money {
  if (!Number.isFinite(value)) {
    throw new Error(`Money value must be finite, got ${value}`);
  }
  const [coefficient, exponent = '0'] = Math.abs(value).toString().split('e');
  const shifted = Number(`${coefficient}e${Number(exponent) + 2}`);
  const minor = Math.sign(value) * Math.round(shifted);
  return createMoney(minor, currency);
}

export function moneyZero(currency: CurrencyCode): Money {
  return createMoney(0, currency);
}

export default {
  createMoney,
  moneyFromMajorUnits,
  moneyZero,
  MAX_SAFE_MONEY_AMOUNT,
};
