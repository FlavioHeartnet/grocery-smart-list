import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const publicDir = new URL("../public/", import.meta.url);
const svg = await readFile(new URL("icons/icon.svg", publicDir), "utf8");
const fullBleedSvg = svg.replace('rx="15"', 'rx="0"');

async function png(source, size) {
  return sharp(Buffer.from(source), { density: 1152 })
    .resize(size, size)
    .png()
    .toBuffer();
}

for (const size of [192, 512]) {
  await writeFile(new URL(`icons/icon-${size}.png`, publicDir), await png(svg, size));
  // The solid background lets launchers apply their own icon masks.
  await writeFile(
    new URL(`icons/icon-${size}-maskable.png`, publicDir),
    await png(fullBleedSvg, size),
  );
}
await writeFile(new URL("icons/apple-touch-icon.png", publicDir), await png(fullBleedSvg, 180));

// ICO directory entries point to PNG images at each native favicon size.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((size) => png(svg, size)));
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
images.forEach((image, index) => {
  const entry = 6 + index * 16;
  header.writeUInt8(sizes[index], entry);
  header.writeUInt8(sizes[index], entry + 1);
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(image.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += image.length;
});
await writeFile(new URL("favicon.ico", publicDir), Buffer.concat([header, ...images]));
console.log("Generated favicon, PWA icons, and Apple touch icon from public/icons/icon.svg");
