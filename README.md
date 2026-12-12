# Sketchbook

A portfolio site for sketches. Visitors see the gallery at `/`. The artist manages everything at `/admin`.

## Run it on your computer

1. Install Node.js 20.12 or newer.
2. In this folder, run `npm install`.
3. Copy `.env.example` to `.env` and set `ADMIN_PASSWORD` to a strong password.
4. Run `npm start`, then open http://localhost:3000.

## Using the admin panel

Go to http://localhost:3000/admin and sign in with the password from `.env`.

- **Add sketches:** drop in one or more images. Title, medium, category, date and description apply to all of them. If you upload several with one title, they're numbered.
- **Edit:** change any field on a sketch, then click Save.
- **Replace image:** swaps the picture and keeps the title and details.
- **Hide from site:** keeps the sketch in the admin panel but takes it off the public page.
- **↑ / ↓:** changes the order on the public page.
- **Delete:** removes the sketch and its image file for good.
- **Show at top of home page:** picks the large drawing in the hero. Without one, the newest drawing is used.
- **Image credit:** shown under a drawing in the full-screen view. Only needed for images that aren't your own.
- **Messages:** everything sent through the commissions form. Reply by clicking the email address.
- **Site details:** name, tagline, location, public email, Instagram, about text, and whether commissions are open.

## Placeholder drawings

The site starts with 15 drawings from Unsplash (free Unsplash License) so the design can be seen filled in. Each one carries an "Image credit" pointing to its Unsplash page. Delete them from the admin panel as real drawings are added.

Category buttons appear on the public page once there are two or more categories.

## Where the data lives

- `data/db.json` holds titles, descriptions, order and site details.
- `uploads/` holds the image files.

To back up the site, copy both folders.

## Putting it online

The site needs a host that runs Node.js and keeps files on disk, because it saves uploads to `uploads/`. Hosts such as Render, Railway or a small VPS work if you attach a persistent disk or volume. Static hosts like Netlify, Vercel or GitHub Pages won't work as they are.

On the host:
- set `ADMIN_PASSWORD` and `SESSION_SECRET` as environment variables
- set the start command to `npm start`
- serve the site over HTTPS
