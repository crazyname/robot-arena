import { createSavedMatchConfig } from '../../app/matchFlow.ts';
import { getStage, V2_CATALOG } from '../../content/catalog/index.ts';
import { kartKernel } from '../../core/kartKernel.ts';
import type { SaveV2 } from '../../persistence/contracts.ts';
import { createArenaRenderer } from '../../render/arena.ts';

export function mountHome(root: HTMLElement, save: SaveV2, storageStatus: string, onStart: () => void, onGarage: () => void): () => void {
  const config = createSavedMatchConfig(save, 'home-display');
  const stage = getStage(save.progress.stage);
  const player = config.actors[0]!;
  const rival = config.actors[1]!;
  root.innerHTML = `
    <section class="screen home" aria-label="改装车竞技场首页">
      <header class="topbar"><span class="wordmark">TOY KART<span class="dot">.</span></span><span class="build-tag">M2 · 单机成长</span></header>
      <div class="hero">
        <p class="eyebrow">工坊 · 车辆 Lv.${save.vehicle.level} <span class="scrap-badge">废料 <b id="home-scrap">${save.scrap}</b></span></p>
        <h1>改装车<br/>竞技场<span class="dot">.</span></h1>
        <p class="intro">自动碰撞，掌握技能时机；每局都能继续成长。</p>
      </div>
      <div class="home-stage">
        <div class="racer-tags"><span><i class="swatch ${player.color}"></i> ${player.displayName} · 你</span><span><i class="swatch ${rival.color}"></i> ${rival.displayName} · AI</span></div>
        <canvas class="arena-canvas" aria-label="按当前真实配装显示的两辆玩具车" role="img"></canvas>
        <div class="stage-label"><span id="home-stage">第${stage.number}关 / ${stage.label}</span><span>原型美术 · 待精修</span></div>
      </div>
      <footer class="home-actions">
        <button type="button" id="start" class="primary">开赛 <span aria-hidden="true">→</span></button>
        <button type="button" id="garage" class="secondary">改装工坊</button>
        <p class="note" id="storage-status">${storageStatus} · 静音单机</p>
      </footer>
    </section>`;
  const state = kartKernel.initialize(config);
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const renderer = createArenaRenderer(canvas, config.actors, V2_CATALOG, {
    reducedMotion: save.settings.reducedMotion || undefined,
  });
  renderer.update({ tick: state.tick, arena: config.arena, actors: state.actors, events: [] });
  root.querySelector<HTMLButtonElement>('#start')!.addEventListener('click', onStart);
  root.querySelector<HTMLButtonElement>('#garage')!.addEventListener('click', onGarage);
  return () => renderer.close();
}
