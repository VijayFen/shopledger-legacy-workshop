# ShopLedger

ShopLedger is a point-of-sale and ledger app for small retail and wholesale shops. It brings billing, stock, customer credit (Khata), and GST reconciliation into one browser interface. The repository includes sample shop data so you can explore the workflows locally.

## Run locally

Use **Node.js 22.13 or newer** and npm. SQLite is built into Node.js.

```sh
git clone https://github.com/VijayFen/shopledger-legacy-workshop.git
cd shopledger-legacy-workshop
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). On first launch, create an owner account with a four- to eight-digit PIN and save the recovery code in a private place.

### Try the counter

1. Add a sample product to a bill. Preview the GST and see how a coupon changes the total.
2. Place the order, then open its printable invoice from **Order History**.
3. Open **GST Audit** to compare the invoice tax and total with the order ledger.

## Features

| Area | What you can do |
| --- | --- |
| Billing and invoices | Preview GST and coupon discounts, edit pending bills, and print multi-page invoices with a shop logo. Checkout and invoice calculations use the same pricing logic. |
| Stock and purchasing | Receive supplier purchases, track sellable stock and wholesale holds, scan barcodes, and print product labels. Process returns and print credit notes. |
| Customer credit | Bill to Khata accounts, track balances, and record settlements. |
| Supplier payments | Record payments, import bank lines, and reconcile full or partial payments. |
| Shop and staff | Manage shop details, coupons, and owner or cashier accounts. Create a one-time backup code for owner PIN recovery and record cash drawer closes. |
| Reporting | Review GST mismatches and export the supported GST and ledger reports. |

## Storage and configuration

| Setting | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `SHOPLEDGER_DB` | `data/shopledger.sqlite` | Override the database path. A path ending in `.json` selects JSON storage. |
| `ADMIN_KEY` | Unset | Enables the guarded admin ledger export when configured. |

A new SQLite database is initialized from the sample records in `data/db.json`. Day-to-day changes go to the SQLite file. Back up existing databases before upgrading. Keep live data, admin keys, and recovery credentials outside version control. Run the demo locally and keep it off public networks.

## Tests

```sh
npm test
```

The suite covers invoice reconciliation, stock, customer credit, staff permissions and PIN recovery, returns, bank matching, PDF invoices, barcode labels, and SQLite persistence. It writes to temporary databases. The core tests read the bundled sample data as a fixture.

## Code map

| Path | Purpose |
| --- | --- |
| `server.js` | Express setup, static assets, and printable document routes |
| `public/` | Browser interface and counter workflows |
| `routes/` | API for sign-in, orders, inventory, accounts, and reports |
| `lib/` | Pricing, GST, PDFs, inventory, authentication, and persistence |
| `data/db.json` | Bundled demonstration records |
| `tests/` | Core workflow and SQLite tests |

## Workshop submission

The focused invoice and GST fix, with its regression tests, is available in [workshop PR #505](https://github.com/SampurnR/shopledger-legacy-workshop/pull/505). This fork's `main` also includes the subsequent ShopLedger enhancements.
