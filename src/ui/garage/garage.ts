import { createSavedMatchConfig } from '../../app/matchFlow.ts';
import {
  calculateVehicleStats, DRIVERS, DRIVER_UNLOCKS, getPart, PARTS, PART_UNLOCKS, upgradeCost,
  validateLoadout, V2_CATALOG, WORKSHOP_MILESTONES,
} from '../../content/catalog/index.ts';
import { PART_SLOTS } from '../../core/contracts.ts';
import type { PartSlot, VehicleStats } from '../../core/contracts.ts';
import { kartKernel } from '../../core/kartKernel.ts';
import type { SaveV2 } from '../../persistence/contracts.ts';
import {
  buildFromSave, equip, getUpgradeQuote, selectDriver, setVehicleColor, upgrade,
} from '../../progression/index.ts';
import type { ProgressError } from '../../progression/index.ts';
import { createArenaRenderer } from '../../render/arena.ts';
import { assetUrl } from '../../render/assets.ts';

const slotName: Record<PartSlot, string> = { chassis: '底盘', tires: '轮胎', bumper: '保险杠', power: '动力' };
const labels = { durability: '耐久', mobility: '机动', impact: '冲击', energy: '能量' } as const;
const errors: Record<ProgressError, string> = {
  'not-owned': '尚未解锁', 'wrong-slot': '槽位不匹配', 'max-level': '已满级',
  'insufficient-scrap': '废料不足', 'over-budget': '配装超预算', 'invalid-part': '无效部件',
  'already-settled': '已结算', 'stale-stage': '关卡已变化', 'invalid-settlement': '结算无效',
};
function statCards(stats: VehicleStats): string {
  return Object.entries(labels).map(([id, name]) =>
    `<div><small>${name}</small><b id="stat-${id}">${stats[id as keyof VehicleStats]}</b></div>`).join('');
}
function deltaText(current: VehicleStats, candidate: VehicleStats): string {
  return Object.entries(labels).map(([key, label]) => {
    const k = key as keyof VehicleStats;
    const delta = candidate[k] - current[k];
    return delta === 0 ? '' : `${label}${delta > 0 ? '+' : ''}${delta}`;
  }).filter(Boolean).join(' · ') || '属性不变';
}

