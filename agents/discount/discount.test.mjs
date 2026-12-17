import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDiscount } from './discount.mjs';
import { capability } from './capability.mjs';

test('Manifestteki örneği hesaplar', () => {
  const { input, output } = capability.examples[0];
  assert.deepEqual(calculateDiscount(input), output);
});

for (const [fiyatKurus, indirimYuzde, expected] of [
  [100, 0, 100], [100, 100, 0], [0, 30, 0], [101, 50, 50], [1999, 10, 1799]
]) {
  test(fiyatKurus + ' kuruş, %' + indirimYuzde, () => {
    const result = calculateDiscount({ fiyatKurus, indirimYuzde });
    assert.equal(result.odenecekKurus, expected);
    assert.equal(result.indirimKurus + result.odenecekKurus, fiyatKurus);
  });
}
