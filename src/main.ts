import './styles.css';
import { mountHome } from './ui/garage/home.ts';
import { mountMatch } from './ui/match/match.ts';
import type { FinishedMatch } from './ui/match/match.ts';
import { mountResult } from './ui/match/result.ts';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing app root');
let cleanup = () => {};
let matchNumber = 0;
function showHome() {
  cleanup();
  cleanup = mountHome(root!, showMatch);
}
function showMatch() {
  cleanup();
  const matchId = globalThis.crypto?.randomUUID?.() ?? 'local-' + Date.now() + '-' + (++matchNumber);
  cleanup = mountMatch(root!, matchId, showHome, showResult);
}
function showResult(match: FinishedMatch) {
  cleanup();
  cleanup = mountResult(root!, match, showMatch, showHome);
}
showHome();
