import { routeTo, shortestTree, type ShortestTree } from './roads';
import type { Pt, World, WorldParcel } from './world';

/**
 * Trasy przejazdu z siedliska na działki (do animacji maszyn).
 * Drzewo najkrótszych dróg od siedliska liczone raz na świat, trasy cache'owane per działka.
 */
const trees = new WeakMap<World, ShortestTree | null>();
const paths = new WeakMap<World, Map<string, Pt[]>>();

export function farmToParcelPath(world: World, wp: WorldParcel): Pt[] {
  let cache = paths.get(world);
  if (!cache) paths.set(world, (cache = new Map()));
  const hit = cache.get(wp.id);
  if (hit) return hit;
  const farm = world.farm;
  let path: Pt[] = [farm.center, wp.entry];
  if (farm.access && wp.access && !wp.farmyardHa) {
    let tree = trees.get(world);
    if (tree === undefined) {
      tree = shortestTree(world.roadGraph, farm.access);
      trees.set(world, tree);
    }
    const r = tree ? routeTo(world.roadGraph, tree, farm.access, wp.access) : null;
    if (r) path = [farm.center, ...r.points, wp.entry];
  }
  cache.set(wp.id, path);
  return path;
}
