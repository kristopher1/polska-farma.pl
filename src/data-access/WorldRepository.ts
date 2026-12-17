import type { World } from '../core/world';

export interface WorldRepository {
  load(id: string): Promise<World>;
}

/** Paczki map z /public/worlds/<id>.json. */
export class StaticWorldRepository implements WorldRepository {
  constructor(private readonly baseUrl: string) {}
  async load(id: string): Promise<World> {
    const res = await fetch(`${this.baseUrl}worlds/${id}.json`);
    if (!res.ok) throw new Error(`Nie udało się wczytać mapy ${id} (HTTP ${res.status}).`);
    return (await res.json()) as World;
  }
}
