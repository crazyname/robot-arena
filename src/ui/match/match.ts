import { LocalSession } from '../../app/session/localSession.ts';
import { PLAYER_ID, RIVAL_ID, newMatchMetrics, skillReadiness, takeMatchEvents, timingCue } from '../../app/matchFlow.ts';
import type { MatchMetrics } from '../../app/matchFlow.ts';
import { AI_STYLES, createCatalogAiController, getStage, V2_CATALOG } from '../../content/catalog/index.ts';
import { TICK_RATE } from '../../core/contracts.ts';
import type { MatchConfig, MatchEvent, MatchState, SkillKind } from '../../core/contracts.ts';
import { kartKernel, KART_RULES } from '../../core/kartKernel.ts';
import { intervalScheduler } from '../../platform/tickScheduler.ts';
import { createArenaRenderer } from '../../render/arena.ts';
import { assetUrl } from '../../render/assets.ts';

const skillNames = { boost: '加速', shield: '护盾' } as const;
const rejectMessages = {
  'not-running': '未在进行中的对局', 'unknown-actor': '车手无效', 'invalid-tick': '指令已过时',
  'invalid-sequence': '重复指令', 'invalid-kind': '未知技能', 'cooldown': '技能冷却中',
  'insufficient-energy': '能量不足',
} as const;
const numberText = (n: number) => String(Math.round(n * 10) / 10);

export type FinishedMatch = Readonly<{ state: MatchState; metrics: Readonly<MatchMetrics>; stage: number; events: readonly MatchEvent[] }>;

