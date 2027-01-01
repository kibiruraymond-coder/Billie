# Billie

Billie is an online point-of-sale system for shops and supermarkets in Kenya. Cashiers sell from a till screen that works on any computer, tablet or phone, and the shop owner manages products, stock, staff and sales from their own account. One account can run many shops.

## What works today (version 1, step 2)

- Owner sign-up and log-in, with a first shop created at sign-up
- Back office: today's sales, profit and best sellers, low-stock alerts, and a shop switcher once there is more than one shop
- Products with barcode, category, price, cost, unit (piece, pack, kg, litre) and tax type, plus paste-in import from Excel
- Stock per shop: deliveries, stock counts, low-stock levels, and a history of every change
- Staff with 4 to 6 digit PINs, as cashiers or managers
- Till: set a device up once as a shop's till, cashiers unlock it with their PIN, scan barcodes or tap products, take cash with change shown, and print an 80 mm receipt
- Sales list for today, the last 7 days, or the last 30 days
- M-Pesa: the cashier types the customer's number and a PIN prompt pops up on their phone (Daraja STK push). The sale saves itself when Safaricom confirms. If the prompt fails, the cashier can type the M-Pesa code from a payment the customer made to the till themselves.
- Voids: cashiers need a manager's PIN; the stock goes back.
- Offline selling: the till page opens without internet, cash and M-Pesa-code sales are kept on the device, and they sync when the connection returns.
- KRA eTIMS (OSCU): each shop connects with its KRA PIN, branch ID and device serial. Every sale is sent to KRA after it completes, products are registered with KRA the first time they sell, voids become credit notes, and receipts carry the KRA signature and QR code. Anything that fails to send is retried automatically.
- Sales export: download any period as a spreadsheet (one row per item sold) from the Sales page.

Not built yet: SMS receipts (needs an SMS provider account), card payments, and partial refunds.

## Tech

Next.js 16 (App Router, server actions), TypeScript, Tailwind CSS 4, Drizzle ORM, MySQL.

## Run it on your computer

1. Install Node.js 22 and MySQL (or MariaDB).
2. Create a database and copy `.env.example` to `.env.local`, then fill in `DATABASE_URL` and a long random `SESSION_SECRET`.
3. Run:

   ```bash
   npm install --legacy-peer-deps
   npm run db:migrate
   npm run dev
   ```

4. Open http://localhost:3000 and create an account.

## Deploy on Hostinger

1. In hPanel, create a MySQL database and user. Note the host, database name, user and password.
2. Add a Node.js web app and import this GitHub repository. Hostinger redeploys on every push.
3. Use Node.js 22, build command `npm run build`, start command `npm start` (it applies database migrations, then starts the app).
4. Set environment variables:
   - `DATABASE_URL=mysql://USER:PASSWORD@HOST:3306/DATABASE`
   - `SESSION_SECRET=` a random string of at least 32 characters
   - `SECRETS_KEY=` another random string, used to encrypt each shop's M-Pesa keys. Never change it once shops have saved keys.
   - `APP_URL=https://your-domain` so Safaricom knows where to send payment results. Use your own domain with Hostinger's CDN disabled: on a temporary hostingersite.com address the CDN blocks Safaricom's calls and cannot be turned off
5. Turn on HTTPS for the domain. M-Pesa payment confirmations need it.

## M-Pesa set-up for a shop

1. On the Safaricom developer portal, create an app with M-Pesa Express. Test with the sandbox short code 174379 first.
2. In Billie, open Shops, then the shop's Settings, and fill in the M-Pesa section: account type (till or paybill), short code, till number, consumer key, consumer secret and passkey.
3. When going live, give Safaricom the callback URL shown on that page, then switch Mode to Live.

## KRA eTIMS set-up for a shop

1. Register the shop's branch for OSCU on the KRA eTIMS portal and note the device serial number. Billie must also be approved by KRA as a third-party integrator before shops can use it live.
2. In Billie, add the shop's KRA PIN under Shops, Settings, then fill in the eTIMS section: mode, branch ID (usually 00), device serial and a default KRA item class code. Products can override the item class code.
3. Press Save and connect. Billie fetches the device key from KRA and from then on sends every sale.

Billie was built against KRA's OSCU specification v2.0 and tested against a mock KRA server; the first run against the KRA sandbox may show field details to adjust.

## Checks

```bash
npm run typecheck
npm run lint
npm test                      # unit tests
TEST_DATABASE_URL=mysql://user:pass@localhost:3306/billie_test npm test   # adds database tests
```

## Changing the database

Edit `src/db/schema.ts`, run `npm run db:generate` to create a migration in `drizzle/`, and commit it. `npm start` applies it on the next deploy.
