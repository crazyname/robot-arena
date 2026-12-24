import type { ActorConfig, ActorState, RenderFrame } from '../core/contracts.ts';

const palette = {
  ink: '#343332', cream: '#fff9e8', sand: '#e4d4b4',
  blue: '#4e80b7', blueLight: '#8bb6d6', orange: '#dc883d', orangeLight: '#f4bb6b',
};

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, line = 2) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, stroke?: string, line = 2) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
function hamster(ctx: CanvasRenderingContext2D) {
  const fur = '#c7975d';
  ellipse(ctx, -17, -14, 7, 8, fur, palette.ink);
  ellipse(ctx, 0, -14, 7, 8, fur, palette.ink);
  ellipse(ctx, -8, -5, 16, 16, fur, palette.ink);
  ellipse(ctx, -5, 0, 11, 8, '#f4d9ad');
  ellipse(ctx, -3, -8, 2, 2.7, palette.ink);
  ellipse(ctx, 6, -1, 2.5, 2, palette.ink);
  rounded(ctx, -20, -17, 23, 6, 3, '#7fb0d7', palette.ink, 1.8);
  rounded(ctx, -21, -12, 8, 4, 2, '#e5edf6', palette.ink, 1.4);
}
function fox(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#d97936'; ctx.strokeStyle = palette.ink; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-20, -8); ctx.lineTo(-21, -24); ctx.lineTo(-6, -18); ctx.lineTo(2, -24);
  ctx.lineTo(5, -8); ctx.lineTo(13, 1); ctx.lineTo(-7, 9); ctx.closePath();
  ctx.fill(); ctx.stroke();
  ellipse(ctx, -2, 1, 12, 7, '#f9deb3');
  ellipse(ctx, -1, -8, 2, 2.8, palette.ink);
  ellipse(ctx, 11, 0, 2.5, 2, palette.ink);
}
function drawCart(ctx: CanvasRenderingContext2D, actor: ActorState, config: ActorConfig) {
  ctx.save();
  ctx.translate(actor.position.x, actor.position.y);
  ctx.rotate(actor.heading);
  const color = config.color === 'blue' ? palette.blue : palette.orange;
  const light = config.color === 'blue' ? palette.blueLight : palette.orangeLight;
  ellipse(ctx, 0, 5, 47, 30, '#b2a58e75');
  for (const x of [-25, 25]) for (const y of [-21, 21]) {
    rounded(ctx, x - 11, y - 8, 22, 16, 7, '#393737', '#242423', 2);
    rounded(ctx, x - 6, y - 6, 12, 12, 5, '#74736b');
  }
  rounded(ctx, -37, -22, 75, 44, 18, color, palette.ink, 2.6);
  rounded(ctx, -31, -17, 59, 34, 14, light, palette.ink, 1.6);
  rounded(ctx, -25, -15, 32, 31, 11, '#423d38', palette.ink, 1.8);
  if (config.driverId === 'rusty') fox(ctx);
  else hamster(ctx);
  rounded(ctx, 10, -13, 17, 26, 6, color, palette.ink, 1.8);
  rounded(ctx, 32, -21, 11, 42, 5, '#414241', palette.ink, 2);
  rounded(ctx, 38, -18, 6, 36, 3, '#e7d7a8', palette.ink, 1.8);
  rounded(ctx, -40, -15, 9, 30, 4, '#55534b', palette.ink, 1.8);
  ctx.restore();
}
function drawArena(ctx: CanvasRenderingContext2D, frame: RenderFrame, configs: readonly ActorConfig[]) {
  const { width, height } = frame.arena;
  rounded(ctx, 5, 5, width - 10, height - 10, 43, '#958f82', palette.ink, 3);
  rounded(ctx, 14, 14, width - 28, height - 28, 37, '#d2c09b', palette.ink, 2);
  rounded(ctx, 26, 26, width - 52, height - 52, 30, '#f2e7cc', '#ac9d7a', 2);
  ctx.save();
  ctx.strokeStyle = '#c2b797'; ctx.lineWidth = 1.3;
  ctx.setLineDash([8, 7]);
  ctx.beginPath(); ctx.moveTo(width / 2, 42); ctx.lineTo(width / 2, height - 42); ctx.stroke();
  ctx.beginPath(); ctx.arc(width / 2, height / 2, 38, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  for (const y of [height * 0.21, height * 0.79]) {
    rounded(ctx, 33, y - 11, 10, 22, 4, palette.blue);
    rounded(ctx, width - 43, y - 11, 10, 22, 4, palette.orange);
  }
  for (const actor of frame.actors) {
    const config = configs.find(item => item.actorId === actor.actorId);
    if (config) drawCart(ctx, actor, config);
  }
}

/** Rendering observes immutable frames; no match state changes occur here. */
export function createArenaRenderer(canvas: HTMLCanvasElement, configs: readonly ActorConfig[]) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas2D is unavailable');
  let latest: RenderFrame | null = null;
  function render() {
    if (!ctx || !latest) return;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const scale = Math.min(w / latest.arena.width, h / latest.arena.height);
    ctx.setTransform(scale, 0, 0, scale, (w - latest.arena.width * scale) / 2, (h - latest.arena.height * scale) / 2);
    drawArena(ctx, latest, configs);
  }
  const observer = new ResizeObserver(render);
  observer.observe(canvas);
  return {
    update(frame: RenderFrame) { latest = frame; render(); },
    close() { observer.disconnect(); latest = null; },
  };
}
