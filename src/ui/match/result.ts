import type { FinishedMatch } from './match.ts';
import { PLAYER_ID, RIVAL_ID } from '../../app/matchFlow.ts';
import { TICK_RATE } from '../../core/contracts.ts';

export function mountResult(root: HTMLElement, match: FinishedMatch, onRestart: () => void, onHome: () => void): () => void {
  const { state, metrics, stage } = match;
  const result = state.result;
  if (!result) throw new Error('Settlement requires a real match result');
  const outcome = result.outcome === 'draw' ? '平局' : result.winnerActorId === PLAYER_ID ? '胜利' : '惜败';
  const player = state.actors.find(actor => actor.actorId === PLAYER_ID)!;
  const rival = state.actors.find(actor => actor.actorId === RIVAL_ID)!;
  const ratio = (durability: number, max: number) => Math.max(0, Math.min(100, Math.round(100 * durability / max)));
  const suggestion = metrics.blocks === 0 ? '接近对手时使用护盾，可以降低这次冲击。' :
    metrics.boosts === 0 ? '适当拉开距离后尝试加速，把握冲撞时机。' :
      result.winnerActorId === PLAYER_ID ? '保持这套技能时机，下一局继续检验。' : '本局挡住了部分冲击，下次尝试更及时的护盾与加速。';
  root.innerHTML = `
    <section class="screen result" aria-label="真实对局结算">
      <header class="topbar"><span class="wordmark">TOY KART<span class="dot">.</span></span><span class="build-tag">第${stage}关 · 已结束</span></header>
      <p class="eyebrow">对局结算</p>
      <h1 id="outcome" class="${outcome === '胜利' ? 'victory' : 'neutral'}">${outcome}<span class="dot">.</span></h1>
      <p class="intro" id="result-reason">${result.reason === 'durability' ? '耐久耗尽，规则判定终局' : '时间结束，依剩余耐久比例判定'} · ${(result.finishedTick / TICK_RATE).toFixed(1)} 秒</p>
      <div class="result-card">
        <div class="result-health"><span>哈米 · 你</span><b id="final-player">${ratio(player.durability, player.maxDurability)}%</b></div>
        <progress max="${player.maxDurability}" value="${player.durability}" aria-label="玩家最终耐久"></progress>
        <div class="result-health"><span>鲁斯蒂 · AI</span><b id="final-rival">${ratio(rival.durability, rival.maxDurability)}%</b></div>
        <progress class="rival-final" max="${rival.maxDurability}" value="${rival.durability}" aria-label="对手最终耐久"></progress>
        <div class="result-stats">
          <div><b id="result-contacts">${metrics.contacts}</b><small>接触</small></div>
          <div><b id="result-boosts">${metrics.boosts}</b><small>加速生效</small></div>
          <div><b id="result-shields">${metrics.shields}</b><small>护盾生效</small></div>
          <div><b id="result-blocks">${metrics.blocks}</b><small>成功挡住</small></div>
        </div>
      </div>
      <div class="coach"><strong>下一局建议</strong><p>${suggestion}</p></div>
      <footer class="home-actions">
        <button type="button" id="restart" class="primary">立即再战 <span aria-hidden="true">→</span></button>
        <button type="button" id="result-home" class="secondary">返回首页</button>
        <p class="note">M1 仅真实单局结算；奖励、改装和存档尚未接入。</p>
      </footer>
    </section>`;
  root.querySelector<HTMLButtonElement>('#restart')!.addEventListener('click', onRestart);
  root.querySelector<HTMLButtonElement>('#result-home')!.addEventListener('click', onHome);
  return () => {};
}
