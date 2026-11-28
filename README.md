# ShopLedger

ShopLedger is a small-shop billing and inventory app for retail and wholesale counters. It combines a point of sale, a stock register, customer credit accounts (Khata), and GST invoice reconciliation in one browser interface.

## What you can do

- Create bills, apply coupons, and preview GST before checkout.
- Track sellable stock and wholesale reservations, receive purchases, and process returns.
- Record Khata receipts, supplier payments, and cash drawer closes.
- Print invoices and credit notes, and compare invoice totals with the order ledger.
- Manage shop settings and staff accounts using owner and cashier roles.

## Run locally

Use Node.js 22.13 or newer with npm. The app uses Node's built-in SQLite module.

```sh
git clone https://github.com/VijayFen/shopledger-legacy-workshop.git
cd shopledger-legacy-workshop
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). On first launch, choose an owner name and a PIN of four to eight digits, then save the recovery code somewhere private. Sign in and open the counter to try a sample bill.

## Storage and configuration

| Setting | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `SHOPLEDGER_DB` | `data/shopledger.sqlite` | Path to the local ledger database |
| `ADMIN_KEY` | Unset | Enables the guarded admin export when configured |

A new default SQLite database is initialized from the sample records in `data/db.json`. Day-to-day activity is stored in the SQLite file. Keep your live database, admin key, and recovery code outside Git. Back up the SQLite file before changing storage settings. Use this setup locally and keep it off public networks.

## Run the tests

```sh
node --test
```

This runs both the core workflow and SQLite tests. The tests write to temporary databases. The core tests use the bundled sample data as a fixture.

## Code map

| Path | Purpose |
| --- | --- |
| `server.js` | Express setup, static app, and printable invoice and credit-note routes |
| `public/` | Counter interface and browser code |
| `routes/` | API for sign-in, products, orders, customers, reports, and desk workflows |
| `lib/` | Billing, inventory, tax, ledger, authentication, and storage logic |
| `data/db.json` | Sample shop data used to initialize a new ledger |
| `tests/` | Core workflow and SQLite tests |
