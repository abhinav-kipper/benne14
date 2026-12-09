// The A6 table card, two sides: "See the menu" (QR to /menu) and "How was your dosa?" (QR to the
// shop's Google review box). Writes docs/print/table-card.html, and table-card.pdf beside it when
// Playwright is there to print it. Run: node scripts/table-card.mjs
// The PDF's pages are 111 x 154 mm: the 105 x 148 mm card plus 3 mm of bleed on every side.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'docs/print');
const MENU_URL = 'https://benne14.vercel.app/menu';
const REVIEW_URL = 'https://search.google.com/local/writereview?placeid=ChIJ2-eofKz7DDkR8tPHU8R36Gk';
const WHATSAPP = '74286 71414';

const b64 = (p) => readFileSync(join(root, p)).toString('base64');
const font = (family, file, extra = '') =>
  `@font-face{font-family:'${family}';src:url(data:font/woff2;base64,${b64(`public/fonts/${file}`)}) format('woff2');${extra}}`;
const qr = (text) => QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
const star = `<svg viewBox="0 0 48 48"><path d="M24 4.5l5.9 12.3 13.4 1.8-9.8 9.4 2.4 13.4L24 34.9l-11.9 6.5 2.4-13.4-9.8-9.4 13.4-1.8z" fill="#1a1608" stroke="#1a1608" stroke-width="3" stroke-linejoin="round"/></svg>`;
const logo = `<img class="logo" src="data:image/webp;base64,${b64('public/brand/benne14-logo.webp')}" alt="benne 14">`;

// The card is drawn at 4 px a millimetre (420 x 592) and scaled to real millimetres on the page
// (with zoom: a transform leaves the print engine cutting the bleed off at the card's own box).
const css = `
${font('Big Shoulders', 'big-shoulders-latin.woff2', 'font-weight:600 900')}
${font('Familjen Grotesk', 'familjen-grotesk-latin.woff2', 'font-weight:400 700')}
@page{size:111mm 154mm;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
:root{--bg:#fbf7ef;--line:#e2d8c7;--ink:#1c1a15;--ink2:#5c5649;--benne:#f5c542;--benne-ink:#1a1608}
body{font-family:'Familjen Grotesk',sans-serif;color:var(--ink)}
html,body{width:111mm}
.sheet{width:111mm;height:154mm;position:relative;overflow:hidden;break-inside:avoid;background:var(--bg)}
.sheet+.sheet{break-before:page}
.sheet.r{background:var(--benne)}
.card{position:absolute;left:3mm;top:3mm;width:420px;height:592px;zoom:.944882}
.logo{display:block;height:66px;margin:18px auto 0}
h1{font-family:'Big Shoulders',sans-serif;font-weight:900;text-transform:uppercase;letter-spacing:.01em;line-height:.92;text-align:center}
/* no soft shadow in print: PDF viewers and presses draw it as a grey box. A hairline holds the slip on cream. */
.slip{position:absolute;left:50%;background:#fff;border-radius:14px}
.m .slip{border:1.5px solid var(--line)}
.slip:before,.slip:after{content:'';position:absolute;top:50%;width:18px;height:18px;border-radius:50%;margin-top:-9px}
.slip:before{left:-9px}.slip:after{right:-9px}
.slip svg{display:block}
.cap{margin-top:10px;padding-top:9px;border-top:2px dashed var(--line);text-align:center;font-size:14px;line-height:17px;font-weight:700;color:var(--ink2);letter-spacing:.02em}
.m h1{font-size:58px;margin-top:12px}
.m .slip{top:174px;width:259px;margin-left:-129.5px;padding:22px 22px 12px}
.m .slip svg{width:212px;height:212px}
.m .cap{margin-left:-12px;margin-right:-12px;white-space:nowrap}
.m .slip:before,.m .slip:after{background:var(--bg)}
/* the yellow band runs off the card's foot and sides into the bleed */
.m .steps{position:absolute;left:-20px;right:-20px;bottom:-20px;height:126px;background:var(--benne);padding:14px 36px 0;display:flex;gap:8px}
.step{flex:1;text-align:center;font-size:14px;line-height:17px;font-weight:700;color:var(--benne-ink)}
.step i{display:block;width:32px;height:32px;margin:0 auto 6px;border-radius:50%;background:var(--benne-ink);color:var(--benne);font:900 21px/32px 'Big Shoulders',sans-serif;font-style:normal}
.r h1{font-size:46px;margin-top:8px;color:var(--benne-ink)}
.stars{display:flex;justify-content:center;gap:5px;margin-top:9px}
.stars svg{width:30px;height:30px}
.r .slip{top:234px;width:200px;margin-left:-100px;padding:16px 16px 12px}
.r .slip svg{width:168px;height:168px}
.r .slip:before,.r .slip:after{background:var(--benne)}
.foot{position:absolute;left:0;right:0;bottom:0;padding:0 24px 16px;text-align:center}
.foot b{display:block;font-size:19px;line-height:23px;color:var(--benne-ink)}
.foot span{display:block;font-size:15px;line-height:19px;color:#4a3a08;margin-top:3px;font-weight:500}
.foot em{display:block;font-style:normal;font-size:13.5px;line-height:17px;color:#4a3a08;margin-top:9px;padding-top:9px;border-top:2px dashed rgba(26,22,8,.28)}
`;

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>benne 14 table card (A6, 3 mm bleed)</title><style>${css}</style>
<div class="sheet m"><div class="card">${logo}
<h1>See the menu</h1>
<div class="slip">${await qr(MENU_URL)}<div class="cap">SCAN WITH YOUR PHONE CAMERA</div></div>
<div class="steps"><div class="step"><i>1</i>Scan to see<br>the menu</div><div class="step"><i>2</i>Order at<br>the kiosk</div><div class="step"><i>3</i>Get your token.<br>We&rsquo;ll call it.</div></div>
</div></div>
<div class="sheet r"><div class="card">${logo}
<h1>How was<br>your dosa?</h1>
<div class="stars">${star.repeat(5)}</div>
<div class="slip">${await qr(REVIEW_URL)}<div class="cap">SCAN TO RATE</div></div>
<div class="foot"><b>Please rate us on Google</b><span>It takes 10 seconds and helps our family shop.</span><em>Something not right? Tell us, we&rsquo;d love to improve.<br><strong>WhatsApp ${WHATSAPP}</strong></em></div>
</div></div></html>`;

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'table-card.html'), html);
let chromium;
try {
  ({ chromium } = await import('@playwright/test'));
} catch {
  console.log('wrote docs/print/table-card.html (no Playwright here: open it in Chrome and print to PDF)');
}
if (chromium) {
  // PW_CHROMIUM: a machine with its own preinstalled Chromium (CLAUDE.md, "Running things")
  const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const page = await browser.newPage();
  await page.goto('file://' + join(out, 'table-card.html'));
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({ path: join(out, 'table-card.pdf'), width: '111mm', height: '154mm', printBackground: true });
  await browser.close();
  console.log('wrote docs/print/table-card.html and table-card.pdf');
}
