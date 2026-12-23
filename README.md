# Personal Portfolio — Modern & Classic Edition

A fast, animated personal portfolio with **Owner Edit/Delete Access**, **Read-Only Viewer Mode**, and a dedicated **Credentials & Internship Offer Letter Slide** for uploading, previewing, and downloading files.

## Quick Start

```bash
npm start
```

Then open: `http://127.0.0.1:3000`

## Owner vs. Viewer Access

- **Viewer Mode (Default):** Visitors can browse all sections, explore the interactive Credentials Slide, preview PDFs/images inline or fullscreen, and download files. All edit, upload, and delete controls are hidden in the UI and blocked (`401 Unauthorized`) by the server.
- **Owner Mode:** Click **Owner** in the top navigation bar (or **Owner Sign In** in the footer) and enter the passcode.
  - **Initial Default Passcode:** `owner2026`
  - Once signed in, you can edit your profile/hero, add/edit/delete experiences, projects, and skills, upload your **Internship Offer Letter** and other files (`.pdf`, `.png`, `.jpg`, `.svg`, `.docx`, `.zip` up to 25 MB), edit or delete uploaded documents, preview the site as a Viewer, or change your Owner passcode from the gear icon.

## Project Structure

- `server.js` — Zero-dependency Node.js server with scrypt + HMAC session authentication, REST APIs, and binary multipart file upload handling.
- `public/index.html`, `public/styles.css`, `public/app.js` — Responsive modern & classic UI with dark/light themes, particle canvas, 3D tilt cards, scroll reveals, kinetic typography, and interactive document slide deck.
- `data/portfolio.json` & `data/auth.json` — Persistent storage created automatically on first run.
- `uploads/` — Uploaded internship offer letters and files.

## Deploying to Vercel

The same codebase runs on Vercel as a serverless function (`api/index.js`) with all `/api/*` traffic routed to it via `vercel.json`.

Required setup in the Vercel dashboard:

1. **Storage → Create Database → Blob** — creates a store and auto-sets `BLOB_READ_WRITE_TOKEN`. This persists portfolio data, auth config, and uploaded files across cold starts.
2. Optional env vars: `OWNER_PASSCODE` (owner login passcode), `SESSION_SECRET`, `GITHUB_TOKEN` (raises GitHub API rate limit).

Without a Blob store the site still runs, but owner edits/uploads reset on every cold start. Note: Vercel limits request bodies to ~4.5 MB, so keep uploaded files small.
