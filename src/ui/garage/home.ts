import { createPreviewConfig } from '../../content/catalog/preview.ts';
import { previewKernel } from '../../core/previewKernel.ts';
import { createArenaRenderer } from '../../render/arena.ts';

export function mountHome(root: HTMLElement, onStart: () => void): () => void {
  root.innerHTML = `
    <section class="screen home" aria-label="改装车竞技场首页">
      <header class="topbar"><span class="wordmark">TOY KART<span class="dot">.</span></span><span class="build-tag">M0 · 工程原型</span></header>
      <div class="hero">
        <p class="eyebrow">小动物的大车库</p>
        <h1>改装车<br/>竞技场<span class="dot">.</span></h1>
        <p class="intro">组装你的玩具碰碰车，准备迎接赛场挑战。</p>
      </div>
      <div class="home-stage">
        <div class="racer-tags"><span><i class="swatch blue"></i> 哈米 · 你</span><span><i class="swatch orange"></i> 鲁斯蒂 · AI占位</span></div>
        <canvas class="arena-canvas" aria-label="蓝色仓鼠车和橙色狐狸车的二维程序占位示意图" role="img"></canvas>
        <div class="stage-label"><span>01 / 训练场</span><span>程序绘制占位</span></div>
      </div>
      <footer class="home-actions">
        <button type="button" id="start" class="primary">开赛预览 <span aria-hidden="true">→</span></button>
        <p class="note">当前仅验证界面、指令和会话接入。真实对战及改装将在后续里程碑实现。</p>
      </footer>
    </section>`;
  const config = createPreviewConfig('home-preview');
  const state = previewKernel.initialize(config);
  const canvas = root.querySelector<HTMLCanvasElement>('canvas')!;
  const renderer = createArenaRenderer(canvas, config.actors);
  renderer.update({ tick: state.tick, arena: config.arena, actors: state.actors, events: [] });
  root.querySelector<HTMLButtonElement>('#start')!.addEventListener('click', onStart);
  return () => renderer.close();
}
