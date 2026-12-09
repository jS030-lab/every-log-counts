/**
 * Checks for the optimizer and the cutting session. Run with:  node tests/run-tests.js
 */
global.window = global;
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
global.localStorage = { getItem() { return null; }, setItem() {} };
global.document = { documentElement: {} };
for (const f of ['i18n/I18n', 'core/Geometry', 'core/Products', 'core/Defect', 'io/TableImport', 'optimizer/PatternOptimizer', 'optimizer/LengthPlanner',
  'optimizer/CutPlanner', 'plan/SawSequence', 'plan/CuttingSession', 'plan/PlanHistory']) {
  eval(fs.readFileSync(path.join(root, 'js', f + '.js'), 'utf8'));
}
const L = global.LCO;
let failed = 0;
const check = (name, ok, info) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  (' + info + ')' : ''}`); if (!ok) failed++; };

const settings = { length: 4100, kerf: 4, waneSide: 25, waneCenter: 0, margin: 2, mode: 'value', maxCenterRows: 2, keepPith: true, allowRotate: true, resolution: 2 };
const log = { d: 350, pithX: 8, pithY: -6 };
const pith = { x: 8, y: -6 };
const R = 175, region = new L.Region(R);
const products = L.PriceMatrix.defaults().active().map(p => Object.assign(p, { maxQty: null }));
const orders = L.PriceMatrix.defaults().active();
const planner = new L.CutPlanner(settings);
const opt = planner.optimizer();

function overlaps(pcs) {
  let n = 0;
  for (let i = 0; i < pcs.length; i++) for (let j = i + 1; j < pcs.length; j++) {
    const a = pcs[i], b = pcs[j];
    if (a.theta !== b.theta) continue;
    // pieces must keep one kerf apart
    const gx = Math.max(a.u0, b.u0) - Math.min(a.u1, b.u1), gy = Math.max(a.v0, b.v0) - Math.min(a.v1, b.v1);
    if (gx < settings.kerf - 0.01 && gy < settings.kerf - 0.01) n++;
  }
  return n;
}

// 1. clean log
let t = Date.now();
const p1 = opt.solve(region, 0, products, [], pith, null, { corner: true });
check('clean log solves', p1.pieces.length > 0, `${p1.pieces.length} pieces, € ${p1.value.toFixed(2)}, ${Date.now() - t} ms`);
check('no overlapping pieces (kerf kept)', overlaps(p1.pieces) === 0);
check('every piece inside the wood (exact check)', p1.pieces.every(pc => opt.fits(region, 0, pc, [])));
check('no pieces dropped by the exact check', p1.dropped === 0);
check('corner wood next to the centre rows is used', p1.pieces.some(pc => pc.zone === 'center' && pc.productId && products.find(p => p.id === pc.productId).zone !== 'center'));
check('same inputs give the same plan', Math.abs(opt.solve(region, 0, products, [], pith, null, { corner: true }).value - p1.value) < 1e-9);
const free = opt.solve(region, 0, products, [], pith);
check('the 90° corner costs little or nothing', p1.value >= free.value - 3, `€ ${p1.value.toFixed(2)} with corner, € ${free.value.toFixed(2)} without`);
const po = planner.bestForLog(region, orders, [], pith);
const cnt = L.PatternOptimizer.counts(po);
check('order list: never more pieces than ordered', orders.every(p => (cnt.get(p.id) || 0) <= p.maxQty), orders.map(p => `${p.label} ${cnt.get(p.id) || 0}/${p.maxQty}`).join(', '));
const tight = new L.PriceMatrix([{ t: 80, w: 100, price: 520, zone: 'center', maxQty: 2 }, { t: 45, w: 100, price: 480, zone: 'center', maxQty: 3 }, { t: 25, w: 100, price: 420, zone: 'side', maxQty: 30 }, { t: 18, w: 80, price: 380, zone: 'any', maxQty: 30 }]).active();
const pt = planner.bestForLog(region, tight, [], pith), ct = L.PatternOptimizer.counts(pt);
check('tight order list: beams used up to the ordered number', (ct.get(tight[0].id) || 0) === 2 && (ct.get(tight[1].id) || 0) <= 3, tight.map(p => `${p.label} ${ct.get(p.id) || 0}/${p.maxQty}`).join(', '));
check('every piece is a full rectangle inside the log', p1.pieces.every(p => [[p.u0, p.v0], [p.u1, p.v0], [p.u0, p.v1], [p.u1, p.v1]].every(([u, v]) => Math.hypot(u, v) <= R + 1e-6)));

// 2. a coarser grid can never beat a finer one by more than rounding
const fine = new L.CutPlanner(Object.assign({}, settings, { resolution: 1 })).optimizer().solve(region, 0, products, [], pith, null, { corner: true });
check('1 mm precision ≥ 2 mm precision', fine.value >= p1.value - 1e-6, `€ ${fine.value.toFixed(2)} vs € ${p1.value.toFixed(2)}`);

