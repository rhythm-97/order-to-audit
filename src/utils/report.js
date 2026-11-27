// Paise (integer) -> "7500.00". Float illa, integer math.
function rupees(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return sign + Math.floor(abs / 100) + '.' + String(abs % 100).padStart(2, '0');
}

// Base unit qty -> display unit text. 10500 ml -> "10.5"
function qtyText(base, factor) {
  const digits = String(factor).length - 1;
  const sign = base < 0 ? '-' : '';
  const abs = Math.abs(base);
  if (digits === 0) return sign + abs;
  const whole = Math.floor(abs / factor);
  const frac = String(abs % factor).padStart(digits, '0').replace(/0+$/, '');
  return sign + whole + (frac ? '.' + frac : '');
}

function cell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // CSV injection thadukka: =, +, -, @ la start aana text-a Excel formula-va run pannum
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) {
    s = "'" + s;
  }
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(cell).join(',')];
  for (const r of rows) lines.push(r.map(cell).join(','));
  return '\uFEFF' + lines.join('\r\n') + '\r\n'; // BOM: Excel UTF-8 sariya padikkum
}

module.exports = { rupees, qtyText, toCsv };