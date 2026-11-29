/**
 * The year's summary as a picture, drawn by hand on a canvas so it needs no
 * library and looks the same on every machine: 1080×1350, the shape social
 * feeds show without cropping.
 */
export function drawSummary(c: HTMLCanvasElement, { title, lines }: { title: string; lines: [string, string][] }) {
  const g = c.getContext("2d");
  if (!g) return;
  const W = c.width;
  const H = c.height;
  const serif = 'ui-serif, "New York", Georgia, serif';
  const sans = '-apple-system, "SF Pro Text", "Helvetica Neue", Arial, sans-serif';

  // Ground: deep night with a warm glow from the top.
  const base = g.createLinearGradient(0, 0, W, H);
  base.addColorStop(0, "#1b1f2e");
  base.addColorStop(1, "#0d0f17");
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.5, -H * 0.1, 0, W * 0.5, -H * 0.1, H * 0.9);
  glow.addColorStop(0, "rgba(201, 150, 82, 0.75)");
  glow.addColorStop(1, "rgba(201, 150, 82, 0)");
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  const pad = 96;
  g.fillStyle = "rgba(255,255,255,0.6)";
  g.font = `500 30px ${sans}`;
  g.letterSpacing = "6px";
  g.fillText("COIN HEAVEN", pad, pad + 30);
  g.letterSpacing = "0px";

  g.fillStyle = "#ffffff";
  g.font = `400 92px ${serif}`;
  wrap(g, title, pad, pad + 170, W - pad * 2, 100);

  // The figures, one per row, label above value.
  let y = 500;
  const step = Math.min(160, (H - y - 80) / Math.max(1, lines.length));
  for (const [label, value] of lines) {
    g.fillStyle = "rgba(255,255,255,0.5)";
    g.font = `500 26px ${sans}`;
    g.letterSpacing = "3px";
    g.fillText(label.toUpperCase(), pad, y);
    g.letterSpacing = "0px";
    g.fillStyle = "#ffffff";
    g.font = `400 60px ${serif}`;
    g.fillText(fit(g, value, W - pad * 2), pad, y + 68);
    g.strokeStyle = "rgba(255,255,255,0.12)";
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(pad, y + 100);
    g.lineTo(W - pad, y + 100);
    g.stroke();
    y += step;
  }
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, lh: number) {
  const words = text.split(" ");
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > max && line) {
      g.fillText(line, x, y);
      line = w;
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
