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

Coming next: M-Pesa STK push, KRA eTIMS invoices, SMS receipts, refunds and voids, more reports, and offline selling.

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
5. Turn on HTTPS for the domain. M-Pesa payment confirmations will need it.

## Checks

```bash
npm run typecheck
npm run lint
npm test                      # unit tests
TEST_DATABASE_URL=mysql://user:pass@localhost:3306/billie_test npm test   # adds database tests
```

## Changing the database

Edit `src/db/schema.ts`, run `npm run db:generate` to create a migration in `drizzle/`, and commit it. `npm start` applies it on the next deploy.
