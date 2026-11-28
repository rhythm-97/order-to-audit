# Order-to-Audit System
Demo video: <"https://drive.google.com/drive/folders/1ia0oCucej83IAMnIvYiQ3DV509oJL7K8?usp=drive_link">

Prototype for a small South Indian snacks manufacturer: salesman order -> GST invoice -> dispatch -> payment, linked with a BOM-based production loop and monthly auditor reports. Built for the NIT Tiruchirappalli (Centre for Digital Infrastructure) internship shortlisting task.

## Stack and why
Node.js + Express with SQLite (better-sqlite3) and plain HTML/CSS/JS screens. SQLite gives a real relational database with transactions and needs no setup, so the whole system runs with one command. Plain HTML keeps the salesman screen light for weak mobile networks. Money is stored as integer paise and quantities as integers in base units (g, ml, pieces), so nothing drifts through floating point rounding.

## Run
```
npm install
npm run setup     # creates and seeds factory.db with the section 5 master data (skips if data exists)
npm start         # http://localhost:3000
npm test          # unit tests + full benchmark scenario
```

To reset the data: stop the server, delete `factory.db`, run `npm run setup`.

## Test logins (password for all: `pass123`)
| Role | Username |
|---|---|
| Salesman | salesman_a, salesman_b |
| Factory admin | admin |
| Production supervisor | production |
| Accountant (read-only reports) | accountant |
| Owner | owner |

## Features built
**Must have:** login with 5 roles (server-side role checks); product, customer, raw material and BOM masters (seeded, read-only screen); mobile order entry and admin approval with stock check; GST invoice PDF; production run that updates raw and finished stock through the ledger; planned vs actual consumption and yield with variance flags; stock summary and stock ledger; sales register and stock report exportable to CSV.

**Should have:** purchases; payments, outstanding and ageing; cost per packet with overheads; GST summary (GSTR-1 B2B, B2C, HSN and GSTR-3B 3.1(a) shapes); variance alerts; owner dashboard.

**Also built:** invoice cancellation with credit note and stock return; append-only audit log; signed 7-day WhatsApp share link for invoices; purchase register, payments and production reports, all with CSV export.

## Benchmark results (section 5)
| Check | Expected | System |
|---|---|---|
| Flour closing | 120 kg | 120 kg |
| Oil closing | 19.5 L | 19.5 L |
| Pouches closing | 306 | 306 |
| Finished goods after run | 238 | 238 |
| After Retailer A dispatch | 88 | 88 |
| Yield variance | -6% flagged | -6% flagged |
| Oil variance | +5% flagged | +5% flagged |
| Retailer A invoice | 7,500 + 187.50 + 187.50 = 7,875 | same |
| Retailer A outstanding | 3,875 | 3,875 |
| Distributor B | shortage 32, IGST | shortage 32; IGST 300.00 on 6,000.00 if invoiced |
| Cost per packet | own figure | **Rs 31.14** |

Differences and notes:
- Spice mix closing is 3.8 kg (5 - 1.2) and cartons 21 (30 - 9); the task did not list these.
- Pouch variance is -3.0% and is not flagged because the tolerance rule is "more than 3%". Cartons (9 vs 10) are -10% and are flagged.
- Cost per packet: materials Rs 4,055.00 + labour 1,200 + gas/power 600 = Rs 5,855.00, divided by the 188 good packets = Rs 31.14. Selling price Rs 50.00, margin Rs 18.86 (37.72%). Wastage cost is carried by the good packets.

## Costing method
Weighted average of all receipts (opening and purchases) before the run. Flour: (100 kg x 42 + 60 kg x 45) / 160 = Rs 43.125/kg. Chosen because rates change between purchases and weighted average avoids sudden jumps while staying easy to explain to an auditor. Overheads (labour, gas/power) are recorded against a run and charged to that run's product.

## Assumptions
- GST 5% and HSN 21069099 for all snacks; dummy GSTINs and seller details; factory state is Tamil Nadu.
- Stock moves out at dispatch, not at invoice.
- Variance tolerance is 3% (more than 3% is flagged).
- Pouches used = good packets + damaged pouches, entered by the supervisor.
- Invoice numbers: INV/<financial year>/<4 digits>, financial year starts in April. Credit notes: CN/<financial year>/<4 digits>.

## Troubleshooting
- Windows `npm install` error "Could not find any Visual Studio installation": this repo includes an `.npmrc` with `ignore-scripts=true`, so `better-sqlite3` uses its bundled prebuilt binary and no C++ build tools are needed. If you still see "Could not locate the bindings file", delete `node_modules` and run `npm install` again, or install Visual Studio Build Tools (Desktop development with C++).
- To reset the data: stop the server, delete `factory.db`, run `npm run setup`.

## Known gaps
- Master data has no create/edit screens (seed script and read-only view only).
- Credit note has no PDF and is not shown in a GSTR-1 credit note section; cancelled invoices are excluded from register totals.
- Weighted average uses receipts before the run, not a strict moving average.
- Approved orders do not reserve stock; stock is re-checked at dispatch.
- Production runs cannot be edited after saving (no adjustment screen).
- Sessions are in memory, no login rate limiting, cookie `secure` flag not set (needs HTTPS hosting).
- Not built: offline order sync, batch and expiry, low-stock alerts, Tally export.