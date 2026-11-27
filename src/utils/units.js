// String-la irundhu direct-ah integer. Float use panna maatom.
// parseDecimal("10.5", 1000) -> 10500  (litre -> ml)
// parseDecimal("45.50", 100) -> 4550   (rupees -> paise)
function parseDecimal(str, factor) {
  const digits = String(factor).length - 1; // 1000 -> 3, 100 -> 2, 1 -> 0
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(str).trim());
  if (!m || m[1].length > 9) return null;
  const frac = m[2] || '';
  if (frac.length > digits) return null;
  const fracValue = digits > 0 ? Number(frac.padEnd(digits, '0')) : 0;
  return Number(m[1]) * factor + fracValue;
}

module.exports = { parseDecimal };