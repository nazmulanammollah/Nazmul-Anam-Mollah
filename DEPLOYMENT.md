# Production Deployment Guide

This application is a **React 19 + Vite + Express (`server.ts`)** full-stack website backed by a persistent server-side SQLite database (`node:sqlite`, stored outside `public/` and `dist/`).

> **Important:** Because live admin edits, authentication, backups, uploads, and blog publishing run on the Node.js server, you must deploy this app to a **Node.js 22+ host** (VPS, cPanel Node.js Selector, Railway, Render, Fly.io, DigitalOcean, etc.) — not solely static GitHub Pages.

## 1. Requirements

- **Node.js 22 or newer** (built-in `node:sqlite` is used, so no native C++ compilation is required).
- Persistent writable storage for `DATA_DIR` and `UPLOADS_DIR`.

## 2. Build & Upload

On your PC (or CI server):

```bash
npm install
npm run build
```

Upload the **full application** (NOT only the `dist/` folder):
- `dist/`
- `server.ts`, `serverDb.ts`, `serverCmsPages.ts`
- `src/` (only needed if rebuilding on server)
- `package.json`, `tsconfig.json`, `vite.config.ts`
- `public/` (static assets copied into `dist/` during build)

Do **not** overwrite or delete your server's live `data/` or `uploads/` directories when redeploying.

## 3. Environment Variables

Configure these environment variables on your hosting control panel (never commit secrets to Git):

```env
NODE_ENV=production
PORT=3000
APP_URL=https://yourdomain.com
DATA_DIR=/var/data/mysite
UPLOADS_DIR=/var/data/mysite/uploads
SESSION_SECRET=replace-with-a-long-random-secret
```

- **`DATA_DIR`**: Where `database.sqlite` is stored. Place it outside your public web root and outside any folder wiped during redeploys.
- **`UPLOADS_DIR`**: Where images uploaded from Admin Media are saved.
- **`SESSION_SECRET`**: Optional override (at least 16 chars). If omitted, a random secret is generated once and persisted inside SQLite `meta`.

## 4. Install Dependencies & Start

On your hosting server:

```bash
npm install --omit=dev
NODE_ENV=production npm start
```

(`npm start` runs `node server.ts` directly on Node 22+.)

On first start:
- `database.sqlite` is created and migrated automatically.
- If legacy `data/*.json` files exist (`local-auth.json`, `cms-overrides.json`, `cms-pages.json`, `local-engagement.json`), they are migrated **once** into SQLite without overwriting existing SQLite records.
- Once an admin account is created, initial admin setup is **permanently locked** across restarts and redeploys.

## 5. Security & Backups

- Passwords are hashed with **bcrypt**; sessions are stored server-side (SHA-256 token hash) and sent via **HttpOnly** cookies.
- Never place `database.sqlite` inside `public/` or `dist/`.
- Use **Admin Dashboard → Settings → Database Backup & Restore** to download a JSON backup (the signing secret is excluded) or restore onto a fresh host. Also copy `UPLOADS_DIR` when migrating servers.

## 6. SEO & Search Indexing

- `/robots.txt`, `/sitemap.xml` (including `/category/:slug` and `/tag/:slug`), Open Graph metadata, canonical URLs, and `BlogPosting` JSON-LD are served dynamically.
- **Note:** Publishing a post does **not** automatically index it on Google.
  1. Verify your domain in **Google Search Console** using the verification code saved in **Admin → SEO**.
  2. Submit `https://yourdomain.com/sitemap.xml`.
  3. Optionally configure an **IndexNow Key** in **Admin → SEO** and click **Ping IndexNow** to notify Bing/Yandex/compatible engines.
