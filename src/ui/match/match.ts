import { LocalSession } from '../../app/session/localSession.ts';
import { createPreviewConfig } from '../../content/catalog/preview.ts';
import { TICK_RATE } from '../../core/contracts.ts';
import type { SkillKind } from '../../core/contracts.ts';
import { createArenaRenderer } from '../../render/arena.ts';

export function mountMatch(root: HTMLElement, onBack: () => void): () => void {
  root.innerHTML = `
    <section class="screen match" aria-label="训练场会话预览">
      <header class="match-top">
        <button type="button" class="icon-button" id="back" aria-label="返回工坊">←</button>
        <span class="build-tag">M0 / 训练场</span>
        <button type="button" class="icon-button text-button" id="pause" aria-pressed="false">暂停</button>
      </header>
      <div class="hud">
        <div class="racer player"><span class="racer-name"><i class="swatch blue"></i> 哈米 <small>你</small></span><progress id="player-hp" max="100" value="100" aria-label="玩家耐久"></progress><span id="player-num" class="hp-text">100 / 100</span></div>
        <div class="timer" id="timer" aria-label="剩余时间">2:30</div>
        <div class="racer opponent"><span class="racer-name"><i class="swatch orange"></i> 鲁斯蒂 <small>AI占位</small></span><progress id="rival-hp" max="100" value="100" aria-label="对手耐久"></progress><span id="rival-num" class="hp-text">100 / 100</span></div>
      </div>
      <div class="match-stage">
        <canvas class="arena-canvas" role="img" aria-label="训练场程序占位，两辆静止的玩具车"></canvas>
        <div class="stage-label"><span>规则接口预览</span><span>静音 · 无碰撞规则</span></div>
      </div>
      <div class="command-box">
        <div class="energy"><span>能量占位</span><progress id="energy" max="100" value="100" aria-label="玩家能量占位"></progress><span id="energy-num">100</span></div>
        <div class="controls">
          <button id="boost" type="button" class="skill boost"><span class="skill-icon" aria-hidden="true">↗</span><span>加速<small>发送指令</small></span></button>
          <button id="shield" type="button" class="skill shield"><span class="skill-icon" aria-hidden="true">◇</span><span>护盾<small>发送指令</small></span></button>
        </div>
        <p id="message" class="live-message" role="status">点击技能键检查本地会话命令传递。</p>
      </div>
    </section>`;
  const config = createPreviewConfig('local-preview');
  const session = new LocalSession();
  const renderer = createArenaRenderer(root.querySelector<HTMLCanvasElement>('canvas')!, config.actors);
  const pause = root.querySelector<HTMLButtonElement>('#pause')!;
  const back = root.querySelector<HTMLButtonElement>('#back')!;
  const boost = root.querySelector<HTMLButtonElement>('#boost')!;
  const shield = root.querySelector<HTMLButtonElement>('#shield')!;
  const timer = root.querySelector<HTMLElement>('#timer')!;
  const message = root.querySelector<HTMLElement>('#message')!;
  const hp = [
    { bar: root.querySelector<HTMLProgressElement>('#player-hp')!, number: root.querySelector<HTMLElement>('#player-num')! },
    { bar: root.querySelector<HTMLProgressElement>('#rival-hp')!, number: root.querySelector<HTMLElement>('#rival-num')! },
  ];
  const energy = root.querySelector<HTMLProgressElement>('#energy')!;
  const energyNum = root.querySelector<HTMLElement>('#energy-num')!;
  let seq = 0;
  let autoPaused = false;
  const send = (kind: SkillKind) => {
    const snap = session.getSnapshot();
    if (!snap) return;
    const receipt = session.sendCommand({ actorId: 'player', kind, tick: snap.state.tick + 1, seq: ++seq });
    if (receipt.status === 'rejected') message.textContent = '指令未进入会话：' + receipt.reason;
  };
  boost.addEventListener('click', () => send('boost'));
  shield.addEventListener('click', () => send('shield'));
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
    timer.textContent = Math.floor(remain / 60) + ':' + String(remain % 60).padStart(2, '0');
    state.actors.forEach((actor, i) => {
      const view = hp[i];
      if (!view) return;
      view.bar.max = actor.maxDurability || 1;
      view.bar.value = actor.durability;
      view.number.textContent = actor.durability + ' / ' + actor.maxDurability;
    });
    const player = state.actors[0]!;
    energy.max = player.maxEnergy || 1;
    energy.value = player.energy;
    energyNum.textContent = String(player.energy);
    pause.textContent = paused ? '继续' : '暂停';
    pause.setAttribute('aria-pressed', String(paused));
    const stopped = state.status === 'finished' || state.tick >= state.config.durationTicks;
    pause.disabled = stopped;
    boost.disabled = paused || stopped;
    shield.disabled = paused || stopped;
    for (const event of events) if (event.kind === 'commandAccepted') {
      message.textContent = '已接收' + (event.command.kind === 'boost' ? '加速' : '护盾') + '指令 #' + event.command.seq + '（仅接口）';
    }
    if (stopped) message.textContent = '预览计时结束，未生成胜负或奖励。';
    else if (paused) message.textContent = '会话已暂停。';
    else if (message.textContent === '会话已暂停。') message.textContent = '会话已继续。';
  });
  function handleVisibility() {
    const snap = session.getSnapshot();
    if (!snap) return;
    if (document.hidden && !snap.paused) {
      autoPaused = true;
      session.setPaused(true);
    } else if (!document.hidden && autoPaused) {
      autoPaused = false;
      session.setPaused(false);
    }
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