// 3. defects are avoided, orientation search
const defects = [new L.Defect({ x: -95, y: 120, d: 28, type: 'Knot' }), new L.Defect({ x: 30, y: -40, d: 40, type: 'Hole' })];
t = Date.now();
const p3 = planner.bestForLog(region, products, defects, pith);
check('log with defects solves', p3.pieces.length > 0, `theta ${p3.theta}°, € ${p3.value.toFixed(2)}, ${Date.now() - t} ms`);
check('no piece touches a defect (with margin)', p3.pieces.every(pc => opt.fits(region, p3.theta, pc, defects)));
check('turning the log is never worse than not turning', p3.objective >= opt.solve(region, 0, products, defects, pith, null, { corner: true }).objective - 1e-6);
check('first plan opens a 90° corner', p3.cornerU != null);

// 4. limited extra orders only improve the plan
const extra = [new L.Product({ id: 'x1', t: 60, w: 60, price: 3000, zone: 'any', maxQty: 2, source: 'extra', origin: 'T2' })];
const p4 = opt.solve(region, 0, products.concat(extra), [], pith);
check('extra orders: limit respected', p4.pieces.filter(p => p.productId === 'x1').length <= 2);
check('extra orders: never worse than without', p4.objective >= p1.objective - 1e-6, `€ ${p4.value.toFixed(2)}`);

// 5. cutting session: full run with a defect and a replan (order lines with lengths)
const lines = orders;
const lineCount = sess => { const m = new Map(); for (const p of sess.allPieces()) for (const c of p.cuts || []) m.set(c.lineId, (m.get(c.lineId) || 0) + 1); return m; };
const s = L.CuttingSession.fromPlan(planner.bestForLog(region, planner.sections(lines), [], pith), settings, log);
planner.lengths.assign(s, lines);
const total0 = s.summary().value;
check('ordered lengths assigned, within quantities', lines.every(l => (lineCount(s).get(l.id) || 0) <= l.maxQty), lines.map(l => `${l.label}${l.len ? '×' + l.len : ''} ${lineCount(s).get(l.id) || 0}/${l.maxQty}`).join(', '));
check('1 m beams share a stick with others (cross-cut later)', s.allPieces().some(p => (p.cuts || []).length > 1));
check('cross-cut steps come last', (() => { const st = s.steps(); const i = st.findIndex(x => x.kind === 'x'); return i > 0 && st.slice(i).every(x => x.kind === 'x'); })());
for (let i = 0; i < 3; i++) s.execute(s.steps()[0], { result: 'ok' });
const hole = new L.Defect({ x: 20, y: 30, d: 35, type: 'Hole', discovered: true });
const loc = s.locate(20, 30);
check('defect located in the block on the saw', loc && loc.kind === 'block');
s.discovered.push(hole.toJSON());
const extraLines = [new L.Product({ id: 'x2', t: 60, w: 60, price: 3000, zone: 'any', maxQty: 2, source: 'extra', origin: 'T2', len: 2000 })];
const options = planner.remainingOptions(s, lines, extraLines, [hole], pith);
const best = options.reduce((a, b) => (b.value > a.value ? b : a));
check('replan options computed (whole remaining process)', options.length === 3, options.map(o => `${o.key} € ${o.value.toFixed(2)}`).join(', '));
check('replanned pieces avoid the new hole', best.session.plannedPieces().every(pc => opt.fits(new L.Region(R), pc.theta, pc, [hole])));
check('replan keeps within the ordered quantities', lines.concat(extraLines).every(l => (lineCount(best.session).get(l.id) || 0) <= l.maxQty));
s.block = best.session.block; s.units = best.session.units;
// 6. sawing sequence: stacked segments get their own cuts, the wood lies on a cut face after the first turn
const s2 = L.CuttingSession.fromPlan(p1, settings, log);
const steps = s2.steps();
const stacked = p1.layers.some(Ly => Ly.segments.some(sg => sg.pieceIds.length > 1));
check('stacked pieces get their own split cuts', !stacked || steps.some(st => st.kind === 's'), stacked ? 'plan has stacked pieces' : 'no stacks in this plan');
// a case where the optimum stacks boards inside a segment
const set2 = Object.assign({}, settings, { waneSide: 0, keepPith: false });
const prod2 = new L.PriceMatrix([{ t: 80, w: 100, price: 520, zone: 'center' }, { t: 23, w: 100, price: 440, zone: 'side' }]).active();
const pS = new L.CutPlanner(set2).optimizer().solve(new L.Region(130), 0, prod2, [], { x: 0, y: 0 });
const sS = L.CuttingSession.fromPlan(pS, set2, { d: 260, pithX: 0, pithY: 0 });
const hasStack = pS.layers.some(Ly => Ly.segments.some(sg => sg.pieceIds.length > 1));
const sSteps = sS.steps().filter(st => st.kind === 's').length;
let g2 = 0; while (sS.steps().length && g2++ < 600) sS.execute(sS.steps()[0], { result: 'ok' });
check('stacked pieces: split cuts generated and all pieces produced', hasStack && sSteps > 0 && sS.status === 'finished' && sS.produced.length === pS.pieces.length, `${sSteps} split cuts, ${pS.pieces.length} pieces, ${sS.done.length} cuts`);
check('cut 1 opens the first face, cut 2 the square side face', steps[0].phase === 'A' && steps[1].phase === 'V' && steps[1].turn === '90', steps.slice(0, 3).map(st => st.phase + (st.turn ? '/' + st.turn : '')).join(' '));
check('then the layers are cut lying on the first face', steps[2].phase === 'W' && steps[2].rotation === 180);
check('every step has a line to draw', steps.every(st => st.line && st.line.length === 2));

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