export function mountMatch(
  root: HTMLElement, config: MatchConfig, stage: number, reducedMotion: boolean, onBack: () => void, onFinished: (match: FinishedMatch) => void,
): () => void {
  const player = config.actors[0]!;
  const rival = config.actors[1]!;
  const style = getStage(stage).aiStyle;
  root.innerHTML = `
    <section class="screen match" aria-label="真实单机碰碰车对战">
      <header class="match-top">
        <button type="button" class="icon-button" id="back" aria-label="返回首页">←</button>
        <span class="build-tag">第${stage}关 · ${getStage(stage).label}</span>
        <button type="button" class="icon-button text-button" id="pause" aria-pressed="false">暂停</button>
      </header>
      <div class="hud">
        <div class="racer player" data-team="${player.color}"><span class="racer-name"><img class="portrait" alt="" src="${assetUrl('drivers/' + player.driverId + '_portrait_idle')}"/> ${player.displayName} <small>你</small></span><progress id="player-hp" aria-label="玩家耐久" max="${player.stats.durability}" value="${player.stats.durability}"></progress><span id="player-num" class="hp-text"></span></div>
        <div class="timer" id="timer" aria-label="剩余时间">2:30</div>
        <div class="racer opponent" data-team="${rival.color}"><span class="racer-name"><img class="portrait" alt="" src="${assetUrl('drivers/' + rival.driverId + '_portrait_idle')}"/> ${rival.displayName} <small>AI</small></span><progress id="rival-hp" aria-label="对手耐久" max="${rival.stats.durability}" value="${rival.stats.durability}"></progress><span id="rival-num" class="hp-text"></span></div>
      </div>
      <div class="match-stage">
        <canvas class="arena-canvas" role="img" aria-label="两辆自动移动的虚拟玩具车，接触、加速及护盾由真实游戏规则控制"></canvas>
        <div class="stage-label"><span>接触 <b id="contacts">0</b> · ${AI_STYLES[style].name} AI</span><span>静音 · 原型美术</span></div>
      </div>
      <div class="command-box">
        <div class="cue" id="cue" data-cue="wait">等待追逐 · 接近时保护自己</div>
        <div class="energy"><span>能量</span><progress id="energy" max="${player.stats.energy}" value="${player.stats.energy}" aria-label="玩家能量"></progress><span id="energy-num"></span></div>
        <div class="controls">
          <button id="boost" type="button" class="skill boost" aria-label="加速"><span class="skill-icon" aria-hidden="true">↗</span><span>加速<small id="boost-detail"></small></span></button>
          <button id="shield" type="button" class="skill shield" aria-label="护盾"><span class="skill-icon" aria-hidden="true">◇</span><span>护盾<small id="shield-detail"></small></span></button>
        </div>
        <p id="message" class="live-message" role="status">对局开始，看准接近时机使用技能。</p>
      </div>
    </section>`;
  const session = new LocalSession(kartKernel, intervalScheduler, [createCatalogAiController()]);
  const renderer = createArenaRenderer(root.querySelector<HTMLCanvasElement>('canvas')!, config.actors, V2_CATALOG, { reducedMotion: reducedMotion || undefined });
  const pause = root.querySelector<HTMLButtonElement>('#pause')!;
  const back = root.querySelector<HTMLButtonElement>('#back')!;
  const controls = {
    boost: { button: root.querySelector<HTMLButtonElement>('#boost')!, detail: root.querySelector<HTMLElement>('#boost-detail')! },
    shield: { button: root.querySelector<HTMLButtonElement>('#shield')!, detail: root.querySelector<HTMLElement>('#shield-detail')! },
  };
  const timer = root.querySelector<HTMLElement>('#timer')!;
  const cue = root.querySelector<HTMLElement>('#cue')!;
  const message = root.querySelector<HTMLElement>('#message')!;
  const contacts = root.querySelector<HTMLElement>('#contacts')!;
  const hp = {
    player: { bar: root.querySelector<HTMLProgressElement>('#player-hp')!, number: root.querySelector<HTMLElement>('#player-num')! },
    rival: { bar: root.querySelector<HTMLProgressElement>('#rival-hp')!, number: root.querySelector<HTMLElement>('#rival-num')! },
  };
  const energy = root.querySelector<HTMLProgressElement>('#energy')!;
  const energyNum = root.querySelector<HTMLElement>('#energy-num')!;
  const metrics = newMatchMetrics();
  const matchEvents: MatchEvent[] = [];
  const pending = new Set<SkillKind>();
  let seq = 0;
  let autoPaused = false;
  let lastEventTick = -1;
  let finished = false;
  const send = (kind: SkillKind) => {
    const snap = session.getSnapshot();
    if (!snap || pending.has(kind)) return;
    const receipt = session.sendCommand({ actorId: PLAYER_ID, kind, tick: snap.state.tick + 1, seq: ++seq });
    if (receipt.status === 'rejected') message.textContent = skillNames[kind] + '：' + rejectMessages[receipt.reason];
    else { pending.add(kind); controls[kind].button.disabled = true; }
  };
  controls.boost.button.addEventListener('click', () => send('boost'));
  controls.shield.button.addEventListener('click', () => send('shield'));
  pause.addEventListener('click', () => {
    const snap = session.getSnapshot();
    if (!snap) return;
    autoPaused = false;
    session.setPaused(!snap.paused);
  });
  back.addEventListener('click', onBack);
  const unsubscribe = session.subscribeSnapshot(snapshot => {
    const { state, events, paused } = snapshot;
    renderer.update({ tick: state.tick, arena: state.config.arena, actors: state.actors, events });
    const remain = Math.max(0, Math.ceil((state.config.durationTicks - state.tick) / TICK_RATE));
    const time = Math.floor(remain / 60) + ':' + String(remain % 60).padStart(2, '0');
    if (timer.textContent !== time) timer.textContent = time;
    for (const actor of state.actors) {
      const view = actor.actorId === PLAYER_ID ? hp.player : hp.rival;
      view.bar.max = actor.maxDurability || 1;
      view.bar.value = actor.durability;
      view.number.textContent = numberText(actor.durability) + ' / ' + numberText(actor.maxDurability);
    }
    const p = state.actors.find(a => a.actorId === PLAYER_ID)!;
    energy.max = p.maxEnergy || 1;
    energy.value = p.energy;
    energyNum.textContent = String(Math.floor(p.energy));
    pause.textContent = paused ? '继续' : '暂停';
    pause.setAttribute('aria-pressed', String(paused));
    const stopped = state.status === 'finished';
    pause.disabled = stopped;
    for (const kind of ['boost', 'shield'] as const) {
      const ready = skillReadiness(state, kind);
      const control = controls[kind];
      control.button.disabled = paused || stopped || pending.has(kind) || !ready.available;
      control.detail.textContent = ready.active ? '生效中' :
        ready.cooldownTicks > 0 ? '冷却 ' + (ready.cooldownTicks / TICK_RATE).toFixed(1) + 's' :
          ready.affordable ? '可用 · ' + KART_RULES[kind].energyCost + '能量' : '能量不足';
    }
    const hint = paused || stopped ? 'wait' : timingCue(state);
    cue.dataset.cue = hint;
    cue.textContent = paused ? '已暂停，规则计时停止' :
      hint === 'shield' ? '接近中 · 护盾时机' : hint === 'boost' ? '追近中 · 加速时机' : '观察距离 · 等待时机';
    if (state.tick > lastEventTick) {
      lastEventTick = state.tick;
      takeMatchEvents(metrics, events);
      matchEvents.push(...events);
      contacts.textContent = String(metrics.contacts);
      for (const event of events) {
        if (event.kind === 'commandAccepted' && event.command.actorId === PLAYER_ID) pending.delete(event.command.kind);
        if (event.kind === 'commandRejected' && event.command.actorId === PLAYER_ID) {
          pending.delete(event.command.kind);
          message.textContent = skillNames[event.command.kind] + '：' + rejectMessages[event.reason];
        }
        if (event.kind === 'skillUsed' && event.actorId === PLAYER_ID) message.textContent = skillNames[event.skill] + '已生效';
        if (event.kind === 'contact') message.textContent = event.intensity === 'heavy' ? '重碰撞！' : '轻碰撞';
        if (event.kind === 'shieldBlocked' && event.actorId === PLAYER_ID) message.textContent = '护盾挡住冲击！';
      }
    }
    if (paused) message.textContent = '对局已暂停。';
    else if (message.textContent === '对局已暂停。') message.textContent = '对局已继续。';
    if (stopped && state.result && !finished) {
      finished = true;
      onFinished({ state, metrics: { ...metrics }, stage, events: [...matchEvents] });
    }
  });
  function handleVisibility() {
    const snap = session.getSnapshot();
    if (!snap || snap.state.status !== 'running') return;
    if (document.hidden && !snap.paused) { autoPaused = true; session.setPaused(true); }
    else if (!document.hidden && autoPaused) { autoPaused = false; session.setPaused(false); }
  }
  document.addEventListener('visibilitychange', handleVisibility);
  session.start(config);
  return () => {
    document.removeEventListener('visibilitychange', handleVisibility);
    unsubscribe();
    session.close();
    renderer.close();
  };
}
