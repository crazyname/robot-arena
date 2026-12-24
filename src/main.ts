import './styles.css';
import { mountHome } from './ui/garage/home.ts';
import { mountMatch } from './ui/match/match.ts';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing app root');
let cleanup = () => {};
function showHome() {
  cleanup();
  cleanup = mountHome(root!, showMatch);
}
function showMatch() {
  cleanup();
  cleanup = mountMatch(root!, showHome);
}
showHome();
