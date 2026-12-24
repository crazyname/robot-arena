import './styles.css';
import { createSavedMatchConfig, PLAYER_ID } from './app/matchFlow.ts';
import { mountHome } from './ui/garage/home.ts';
import { mountGarage } from './ui/garage/garage.ts';
import { mountMatch } from './ui/match/match.ts';
import type { FinishedMatch } from './ui/match/match.ts';
import { mountResult } from './ui/match/result.ts';
import { createBrowserSaveStore } from './persistence/localSaveStore.ts';
import type { SaveV2 } from './persistence/contracts.ts';
import { settle } from './progression/index.ts';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing app root');
let cleanup = () => {};
let matchNumber = 0;
const storage = createBrowserSaveStore();
const loaded = storage.load();
let save = loaded.save;
let status = loaded.kind === 'loaded' ? '已读取本地存档' :
  loaded.kind === 'migrated' ? '已迁移兼容设置或进度' :
    loaded.kind === 'recovered' ? (loaded.reason === 'unavailable' ? '本地存储不可用，刷新可能丢失进度' : '旧存档无法读取，使用恢复存档；写入前保留原记录') :
      '新工坊，完成一局后自动记录';

function commit(next: SaveV2): string {
  save = next;
  const written = storage.write(save);
  status = written.ok ? '已保存到本机' : written.reason === 'quota' ? '本机空间不足；本次仍可继续，刷新可能丢失进度' : '本地保存失败；本次仍可继续，刷新可能丢失进度';
  return status;
}
function showHome() {
  cleanup();
  cleanup = mountHome(root!, save, status, showMatch, showGarage);
}
function showGarage() {
  cleanup();
  cleanup = mountGarage(root!, save, status, commit, showHome, showMatch);
}
function showMatch() {
  cleanup();
  const matchId = globalThis.crypto?.randomUUID?.() ?? 'local-' + Date.now() + '-' + (++matchNumber);
  const stage = save.progress.stage;
  const config = createSavedMatchConfig(save, matchId);
  cleanup = mountMatch(root!, config, stage, save.settings.reducedMotion, showHome, showResult);
}
function showResult(match: FinishedMatch) {
  cleanup();
  const result = match.state.result;
  if (!result) { showHome(); return; }
  const settlement = settle(save, { result, stage: match.stage, playerActorId: PLAYER_ID, events: match.events });
  if (settlement.ok) commit(settlement.save);
  cleanup = mountResult(root!, match, settlement, save, status, showMatch, showHome, showGarage);
}
showHome();
