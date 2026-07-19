import './styles/main.css';
import { App } from './app';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing #app');

// Unlock audio on first interaction
const unlock = () => {
  document.removeEventListener('pointerdown', unlock);
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC();
    void ctx.resume();
  } catch {
    /* ignore */
  }
};
document.addEventListener('pointerdown', unlock);

new App(root);
