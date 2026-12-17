import { render } from 'preact';
import './styles.css';
import { App } from './ui/App';
import { env, ui } from './app/store';
import { createRepositories } from './data-access/factory';
import { applyTheme } from './ui/theme';

async function boot(): Promise<void> {
  applyTheme('yellow');
  render(<App />, document.getElementById('app')!);
  try {
    const repos = createRepositories();
    env.repos = repos;
    env.content = repos.content();
    env.world = await repos.worlds.load('dworzyska');
    ui.phase.value = 'menu';
  } catch (e) {
    ui.error.value = (e as Error).message;
    ui.phase.value = 'error';
  }
}
void boot();
