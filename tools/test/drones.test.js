// Unit tests for the drone stream in src/sandtogether.js (packDrones / syncDrones / _droneTick).
// The renderer is one browser IIFE, so the drone block is sliced out by its markers and run with stubs.
// Run: node --test "tools/test/*.test.js"
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '../../src/sandtogether.js'), 'utf8');
const BLOCK = SRC.slice(SRC.indexOf('const DR_HAS_ITEM'), SRC.indexOf('function sendEntitiesIfDue'));

function load() {
  let now = 1000;
  const children = [];
  class Sprite { constructor(tex) { this.tex = tex; this.anchor = { set() {} }; } }
  const state = {
    store: { drones: [] },
    sandkit: { graphics: { sweeper: { texture: 'SWEEPER_TEX' } } },
    session: {
      camera: { x: 0, y: 0 },
      rendering: { pixi: {
        sprites: { drones: {}, player: { body: new Sprite('BODY') } },
        textures: { hauler: 'HAULER_TEX' },
        foregroundEntitiesContainer: { addChild: (s) => children.push(s), removeChild: (s) => children.splice(children.indexOf(s), 1) },
      } },
    },
  };
  state.store.meta = { nextId: { drone: 1 } };
  const ST = { wsx: { paused: true }, peers: new Map() };
  const performance = { now: () => now };
  const swallow = (tag, e) => { throw e; };
  const isClientSync = () => true;
  const sameProto = () => true;
  const api = new Function('ST', 'performance', 'swallow', 'isClientSync', 'sameProto',
    BLOCK + '\nreturn { packDrones, syncDrones, addDroneSprite, DR_HAS_ITEM, DR_RETURNING };')(ST, performance, swallow, isClientSync, sameProto);
  return { ...api, ST, state, children, advance: (ms) => { now += ms; }, sprites: state.session.rendering.pixi.sprites.drones };
}

const sweeper = (id, x, y, extra) => ({ id, x, y, type: 'sweeper', data: Object.assign({ inventory: { element: 3, hasItem: false }, returningToPlayer: false, initialDirection: { x: 0.123456789, y: -0.987654321 } }, extra) });

test('sweepers pack to 4 numbers each, other drones stay whole', () => {
  const t = load();
  const hauler = { id: 9, x: 1.5, y: 2.5, type: 'hauler', data: { inventory: { amount: 2 } } };
  const p = t.packDrones([sweeper(1, 10.4, 20.6, { inventory: { hasItem: true } }), sweeper(2, 5, 6, { returningToPlayer: true }), hauler, null]);
  assert.deepStrictEqual(p.s, [1, 10, 21, t.DR_HAS_ITEM, 2, 5, 6, t.DR_RETURNING]);
  assert.deepStrictEqual(p.f, [hauler]);
  assert.deepStrictEqual(t.packDrones([{ id: 3, x: 0, y: 0, type: 'reconDrone', data: {} }]), { s: [], f: [], h: [] }, 'recon drone never leaves its owner');
  const big = []; for (let i = 0; i < 200; i++) big.push(sweeper(i, 5974.123456, 6917.192933, {}));
  assert.ok(JSON.stringify(t.packDrones(big)).length < 6000, 'a 200-drone swarm must stay a few KB per packet');
});

test('client keeps one object and one sprite per drone across packets, and drops both when the host does', () => {
  const t = load();
  t.syncDrones(t.state, t.packDrones([sweeper(1, 10, 20), sweeper(2, 30, 40)]));
  assert.strictEqual(t.state.store.drones.length, 2);
  assert.ok(t.sprites[1] && t.sprites[2]);
  assert.strictEqual(t.sprites[1].tex, 'SWEEPER_TEX');
  const obj1 = t.state.store.drones[0], spr1 = t.sprites[1];
  t.syncDrones(t.state, t.packDrones([sweeper(1, 50, 60, { inventory: { hasItem: true } })]));
  assert.strictEqual(t.state.store.drones.length, 1);
  assert.strictEqual(t.state.store.drones[0], obj1, 'same object, so the game keeps its sprite');
  assert.strictEqual(t.sprites[1], spr1);
  assert.strictEqual(t.sprites[2], undefined, 'sprite of the vanished drone removed');
  assert.strictEqual(t.children.length, 1);
  assert.deepStrictEqual([obj1._tx, obj1._ty, obj1.data.inventory.hasItem], [50, 60, true]);
  assert.deepStrictEqual(obj1.data.origin, { x: 10, y: 20 }, 'mirrored sweeper carries the fields its AI reads offline');
  assert.strictEqual(t.state.store.meta.nextId.drone, 3, 'client counter moved past the host ids it has seen');
});

