# Treats By Rii – dessert shop

Static site (HTML/CSS/JS) + one serverless function for Mailgun.

1. **Edit shop details**: `js/config.js` (bank, WhatsApp number, contact info).
2. **Edit products**: `js/products.js`. Optional photos: `images/<product-id>.jpg`.
3. **Supabase**: create a project, run `supabase.sql`, put the URL + anon key in `js/config.js`.
   Auth > Providers: enable Email and Google. Auth > URL Configuration: add your site URL.
4. **Mailgun**: add a verified sending domain (sandbox only emails authorised recipients).
5. **Deploy to Vercel** (import this folder). Add the variables from `.env.example`.
   For local testing run `npx vercel dev`.
