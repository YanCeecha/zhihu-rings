/**
 * 分享卡：把一张年轮渲染成可直接保存/转发的 SVG 海报（1080×1440）。
 * 服务端生成的好处：字体、排版、配色全部可控，不依赖浏览器 CSS，截图/转 PNG 都稳定。
 */

const W = 1080;
const H = 1440;
const CX = 560;
const CY = 800;
const R0 = 150;
const MAX_R = 330;

const STANCE_COLORS = {
  support: "#D9A24C",
  oppose: "#B95B42",
  conditional: "#5C8A98",
  neutral: "#6B7280"
};

function escapeXml(text = "") {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function polar(radius, degrees) {
  const radians = ((degrees - 90) * Math.PI) / 180;
  return { x: CX + radius * Math.cos(radians), y: CY + radius * Math.sin(radians) };
}

function arcPath(radius, startDeg, endDeg) {
  const start = polar(radius, startDeg);
  const end = polar(radius, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${radius} ${radius} 0 ${largeArc} 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

/** 中英混排的定宽折行：英文按单词断开，中文按字断开，超出行数补省略号 */
function tokenize(text) {
  return [...String(text ?? "").matchAll(/[A-Za-z0-9]+[A-Za-z0-9\-']*\s*|[^A-Za-z0-9]/g)].map((match) => match[0]);
}

function widthOf(token) {
  let width = 0;
  for (const char of token) width += /[A-Za-z0-9\s]/.test(char) ? 0.55 : 1;
  return width;
}

function wrap(text, maxWidth, maxLines = 3) {
  const tokens = tokenize(text);
  const lines = [];
  let current = "";
  let width = 0;
  let overflow = false;

  for (const token of tokens) {
    const tokenWidth = widthOf(token);
    if (width + tokenWidth > maxWidth && current.trim()) {
      lines.push(current.trim());
      current = "";
      width = 0;
      if (lines.length >= maxLines) {
        overflow = true;
        break;
      }
    }
    current += token;
    width += tokenWidth;
  }

  if (!overflow && current.trim() && lines.length < maxLines) lines.push(current.trim());
  if (overflow && lines.length) {
    const last = [...lines[lines.length - 1]];
    last.pop();
    lines[lines.length - 1] = `${last.join("")}…`;
  }
  return lines.length ? lines : [""];
}

export function renderPoster({ result, year }) {
  const years = result.years;
  const target = years.find((entry) => entry.year === year) ?? years[years.length - 1];
  const step = years.length > 1 ? (MAX_R - R0) / (years.length - 1) : 0;
  const thickness = Math.max(14, Math.min(30, step * 0.66));

  const rings = years
    .map((entry, index) => {
      const radius = R0 + index * step;
      const isTarget = entry.year === target.year;
      let cursor = 1.6;
      const sweep = 356.8;
      const arcs = entry.stances
        .map((stance) => {
          const span = Math.max(stance.share * sweep, 0.6);
          const start = cursor;
          const end = Math.min(cursor + span - 0.7, 358.4);
          cursor += span;
          const color = STANCE_COLORS[stance.key] ?? STANCE_COLORS.neutral;
          return `<path d="${arcPath(radius, start, end)}" fill="none" stroke="${color}" stroke-width="${
            isTarget ? thickness + 3 : thickness
          }" stroke-opacity="${isTarget ? 0.98 : 0.6}" />`;
        })
        .join("");
      // 木质纹理：三条细环，让每圈有厚度
      const grain = `
      <circle cx="${CX}" cy="${CY}" r="${radius}" fill="none" stroke="rgba(255,255,255,0.05)" stroke-width="${thickness}" />
      <circle cx="${CX}" cy="${CY}" r="${radius - thickness * 0.28}" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="1" />
      <circle cx="${CX}" cy="${CY}" r="${radius + thickness * 0.28}" fill="none" stroke="rgba(0,0,0,0.3)" stroke-width="1" />`;
      return `${grain}${arcs}`;
    })
    .join("\n    ");

  const targetIndex = years.findIndex((entry) => entry.year === target.year);
  const ruler = years
    .map((entry, index) => {
      const radius = R0 + index * step;
      const isTarget = entry.year === target.year;
      if (!isTarget && (index % 2 === 1 || (Math.abs(index - targetIndex) === 1 && step < 26))) return "";
      return `<text x="${CX - MAX_R - 44}" y="${CY - radius + 6}" text-anchor="end" font-size="19" letter-spacing="1" fill="${
        isTarget ? "#E8B04B" : "rgba(244,239,230,0.42)"
      }" font-weight="${isTarget ? 700 : 400}">${entry.year}</text>`;
    })
    .join("");

  const headlineLines = wrap(target.headline, 13, 2);

  // 决策卡进海报：只放一句「所以怎么读这份年轮」的行动提示 + 生成来源标注。
  // 海报是转发物料，三段判断太密——完整判断让读者点开深链看。
  const advice = result.advice ?? null;
  const verdictLines = advice?.move ? wrap(advice.move, 34, 2) : [];
  const verdictSource =
    advice?.generatedBy === "zhida" ? "知乎直答生成" : advice ? "规则生成" : "";

  const stanceChips = target.stances
    .slice(0, 3)
    .map((stance, index) => {
      const color = STANCE_COLORS[stance.key] ?? STANCE_COLORS.neutral;
      const x = 96 + index * 300;
      return `
    <g transform="translate(${x}, 1272)">
      <circle cx="8" cy="-6" r="7" fill="${color}" />
      <text x="26" y="0" font-size="22" fill="rgba(244,239,230,0.72)">${escapeXml(stance.label)}</text>
      <text x="26" y="32" font-size="26" fill="${color}" font-weight="600">${Math.round(stance.share * 100)}%</text>
    </g>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="'Songti SC','Noto Serif SC','Source Han Serif SC',serif">
  <defs>
    <radialGradient id="bg" cx="50%" cy="34%" r="72%">
      <stop offset="0%" stop-color="#191308" />
      <stop offset="55%" stop-color="#0b0c10" />
      <stop offset="100%" stop-color="#07080b" />
    </radialGradient>
    <radialGradient id="halo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="rgba(232,176,75,0.16)" />
      <stop offset="100%" stop-color="rgba(232,176,75,0)" />
    </radialGradient>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#bg)" />
  <circle cx="${CX}" cy="${CY}" r="${MAX_R + 90}" fill="url(#halo)" />

  <g transform="translate(72, 96)">
    <circle cx="22" cy="22" r="21" fill="none" stroke="rgba(232,176,75,0.42)" stroke-width="1.4" />
    <circle cx="22" cy="22" r="12" fill="none" stroke="#E8B04B" stroke-width="2.2" />
    <circle cx="22" cy="22" r="4.5" fill="#E8B04B" />
    <text x="60" y="20" font-size="30" fill="#F4EFE6" font-weight="600" letter-spacing="3">知乎年轮</text>
    <text x="60" y="44" font-size="15" fill="rgba(244,239,230,0.4)" letter-spacing="6" font-family="'PingFang SC',system-ui,sans-serif">ZHIHU RINGS</text>
  </g>

  <text x="${W - 72}" y="118" text-anchor="end" font-size="17" fill="rgba(244,239,230,0.35)" letter-spacing="4" font-family="'PingFang SC',system-ui,sans-serif">${result.fromYear} — ${result.toYear}</text>

  <text x="72" y="266" font-size="52" fill="#F4EFE6" letter-spacing="1">${escapeXml(wrap(result.topic, 14, 1)[0])}</text>

  <circle cx="${CX}" cy="${CY}" r="${MAX_R + thickness / 2 + 14}" fill="none" stroke="rgba(232,176,75,0.22)" stroke-width="1" stroke-dasharray="1 8" />

  <g>
    ${rings}
    ${ruler}
  </g>

  <circle cx="${CX}" cy="${CY}" r="${R0 - 42}" fill="rgba(8,9,12,0.92)" stroke="rgba(255,255,255,0.08)" />
  ${(() => {
    const gaugeR = R0 - 26;
    const circumference = 2 * Math.PI * gaugeR;
    const sweep = (270 * Math.max(0, Math.min(100, target.consensus))) / 100 / 360;
    return `<circle cx="${CX}" cy="${CY}" r="${gaugeR}" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="3.5" stroke-dasharray="${(270 / 360) * circumference} ${circumference}" transform="rotate(135 ${CX} ${CY})" />
    <circle cx="${CX}" cy="${CY}" r="${gaugeR}" fill="none" stroke="#E8B04B" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="${sweep * circumference} ${circumference}" transform="rotate(135 ${CX} ${CY})" />`;
  })()}
  <text x="${CX}" y="${CY - 42}" text-anchor="middle" font-size="20" fill="rgba(244,239,230,0.45)" letter-spacing="3" font-family="'PingFang SC',system-ui,sans-serif">${target.year}</text>
  <text x="${CX}" y="${CY + 22}" text-anchor="middle" font-size="68" fill="#E8B04B" font-weight="600">${target.consensus}</text>
  <text x="${CX}" y="${CY + 56}" text-anchor="middle" font-size="18" fill="rgba(244,239,230,0.5)" letter-spacing="2" font-family="'PingFang SC',system-ui,sans-serif">共识度</text>

  <g font-family="'Songti SC','Noto Serif SC',serif">
    ${headlineLines
      .map(
        (line, index) =>
          `<text x="72" y="${1160 + index * 56}" font-size="42" fill="#F4EFE6">${escapeXml(line)}</text>`
      )
      .join("")}
  </g>
  ${stanceChips}

  ${(() => {
    if (!verdictLines.length) return "";
    const kickerY = 1352;
    const lineStartY = 1394;
    const lineGap = 34;
    const verdictText = verdictLines
      .map(
        (line, index) =>
          `<text x="72" y="${lineStartY + index * lineGap}" font-size="25" fill="rgba(244,239,230,0.92)">${escapeXml(line)}</text>`
      )
      .join("");
    return `
  <line x1="72" y1="1330" x2="${W - 72}" y2="1330" stroke="rgba(232,176,75,0.26)" stroke-width="1" />
  <g font-family="'PingFang SC',system-ui,sans-serif">
    <text x="72" y="${kickerY}" font-size="16" letter-spacing="3" fill="rgba(232,176,75,0.85)">决策卡 · 这条论据今天还能不能用</text>
    <text x="${W - 72}" y="${kickerY}" text-anchor="end" font-size="14" fill="rgba(244,239,230,0.38)">${verdictSource}</text>
  </g>
  <g font-family="'Songti SC','Noto Serif SC',serif">
    ${verdictText}
  </g>`;
  })()}

</svg>`;
}
