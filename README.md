# ChristopheImmo

Astro marketing site for furnished rentals (listings, detail pages, galleries, Leaflet map). Built to work around Leboncoin’s free-account listing limit.

**Live:** https://christopheimmo.axel-lapierre.dev

## Stack

- **Astro** — static site
- **Swiper** — image galleries
- **Leaflet** — map
- **PostHog** — analytics (optional via env)
- **Netlify** — hosting, plus one function for the admin API
- Property data in `src/data/properties.json`

## Project structure

```
/
├── public/images/          # property photos
├── src/
│   ├── components/
│   ├── data/properties.json
│   ├── layouts/
│   ├── pages/
│   │   ├── admin/          # listing editor
│   │   ├── api/admin/      # its API (Netlify function)
│   │   ├── index.astro
│   │   ├── bien/[id].astro
│   │   └── 404.astro
│   └── styles/
└── package.json
```

## Local development

```bash
npm install
npm run dev      # http://localhost:4321
npm run build
npm run preview
```

## Editing listings: `/admin`

Password-protected page to add, edit, reorder and delete listings, manage their photos and place the map zone.

- **Locally**, saving writes straight to `src/data/properties.json` and `public/images/`. Nothing is pushed.
- **In production**, each save is one commit on `main` through the GitHub API, and Netlify rebuilds the site (1–2 minutes). Run `git pull` before editing the data by hand.
- Photos are resized in the browser (2400 px max, JPEG, metadata removed) before upload.
- **Check on save**: when dates, rents or deposits disagree within a changed listing, a warning lists them. It never blocks the save. Rules: `src/utils/property-consistency.ts`.
- **Preview**: shows the unsaved listing with the site's own components (`src/pages/admin/apercu/`).
- **Assistant**: a chat that turns a request in French into edits of the unsaved draft, with a before/after and an undo. It never saves or publishes, and can't touch photos, the map or the order. One Claude API call per message (`src/utils/admin/assistant.ts`). Hidden when `ANTHROPIC_API_KEY` is not set.

Environment variables (Netlify → Site configuration → Environment variables; locally in `.env`, see `.env.example`):

| Variable | Use |
| --- | --- |
| `ADMIN_PASSWORD` | Admin password. At least 12 characters in production, or the admin stays closed. |
| `GITHUB_TOKEN` | Production only. Fine-grained token limited to this repository, with **Contents: read and write**. |
| `ANTHROPIC_API_KEY` | Optional, turns the assistant on. Each message is billed: set a monthly spend limit on the key's workspace in the Claude Console. |

The listings can still be edited by hand in `src/data/properties.json`, with photos in `public/images/<imagesFolder>/`.

## Analytics (PostHog)

Create a local `.env`:

```
PUBLIC_POSTHOG_KEY=phc_votre_cle_api
```

Tracking is off when the key is missing. Events include `$pageview`, `property_card_clicked`, `property_viewed`, `email_clicked`, `phone_clicked`, `gallery_image_changed`, etc.

## License

Private — all rights reserved.
