const test = require('node:test');
const assert = require('node:assert/strict');
const { parseDecimal } = require('../utils/units');
const { rupees, qtyText } = require('../utils/report');
const { computeLineTax, financialYear } = require('../services/gst');

test('parseDecimal converts strings to integers without floats', () => {
  assert.equal(parseDecimal('10.5', 1000), 10500);
  assert.equal(parseDecimal('45.50', 100), 4550);
  assert.equal(parseDecimal('60', 1000), 60000);
  assert.equal(parseDecimal('1.2345', 1000), null); // too many decimals
  assert.equal(parseDecimal('1.5', 1), null);       // pieces cannot be fractional
  assert.equal(parseDecimal('abc', 100), null);
});

test('rupees and qtyText formatting', () => {
  assert.equal(rupees(18750), '187.50');
  assert.equal(rupees(-5), '-0.05');
  assert.equal(qtyText(10500, 1000), '10.5');
  assert.equal(qtyText(3800, 1000), '3.8');
  assert.equal(qtyText(194, 1), '194');
});

test('GST: same state gives CGST + SGST', () => {
  const t = computeLineTax({ qty: 150, pricePaise: 5000, gstRatePercent: 5, customerState: 'Tamil Nadu' });
  assert.deepEqual(t, { taxable: 750000, cgst: 18750, sgst: 18750, igst: 0, total: 787500 });
});

test('GST: other state gives IGST', () => {
  const t = computeLineTax({ qty: 120, pricePaise: 5000, gstRatePercent: 5, customerState: 'Karnataka' });
  assert.deepEqual(t, { taxable: 600000, cgst: 0, sgst: 0, igst: 30000, total: 630000 });
});

test('financial year runs April to March', () => {
  assert.equal(financialYear('2026-11-27'), '2026-27');
  assert.equal(financialYear('2027-03-31'), '2026-27');
  assert.equal(financialYear('2027-04-01'), '2027-28');
});