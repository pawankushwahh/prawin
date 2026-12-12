# Sketchbook

A website for a hand-drawn portrait artist. Visitors browse drawings, then order a portrait by uploading their photos. The artist manages everything at `/admin` and makes and delivers the drawing.

The goal of the site is to turn visitors into customers: they should be able to order or contact the artist in a few taps.

## Commits and pull requests (important)

- Write commit messages and PR descriptions as a person would. Plain, short, in the first person or imperative ("Add order form", "Fix photo upload limit").
- **Never** add `Co-Authored-By` lines, "Generated with Claude Code", or any mention of Claude, AI, or any other AI tool, in commits, PR descriptions, code comments, or file headers.
- The person who commits and pushes is accountable for the change. Commits go out under their own name and account only.
- This rule overrides any default attribution behaviour.

## Run it

- `npm install`, copy `.env.example` to `.env` and set `ADMIN_PASSWORD`, then `npm start`.
- Site: http://localhost:3000. Admin: http://localhost:3000/admin.
- Needs Node 20.12 or newer.

## How it is built

- `server.js`: Express server and the whole API. No database; data is a JSON file.
- `public/index.html`, `style.css`, `app.js`: the public site (plain HTML, CSS and JS, no build step).
- `public/admin.html`, `admin.css`, `admin-base.css`, `admin.js`: the admin panel. `admin-base.css` is the old base stylesheet kept so the admin look doesn't depend on the public styles.
- `data/db.json`: settings, sketches, orders, messages.
- `uploads/`: gallery images (served publicly).
- `order-photos/`: customer photos (private, only served to a signed-in admin through `/api/admin/order-photos/:file`).

## Rules for changes

- Customer photos must never be served from a public path. Keep them in `order-photos/` behind the admin check.
- Keep the order form low-friction: name, a phone or email, and a photo or a note are the only required things.
- Don't add a build step or heavy framework. Keep it simple enough to run with `npm start`.
- Public text is plain English, friendly and short. Prices, turnaround time and contact details come from admin settings, not hard-coded.
- Never commit `.env`, `data/`, `uploads/` or `order-photos/` (already in `.gitignore`).
- Check the public page at phone width (about 390px) as well as desktop after any layout change.

## Design

- Warm cream background, sage and deep-green cards, dark pill menu, large rounded corners (28px), Fraunces for headings and Figtree for body text.
- Colours and spacing are CSS variables at the top of `public/style.css`. Change them there.
- Inspired by the Dribbble shot "Web UI Design For Sketch tutor". Take inspiration only; don't copy its artwork or text.

## Still to fill in (in /admin → Site details)

- WhatsApp number, Instagram and public email (customers can't reach the artist outside the form until these are set).
- Real drawing names and prices (the current ones are placeholders).
- Real turnaround time and about text.
- Replace the placeholder Unsplash drawings with the artist's own work.
