#!/usr/bin/env node
'use strict';

const path = require('path');
const QRCode = require(path.join(__dirname, '..', 'node_modules', 'qrcode'));

const url = process.argv[2];
if (!url) {
  console.error('Usage: print-qr.js <url>');
  process.exit(1);
}

QRCode.toString(url, { type: 'terminal', small: true }, (err, str) => {
  if (err) {
    console.error('Could not render QR code:', err.message);
    process.exit(1);
  }
  process.stdout.write(str + '\n');
});
