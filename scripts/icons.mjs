// @ts-nocheck
// Render PWA / touch icons from static/logo-mark.svg. Run: node scripts/icons.mjs
import sharp from 'sharp';
import { readFileSync } from 'node:fs';
const svg = readFileSync('static/logo-mark.svg');
const maskable = Buffer.from(
	svg.toString().replace('<rect width="64" height="64" rx="15"', '<rect width="64" height="64" rx="0"').replace(
		/<path/g, '<path transform="translate(6.4 6.4) scale(0.8)"'
	)
);
const out = [
	['static/icons/icon-192.png', svg, 192],
	['static/icons/icon-512.png', svg, 512],
	['static/icons/maskable-512.png', maskable, 512],
	['static/icons/apple-touch-icon.png', maskable, 180]
];
for (const [file, src, size] of out) await sharp(src, { density: 600 }).resize(size, size).png().toFile(file);
console.log('icons written');
