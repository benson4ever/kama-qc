/* Name and PDF colours of this app. BRAND is a folder in brands/ (see brands/README.md).
   The Docker image holds only its own brand, as brand.json next to package.json. */
const fs = require('fs');
const path = require('path');

const id = process.env.BRAND || 'default';
if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error(`BRAND "${id}": use only a-z, 0-9 and -`);

const file = [
  path.join(__dirname, '../brand.json'),
  path.join(__dirname, '../../brands', id, 'brand.json'),
].find((f) => fs.existsSync(f));
if (!file) throw new Error(`No brand.json found for BRAND "${id}", expected brands/${id}/brand.json`);

module.exports = JSON.parse(fs.readFileSync(file, 'utf8'));
