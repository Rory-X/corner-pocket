// Run from the project root using Node 24: node docs/spec/verify.mts
import { decide } from './rules.mts';
import { createStroke, powerAt, table, charge, type Before, type Trace, type Evidence, type Pocket } from '../architecture/contract.mts';
import { straight, firstOnLine, farRail } from '../physics/probes.mts';

const counts = { rules: 0, input: 0, physics: 0 };
function check(value: unknown, label: string): asserts value {
  if (!value) throw new Error(label);
}
function near(actual: number, expected: number, tol = 1e-9) {
  check(Math.abs(actual - expected) <= tol, `got ${actual}; expected ${expected} ± ${tol}`);
}
function rejects(fn: () => unknown) {
  try { fn(); } catch (e) { if (e instanceof Error) return; throw e; }
  throw new Error('accepted invalid input');
}
function run(section: keyof typeof counts, name: string, body: () => void) {
  try { body(); counts[section]++; } catch (cause) { throw new Error(name, { cause }); }
}
const rack: Before = { breaking: true, group: null, objects: Array.from({ length: 15 }, (_, i) => i + 1) };
const open: Before = { ...rack, breaking: false };
const solids: Before = { ...open, group: 'solid' };
const black: Before = { ...solids, objects: [8, 11, 12], calledPocket: 'FL' };
const hit = (b: number, batch = 1, a = 0): Evidence => ({ kind: 'hit', batch, a, b });
const rail = (ball: number, batch = 2): Evidence => ({ kind: 'rail', batch, ball, rail: 'E' });
const down = (ball: number, batch = 3, pocket: Pocket = 'FL'): Evidence => ({ kind: 'down', batch, ball, pocket });
const off = (ball: number, batch = 3): Evidence => ({ kind: 'off', batch, ball });
const go = (pre: Before, events: Evidence[], extra: Partial<Trace> = {}) => decide(pre, { events, settled: true, ...extra });
function rule(id: string, pre: Before, events: Evidence[], expected: ReturnType<typeof decide>, extra?: Partial<Trace>) {
  run('rules', id, () => {
    const before = JSON.stringify([pre, events]);
    const result = go(pre, events, extra);
    const actual = JSON.stringify(result);
    check(actual === JSON.stringify(expected), `${id}: ${actual} instead of ${JSON.stringify(expected)}`);
    check(before === JSON.stringify([pre, events]), id + ' mutated input');
  });
}
const next = { action: 'pass' } as const, again = { action: 'continue' } as const;
const weak = { action: 'weak-break', choices: ['accept', 'opponent-break', 'shooter-break'] } as const;
const scratch = { action: 'hand', reason: 'scratch' } as const;
const wrong = { action: 'hand', reason: 'wrong-first' } as const;
const dry = { action: 'hand', reason: 'no-rail' } as const;
const choose = { action: 'choose-group' } as const;
// Evidence is reduced to judge-relevant contacts. Object-to-object cascades may be omitted.
rule('B01',rack,[hit(8), down(3)],again);
rule('B02',rack,[hit(1), rail(1), rail(2), rail(3), rail(8)],next);
rule('B03',rack,[hit(1), rail(0), rail(1), rail(2), rail(3), rail(1,4)],weak);
rule('B04',rack,[hit(1), down(8)],{action:'break-eight',choices:['spot-continue','shooter-break']});
rule('B05',rack,[hit(7), down(8), down(0,7)],{action:'break-eight-foul',reason:'scratch',choices:['spot-head-hand','opponent-break']});
rule('B06',rack,[hit(7),down(0)],{action:'break-foul',reason:'scratch',spotEight:false,choices:['head-hand']});
rule('B07',rack,[hit(3),off(8)],{action:'break-foul',reason:'off-table',spotEight:true,choices:['accept','head-hand']});
rule('B08',rack,[hit(1),down(6),off(11)],{action:'break-foul',reason:'off-table',spotEight:false,choices:['accept','head-hand']});
rule('B09',rack,[hit(6),down(6),down(14)],again);
rule('B10',rack,[],weak);
rule('O01',open,[hit(12),hit(3,2,12),down(3)],{action:'continue',assign:'solid'});
rule('O02',open,[hit(9),down(9),down(11)],{action:'continue',assign:'stripe'});
rule('O03',open,[hit(1),down(1),down(10,4)],choose);
rule('O04',open,[hit(1),down(10),down(1,4)],choose);
rule('O05',open,[hit(1),down(10,3,'MR'),down(1)],choose);
rule('O06',open,[hit(8),down(1)],wrong);
rule('O07',open,[hit(1),down(1),down(10),down(0,5)],scratch);
rule('O08',open,[hit(1),rail(1)],next);
rule('O09',{...open,objects:[8,10]},[],choose);
rule('G01',solids,[hit(11),down(3)],wrong);
rule('G02',solids,[hit(3),hit(11,2,3),down(11)],next);
rule('G03',solids,[hit(3),down(11),down(3,4)],again);
rule('G04',solids,[hit(3),down(3),down(11,4)],again);
rule('G05',solids,[hit(3),rail(0)],next);
rule('G06',solids,[rail(0,0),hit(3)],dry);
rule('G07',solids,[hit(3),rail(0,1)],next);
rule('G08',solids,[rail(0)],{action:'hand',reason:'miss'});
rule('G09',solids,[hit(11),hit(3),rail(0)],next);
rule('G10',solids,[hit(11),hit(3,2),rail(0)],wrong);
rule('G11',solids,[hit(3)],dry); // frozen rail without a new rail entry
rule('G12',solids,[hit(3),rail(3,4)],next); // left rail and re-entered
rule('G13',solids,[hit(3),down(3),off(5)],{action:'hand',reason:'off-table'});
rule('G14',{...solids,safety:true},[hit(3),down(3)],next);
rule('G15',{...solids,safety:true},[hit(3)],dry);
rule('G16',solids,[hit(3),down(3),off(0)],scratch);
rule('G17',solids,[hit(3),down(3)],{action:'hand',reason:'behind-line'},{infringement:'behind-line'});
rule('G18',{...solids,group:'stripe'},[hit(12),rail(12),down(12,3,'MR')],again);
rule('G19',solids,[hit(3),down(3)],{action:'hand',reason:'double-hit'},{infringement:'double-hit'});
rule('G20',solids,[hit(3),down(3)],{action:'hand',reason:'push'},{infringement:'push'});
rule('E01',{...black,calledPocket:undefined},[],{action:'must-call'});
rule('E02',black,[hit(8),down(8)],{action:'win'});
rule('E03',black,[hit(8),down(8,3,'FR')],{action:'loss',reason:'wrong-pocket'});
rule('E04',{...solids,objects:[3,8,10]},[hit(3),down(3),down(8,4)],{action:'loss',reason:'early-eight'});
rule('E05',black,[hit(8),down(8),down(0,9)],{action:'loss',reason:'scratch'});
rule('E06',black,[hit(8),down(0),down(8,9)],{action:'loss',reason:'scratch'});
rule('E07',black,[hit(8),down(0)],scratch);
rule('E08',black,[hit(8),off(8)],{action:'loss',reason:'eight-off'});
rule('E09',black,[hit(8),down(8)],{action:'wait'},{settled:false});
rule('E10',black,[hit(12),down(8)],{action:'loss',reason:'wrong-first'});
rule('E11',black,[hit(8),down(11),down(8,6)],{action:'win'});
rule('E12',open,[hit(1),down(8)],{action:'loss',reason:'early-eight'});
rule('E13',black,[hit(8),rail(8)],next);
rule('E14',black,[hit(8),down(8),off(12,4)],{action:'loss',reason:'off-table'});
run('rules','X01 duplicate removal',()=>rejects(()=>go(solids,[hit(3),down(3),down(3,5)])));
run('rules','X02 out of order',()=>rejects(()=>go(solids,[hit(3,3),rail(3,2)])));
run('rules','X03 non-existent ball',()=>rejects(()=>go(black,[hit(1),down(8)])));
run('rules','X04 impossible trace',()=>rejects(()=>go(rack,[down(11)])));
run('rules','X05 invalid call',()=>rejects(()=>go({...solids,calledPocket:'ML'},[hit(3),down(3)])));

