import { createM1Config, FIRST_STAGE } from '../../app/matchFlow.ts';
import { getStage, V2_CATALOG } from '../../content/catalog/index.ts';
import { kartKernel } from '../../core/kartKernel.ts';
import { createArenaRenderer } from '../../render/arena.ts';

export function mountHome(root: HTMLElement, onStart: () => void): () => void {
  const config = createM1Config('home-display', FIRST_STAGE);
  const stage = getStage(FIRST_STAGE);
  const player = config.actors[0]!;
  const rival = config.actors[1]!;
  root.innerHTML = `
    <section class="screen home" aria-label="改装车竞技场首页">
      <header class="topbar"><span class="wordmark">TOY KART<span class="dot">.</span></span><span class="build-tag">M1 · 单机初版</span></header>
      <div class="hero">
        <p class="eyebrow">小动物的大车库</p>
        <h1>改装车<br/>竞技场<span class="dot">.</span></h1>
        <p class="intro">自动追逐碰碰车，掌握加速与护盾时机。</p>
      </div>
      <div class="home-stage">
        <div class="racer-tags"><span><i class="swatch blue"></i> ${player.displayName} · 你</span><span><i class="swatch orange"></i> ${rival.displayName} · AI</span></div>
        <canvas class="arena-canvas" aria-label="蓝色仓鼠车与橙色狐狸车，初版独立素材" role="img"></canvas>
        <div class="stage-label"><span>01 / ${stage.label}</span><span>原型美术 · 待精修</span></div>
      </div>
      <footer class="home-actions">
        <button type="button" id="start" class="primary">开赛 <span aria-hidden="true">→</span></button>
        <p class="note">第1关 · 真实单机对战 · 静音初版。改装、奖励与存档将在 M2 接入。</p>
      </footer>
    </section>`;
  const state = kartKernel.initialize(config);
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const renderer = createArenaRenderer(canvas, config.actors, V2_CATALOG);
  renderer.update({ tick: state.tick, arena: config.arena, actors: state.actors, events: [] });
  root.querySelector<HTMLButtonElement>('#start')!.addEventListener('click', onStart);
  return () => renderer.close();
}
