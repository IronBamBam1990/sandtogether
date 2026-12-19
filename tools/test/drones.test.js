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
  const ST = { wsx: { paused: true } };
  const performance = { now: () => now };
  const swallow = (tag, e) => { throw e; };
  const isClientSync = () => true;
  const api = new Function('ST', 'performance', 'swallow', 'isClientSync',
    BLOCK + '\nreturn { packDrones, syncDrones, addDroneSprite, DR_HAS_ITEM, DR_RETURNING };')(ST, performance, swallow, isClientSync);
  return { ...api, ST, state, children, advance: (ms) => { now += ms; }, sprites: state.session.rendering.pixi.sprites.drones };
}

const sweeper = (id, x, y, extra) => ({ id, x, y, type: 'sweeper', data: Object.assign({ inventory: { element: 3, hasItem: false }, returningToPlayer: false, initialDirection: { x: 0.123456789, y: -0.987654321 } }, extra) });

test('sweepers pack to 4 numbers each, other drones stay whole', () => {
  const t = load();
  const hauler = { id: 9, x: 1.5, y: 2.5, type: 'hauler', data: { inventory: { amount: 2 } } };
  const p = t.packDrones([sweeper(1, 10.4, 20.6, { inventory: { hasItem: true } }), sweeper(2, 5, 6, { returningToPlayer: true }), hauler, null]);
  assert.deepStrictEqual(p.s, [1, 10, 21, t.DR_HAS_ITEM, 2, 5, 6, t.DR_RETURNING]);
  assert.deepStrictEqual(p.f, [hauler]);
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

test('the world snapshot still delivers a plain array of full objects', () => {
  const t = load();
  t.syncDrones(t.state, [sweeper(3, 1, 2), { id: 4, x: 5, y: 6, type: 'hauler', data: { inventory: { amount: 0 } } }]);
  assert.deepStrictEqual(t.state.store.drones.map((d) => d.id), [3, 4]);
  assert.strictEqual(t.sprites[4].tex, 'HAULER_TEX');
});
