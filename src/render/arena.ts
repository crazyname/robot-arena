import type { ActorConfig, ActorState, ArenaConfig, RenderFrame } from '../core/contracts.ts';
import type { Catalog } from '../content/catalog/contracts.ts';
import { loadArenaArt } from './assets.ts';
import type { ArtSet } from './assets.ts';
import { ART_FRAME, ART_HEADING_OFFSET, ART_ORIGIN, WHEEL_MOUNTS, cartAssetKeys, resolveVehicleVisual } from './visuals.ts';
import type { VehicleVisual, DriverExpression } from './visuals.ts';
import { driverExpression, pulseProgress, updatePulses } from './feedback.ts';
import type { VisualPulse } from './feedback.ts';

const palette = { ink: '#302e2d', cream: '#f5e1ba', floor: '#e8cca8', sand: '#bba086', blue: '#357fc2', amber: '#e98536',
  graphite: '#434042', shield: '#86c7f5', shieldEdge: '#2375bc', boost: '#f7bf62' };
/** Render-only visual scale. This is not consulted by rules or used for collision geometry. */
export const DEFAULT_CART_ART_DIAMETER = 104;

export type RendererOptions = Readonly<{
  cartArtDiameter?: number;
  reducedMotion?: boolean;
}>;

function rounded(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string, line = 2) {
  if (w <= 0 || h <= 0) return;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, stroke?: string, line = 2) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = line; ctx.stroke(); }
}
function image(ctx: CanvasRenderingContext2D, art: ArtSet | null, key: string, x: number, y: number, w?: number, h?: number): boolean {
  const source = art?.images.get(key);
  if (!source) return false;
  ctx.drawImage(source, x, y, w ?? source.naturalWidth, h ?? source.naturalHeight);
  return true;
}

