import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FileSaves } from '../electron/saves';
import { metaOf } from '../src/data-access/SaveRepository';
import { newSim } from './helpers';

describe('zapisy plikowe (Electron, %APPDATA%/PolskaFarma/saves)', () => {
  const dir = () => mkdtempSync(path.join(tmpdir(), 'pf-saves-'));

  it('zapis, lista, odczyt i usuwanie; poprzednia wersja jako .bak', async () => {
    const d = dir();
    const fs = new FileSaves(d);
    const sim = newSim(1);
    await fs.save(metaOf('autozapis', sim.state), sim.state);
    sim.advance(144);
    await fs.save(metaOf('autozapis', sim.state), sim.state);
    expect(readdirSync(d).sort()).toEqual(['autozapis.json', 'autozapis.json.bak']);
    const list = await fs.list();
    expect(list[0]).toMatchObject({ slot: 'autozapis', farmName: 'Test' });
    const loaded = (await fs.load('autozapis')) as { clock: { tick: number } };
    expect(loaded.clock.tick).toBe(sim.state.clock.tick);
    await fs.delete('autozapis');
    expect(readdirSync(d)).toEqual([]);
  });

  it('uszkodzony plik → odczyt z kopii .bak', async () => {
    const d = dir();
    const fs = new FileSaves(d);
    const sim = newSim(1);
    await fs.save(metaOf('s1', sim.state), sim.state);
    await fs.save(metaOf('s1', sim.state), sim.state);
    writeFileSync(path.join(d, 's1.json'), '{ uszkodzony');
    expect(await fs.load('s1')).not.toBeNull();
  });

  it('nazwa slotu nie wyjdzie poza katalog zapisów', async () => {
    const d = dir();
    const fs = new FileSaves(d);
    const sim = newSim(1);
    await fs.save(metaOf('../../evil', sim.state), sim.state);
    expect(readdirSync(d).some((f) => f.includes('evil'))).toBe(true);
  });
});