const aim = { yaw: 0.8, tipRight: 0.3, tipUp: -0.2 };
run('input','I01 fixed phase',()=>{near(powerAt(0),charge.min);near(powerAt(1450),.925);near(powerAt(1930),1);near(powerAt(2410),.925);});
run('input','I02 periodic range',()=>{for(let ms=1450; ms<12000; ms+=7)check(powerAt(ms)>=.925&&powerAt(ms)<=1,'charge bounds');});
run('input','I03 lock aim',()=>{const s=createStroke(),a={...aim};s.press(a,50,1);a.yaw=0;a.tipUp=0;const r=s.release(1980,1)!;near(r.power,1);near(r.yaw,aim.yaw);near(r.tipUp,aim.tipUp);});
run('input','I04 cancel',()=>{const s=createStroke();s.press(aim,0,1);s.cancel();check(s.release(1500,1)===null,'ghost shot');check(s.canPeek(),'peek');});
run('input','I05 single use',()=>{const s=createStroke();s.press(aim,0,1);check(!s.press(aim,200,1)&&!s.canPeek(),'nested press');check(s.release(700,2)===null,'stale');check(s.release(1200,1)&&!s.release(1250,1),'duplicate');});
run('input','I06 tip disk',()=>rejects(()=>createStroke().press({...aim,tipRight:.4,tipUp:.4},0,1)));
run('input','I07 sample independent of draw schedule',()=>{for(const hz of [30,60,144]){const s=createStroke();s.press(aim,0,1);for(let t=0;t<1524;t+=1000/hz)powerAt(t);near(s.release(1524,1)!.power,powerAt(1524));}});
run('input','I08 backward clock',()=>{const s=createStroke();s.press(aim,250,1);check(!s.release(100,1),'stale click');});