function drawArenaBackground(ctx: CanvasRenderingContext2D, arena: ArenaConfig, art: ArtSet | null) {
  const { width, height } = arena;
  const wall = Math.min(22, width / 12, height / 12);
  const margin = wall * 0.8;
  rounded(ctx, 0, 0, width, height, 13, palette.graphite, palette.ink, 2.4);
  ctx.save(); ctx.beginPath(); ctx.roundRect(margin, margin, width - 2 * margin, height - 2 * margin, 12); ctx.clip();
  ctx.fillStyle = palette.floor; ctx.fillRect(0, 0, width, height);
  const tile = 64;
  for (let x = 0; x < width; x += tile) for (let y = 0; y < height; y += tile) image(ctx, art, 'arena/floor_tile', x, y, tile, tile);
  // Restrained court markings and corner decals; no gameplay zones implied.
  ctx.strokeStyle = '#af9477'; ctx.lineWidth = 2.8; ctx.setLineDash([30, 13]);
  ctx.beginPath(); ctx.arc(width / 2, height / 2, Math.min(width, height) * 0.23, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1.7; ctx.beginPath(); ctx.moveTo(width / 2, margin + 24); ctx.lineTo(width / 2, height - margin - 24); ctx.stroke(); ctx.setLineDash([]);
  const inset = margin + 7, k = 36;
  ctx.fillStyle = '#ce8356';
  for (const [x, y, dx, dy] of [[inset, inset, 1, 1], [width - inset, inset, -1, 1], [inset, height - inset, 1, -1], [width - inset, height - inset, -1, -1]] as const) {
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx * k, y); ctx.lineTo(x, y + dy * k); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  // Modular barrier panels. Keep wall art behind carts; boundary constraints remain rule-owned.
  const corner = wall * 1.42;
  const drawSides = (len: number) => {
    const span = Math.max(0, len - 2 * corner);
    const count = Math.max(1, Math.round(span / 72));
    const segment = span / count;
    for (let i = 0; i < count; i++) {
      if (!image(ctx, art, 'arena/barrier_straight', corner + i * segment, 0, segment, wall)) {
        rounded(ctx, corner + i * segment + 1, 1, segment - 2, wall - 2, 5, palette.graphite, palette.ink, 1);
      }
    }
  };
  drawSides(width);
  ctx.save(); ctx.translate(width, height); ctx.rotate(Math.PI); drawSides(width); ctx.restore();
  ctx.save(); ctx.translate(width, 0); ctx.rotate(Math.PI / 2); drawSides(height); ctx.restore();
  ctx.save(); ctx.translate(0, height); ctx.rotate(-Math.PI / 2); drawSides(height); ctx.restore();
  for (const [x, y] of [[0, 0], [width - corner, 0], [0, height - corner], [width - corner, height - corner]] as const) {
    if (!image(ctx, art, 'arena/barrier_corner', x, y, corner, corner)) rounded(ctx, x + 2, y + 2, corner - 4, corner - 4, 5, palette.cream, palette.ink);
  }
}

function fallbackCart(ctx: CanvasRenderingContext2D, visual: VehicleVisual, diameter: number) {
  // Mark a compact visual fallback if original images fail. This is not successful art loading.
  const d = diameter / 2, t = visual.team === 'blue' ? palette.blue : palette.amber;
  rounded(ctx, -d * 0.84, -d * 0.94, d * 1.68, d * 1.88, d * 0.25, t, palette.ink, 2.4);
  for (const x of [-d * .86, d * .60]) for (const y of [-d * .65, d * .40]) rounded(ctx, x, y, d * .26, d * .32, 3, palette.graphite, palette.ink);
  rounded(ctx, -d * .56, -d * .25, d * 1.12, d * .95, 8, palette.ink);
  ellipse(ctx, 0, 0, d * .30, d * .31, palette.cream, palette.ink, 1.5);
  ctx.font = 'bold ' + Math.max(9, d * .32) + 'px system-ui'; ctx.fillStyle = palette.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(visual.driver === 'hammy' ? 'H' : 'R', 0, 1);
}
function drawCart(ctx: CanvasRenderingContext2D, art: ArtSet | null, actor: ActorState, visual: VehicleVisual, tick: number, pulses: readonly VisualPulse[], diameter: number, reducedMotion: boolean) {
  const expression: DriverExpression = driverExpression(actor.actorId, actor.boostUntil > tick, pulses);
  const keys = cartAssetKeys(visual, expression);
  const boost = actor.boostUntil > tick;
  const shield = actor.shieldUntil > tick;
  ctx.save(); ctx.translate(actor.position.x, actor.position.y); ctx.rotate(actor.heading + ART_HEADING_OFFSET);
  // Boost and shield are based exclusively on rule-owned state, not button clicks or visual collisions.
  if (boost) {
    const r = diameter / 2;
    ctx.strokeStyle = palette.boost; ctx.globalAlpha = .82; ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (const x of reducedMotion ? [0] : [-r * .28, 0, r * .28]) {
      ctx.beginPath(); ctx.moveTo(x, r * .70); ctx.lineTo(x, r * (reducedMotion ? .94 : 1.10)); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  const ready = Object.values(keys).every(key => art?.images.has(key));
  if (ready) {
    ctx.save(); ctx.scale(diameter / ART_FRAME, diameter / ART_FRAME); ctx.translate(-ART_ORIGIN, -ART_ORIGIN);
    image(ctx, art, keys.shadow, 0, 0, 256, 256);
    for (const [x, y] of WHEEL_MOUNTS) image(ctx, art, keys.wheel, x - 32, y - 40, 64, 80);
    for (const key of [keys.chassis, keys.power, keys.driver, keys.steering, keys.bumper]) image(ctx, art, key, 0, 0, 256, 256);
    ctx.restore();
  } else fallbackCart(ctx, visual, diameter);
  if (shield) {
    const radius = diameter * .53;
    ellipse(ctx, 0, 0, radius, radius, '#87c7ff22', palette.shieldEdge, 2.3);
    ellipse(ctx, 0, 0, radius - 3, radius - 3, '#00000000', '#d2ecffcc', 1.3);
  }
  ctx.restore();
}
function drawFeedback(ctx: CanvasRenderingContext2D, frame: RenderFrame, pulses: readonly VisualPulse[], reducedMotion: boolean, diameter: number) {
  for (const pulse of pulses) {
    const p = pulseProgress(pulse, frame.tick);
    ctx.save(); ctx.globalAlpha = Math.max(.12, 1 - p);
    if (pulse.kind === 'contact') {
      const heavy = pulse.intensity === 'heavy';
      ctx.translate(pulse.position.x, pulse.position.y);
      ctx.strokeStyle = heavy ? '#e99a36' : '#f6edd5'; ctx.lineWidth = heavy ? 4 : 2.5; ctx.lineCap = 'round';
      const n = reducedMotion ? 3 : heavy ? 7 : 4;
      for (let i = 0; i < n; i++) {
        const theta = (i * Math.PI * 2) / n + .25;
        const r1 = reducedMotion ? 5 : 5 + p * (heavy ? 16 : 9);
        const r2 = r1 + (heavy ? 14 : 8) * (1 - p * .5);
        ctx.beginPath(); ctx.moveTo(Math.cos(theta) * r1, Math.sin(theta) * r1);
        ctx.lineTo(Math.cos(theta) * r2, Math.sin(theta) * r2); ctx.stroke();
      }
      if (!reducedMotion && heavy) ellipse(ctx, 0, 0, 2.5, 2.5, '#ffe2ab');
    } else if (pulse.kind === 'block') {
      const actor = frame.actors.find(a => a.actorId === pulse.actorId);
      if (actor) {
        const radius = diameter * .49 + (reducedMotion ? 0 : p * diameter * .14);
        ellipse(ctx, actor.position.x, actor.position.y, radius, radius, '#00000000', palette.shield, 3);
      }
    }
    ctx.restore();
  }
}

/** Renderer observes read-only frames and independent catalog keys, without modifying a session. */
export function createArenaRenderer(canvas: HTMLCanvasElement, configs: readonly ActorConfig[], catalog?: Catalog, options: RendererOptions = {}) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas2D is unavailable');
  const visuals = new Map(configs.map(config => [config.actorId, resolveVehicleVisual(config, catalog)]));
  let latest: RenderFrame | null = null;
  let art: ArtSet | null = null;
  let pulses: readonly VisualPulse[] = [];
  let lastTick = -1;
  let closed = false;
  let background: HTMLCanvasElement | null = null;
  let backgroundKey = '';
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const artDiameter = options.cartArtDiameter && Number.isFinite(options.cartArtDiameter) && options.cartArtDiameter > 0 ? options.cartArtDiameter : DEFAULT_CART_ART_DIAMETER;
  canvas.dataset.artState = 'loading';

  function render() {
    if (!ctx || !latest || closed) return;
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const { width, height, id } = latest.arena;
    if (!(width > 0 && height > 0)) return;
    const key = id + ':' + width + ':' + height + ':' + (art ? 'art' : 'loading');
    if (!background || key !== backgroundKey) {
      background = document.createElement('canvas');
      const density = Math.min(2, 2048 / Math.max(width, height));
      background.width = Math.max(1, Math.ceil(width * density)); background.height = Math.max(1, Math.ceil(height * density));
      const layer = background.getContext('2d');
      if (layer) { layer.scale(background.width / width, background.height / height); drawArenaBackground(layer, latest.arena, art); }
      backgroundKey = key;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
    const scale = Math.min(w / width, h / height);
    ctx.setTransform(scale, 0, 0, scale, (w - width * scale) / 2, (h - height * scale) / 2);
    ctx.save(); ctx.beginPath(); ctx.rect(0, 0, width, height); ctx.clip();
    ctx.drawImage(background, 0, 0, width, height);
    const reducedMotion = options.reducedMotion ?? mq?.matches ?? false;
    for (const actor of latest.actors) {
      const visual = visuals.get(actor.actorId);
      if (visual) drawCart(ctx, art, actor, visual, latest.tick, pulses, artDiameter, reducedMotion);
    }
    drawFeedback(ctx, latest, pulses, reducedMotion, artDiameter);
    if (art?.missing.length) {
      ctx.fillStyle = palette.ink; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('部分素材未加载', width / 2, height - 30);
    }
    ctx.restore();
  }
  const observer = new ResizeObserver(render); observer.observe(canvas);
  mq?.addEventListener('change', render);
  void loadArenaArt().then(loaded => {
    if (closed) return;
    art = loaded; canvas.dataset.artState = loaded.missing.length ? 'fallback' : 'ready';
    canvas.dataset.artMissing = String(loaded.missing.length);
    background = null; render();
  });
  return {
    update(frame: RenderFrame) {
      if (closed) return;
      pulses = updatePulses(pulses, lastTick, frame); lastTick = frame.tick; latest = frame; render();
    },
    close() {
      if (closed) return; closed = true;
      observer.disconnect(); mq?.removeEventListener('change', render);
      latest = null; background = null; pulses = [];
    },
  };
}
