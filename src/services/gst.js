const FACTORY_STATE = 'Tamil Nadu';

// Oru line-ku tax. Ellam integer paise.
function computeLineTax({ qty, pricePaise, gstRatePercent, customerState }) {
  const taxable = qty * pricePaise;

  if (customerState === FACTORY_STATE) {
    // Same state: CGST + SGST (rate-oda paadhi paadhi)
    const half = Math.round((taxable * gstRatePercent) / 200);
    return { taxable, cgst: half, sgst: half, igst: 0, total: taxable + half * 2 };
  }
  // Vera state: IGST
  const igst = Math.round((taxable * gstRatePercent) / 100);
  return { taxable, cgst: 0, sgst: 0, igst, total: taxable + igst };
}

// Financial year: April to March. Nov 2026 -> "2026-27"
function financialYear(dateStr) {
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

module.exports = { FACTORY_STATE, computeLineTax, financialYear };