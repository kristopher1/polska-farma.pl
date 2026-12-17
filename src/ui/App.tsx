import { ui } from '../app/store';
import { StartMenu } from './StartMenu';
import { NewGame } from './NewGame';
import { GameScreen, Toasts } from './GameScreen';

export function App() {
  const phase = ui.phase.value;
  return (
    <>
      {phase === 'loading' && (
        <div class="screen">
          <div class="menu-card">
            <h1 class="logo">
              🌾 Polska <span>Farma</span>
            </h1>
            <p class="muted">Wczytywanie mapy Dworzysk…</p>
          </div>
        </div>
      )}
      {phase === 'error' && (
        <div class="screen">
          <div class="menu-card">
            <h2>Błąd</h2>
            <p class="notice bad">{ui.error.value}</p>
          </div>
        </div>
      )}
      {phase === 'menu' && <StartMenu />}
      {phase === 'newgame' && <NewGame />}
      {phase === 'playing' && <GameScreen />}
      <Toasts />
    </>
  );
}
