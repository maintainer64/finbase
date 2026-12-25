// Render the Finbase wallet and chart from local vector shapes. Run manually to refresh the PNGs.
const {chromium} = require("playwright");
const fs = require("node:fs/promises");
const path = require("node:path");
const output = process.argv[2];
if (!output) throw Error("Provide a directory for the promotional tiles");

const wallet = `<svg viewBox="0 0 96 96" xmlns="http://www.w3.org/2000/svg">
  <defs><linearGradient id="blue" x1="0" y1="0" x2="1" y2="1">
    <stop stop-color="#146dfa"/><stop offset="1" stop-color="#5034dc"/>
  </linearGradient></defs>
  <rect width="96" height="96" rx="26" fill="url(#blue)"/>
  <g stroke="white" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" fill="none">
    <path d="M66 35V22H31a8 8 0 0 0 0 16h38q5 0 5 5v25q0 6-6 6H31q-8 0-8-8V30"/>
    <path d="M74 49H61a7 7 0 0 0 0 14h13" fill="url(#blue)"/>
  </g>
</svg>`;

function tile(width, height) {
    const offset = (width / height - 440 / 280) * 140;
    const points = [[-140,246],[26,181],[86,193],[170,130],[259,159],[328,91],[361,104],[491,38],[600,68]];
    const line = points.map(([x,y]) => x + "," + y).join(" ");
    return `<style>
        body {background: radial-gradient(ellipse at 71% 2%,#287bfc,transparent 60%), linear-gradient(135deg,#171d67,#312495 53%,#442dbb);overflow:hidden}
        body>svg {position:absolute;height:100vh;top:0;left:0}
        main {width:49vh;height:49vh;background:#fff;border-radius:15vh;box-shadow:0 7vh 16vh #0b144090;display:grid;place-items:center;transform:rotate(-9deg)}
        main svg {width:44vh}
        </style>
        <svg width="100%" viewBox="${-offset} 0 ${440+offset*2} 280" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <stop stop-color="#7bffed" stop-opacity=".51"/><stop offset="1" stop-color="#6ff9fd" stop-opacity="0"/>
              </linearGradient>
              <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><circle r="1" cx="12" cy="12" fill="#ffffff45"/></pattern>
            </defs>
            <rect x="-150" width="740" height="280" fill="url(#grid)"/>
            ${Array.from({length:20}, (_,i) => {
                const y = [224,170,128,189,208,121,91,150,183,115][i%10];
                return '<rect x="'+(i*38-143)+'" y="'+y+'" width="24" height="240" rx="8" fill="#b6ceff2c"/>';
            }).join("")}
            <polygon points="${line} 600,300 -140,300" fill="url(#fill)"/>
            <polyline points="${line}" stroke="#65f5dd" stroke-width="5" fill="none" stroke-linejoin="round"/>
            ${points.map(([x,y]) => '<circle cx="'+x+'" cy="'+y+'" r="6" fill="white" stroke-width="3" stroke="#52e6d1"/>').join("")}
        </svg><main>${wallet}</main>`;
}

(async () => {
    await fs.mkdir(output, {recursive:true});
    const browser = await chromium.launch({channel:"chromium", headless:true});
    try {
        const css = "<style>body{margin:0;display:grid;place-items:center;height:100vh}</style>";
        for (const px of [16,32,48,128]) {
            const page = await browser.newPage({viewport:{width:px,height:px}});
            await page.setContent(css + "<style>svg{width:" + (px === 128 ? 96 : px) + "px}</style>" + wallet);
            await page.waitForFunction(() => document.body.getBoundingClientRect().height === innerHeight);
            await page.screenshot({path:path.resolve(__dirname, "../public/icons/icon-" + px + ".png"),omitBackground:true});
            await page.close();
        }
        for (const [width,height] of [[440,280],[1400,560]]) {
            const page = await browser.newPage({viewport:{width,height}});
            await page.setContent(css + tile(width,height));
            await page.waitForFunction(() => document.body.getBoundingClientRect().height === innerHeight);
            await page.screenshot({path:path.join(output, "promo-" + width + "x" + height + ".png")});
            await page.close();
        }
    } finally {
        await browser.close();
    }
})().catch(error => {console.error(error); process.exitCode=1;});
