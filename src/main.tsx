import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';
import { env, ui } from './app/store';
import { createRepositories } from './data-access/factory';
import { applyTheme } from './ui/theme';
import { sound } from './audio/sound';
import { indexWorld } from './core/world';

async function boot(): Promise<void> {
  applyTheme('yellow');
  render(<App />, document.getElementById('app')!);
  try {
    const repos = createRepositories();
    env.repos = repos;
    env.content = repos.content();
    // plac siedliska wycięty z pola raz, przy wczytaniu świata (mapa i symulacja widzą to samo)
    env.world = indexWorld(await repos.worlds.load('dworzyska')).world;
    ui.phase.value = 'menu';
  } catch (e) {
    ui.error.value = (e as Error).message;
    ui.phase.value = 'error';
  }
}
// dźwięk: kontekst audio dopiero po pierwszej interakcji; klik w przycisk = krótki „klik”
document.addEventListener('pointerdown', () => sound.unlock(), { once: false, passive: true });
document.addEventListener('click', (e) => {
  if ((e.target as HTMLElement).closest('button')) sound.play('click');
});
void boot();