test('haulers go whole only when their slow fields change or in the 2 s keyframe, else as [id,x,y,speed]', () => {
  const t = load();
  const hauler = { id: 9, x: 10.4, y: 20.6, type: 'hauler', data: { lineId: 'L1', movingToTarget: false, currentSpeed: 0, pauseTimer: 0, inventory: { amount: 0 } } };
  let p = t.packDrones([hauler]);
  assert.deepStrictEqual([p.f.length, p.h], [1, []], 'first sight: whole');
  t.syncDrones(t.state, p);
  hauler.x = 50; hauler.data.currentSpeed = 123.4; hauler.data.pauseTimer = 0.5;
  t.advance(100); p = t.packDrones([hauler]);
  assert.deepStrictEqual([p.f.length, p.h], [0, [9, 50, 21, 123]], 'only fast fields moved');
  t.syncDrones(t.state, p);
  const obj = t.state.store.drones[0];
  assert.deepStrictEqual([obj._tx, obj.data.currentSpeed, t.state.store.drones.length], [50, 123, 1]);
  hauler.data.inventory = { amount: 3 };
  t.advance(100); p = t.packDrones([hauler]);
  assert.strictEqual(p.f.length, 1, 'cargo changed: whole again');
  t.advance(100); assert.strictEqual(t.packDrones([hauler]).f.length, 0);
  t.advance(2100); assert.strictEqual(t.packDrones([hauler]).f.length, 1, 'keyframe');
  assert.strictEqual(t.packDrones([hauler], true).f.length, 1, 'world snapshot: always whole');
  const t2 = load();
  t2.syncDrones(t2.state, { s: [], f: [], h: [9, 1, 2, 3] });
  assert.strictEqual(t2.state.store.drones.length, 0, 'unknown hauler waits for its keyframe');
});

test('a drone sprite without its drone is removed (it would hang frozen in mid-air)', () => {
  const t = load();
  t.syncDrones(t.state, t.packDrones([sweeper(1, 10, 20)]));
  const stray = { tex: 'X', anchor: { set() {} } };
  t.sprites[42] = stray; t.children.push(stray); // e.g. a store object dropped by another path, its sprite left behind
  t.state.store.drones.push({ id: 43, type: 'sweeper', x: 0, y: 0, data: {} }); // not the host's, not deployed here
  t.addDroneSprite(t.state, t.state.store.drones[1]);
  t.syncDrones(t.state, t.packDrones([sweeper(1, 11, 21)]));
  assert.deepStrictEqual(Object.keys(t.sprites), ['1']);
  assert.strictEqual(t.children.length, 1);
});

test("the client's own recon drone is kept and never adopted by a host drone", () => {
  const t = load();
  const recon = { id: 5, x: 1, y: 1, type: 'reconDrone', data: {}, _stOwn: true };
  t.state.store.drones.push(recon);
  t.syncDrones(t.state, t.packDrones([sweeper(5, 9, 9), sweeper(6, 9, 9)]));
  assert.ok(t.state.store.drones.includes(recon));
  assert.strictEqual(recon.type, 'reconDrone');
  assert.strictEqual(t.state.store.drones.length, 3);
});

test('a drone deployed here survives until the host confirms it, then is adopted, or expires after 3 s', () => {
  const t = load();
  const mine = sweeper(7, 1, 1); mine._stLocalT = 1000;
  const other = sweeper(8, 1, 1); other._stLocalT = 1000;
  t.state.store.drones.push(mine, other);
  t.addDroneSprite(t.state, mine); t.addDroneSprite(t.state, other);
  const spr7 = t.sprites[7];
  t.syncDrones(t.state, t.packDrones([]));
  assert.strictEqual(t.state.store.drones.length, 2, 'not confirmed yet, still young');
  t.advance(500);
  t.syncDrones(t.state, t.packDrones([sweeper(7, 90, 90)]));
  assert.ok(t.state.store.drones.includes(mine), 'adopted, not duplicated');
  assert.strictEqual(t.sprites[7], spr7);
  t.advance(3000);
  t.syncDrones(t.state, t.packDrones([sweeper(7, 90, 90)]));
  assert.deepStrictEqual(t.state.store.drones.map((d) => d.id), [7], 'unconfirmed drone 8 expired');
  assert.strictEqual(t.sprites[8], undefined);
});

const SWEEP = SRC.slice(SRC.indexOf('// p = cells still waiting'), SRC.indexOf('// _proj (patch bundle'));
function loadSweep(role) {
  let now = 1000;
  const sent = [], phys = [];
  const cells = new Set(['5,5', '6,5', '7,5', '9,9']); // cells holding an element
  const wu = { positions: [], positionSet: new Set(), origin: null, target: null, targetAnchor: null };
  const window = { __stSweeper: wu };
  const ST = {
    peers: new Map([['steam:1', { tx: 100, ty: 200 }]]),
    FH: {
      elements: {
        getElementTypeAtPos: (s, x, y) => (x === 4 && y === 4 ? 8 : cells.has(x + ',' + y) ? 3 : 0),
        getConfig: (ty) => (ty === 8 ? { matterType: 2 } : { matterType: 1 }), // type 8 = a liquid
        setPhysics: (s, x, y, m) => phys.push([x, y, m]),
      },
      authorization: { canGrab: (s, x, y) => !(x === 6 && y === 5) },
      constants: { PHYSICS: { AGGRESSIVE_SKIP: 7 } },
    },
  };
  const api = new Function('window', 'ST', 'net', 'performance', 'worldBuffers', 'lim', 'log', 'isHostSync', 'MT_LIQUID', 'MT_GAS',
    SWEEP + '\nreturn { sendSweepJob, hostSweepJob, sweeperClientTidy, droneHome: ST._droneHome };')(
    window, ST, { send: (m) => sent.push(m) }, { now: () => now }, () => ({ W: 50, H: 50 }), () => false, () => {}, () => role === 'host', 2, 4);
  return { ...api, wu, sent, phys, cells, state: { store: { drones: [], player: { width: 10, height: 20 } } }, advance: (ms) => { now += ms; } };
}

