/**
 * The year on one page, drawn by hand on a canvas so it needs no library and
 * looks the same everywhere: 1080×1350, the shape feeds show uncropped.
 *
 *   header      kicker, the year set huge
 *   headline    what was kept, beside a ring for the savings rate
 *   where       a donut of the top categories with its legend
 *   months      twelve bars of spending
 *   stats       four figures in a row
 */
export interface SummaryInput {
  kicker: string;
  year: string;
  title: string;
  keptLabel: string;
  kept: string;
  rate: number | null; // 0..1
  rateText: string;
  rateLabel: string;
  whereLabel: string;
  slices: { name: string; value: number; color: string; text: string }[];
  monthsLabel: string;
  months: { label: string; value: number }[];
  stats: [string, string][];
  footer: string;
}

const W = 1080;
const H = 1350;
const PAD = 84;
const BG = "#F1E6D2";
const INK = "#1B1712";
const SOFT = "rgba(27,23,18,0.55)";
const FAINT = "rgba(27,23,18,0.12)";
const ACCENT = "#C8822A";
const SERIF = 'ui-serif, "New York", Georgia, serif';
const SANS = '-apple-system, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';

export function drawSummary(c: HTMLCanvasElement, d: SummaryInput) {
  const g = c.getContext("2d");
  if (!g) return;
  c.width = W;
  c.height = H;

  g.fillStyle = BG;
  g.fillRect(0, 0, W, H);
  // One warm disc bleeding off the top right, the poster's only ornament.
  g.fillStyle = ACCENT;
  g.globalAlpha = 0.9;
  g.beginPath();
  g.arc(W - 40, 40, 230, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 1;

  // Header.
  label(g, d.kicker, PAD, 104, INK);
  g.fillStyle = INK;
  g.fillRect(PAD, 122, 56, 3);
  g.font = `400 230px ${SERIF}`;
  g.fillStyle = INK;
  g.letterSpacing = "-10px";
  g.fillText(d.year, PAD - 8, 330);
  g.letterSpacing = "0px";
  g.font = `400 30px ${SERIF}`;
  g.fillStyle = SOFT;
  g.fillText(fit(g, d.title, 520), PAD, 380);

  // Headline: kept, and the savings-rate ring.
  label(g, d.keptLabel, PAD, 452, SOFT);
  g.font = `400 112px ${SERIF}`;
  g.fillStyle = INK;
  g.fillText(fit(g, d.kept, 600), PAD - 4, 552);
  if (d.rate !== null) {
    const cx = W - PAD - 120;
    const cy = 484;
    ring(g, cx, cy, 104, 26, 1, FAINT);
    ring(g, cx, cy, 104, 26, d.rate, ACCENT);
    g.textAlign = "center";
    g.font = `400 54px ${SERIF}`;
    g.fillStyle = INK;
    g.fillText(d.rateText, cx, cy + 18);
    g.font = `500 20px ${SANS}`;
    g.fillStyle = SOFT;
    wrapText(g, d.rateLabel, cx, cy + 152, 230, 24);
    g.textAlign = "left";
  }

  rule(g, 622);

  // Where it went: donut and legend.
  label(g, d.whereLabel, PAD, 680, SOFT);
  const total = d.slices.reduce((a, s) => a + s.value, 0);
  if (total > 0) {
    const cx = PAD + 150;
    const cy = 838;
    let a0 = -Math.PI / 2;
    for (const s of d.slices) {
      const a1 = a0 + (s.value / total) * Math.PI * 2;
      g.beginPath();
      g.strokeStyle = s.color;
      g.lineWidth = 64;
      g.arc(cx, cy, 118, a0 + 0.02, a1 - 0.02);
      g.stroke();
      a0 = a1;
    }
    let y = 742;
    for (const s of d.slices.slice(0, 5)) {
      g.fillStyle = s.color;
      g.beginPath();
      g.arc(PAD + 380, y - 9, 11, 0, Math.PI * 2);
      g.fill();
      g.font = `500 28px ${SANS}`;
      g.fillStyle = INK;
      g.fillText(fit(g, s.name, 330), PAD + 406, y);
      g.textAlign = "right";
      g.font = `400 28px ${SERIF}`;
      g.fillText(s.text, W - PAD, y);
      g.font = `500 20px ${SANS}`;
      g.fillStyle = SOFT;
      g.fillText(`${Math.round((s.value / total) * 100)}%`, W - PAD, y + 26);
      g.textAlign = "left";
      y += 62;
    }
  }

  rule(g, 1000);

  // Spending by month.
  label(g, d.monthsLabel, PAD, 1050, SOFT);
  const months = d.months.slice(0, 12);
  if (months.length > 0) {
    const peak = Math.max(1, ...months.map((m) => m.value));
    const slot = (W - PAD * 2) / 12;
    const base = 1180;
    const tall = 100;
    const topIdx = months.findIndex((m) => m.value === peak);
    months.forEach((m, k) => {
      const h = Math.max(4, (m.value / peak) * tall);
      const x = PAD + k * slot + 8;
      g.fillStyle = k === topIdx ? ACCENT : INK;
      g.globalAlpha = k === topIdx ? 1 : 0.8;
      roundRect(g, x, base - h, slot - 16, h, 8);
      g.globalAlpha = 1;
      g.textAlign = "center";
      g.font = `600 18px ${SANS}`;
      g.fillStyle = SOFT;
      g.fillText(m.label, x + (slot - 16) / 2, base + 26);
      g.textAlign = "left";
    });
  }

  // Four figures along the bottom.
  const stats = d.stats.slice(0, 4);
  const col = (W - PAD * 2) / Math.max(1, stats.length);
  stats.forEach(([k, v], n) => {
    const x = PAD + n * col;
    label(g, k, x, 1254, SOFT, 16);
    g.font = `400 34px ${SERIF}`;
    g.fillStyle = INK;
    g.fillText(fit(g, v, col - 20), x, 1294);
  });
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size = 20) {
  g.font = `600 ${size}px ${SANS}`;
  g.fillStyle = color;
  g.letterSpacing = "4px";
  g.fillText(text.toUpperCase(), x, y);
  g.letterSpacing = "0px";
}

function rule(g: CanvasRenderingContext2D, y: number) {
  g.fillStyle = FAINT;
  g.fillRect(PAD, y, W - PAD * 2, 2);
}

function ring(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, w: number, part: number, color: string) {
  g.beginPath();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.lineCap = part < 1 ? "round" : "butt";
  g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.001, part));
  g.stroke();
  g.lineCap = "butt";
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h / 2, w / 2);
  g.beginPath();
  g.moveTo(x, y + h);
  g.lineTo(x, y + rr);
  g.quadraticCurveTo(x, y, x + rr, y);
  g.lineTo(x + w - rr, y);
  g.quadraticCurveTo(x + w, y, x + w, y + rr);
  g.lineTo(x + w, y + h);
  g.closePath();
  g.fill();
}

function wrapText(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width > max && line) {
      g.fillText(line, x, y);
      line = word;
      y += lh;
    } else line = next;
  }
  g.fillText(line, x, y);
}

function fit(g: CanvasRenderingContext2D, text: string, max: number) {
  if (g.measureText(text).width <= max) return text;
  let s = text;
  while (s.length > 1 && g.measureText(`${s}…`).width > max) s = s.slice(0, -1);
  return `${s}…`;
}
