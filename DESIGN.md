# Design note

## Data model
```mermaid
erDiagram
  USERS ||--o{ ORDERS : "salesman places"
  CUSTOMERS ||--o{ ORDERS : has
  ORDERS ||--|{ ORDER_ITEMS : contains
  ORDERS ||--o| INVOICES : "billed as"
  INVOICES ||--|{ INVOICE_ITEMS : contains
  INVOICES ||--o{ PAYMENTS : "paid by"
  INVOICES ||--o| CREDIT_NOTES : "cancelled by"
  ITEMS ||--o| PRODUCTS : "sold as"
  ITEMS ||--o{ BOM : "finished item has"
  BOM ||--|{ BOM_LINES : needs
  ITEMS ||--o{ BOM_LINES : "used in"
  ITEMS ||--o{ STOCK_LEDGER : moves
  PURCHASES ||--|{ PURCHASE_LINES : contains
  PRODUCTION_RUNS ||--|{ PRODUCTION_RUN_LINES : consumes
  PRODUCTION_RUNS ||--o{ RUN_OVERHEADS : costs
  USERS ||--o{ AUDIT_LOG : writes
```
Raw materials, packaging and finished goods share one `items` table (type column), so one ledger handles all stock.

## How stock is computed
`stock_ledger` is append-only: every movement is one signed row (`qty_base`) with `movement_type` (opening, purchase, production_issue, production_output, sale, sale_return) and a source reference (`ref_table`, `ref_id`). A balance is always `SUM(qty_base)` for the item, never a stored number. opening + receipts - issues - sales +/- adjustments = closing, and every row links to its purchase, production run or invoice.

## BOM and production
`bom` stores expected yield per batch; `bom_lines` stores standard quantity per item per batch. A production run (one DB transaction) checks stock, saves planned and actual quantity per line, writes negative ledger rows for consumption and a positive row for finished goods. Variance is computed in basis points: `(actual - planned) * 10000 / planned`; a line or the yield is flagged when the absolute value is more than 300 (3%).

## Units and money
All quantities are integers in base units (kg -> g, L -> ml, pieces). Screens use display units and the server converts with string parsing (`parseDecimal`), never floats. Money is integer paise. GST is computed per invoice line: same state (Tamil Nadu) gives CGST + SGST (half rate each), otherwise IGST.

## Costing
Weighted average of receipts before the run: `cost = qty x (sum(receipt qty x rate) / sum(receipt qty))`. Run cost = materials + overheads recorded for the run; cost per packet = run cost / good packets. Margin = selling price - cost per packet.

## Integrity and security
Invoice and production writes are single transactions. Posted invoices are never deleted: cancellation creates a credit note, returns stock if dispatched and keeps the invoice number used. Audit log records user, time, action and before/after values for edits, approvals, invoices, payments, cancellations and production entries. Passwords use scrypt with a per-user salt; sessions are httpOnly cookies regenerated on login; every API route enforces its role on the server; prices and salesman id never come from the client; reports escape CSV formula characters.