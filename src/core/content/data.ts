import crops from '../../../data/crops.json';
import commodities from '../../../data/commodities.json';
import machines from '../../../data/machines.json';
import buildings from '../../../data/buildings.json';
import animals from '../../../data/animals.json';
import balance from '../../../data/balance.json';
import skills from '../../../data/skills.json';
import namesReal from '../../../data/names/real.json';
import namesFictional from '../../../data/names/fictional.json';
import { buildContent, type Content } from './content';

/** Składa katalogi z /data/*.json i waliduje je schematem. */
export function loadBundledContent(): Content {
  return buildContent({
    crops: crops.crops,
    commodities: commodities.commodities,
    machines: machines.machines,
    buildings: buildings.buildings,
    animals: animals.animals,
    starter: machines.starter,
    nameSets: { real: namesReal.names, fictional: namesFictional.names },
    balance,
    skills: { branches: skills.branches, perks: skills.perks },
  });
}
