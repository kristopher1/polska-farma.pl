import { describe, expect, it } from 'vitest';
import { LocalStorageSaveRepository, MemoryKV } from '../src/data-access/LocalStorageSaveRepository';
import { migrate } from '../src/core/migrations';
import { SCHEMA_VERSION } from '../src/core/state';
import { newSim } from './helpers';

describe('zapis gry', () => {
  it('zapis/odczyt slotu z kompresją; lista slotów; usuwanie', async () => {
    const kv = new MemoryKV();
    const repo = new LocalStorageSaveRepository(kv);
    const sim = newSim();
    sim.advance(500);
    await repo.save('auto', sim.state);
    const raw = await repo.load('auto');
    expect(migrate(raw, sim.content, sim.world)).toEqual(sim.state);
    expect((await repo.list()).map((m) => m.slot)).toEqual(['auto']);
    expect(kv.getItem('polskaFarma:save:auto')!.length).toBeLessThan(JSON.stringify(sim.state).length);
    await repo.delete('auto');
    expect(await repo.list()).toEqual([]);
  });
  it('zapis z nowszej wersji jest odrzucany z komunikatem', () => {
    const sim = newSim();
    expect(() => migrate({ ...sim.state, schemaVersion: 99 }, sim.content, sim.world)).toThrow(
      /nowszej wersji/,
    );
  });
});

describe('import zapisu z prototypu (v0 → v1)', () => {
  const proto = {
    money: 23456,
    day: 12,
    month: 4,
    year: 2,
    farmName: 'Kowalscy',
    gameMode: 'normal',
    theme: 'green',
    fertilizer: 0.4,
    spray: 0.03,
    seeds: { wheat: 300, barley: 0 },
    grain: 3.2,
    canola: 1.5,
    barley: 2,
    machines: [
      { name: 'Ursus C-330', kind: 'Ciągnik', owned: true, condition: 77 },
      { name: 'Władymirec T-25', kind: 'Ciągnik', owned: false, condition: 90 },
      { name: 'Pług 2-skibowy', kind: 'Uprawa', owned: true, condition: 80 },
      { name: 'Krone Comprima V 150', kind: 'Zbiory', owned: true, condition: 100 },
      { name: 'Krone Comprima V 150', kind: 'Zbiory', owned: false, condition: 100 },
    ],
  };
  it('przenosi gotówkę, datę, maszyny po nazwie, towary z niespójnymi kluczami', () => {
    const sim = newSim();
    const s = migrate(proto, sim.content, sim.world);
    expect(s.schemaVersion).toBe(SCHEMA_VERSION);
    expect(s.cash).toBe(23456);
    expect(s.meta.farmName).toBe('Kowalscy');
    expect(s.settings.theme).toBe('green');
    const defs = Object.values(s.machines)
      .map((m) => m.defId)
      .sort();
    expect(defs).toEqual(['plough-2', 'ursus-c330']); // Krone nie ma jeszcze w katalogu – pominięta
    expect(Object.values(s.machines).find((m) => m.defId === 'ursus-c330')!.condition).toBe(77);
    expect(s.inventory).toMatchObject({
      wheat: 3.2,
      rapeseed: 1.5,
      barley: 2,
      'seed-wheat': 300,
      fertilizer: 400,
      spray: 30,
    });
    // month 4 (0-based) = maj
    expect(s.parcels['T.227']!.owner).toBe('player');
  });
});
