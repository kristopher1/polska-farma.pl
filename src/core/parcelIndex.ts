import type { GameState, ParcelState } from './state';

/**
 * Lista działek [id, stan] zapamiętana dla obiektu `state.parcels`.
 *
 * Świat ma ponad 10 tys. działek, a `Object.entries` na tak dużym obiekcie kosztuje ok. 10 ms –
 * każdy system dzienny płacił to osobno. Obiekty stanu działek są tworzone tylko przy nowej grze
 * i przy dokładaniu działek z nowych obrębów (wtedy wołamy `invalidateParcelIndex`), a potem
 * jedynie modyfikowane w miejscu, więc lista pozostaje ważna. Kolejność jest ta sama co
 * w `Object.entries` – ważne dla determinizmu (kolejność losowań RNG).
 */
type Entry = readonly [string, ParcelState];
const cache = new WeakMap<GameState['parcels'], readonly Entry[]>();

export function parcelEntries(state: Pick<GameState, 'parcels'>): readonly Entry[] {
  let list = cache.get(state.parcels);
  if (!list) {
    list = Object.entries(state.parcels);
    cache.set(state.parcels, list);
  }
  return list;
}

/** Działki gracza (własne i dzierżawione). */
export function playerParcelEntries(state: Pick<GameState, 'parcels'>): Entry[] {
  return parcelEntries(state).filter(([, st]) => st.owner === 'player');
}

/** Po dodaniu lub podmianie obiektów w `state.parcels`. */
export function invalidateParcelIndex(state: Pick<GameState, 'parcels'>): void {
  cache.delete(state.parcels);
}
