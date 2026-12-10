import { createMoney, moneyZero } from '../../src/shared/types/money';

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
});
