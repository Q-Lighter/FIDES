/**
 * Generates Android launcher icons, the monochrome icon, the notification
 * icon and splash images from the fixed FIDES logo (assets/logo.svg).
 *
 * The logo is the fixed F outline, not live text. The adaptive foreground is
 * placed inside Android's 66dp safe zone on a 108dp canvas, so no launcher
 * shape crops it. Run: node scripts/make-icons.mjs
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = fileURLToPath(new URL("..", import.meta.url));
const res = `${root}android/app/src/main/res`;

const logoSource = await readFile(`${root}assets/logo.svg`, "utf8");
const logoPath = /<path[^>]*d="([^"]+)"/.exec(logoSource)?.[1];
if (!logoPath) throw new Error("Could not read the F outline from assets/logo.svg");

const BLACK = "#141414";
const WHITE = "#ffffff";

/** Logo in its own 100 x 100 box: white circle, thin black ring, black F. */
function logo(centerX, centerY, scale, { fill = WHITE, ring = BLACK, letter = BLACK } = {}) {
  return `
    <g transform="translate(${centerX - 50 * scale} ${centerY - 50 * scale}) scale(${scale})">
      <circle cx="50" cy="50" r="46.6" fill="${fill}" stroke="${ring}" stroke-width="1.6"/>
      <path fill="${letter}" d="${logoPath}"/>
    </g>`;
}

/** SVG for legacy square/round icons. */
function legacyIconSvg(round) {
  const background = round
    ? `<circle cx="50" cy="50" r="50" fill="${WHITE}"/>`
    : `<rect width="100" height="100" fill="${WHITE}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
    ${background}${logo(50, 50, 0.67)}
  </svg>`;
}

/** Adaptive foreground: 108dp canvas, logo inside the 66dp safe zone. */
function adaptiveForegroundSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">
    ${logo(54, 54, 0.67)}
  </svg>`;
}

/** Splash: white with the logo centred. */
function splashSvg(width, height) {
  const size = Math.min(width, height) * 0.32;
  const scale = size / 94.8;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <rect width="${width}" height="${height}" fill="${WHITE}"/>
    ${logo(width / 2, height / 2, scale)}
  </svg>`;
}

async function png(svg, path, width, height) {
  await mkdir(path.slice(0, path.lastIndexOf("/")), { recursive: true });
  await sharp(Buffer.from(svg)).resize(width, height).png().toFile(path);
}

/* ---------- Launcher icons ---------- */

const legacySizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
const foregroundSizes = { mdpi: 108, hdpi: 162, xhdpi: 216, xxhdpi: 324, xxxhdpi: 432 };

const squareSvg = legacyIconSvg(false);
const roundSvg = legacyIconSvg(true);
const foregroundSvg = adaptiveForegroundSvg();

for (const [density, size] of Object.entries(legacySizes)) {
  await png(squareSvg, `${res}/mipmap-${density}/ic_launcher.png`, size, size);
  await png(roundSvg, `${res}/mipmap-${density}/ic_launcher_round.png`, size, size);
}
for (const [density, size] of Object.entries(foregroundSizes)) {
  await png(foregroundSvg, `${res}/mipmap-${density}/ic_launcher_foreground.png`, size, size);
}

const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>
</adaptive-icon>
`;
await mkdir(`${res}/mipmap-anydpi-v26`, { recursive: true });
await writeFile(`${res}/mipmap-anydpi-v26/ic_launcher.xml`, adaptiveXml);
await writeFile(`${res}/mipmap-anydpi-v26/ic_launcher_round.xml`, adaptiveXml);

/* ---------- Monochrome icon for themed icons ---------- */

const monochromeTransform = 54 - 50 * 0.67;
const monochromeXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <group
        android:scaleX="0.67"
        android:scaleY="0.67"
        android:translateX="${monochromeTransform.toFixed(3)}"
        android:translateY="${monochromeTransform.toFixed(3)}">
        <path
            android:pathData="M3.4,50 A46.6,46.6 0 1 1 96.6,50 A46.6,46.6 0 1 1 3.4,50 Z"
            android:strokeColor="#000000"
            android:strokeWidth="1.6"
            android:fillColor="#00000000"/>
        <path
            android:fillColor="#000000"
            android:pathData="${logoPath}"/>
    </group>
</vector>
`;
await mkdir(`${res}/drawable`, { recursive: true });
await writeFile(`${res}/drawable/ic_launcher_monochrome.xml`, monochromeXml);
await writeFile(`${res}/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${WHITE}</color>
    <color name="splash_background">${WHITE}</color>
</resources>
`);

/* ---------- Notification small icon (white silhouette) ---------- */

const statScale = 24 / 100;
const statTransform = (24 - 100 * statScale) / 2;
const statIconXml = `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <group
        android:scaleX="${statScale}"
        android:scaleY="${statScale}"
        android:translateX="${statTransform.toFixed(3)}"
        android:translateY="${statTransform.toFixed(3)}">
        <path
            android:pathData="M3.4,50 A46.6,46.6 0 1 1 96.6,50 A46.6,46.6 0 1 1 3.4,50 Z"
            android:strokeColor="#FFFFFF"
            android:strokeWidth="3.2"
            android:fillColor="#00000000"/>
        <path
            android:fillColor="#FFFFFF"
            android:pathData="${logoPath}"/>
    </group>
</vector>
`;
await writeFile(`${res}/drawable/ic_stat_fides.xml`, statIconXml);

/* ---------- Splash screens (white with the logo) ---------- */

const splashFiles = [
  ["drawable/splash.png", 480, 320],
  ["drawable-port-mdpi/splash.png", 320, 480],
  ["drawable-port-hdpi/splash.png", 480, 800],
  ["drawable-port-xhdpi/splash.png", 720, 1280],
  ["drawable-port-xxhdpi/splash.png", 960, 1600],
  ["drawable-port-xxxhdpi/splash.png", 1280, 1920],
  ["drawable-land-mdpi/splash.png", 480, 320],
  ["drawable-land-hdpi/splash.png", 800, 480],
  ["drawable-land-xhdpi/splash.png", 1280, 720],
  ["drawable-land-xxhdpi/splash.png", 1600, 960],
  ["drawable-land-xxxhdpi/splash.png", 1920, 1280],
];
for (const [relative, width, height] of splashFiles) {
  await png(splashSvg(width, height), `${res}/${relative}`, width, height);
}

// Old Capacitor template icon files that are no longer referenced.
await rm(`${res}/drawable-v24/ic_launcher_foreground.xml`, { force: true });
await rm(`${res}/drawable/ic_launcher_background.xml`, { force: true });

console.log("Icons, monochrome icon, notification icon and splash screens generated.");
