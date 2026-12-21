import {
  createMoney,
  deserializeMoney,
  moneyFromMajorUnits,
  moneyZero,
  parseMoney,
  serializeMoney,
} from '../../src/shared/types/money';

describe('Money value object', () => {
  it('adds and subtracts integer minor units', () => {
    const cash = createMoney(10050, 'EGP');
    const purchase = createMoney(2050, 'EGP');
    expect(cash.add(purchase).amount).toBe(12100);
    expect(cash.subtract(purchase).amount).toBe(8000);
  });

  it('rejects unsafe monetary amounts', () => {
    expect(() => createMoney(Number.MAX_SAFE_INTEGER + 1, 'EGP')).toThrow();
  });

  it('rejects mixed currencies', () => {
    expect(() => createMoney(100, 'EGP').add(createMoney(100, 'USD'))).toThrow();
  });

  it('creates zero money', () => {
    expect(moneyZero('EGP').isZero).toBe(true);
  });
  it('parses exact decimal and Arabic numeric input', () => {
    expect(parseMoney('100.50', 'EGP').amount).toBe(10050);
    expect(parseMoney('١٠٠٫٥٠', 'EGP').amount).toBe(10050);
    expect(parseMoney('؜-١٬٢٣٤٫٥٠', 'EGP').amount).toBe(-123450);
    expect(() => parseMoney('١٢٬٣٤٫٥٠', 'EGP')).toThrow(/invalid/i);
    expect(parseMoney('-0.01', 'EGP').amount).toBe(-1);
  });

  it('rejects excess precision instead of silently rounding', () => {
    expect(() => parseMoney('1.005', 'EGP')).toThrow(/precision/i);
    expect(() => moneyFromMajorUnits(1.005, 'EGP')).toThrow(/precision/i);
    expect(() => parseMoney('NaN', 'EGP')).toThrow(/invalid/i);
    expect(() => parseMoney('Infinity', 'EGP')).toThrow(/invalid/i);
  });

  it('rejects overflow during arithmetic', () => {
    expect(() => createMoney(Number.MAX_SAFE_INTEGER, 'EGP').add(createMoney(1, 'EGP'))).toThrow();
  });

  it('serializes minor units exactly across IPC boundaries', () => {
    const serialized = serializeMoney(parseMoney('90071992547409.91', 'EGP'));
    expect(serialized).toEqual({ amount: '9007199254740991', currency: 'EGP' });
    expect(deserializeMoney(serialized).amount).toBe(9007199254740991);
  });

  it('formats both signs at the safe-integer boundary with exact cents', () => {
    expect(createMoney(Number.MAX_SAFE_INTEGER, 'EGP').format()).toMatch(/90,071,992,547,409\.91/);
    expect(createMoney(-Number.MAX_SAFE_INTEGER, 'EGP').format({ style: 'decimal', useGrouping: false }))
      .toBe('-90071992547409.91');
  });
});
