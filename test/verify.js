import { PROBLEMS } from '../js/problems.js';
import { CircuitSim, buildReference, compareFunction, structuralCheck, devOf } from '../js/circuit.js';
let bad = 0;
for (const p of PROBLEMS) {
  const ref = buildReference(p);
  const wires = [...ref.panel, ...ref.field];
  const all = new Set(p.panel.map(e => e.id).concat(['F']));
  const sim = new CircuitSim(p, { inserted: all });
  sim.setWires(wires);
  sim.power = true; sim.settle();
  const log = [];
  const snap = (t) => log.push(t.padEnd(14) + Object.entries(sim.loads).filter(([k, v]) => v).map(([k]) => k).join(' ') + ' | ' + Object.entries(sim.motors).map(([k, v]) => k + ':' + v).join(' ') + (sim.fault ? ' FAULT ' + sim.fault : ''));
  snap('power');
  const fam = p.panel.some(e => e.id === 'FLS') ? 'A' : 'B';
  if (fam === 'A') {
    sim.inputs.SS = 'A'; sim.settle(); snap('SS=A');
    sim.inputs.level = 2; sim.settle(); snap('level hi');
    sim.advance(3.5); snap('+3.5s');
    sim.advance(1); snap('+1s');
    sim.inputs.level = 0; sim.settle(); snap('level lo');
    sim.inputs.SS = 'M'; sim.settle(); snap('SS=M');
    sim.inputs.PB1 = true; sim.settle(); sim.inputs.PB1 = false; sim.settle(); snap('PB1');
    sim.advance(1); snap('+1s'); sim.advance(2.5); snap('+3.5s'); sim.advance(1); snap('+4.5s');
    sim.eocrTrip = true; sim.settle(); snap('TRIP'); sim.advance(1); snap('+1s');
    sim.eocrTrip = false; sim.settle(); snap('reset');
  } else {
    sim.inputs.PB1 = true; sim.settle(); sim.inputs.PB1 = false; sim.settle(); snap('PB1');
    sim.inputs.LS1 = true; sim.settle(); snap('LS1 on');
    sim.advance(3.5); snap('+3.5s');
    sim.inputs.PB2 = true; sim.settle(); sim.inputs.PB2 = false; sim.settle(); snap('PB2');
    sim.inputs.LS2 = true; sim.settle(); snap('LS2 on');
    sim.advance(3.5); snap('+3.5s');
    sim.inputs.PB0 = true; sim.settle(); sim.inputs.PB0 = false; sim.settle(); snap('PB0');
    sim.eocrTrip = true; sim.settle(); snap('TRIP');
  }
  const st = structuralCheck(p, wires, ref);
  const cmp = compareFunction(p, wires, ref.panel.concat(ref.field), { runs: 10 });
  const poles5 = Object.keys(ref.tbMap).filter(k => k.startsWith('TB5')).length, poles6 = Object.keys(ref.tbMap).filter(k => k.startsWith('TB6')).length;
  console.log(`\n#${p.id} ${p.title}  wires panel=${ref.panel.length} field=${ref.field.length} TB5=${poles5} TB6=${poles6} struct=${st.length} self=${cmp.ok}`);
  st.slice(0, 3).forEach(x => console.log('   !', x.msg));
  console.log(log.map(l => '   ' + l).join('\n'));
}
