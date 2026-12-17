const fs = require('node:fs');
const path = require('node:path');

const DIR = '/workspace/chats/3a4bec9b6592a16b9394e6e8/logos';
const INDIGO = '#24205E';
const GOLD = '#E7A62B';
const WHITE = '#FFFFFF';

const CROWN = 'M39.43 62.78 L22 30 L45 46 L64 12 L83 46 L106 30 L88.57 62.78';
const FILL_CROWN = `${CROWN} A30 30 0 0 0 39.43 62.78 Z`;
const RING = { cx: 64, cy: 80, r: 30 };
const DOTS = [
  [22, 27.5],
  [64, 9.5],
  [106, 27.5],
];
const RING_OUTER_D = 2 * (RING.r + 7); // 74 при обводке 14

const WORD = JSON.parse(fs.readFileSync('/tmp/svgr/word2.json', 'utf8'));

const PAD = 6;
const EXTRA_GAP = 8; // воздух между короной и «m»

function dotSvg(r, color) {
  return DOTS.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`).join('');
}

function markGroup(stroke, dotColor, dotR = 3.6) {
  return `<g fill="none" stroke="${stroke}" stroke-width="14" stroke-linejoin="round" stroke-linecap="round">
    <path d="${FILL_CROWN}" fill="${stroke}"/>
    <path d="${CROWN}"/>
    <circle cx="${RING.cx}" cy="${RING.cy}" r="${RING.r}"/>
  </g>
  ${dotSvg(dotR, dotColor)}`;
}

function writeMark(file, stroke, dotColor) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128" role="img" aria-label="OmniSearch">
  <title>OmniSearch</title>
  ${markGroup(stroke, dotColor)}
</svg>
`;
  fs.writeFileSync(path.join(DIR, file), svg);
  console.log('mark:', file);
}

writeMark('omnisearch-mark.svg', INDIGO, GOLD);
writeMark('omnisearch-mark-dark.svg', WHITE, GOLD);
writeMark('omnisearch-mark-mono.svg', INDIGO, INDIGO);

// Логотип: знак стоит вместо буквы O. Знак масштабируется так, чтобы внешний
// диаметр кольца совпал с высотой глифа O, а обводка — с толщиной шрифта.
function lockup(file, { gem, ink }) {
  const o = WORD.o;
  const oW = o.x2 - o.x1;
  const oH = o.y2 - o.y1;
  const k = oH / RING_OUTER_D;
  const cx = (o.x1 + o.x2) / 2;
  const cy = (o.y1 + o.y2) / 2;
  const textX = o.advance + EXTRA_GAP;
  const textW = WORD.x2 - WORD.x1;
  const markLocalStroke = 10.5; // толщина штриха знака в локальных координатах
  const s = k;

  const left = Math.min(cx + (22 - RING.cx) * s - 7 * s, textX + WORD.x1);
  const right = Math.max(cx + (106 - RING.cx) * s + 7 * s, textX + WORD.x2);
  const top = Math.min(cy - (RING.cy - 5.9) * s, WORD.y1);
  const bottom = Math.max(cy - (RING.cy - 117) * s, WORD.y2);

  const vbX = left - PAD;
  const vbY = top - PAD;
  const vbW = right - left + PAD * 2;
  const vbH = bottom - top + PAD * 2;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}" width="${vbW.toFixed(0)}" height="${vbH.toFixed(0)}" role="img" aria-label="OmniSearch">
  <title>OmniSearch</title>
  <g transform="translate(${cx.toFixed(3)} ${cy.toFixed(3)}) scale(${s.toFixed(5)} ${s.toFixed(5)}) translate(${-RING.cx} ${-RING.cy})" fill="none" stroke="${ink}" stroke-width="${markLocalStroke}" stroke-linejoin="round" stroke-linecap="round">
    <path d="${FILL_CROWN}" fill="${ink}"/>
    <path d="${CROWN}"/>
    <circle cx="${RING.cx}" cy="${RING.cy}" r="${RING.r}"/>
  </g>
  <g transform="translate(${cx.toFixed(3)} ${cy.toFixed(3)}) scale(${s.toFixed(5)} ${s.toFixed(5)}) translate(${-RING.cx} ${-RING.cy})">
    ${dotSvg(3.2, gem)}
  </g>
  <g transform="translate(${textX.toFixed(2)} 0)"><path d="${WORD.d}" fill="${ink}"/></g>
</svg>
`;
  fs.writeFileSync(path.join(DIR, file), svg);
  console.log('lockup:', file, `${vbW.toFixed(0)}x${vbH.toFixed(0)}`, 'k', k.toFixed(4), 'text', textW.toFixed(1));
}

lockup('omnisearch-logo.svg', { gem: GOLD, ink: INDIGO });
lockup('omnisearch-logo-dark.svg', { gem: GOLD, ink: WHITE });
lockup('omnisearch-logo-mono.svg', { gem: INDIGO, ink: INDIGO });