test('client sends the cells no drone has taken yet, with the drop-off target', () => {
  const t = loadSweep('client');
  t.wu.positions.push({ x: 5, y: 5, taken: true }, { x: 7, y: 5, taken: false }, { x: 9, y: 9, taken: false });
  t.wu.target = { x: 400, y: 300, radius: 44 };
  t.sendSweepJob();
  assert.deepStrictEqual(t.sent, [{ t: 'act', k: 'sweep', p: [7, 5, 9, 9], tk: [5, 5], tg: { x: 400, y: 300, radius: 44 } }]);
});

test('host merges a client job: only real, grabbable, solid, in-world, new cells; freezes them, assigned ones too', () => {
  const t = loadSweep('host');
  t.wu.positions.push({ x: 9, y: 9, taken: false }); t.wu.positionSet.add('9,9'); t.wu.target = { x: 1, y: 1, radius: 44 };
  t.hostSweepJob(t.state, { p: [6, 5, 7, 5, 9, 9, 4, 4, 8, 8, -1, 0, 60, 1, 1.5, 2], tk: [5, 5], tg: { x: 400, y: 300, radius: 44 } });
  assert.deepStrictEqual(t.wu.positions.map((q) => q.x + ',' + q.y + (q.taken ? 'T' : '')), ['9,9', '7,5', '5,5T']);
  assert.deepStrictEqual(t.phys, [[7, 5, 7], [5, 5, 7]]);
  assert.deepStrictEqual(t.wu.target, { x: 1, y: 1, radius: 44 }, 'an active target is kept');
});

test('host sets the drop-off target from the job only when it has none, clamped', () => {
  const t = loadSweep('host');
  t.hostSweepJob(t.state, { p: [7, 5], tg: { x: 400, y: 300, radius: 1e9 } });
  assert.deepStrictEqual(t.wu.target, { x: 400, y: 300, radius: 400 });
});

test('host keeps its own pending selection out of a client job', () => {
  for (const pending of [{ dropOffMode: true }, { positions: [{ x: 9, y: 9, taken: false }] }]) {
    const t = loadSweep('host');
    Object.assign(t.wu, pending);
    const before = t.wu.positions.length;
    t.hostSweepJob(t.state, { p: [7, 5], tk: [5, 5], tg: { x: 400, y: 300, radius: 44 } });
    assert.strictEqual(t.wu.positions.length, before);
    assert.strictEqual(t.phys.length, 0);
  }
});

test('a client drone flies home to its owner on the host; others keep the game default', () => {
  const t = loadSweep('host');
  const out = { x: 0, y: 0 };
  assert.strictEqual(t.droneHome(t.state, { data: { _stOwner: 'steam:1' } }, out), true);
  assert.deepStrictEqual(out, { x: 105, y: 210 });
  assert.strictEqual(t.droneHome(t.state, { data: {} }, out), false);
  assert.strictEqual(t.droneHome(t.state, { data: { _stOwner: 'steam:gone' } }, out), false);
});

test('client trims emptied cells while the swarm works and resets the list once it is gone', () => {
  const t = loadSweep('client');
  t.wu.positions.push({ x: 5, y: 5, taken: true }, { x: 7, y: 5, taken: false });
  t.wu.positionSet.add('5,5'); t.wu.positionSet.add('7,5');
  t.wu.target = { x: 1, y: 1, radius: 1 };
  t.sendSweepJob();
  t.state.store.drones.push({ type: 'sweeper' });
  t.cells.delete('5,5');
  t.advance(300); t.sweeperClientTidy(t.state);
  assert.deepStrictEqual(t.wu.positions.map((q) => q.x), [7]);
  assert.deepStrictEqual([...t.wu.positionSet], ['7,5']);
  t.state.store.drones.length = 0;
  t.advance(1000); t.sweeperClientTidy(t.state);
  assert.strictEqual(t.wu.positions.length, 1, 'kept during the first 3 s: the host may not have the drones yet');
  t.advance(3000); t.sweeperClientTidy(t.state);
  assert.deepStrictEqual([t.wu.positions.length, t.wu.target], [0, null]);
});

test('the world snapshot still delivers a plain array of full objects', () => {
  const t = load();
  t.syncDrones(t.state, [sweeper(3, 1, 2), { id: 4, x: 5, y: 6, type: 'hauler', data: { inventory: { amount: 0 } } }]);
  assert.deepStrictEqual(t.state.store.drones.map((d) => d.id), [3, 4]);
  assert.strictEqual(t.sprites[4].tex, 'HAULER_TEX');
});