const d=2*table.radius;
const examples=[0.2,0.39,0.9].map(x=>straight(2,-.25,x)!);
run('physics','P01 draw',()=>check(examples[0].runout<-.10,'draw'));
run('physics','P02 near stop',()=>near(examples[1].runout,0,0.001));
run('physics','P03 follow',()=>check(examples[2].runout>.40,'follow'));
run('physics','P04 ideal stop',()=>near(straight(2,-.25,0.445973496432212,1)!.runout,0));
run('physics','P05 insufficient speed',()=>check(straight(.2,0,1)===null,'unreachable'));
run('physics','P06 topspin',()=>check(straight(2,.45,.2)!.rolling>straight(2,0,.2)!.rolling,'high'));
run('physics','P07 momentum and dissipation',()=>{for(const {v,cue,object} of examples){near(cue+object,v);check(cue**2+object**2<=v*v,'energy');}});
run('physics','P08 mirror english',()=>{const l=farRail(0,2,-40),r=farRail(0,2,40);near(l.vx,-r.vx);near(r.vy,l.vy);near(l.spinZ,-r.spinZ);check(l.vx<0&&r.vy<0,'rail direction');});
run('physics','P09 rail energy',()=>{for(const w of [-200,-40,0,40,200]){const r=farRail(.4,2,w);check(r.vx**2+r.vy**2+.4*(r.spinZ*table.radius)**2<=.4**2+4+.4*(w*table.radius)**2,'rail adds energy');}});
run('physics','P10 ghost width',()=>{const h=firstOnLine([{id:3,x:0,y:.7}],2)!;near(h.distance,.7-d);near(h.rightEdge-h.leftEdge,d);});
run('physics','P11 wrong group blocks legal ball',()=>{const h=firstOnLine([{id:3,x:0,y:1},{id:12,x:d*.9,y:.4}],2)!;check(h.ids.join()==='12','wrong first');near(Math.hypot(.4-h.distance,.9*d),d);});
run('physics','P12 tangent and behind',()=>check(!firstOnLine([{id:2,x:d,y:.4},{id:1,x:0,y:-.4}],2),'tangent'));
run('physics','P13 simultaneous',()=>{const pair=[{id:12,x:.6*d,y:.4},{id:1,x:-.6*d,y:.4}];check(firstOnLine(pair,1)!.ids.join()==='1,12'&&firstOnLine(pair.reverse(),1)!.ids.join()==='1,12','tie');});
run('physics','P14 cushion truncation',()=>check(!firstOnLine([{id:8,x:0,y:.5}],.2),'bound'));
run('physics','P15 touching',()=>near(firstOnLine([{id:8,x:0,y:d}],1)!.distance,0));
run('physics','P16 geometry guard',()=>rejects(()=>firstOnLine([{id:8,x:0,y:0}],1)));
console.log('PASS',counts,'total',Object.values(counts).reduce((a,b)=>a+b,0));
console.log('Analytic 1D, runout in mm:',examples.map(p=>(p.runout*1000).toFixed(2)).join(', '));
