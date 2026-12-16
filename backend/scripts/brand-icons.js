/* Makes the PNG icons of a brand from its favicon.svg:  node scripts/brand-icons.js <brand> */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const pub = path.join(__dirname, '../../brands', process.argv[2] || 'default', 'public');
fs.mkdirSync(path.join(pub, 'icons'), { recursive: true });
const make = (size, file) => sharp(path.join(pub, 'favicon.svg'), { density: 600 }).resize(size, size).png().toFile(path.join(pub, file));
Promise.all([
  make(180, 'apple-touch-icon.png'),
  make(180, 'icons/apple-touch-icon.png'),
  make(192, 'icons/icon-192.png'),
  make(512, 'icons/icon-512.png'),
]).then(() => console.log(`Icons written to ${pub}`));