export function mountGarage(
  root: HTMLElement, startingSave: SaveV2, startingStatus: string,
  onSave: (save: SaveV2) => string, onBack: () => void, onStart: () => void,
): () => void {
  let save = startingSave;
  let status = startingStatus;
  let slot: PartSlot = 'tires';
  let info = '选择部件，比较属性得失；换装不消耗废料。';
  let renderer: ReturnType<typeof createArenaRenderer> | null = null;
  function apply(next: SaveV2, text: string) {
    save = next;
    status = onSave(next);
    info = text;
    render();
  }
  function render() {
    renderer?.close();
    const stats = calculateVehicleStats(buildFromSave(save));
    const budget = validateLoadout(save.vehicle.equipped);
    const workshop = WORKSHOP_MILESTONES.find(item => item.stage === save.unlocks.workshopStage)!;
    const workshopArt = ['garage/toolbox', ...(save.unlocks.workshopStage >= 2 ? ['garage/parts_rack'] : []),
      ...(save.unlocks.workshopStage >= 3 ? ['garage/paint_station'] : [])];
    const parts = PARTS.filter(part => part.slot === slot);
    root.innerHTML = `
      <section class="screen garage" aria-label="实际改装工坊">
        <header class="topbar"><button type="button" id="garage-back" class="icon-button" aria-label="返回首页">←</button><span class="build-tag">工坊 ${workshop.name}</span><span class="scrap-badge">废料 <b id="garage-scrap">${save.scrap}</b></span></header>
        <div class="garage-intro"><div><p class="eyebrow">车辆 Lv.<span id="vehicle-level">${save.vehicle.level}</span> · 已完成 ${save.progress.playedMatches} 局</p><h2>我的改装车</h2><p class="intro">配装预算 <strong id="loadout-budget">${budget.ok ? budget.budget : '无效'}/14</strong></p></div><div class="workshop-art" id="workshop-stage" aria-label="工坊阶段 ${save.unlocks.workshopStage}">${workshopArt.map(key => `<img src="${assetUrl(key)}" alt=""/>`).join('')}</div></div>
        <div class="garage-preview"><canvas aria-label="真实当前配装车辆预览" role="img" class="arena-canvas"></canvas></div>
        <div class="garage-stats">${statCards(stats)}</div>
        <div role="group" aria-label="部件槽位" class="slot-tabs">${PART_SLOTS.map(s=>`<button type="button" data-slot="${s}" aria-pressed="${s===slot}">${slotName[s]}</button>`).join('')}</div>
        <div class="garage-parts">${parts.map(part => {
          const owned = save.vehicle.ownedParts.find(p => p.partId === part.id);
          const equipped = save.vehicle.equipped[slot] === part.id;
          const candidate = owned && !equipped ? equip(save, slot, part.id) : null;
          const quote = getUpgradeQuote(save, part.id);
          const cost = owned ? upgradeCost(part.id, owned.level) : undefined;
          const milestone = PART_UNLOCKS.find(m=>m.partId===part.id);
          const delta = candidate?.ok ? deltaText(stats, calculateVehicleStats(buildFromSave(candidate.save))) : part.description;
          return `<article class="part-card ${equipped ? 'equipped' : ''}" id="part-${part.id}"><div class="part-title"><b>${part.name}</b><small>${equipped ? '已装备 · ' : ''}${owned ? 'Lv.'+owned.level : '待解锁'} · 预算${part.budget}</small></div><p>${delta}</p>
            ${owned ? `<div class="part-actions"><button type="button" id="equip-${part.id}" data-equip="${part.id}" ${equipped || !candidate?.ok?'disabled':''}>${equipped?'已装备':candidate?.ok?'换装':errors[candidate?.reason??'not-owned']}</button><button type="button" id="upgrade-${part.id}" data-upgrade="${part.id}" ${quote.available?'':'disabled'}>${cost===undefined?'已满级':'升级 · '+cost+'废料'}</button></div>` :
              `<small class="unlock-label">完成第${milestone?.playedMatches??'?'}局解锁</small>`}</article>`;
        }).join('')}</div>
        <div class="garage-controls">
          <div class="mini-control"><span>车手</span>${DRIVERS.map(driver=>`<button type="button" data-driver="${driver.id}" ${!save.unlocks.drivers.includes(driver.id)||save.vehicle.driverId===driver.id?'disabled':''}>${driver.name}${!save.unlocks.drivers.includes(driver.id)?' · '+(DRIVER_UNLOCKS.find(x=>x.driverId===driver.id)?.playedMatches??4)+'局':''}</button>`).join('')}</div>
          <div class="mini-control"><span>车色</span><button data-color="blue" type="button" ${save.vehicle.color==='blue'?'disabled':''}>蓝</button><button data-color="orange" type="button" ${save.vehicle.color==='orange'?'disabled':''}>橙</button></div>
          <label class="motion-setting"><input id="reduced-motion" type="checkbox" ${save.settings.reducedMotion?'checked':''}/> 减少动态效果</label>
        </div>
        <p id="garage-info" class="note" role="status">${info} · ${status}</p>
        <button type="button" class="primary" id="garage-start">开赛 <span aria-hidden="true">→</span></button>
      </section>`;
    const conf = createSavedMatchConfig(save, 'garage-display');
    const state = kartKernel.initialize(conf);
    const actor = state.actors[0]!;
    renderer = createArenaRenderer(root.querySelector<HTMLCanvasElement>('canvas')!, [conf.actors[0]!], V2_CATALOG, {
      reducedMotion: save.settings.reducedMotion || undefined,
    });
    // Display a large center-anchored cart in the read-only preview; not a rule state mutation.
    renderer.update({ tick: 0, arena: { id: 'garage-preview', width: 145, height: 145 },
      actors: [{ ...actor, position: { x: 72.5, y: 72.5 }, heading: -Math.PI/2 }], events: [] });
    root.querySelector<HTMLButtonElement>('#garage-back')!.onclick = onBack;
    root.querySelector<HTMLButtonElement>('#garage-start')!.onclick = onStart;
    root.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach(button => button.onclick = () => {
      slot = button.dataset.slot as PartSlot; render();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-equip]').forEach(button => button.onclick = () => {
      const id = button.dataset.equip!;
      const result = equip(save, slot, id);
      if (result.ok) apply(result.save, '已换装：' + getPart(id)!.name);
      else { info = errors[result.reason]; render(); }
    });
    root.querySelectorAll<HTMLButtonElement>('[data-upgrade]').forEach(button => button.onclick = () => {
      const id = button.dataset.upgrade!;
      const result = upgrade(save, id);
      if (result.ok) apply(result.save, '已升级：' + getPart(id)!.name);
      else { info = errors[result.reason]; render(); }
    });
    root.querySelectorAll<HTMLButtonElement>('[data-driver]').forEach(button => button.onclick = () => {
      const result = selectDriver(save, button.dataset.driver!);
      if (result.ok) apply(result.save, '已更换车手');
    });
    root.querySelectorAll<HTMLButtonElement>('[data-color]').forEach(button => button.onclick = () => {
      apply(setVehicleColor(save, button.dataset.color as SaveV2['vehicle']['color']), '已更换车色');
    });
    const motion = root.querySelector<HTMLInputElement>('#reduced-motion')!;
    motion.onchange = () => apply({ ...save, settings: { ...save.settings, reducedMotion: motion.checked } }, '动效设置已更新');
  }
  render();
  return () => { renderer?.close(); renderer = null; };
}
