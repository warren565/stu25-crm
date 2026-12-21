# Stu 25 CRM + Daily Calendar

Mobile-first static dashboard for Stu 25 leads, bookings, callbacks, call recordings, and SignWell documents. Built with Vite, React, TypeScript, and Tailwind CSS for GitHub Pages.

Live Baserow rows stay in the browser. This repository contains no customer data, phone numbers, calendar events, or API tokens.

## Local development

```bash
npm install
npm run dev
```

```bash
npm run build
npm run preview
```

Vite is configured with `base: './'` so the built assets work at a GitHub Pages project URL such as `https://warrenthecreativeyt-creator.github.io/stu25-crm/`.

## Connect Baserow

The app reads these Baserow Cloud tables from database `902376`:

| Table | ID |
| --- | --- |
| Las Vegas Leads | `1398836` |
| Bookings | `1398837` |
| Callbacks | `1398838` |
| Call Recordings | `1398839` |
| SignWell Documents | `1398840` |

Rows are requested from:

`https://api.baserow.io/api/database/rows/table/<table_id>/?user_field_names=true&size=200`

The client follows `next` until every page is loaded and sends `Authorization: Token <token>`.

The token is stored only in `localStorage` under `stu25_baserow_token`.

- Paste the token on the connect screen, or
- Open the app once with `#token=<token>`. The app saves the token and immediately clears the hash with `window.history.replaceState`.

Use **Disconnect / Clear Token** in the header to remove it from this browser.

**Demo Mode (Sample Data)** on the connect screen loads clearly labeled fictional rows so the layout can be previewed without a token.

## GitHub Pages

`.github/workflows/deploy-pages.yml` builds on push to `main` and on `workflow_dispatch`, then deploys `./dist` with GitHub Pages Actions.

In the GitHub repository settings, set Pages source to **GitHub Actions**.

## Privacy

Do not commit `.env` files, Baserow tokens, exported table CSVs, or screenshots that contain real customer rows.
