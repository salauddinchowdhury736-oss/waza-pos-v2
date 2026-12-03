# WAZA POS v2

Store manager for a clothing brand: barcode stock-in and scan-to-sell billing, printable price stickers,
per-collection (code prefix) sales and profit reports, customers and loyalty, returns and exchanges,
staff roles with an audit log, and an AI business assistant.

Stack: React + Vite + TypeScript + Tailwind, Supabase (Postgres, Auth, Storage, Edge Functions), Vercel.
# DEMO LOGIN
email: salauddinchowdhury736@gmail.com

pass:121waza@

## How the codes work

- A product code is `PREFIX-NUMBER`, e.g. `RN-0923`. The letters are the collection; reports can be filtered by them.
- Each size has its own barcode: `RN-0923-M`, `RN-0923-L`. Barcodes are Code 128.
- "Auto-number" in the product form gives the next free number for a prefix, or type your own.

## Roles

| Role | Can do |
| --- | --- |
| Cashier | Scan and sell (up to 10% discount), look up customers and stock. Cannot see cost or profit. |
| Manager | Everything a cashier does, plus products, prices, costs, stock-in, labels, returns, reports, AI assistant, audit log. |
| Owner | Everything, plus approving staff and setting roles. |

The emails in the `owner_emails` table become active owners on sign-up. Everyone else signs up inactive and
must be approved in **Staff & Audit**. Keep Supabase's "Confirm email" setting switched on.

## Setup

1. Create a Supabase project and run `supabase/migrations/001…003` in order (SQL editor or `supabase db push`).
2. Deploy the AI function: `supabase functions deploy ai-assistant`, then set the secret
   `supabase secrets set ANTHROPIC_API_KEY=sk-ant-...`.
3. Copy `.env.example` to `.env.local` and fill in the project URL and publishable key.
4. `npm install && npm run dev`. Deploy on Vercel with the same two `VITE_` variables.

## Scanning

A USB or Bluetooth barcode scanner works like a keyboard: click the scan box (it is focused by default) and scan.
The camera button uses the browser's built-in barcode detector (Chrome on Android/desktop).

## Printing stickers

Labels → pick products or a whole collection → choose paper (50×30 mm roll, 40×25, 58×40 or A4 sheet) → Print.
In the print dialog choose the label printer, set margins to None and scale to 100%.
