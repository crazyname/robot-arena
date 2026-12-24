import type { FinishedMatch } from './match.ts';
import { PLAYER_ID, RIVAL_ID } from '../../app/matchFlow.ts';
import { getPart } from '../../content/catalog/index.ts';
import { TICK_RATE } from '../../core/contracts.ts';
import type { SaveV2 } from '../../persistence/contracts.ts';
import type { SettlementChange } from '../../progression/index.ts';

export function mountResult(
  root: HTMLElement, match: FinishedMatch, settlement: SettlementChange, save: SaveV2, storageStatus: string,
  onRestart: () => void, onHome: () => void, onGarage: () => void,
): () => void {
  const { state, metrics, stage } = match;
  const result = state.result;
  if (!result) throw new Error('Settlement requires a real match result');
  const outcome = result.outcome === 'draw' ? '平局' : result.winnerActorId === PLAYER_ID ? '胜利' : '惜败';
  const player = state.actors.find(actor => actor.actorId === PLAYER_ID)!;
  const rival = state.actors.find(actor => actor.actorId === RIVAL_ID)!;
  const playerConfig = state.config.actors.find(actor => actor.actorId === PLAYER_ID)!;
  const rivalConfig = state.config.actors.find(actor => actor.actorId === RIVAL_ID)!;
  const playerName = playerConfig.displayName;
  const rivalName = rivalConfig.displayName;
  const ratio = (durability: number, max: number) => Math.max(0, Math.min(100, Math.round(100 * durability / max)));
  const reward = settlement.ok ? settlement.reward : null;
  const suggestion = reward?.suggestion ?? '本局结算未入账；真实胜负保留，可返回首页继续。';
  root.innerHTML = `
    <section class="screen result" aria-label="真实对局结算">
      <header class="topbar"><span class="wordmark">TOY KART<span class="dot">.</span></span><span class="build-tag">第${stage}关 · 已结束</span></header>
      <p class="eyebrow">对局结算</p>
      <h1 id="outcome" class="${outcome === '胜利' ? 'victory' : 'neutral'}">${outcome}<span class="dot">.</span></h1>
      <p class="intro" id="result-reason">${result.reason === 'durability' ? '耐久耗尽，规则判定终局' : '时间结束，依剩余耐久比例判定'} · ${(result.finishedTick / TICK_RATE).toFixed(1)} 秒</p>
      <div class="result-card">
        <div class="result-health"><span>${playerName} · 你</span><b id="final-player">${ratio(player.durability, player.maxDurability)}%</b></div>
        <progress data-team="${playerConfig.color}" max="${player.maxDurability}" value="${player.durability}" aria-label="玩家最终耐久"></progress>
        <div class="result-health"><span>${rivalName} · AI</span><b id="final-rival">${ratio(rival.durability, rival.maxDurability)}%</b></div>
        <progress class="rival-final" data-team="${rivalConfig.color}" max="${rival.maxDurability}" value="${rival.durability}" aria-label="对手最终耐久"></progress>
        <div class="result-stats">
          <div><b id="result-contacts">${metrics.contacts}</b><small>接触</small></div>
          <div><b id="result-boosts">${metrics.boosts}</b><small>加速生效</small></div>
          <div><b id="result-shields">${metrics.shields}</b><small>护盾生效</small></div>
          <div><b id="result-blocks">${metrics.blocks}</b><small>成功挡住</small></div>
        </div>
      </div>
      <div class="reward-card">
        <div><b>本局废料 <span id="reward-scrap">${reward ? '+'+reward.scrap : '未入账'}</span></b><small>当前 <span id="result-scrap">${save.scrap}</span> · 第<span id="next-stage">${save.progress.stage}</span>关</small></div>
        <p id="reward-unlock">${reward?.unlockedPartIds.length ? '新部件：' + reward.unlockedPartIds.map(id => getPart(id)?.name ?? id).join('、') : reward ? '本局无新增部件' : '结算未入账'}</p>
      </div>
      <div class="coach"><strong>改装建议</strong><p>${suggestion}</p></div>
      <footer class="home-actions">
        <button type="button" id="restart" class="primary">${save.progress.stage > stage ? '下一关' : '立即再战'} <span aria-hidden="true">→</span></button>
        <button type="button" id="result-garage" class="secondary">改装工坊</button>
        <button type="button" id="result-home" class="secondary">返回首页</button>
        <p class="note" id="storage-status">${storageStatus} · 静音单机</p>
      </footer>
    </section>`;
  root.querySelector<HTMLButtonElement>('#restart')!.addEventListener('click', onRestart);
  root.querySelector<HTMLButtonElement>('#result-home')!.addEventListener('click', onHome);
  root.querySelector<HTMLButtonElement>('#result-garage')!.addEventListener('click', onGarage);
  return () => {};
}
