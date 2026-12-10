import { createMoney, moneyZero, moneyFromMajorUnits } from '../../src/shared/types/money';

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
  it('rounds half minor units away from zero', () => {
    expect(moneyFromMajorUnits(1.005, 'EGP').amount).toBe(101);
    expect(moneyFromMajorUnits(-1.005, 'EGP').amount).toBe(-101);
    expect(moneyFromMajorUnits(4e-7, 'EGP').isZero).toBe(true);
  });

  it('rejects overflow during arithmetic', () => {
    expect(() => createMoney(Number.MAX_SAFE_INTEGER, 'EGP').add(createMoney(1, 'EGP'))).toThrow();
  });
});
