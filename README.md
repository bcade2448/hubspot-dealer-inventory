# HubSpot Dealer Inventory

A HubSpot app that publishes a vehicle dealer's inventory as a searchable section of their HubSpot website. It reads the dealer's inventory feed, stores each vehicle in HubDB, indexes it in Algolia, and serves a search page plus an SEO-friendly page for every vehicle.

It is multi-tenant: one deployment serves many dealers, each with their own HubSpot account, HubDB table, and search index. It was designed around commercial trucks, but handles any vehicle with a VIN, year, make, and model.

## Features

**For dealers**

- CSV, XML, or JSON feeds, including password-protected ones
- Automatic column matching for common feed formats, with a report of what was and wasn't found
- Hourly sync. Vehicles that leave the feed are marked sold and drop out of search
- Add, edit, or delete vehicles by hand. The feed never overwrites hand-managed vehicles
- Photo uploads to the dealer's own HubSpot file library
- Brand colors and page title editable in HubSpot theme settings

**For shoppers**

- Instant search with filters for condition, price, location, year, make, model, and more
- Server-rendered vehicle pages with photos, specs, and schema.org markup
- Inquiry forms that create contacts in the dealer's HubSpot CRM

## How it works

```
Dealer feed (CSV / XML / JSON)
        |
        v
Backend on Vercel  ---->  HubDB    ---->  Vehicle pages (server-rendered)
  hourly sync      ---->  Algolia  ---->  Search page (React widget)
        |
        v
Supabase (dealer settings, encrypted tokens, sync history)
```

When a dealer installs the app, the backend creates their HubDB table, configures their Algolia index, creates an inquiry form, uploads the theme, and creates a draft inventory page. The dealer enters a feed URL in the app's settings and publishes the page.

| Folder | Contents |
| --- | --- |
| `backend/` | Vercel API routes, business logic, database migrations, and page templates |
| `sync/` | Feed parsing, HubDB and Algolia sync. Used by the backend, or run on its own |
| `storefront/` | React search widget (Vite, Tailwind CSS, Algolia InstantSearch) |
| `dealer-inventory/` | HubSpot project: app configuration and settings page |
| `seed/` | Sample inventory with made-up VINs |

## Requirements

- Node.js 22 or later
- A HubSpot developer account and the [HubSpot CLI](https://developers.hubspot.com/docs/developer-tooling/local-development/hubspot-cli/install-the-cli)
- For each dealer, a HubSpot plan that includes HubDB and dynamic pages
- [Vercel](https://vercel.com), [Supabase](https://supabase.com), and [Algolia](https://www.algolia.com) accounts. The hourly cron needs a Vercel plan that allows it

## Setup

### 1. Database

Create a Supabase project and run the files in `backend/supabase/migrations/` in order. Row-level security is on with no policies, so only the service role key can read the tables.

### 2. HubSpot app

Replace `https://your-backend.example.com` with your backend's URL in both files:

- `dealer-inventory/src/app/app-hsmeta.json` (also set your support contacts here)
- `dealer-inventory/src/app/settings/SettingsPage.tsx`

Then upload the project:

```bash
cd dealer-inventory
hs project upload
```

Copy the app's client ID and secret from HubSpot for the next step.

### 3. Backend

Import the repo into Vercel with `backend` as the root directory, and allow the build to include files outside it. The backend imports code from `sync/` and builds `storefront/`.

Set every variable in `backend/.env.example`:

| Variable | Description |
| --- | --- |
| `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET` | From your HubSpot app |
| `HUBSPOT_REDIRECT_URI` | `<your backend URL>/api/oauth/callback`. Must match `app-hsmeta.json` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | From your Supabase project |
| `TOKEN_ENC_KEY` | 32 random bytes, base64. Generate with `openssl rand -base64 32` |
| `ALGOLIA_APP_ID`, `ALGOLIA_ADMIN_KEY` | Used on the server to write records and settings |
| `ALGOLIA_SEARCH_KEY` | Search-only key. Published in the page source |
| `SELF_URL` | Your backend URL. The hourly sync uses it to call itself |
| `ASSET_BASE_URL` | `<your backend URL>/widget` |
| `SYNC_SECRET`, `CRON_SECRET` | Separate random values that protect the sync endpoints |

### 4. Install

Open your app's install URL from HubSpot and approve it for a test account. In the app's settings, open **Inventory feed**, enter a feed URL, and select **Save & sync now**. Then select **Publish inventory page**. The page is created at `/inventory`.

## Feed format

Only VIN, year, make, and model are needed for a useful listing. Common names for each column are recognized, so most exports work unchanged. `backend/public/inventory-template.csv` shows the supported columns, and `sync/src/adapters/field-map.ts` holds the full list of aliases.

Columns that aren't recognized are kept as extra specs. If a feed returns no usable vehicles, the sync stops without changing the site.

## Local development

Run the tests:

```bash
cd sync && npm ci && npm test
cd ../backend && npm ci && npm test
```

Preview the search widget with sample data, using a separate Algolia app or index:

```bash
# Load the sample data. Set the ALGOLIA_ values in sync/.env first.
cd sync
cp .env.example .env
node --import tsx --env-file=.env src/seed-algolia.ts

# Start the widget. Set the VITE_ values in storefront/.env first.
cd ../storefront
npm ci
cp .env.example .env
npm run dev
```

## Security

- OAuth tokens and feed passwords are encrypted with AES-256-GCM before they are stored.
- Settings requests are verified with HubSpot's v3 request signature.
- Photo uploads require a signed ticket that expires after 15 minutes.
- Feed URLs must use HTTPS and can't point to private IP addresses. Redirects are checked the same way.

Please report vulnerabilities privately through the repo's **Security** tab instead of opening an issue.

## Known limitations

- **One search key for all dealers.** Every dealer's page uses the same search-only key, so it can query any dealer's index in that Algolia app. Don't index anything that isn't public.
- **No sort menu on published pages.** Sorting needs Algolia replica indexes, which the installer doesn't create. If you add them, set `sortReplicas: true` in `backend/templates/inventory-dynamic.html`.
- **No line breaks inside CSV fields.** Quoted commas work, but a field that spans several lines is read as separate rows.
- **English and US dollars only.**
- **Uninstalls are detected at the next sync,** when HubSpot rejects the stored token.

## License

[MIT](LICENSE), except as noted in [NOTICE.md](NOTICE.md) for parts of the storefront interface.

## Author

Built by [Brandon Cade](https://github.com/bcade2448).

This is an independent project and is not affiliated with or endorsed by HubSpot, Algolia, Vercel, or Supabase.
