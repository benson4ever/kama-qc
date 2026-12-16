# Your own name, logo and colour

Each folder here is one brand. `default` is neutral. Your own folders are ignored by Git, so company
names and logos stay on your server.

1. Copy the neutral one. Use only small letters, digits and `-` in the name:
   ```bash
   cp -r brands/default brands/mycompany
   ```
2. In `brand.json`, set `name`, `shortName` (under the icon on the phone) and `filePrefix` (start of the
   PDF file names). The other values are the browser bar, start screen and PDF colours.
3. Replace `public/favicon.svg` with your square logo. Its letters must be outlines, not text. Then make
   the PNG icons from it (or put your own files of the same size and name there):
   ```bash
   docker run --rm -v "$PWD:/w" -w /w/backend node:24-alpine sh -c "npm ci --omit=dev && node scripts/brand-icons.js mycompany"
   ```
4. For another accent colour, change `brand.css`. White text must stay readable on `--accent`.
5. Build the image with your brand:
   ```bash
   docker build --build-arg BRAND=mycompany -t qc-app:local -f backend/Dockerfile .
   ```

Keep a copy of your folder: a new download of the code does not contain it. For several apps, build one
image per brand and give each app its own database, photo storage and address.
