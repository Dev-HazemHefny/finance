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
  toMinorUnitsString(): string;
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
export const MAX_ACCOUNTING_LINE_AMOUNT = 1_000_000_000_000_000;
export const MAX_ACCOUNTING_AGGREGATE_AMOUNT = MAX_SAFE_MONEY_AMOUNT;

const CURRENCY_PRECISION: Readonly<Record<CurrencyCode, number>> = {
  EGP: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
};

function assertCurrency(currency: CurrencyCode): void {
  if (!Object.prototype.hasOwnProperty.call(CURRENCY_PRECISION, currency)) {
    throw new Error(`Unsupported currency: ${currency}`);
  }
}

function assertSafeMinorUnits(amount: bigint): void {
  if (amount > BigInt(MAX_SAFE_MONEY_AMOUNT) || amount < -BigInt(MAX_SAFE_MONEY_AMOUNT)) {
    throw new Error(`Money amount exceeds safe integer range`);
  }
}

/**
 * Create a Money value object from minor units.
 * Throws if amount is not a finite integer or exceeds safe integer range.
 */
export function createMoney(amount: number, currency: CurrencyCode): Money {
  assertCurrency(currency);
  if (!Number.isFinite(amount)) {
    throw new Error(`Money amount must be a finite number, got ${amount}`);
  }
  if (!Number.isInteger(amount)) {
    throw new Error(`Money amount must be an integer minor unit, got ${amount}`);
  }
  if (Math.abs(amount) > MAX_SAFE_MONEY_AMOUNT) {
    throw new Error(`Money amount ${amount} exceeds safe integer range`);
  }
  const minorUnits = BigInt(amount);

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
      const result = minorUnits + BigInt(other.amount);
      assertSafeMinorUnits(result);
      return createMoney(Number(result), this.currency);
    },
    subtract(other: Money): Money {
      if (this.currency !== other.currency) {
        throw new Error(
          `Cannot subtract money with different currencies: ${this.currency} and ${other.currency}`,
        );
      }
      const result = minorUnits - BigInt(other.amount);
      assertSafeMinorUnits(result);
      return createMoney(Number(result), this.currency);
    },
    negate(): Money {
      const result = -minorUnits;
      assertSafeMinorUnits(result);
      return createMoney(Number(result), this.currency);
    },
    abs(): Money {
      const result = minorUnits < 0n ? -minorUnits : minorUnits;
      assertSafeMinorUnits(result);
      return createMoney(Number(result), this.currency);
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
      return this.amount / (10 ** CURRENCY_PRECISION[this.currency]);
    },
    toMinorUnitsString(): string {
      return minorUnits.toString();
    },
    toString(): string {
      const sign = this.amount < 0 ? '-' : '';
      const abs = minorUnits < 0n ? -minorUnits : minorUnits;
      const precision = CURRENCY_PRECISION[this.currency];
      const divisor = 10n ** BigInt(precision);
      const major = abs / divisor;
      const minor = abs % divisor;
      return `${sign}${major}.${String(minor).padStart(precision, '0')} ${this.currency}`;
    },
    format(options?: Intl.NumberFormatOptions): string {
      return new Intl.NumberFormat('en-EG', {
        style: 'currency',
        currency: this.currency,
        minimumFractionDigits: CURRENCY_PRECISION[this.currency],
        maximumFractionDigits: CURRENCY_PRECISION[this.currency],
        ...options,
      }).format(this.toMajorUnits());
    },
  };
}

/**
 * Parse an exact decimal string. Arabic digits and separators are normalized.
 * Excess precision is rejected rather than rounded.
 */
export function parseMoney(value: string, currency: CurrencyCode): Money {
  assertCurrency(currency);
  const normalized = value.trim()
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[٫,]/g, '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) {
    throw new Error(`Invalid monetary decimal value: ${value}`);
  }
  const negative = normalized.startsWith('-');
  const unsigned = normalized.replace(/^[+-]/, '');
  const [wholePart = '0', fractionPart = ''] = unsigned.split('.');
  const precision = CURRENCY_PRECISION[currency];
  if (fractionPart.length > precision) {
    throw new Error(`Money value exceeds ${currency} precision`);
  }
  const minorUnits = BigInt(`${wholePart || '0'}${fractionPart.padEnd(precision, '0')}`) * (negative ? -1n : 1n);
  assertSafeMinorUnits(minorUnits);
  return createMoney(Number(minorUnits), currency);
}

/**
 * Convert a number only after its canonical decimal representation has been
 * validated. This is intentionally not a general floating-point conversion.
 */
export function moneyFromMajorUnits(value: number, currency: CurrencyCode): Money {
  if (!Number.isFinite(value)) {
    throw new Error(`Money value must be finite, got ${value}`);
  }
  return parseMoney(value.toString(), currency);
}

export function moneyZero(currency: CurrencyCode): Money {
  return createMoney(0, currency);
}

export interface SerializedMoney {
  readonly amount: string;
  readonly currency: CurrencyCode;
}

export function serializeMoney(money: Money): SerializedMoney {
  return { amount: money.toMinorUnitsString(), currency: money.currency };
}

export function deserializeMoney(serialized: SerializedMoney): Money {
  if (!/^-?\d+$/.test(serialized.amount)) {
    throw new Error('Invalid serialized money amount');
  }
  return createMoney(Number(serialized.amount), serialized.currency);
}

export default {
  createMoney,
  parseMoney,
  moneyFromMajorUnits,
  moneyZero,
  serializeMoney,
  deserializeMoney,
  MAX_SAFE_MONEY_AMOUNT,
  MAX_ACCOUNTING_LINE_AMOUNT,
  MAX_ACCOUNTING_AGGREGATE_AMOUNT,
};
