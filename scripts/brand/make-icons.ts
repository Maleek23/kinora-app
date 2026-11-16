/**
 * Render every app icon from the two brand masters (brand/kinora-mark.svg,
 * brand/kinora-favicon.svg): web favicon, touch and PWA icons, the iOS app
 * icon and the iOS launch images. Re-run after changing a master.
 *
 *   npm run brand:icons
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = path.resolve(import.meta.dirname, "../..");
const MARK = path.join(ROOT, "brand/kinora-mark.svg");
const FAV = path.join(ROOT, "brand/kinora-favicon.svg");
const PUB = path.join(ROOT, "client/public");
const IOS = path.join(ROOT, "ios/App/App/Assets.xcassets");

const png = (svg: string, size: number) => sharp(svg, { density: Math.ceil((72 * size) / 100) * 1.2 }).resize(size, size);

async function main() {
  // Web: the SVG favicon is the small master; touch and PWA icons are the full mark
  fs.copyFileSync(FAV, path.join(PUB, "kinora-icon.svg"));
  await png(MARK, 180).flatten({ background: "#0B0807" }).png().toFile(path.join(PUB, "apple-touch-icon.png"));
  await png(MARK, 192).png().toFile(path.join(PUB, "icon-192.png"));
  await png(MARK, 512).png().toFile(path.join(PUB, "icon-512.png"));

  // iOS app icon: 1024, no alpha (App Store rejects transparency); iOS adds the corner mask
  if (fs.existsSync(IOS)) {
    await png(MARK, 1024).flatten({ background: "#0B0807" }).removeAlpha().png().toFile(path.join(IOS, "AppIcon.appiconset/AppIcon-512@2x.png"));
    // Launch images: the mark, rounded, centred on the darkroom background
    const side = 2732, icon = 520;
    const rounded = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${icon}" height="${icon}"><rect width="${icon}" height="${icon}" rx="${icon * 0.225}" fill="#fff"/></svg>`);
    const tile = await png(MARK, icon).composite([{ input: rounded, blend: "dest-in" }]).png().toBuffer();
    const splash = await sharp({ create: { width: side, height: side, channels: 3, background: "#0A0706" } })
      .composite([{ input: tile, left: (side - icon) / 2, top: (side - icon) / 2 }]).png().toBuffer();
    for (const f of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]) fs.writeFileSync(path.join(IOS, "Splash.imageset", f), splash);
  }
  console.log("Icons written: client/public (favicon, touch, PWA) and ios/App/App/Assets.xcassets (app icon, launch).");
}

main().catch((e) => { console.error(e); process.exit(1); });
