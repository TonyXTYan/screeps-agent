const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = path.join(__dirname, '../src/creep');
const compile = name => ts.transpileModule(
    fs.readFileSync(path.join(source, name + '.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 } }
).outputText;
const modules = Object.fromEntries(['capabilities', 'memoryManagement'].map(name => [name, compile(name)]));

// Use the real TypeScript modules, not a reimplementation. Each test has its
// own mock tick and no access to a game server, credentials or network APIs.
function fixture() {
    const Memory = { creeps: {}, rooms: {} };
    const Game = { creeps: {}, spawns: {} };
    const globals = Object.fromEntries(
        ['MOVE', 'WORK', 'CARRY', 'ATTACK', 'RANGED_ATTACK', 'HEAL', 'CLAIM', 'TOUGH']
            .map(part => [part, part.toLowerCase()]));
    const ctx = vm.createContext({ Memory, Game, ...globals, CARRY_CAPACITY: 50, console: { log() {} } });
    const loaded = new Map();
    function load(name) {
        if (!Object.hasOwn(modules, name)) throw new Error('Unexpected test import: ' + name);
        if (loaded.has(name)) return loaded.get(name);
        const module = { exports: {} };
        const run = vm.runInContext('(function(module, exports, require) {\n' + modules[name] + '\n})', ctx);
        run(module, module.exports, request => {
            if (request !== './capabilities') throw new Error('Unexpected test dependency: ' + request);
            return load('capabilities');
        });
        loaded.set(name, module.exports);
        return module.exports;
    }
    function creep(name, memory, { spawning = false, body = ['move', 'work', 'carry'] } = {}) {
        Memory.creeps[name] = memory;
        Game.creeps[name] = { name, memory, spawning, body: body.map(type => ({ type, hits: 100 })) };
        return memory;
    }
    return { Memory, Game, creep, run: load('memoryManagement').run };
}

test('removes dead memory while preserving live and in-progress spawn records', () => {
    const f = fixture();
    const live = f.creep('worker-spawn-1', { archetype: 'worker', role: 'builder', custom: 1 });
    const spawning = f.creep('worker-spawn-2', {}, { spawning: true });
    f.Memory.creeps['worker-spawn-3'] = { pending: true };
    f.Game.spawns.one = { spawning: { name: 'worker-spawn-3' } };
    f.Game.spawns.idle = { spawning: null };
    f.Memory.creeps.dead = { old: true };
    f.run();
    assert.deepEqual(Object.keys(f.Memory.creeps).sort(), ['worker-spawn-1', 'worker-spawn-2', 'worker-spawn-3']);
    assert.deepEqual(live, { archetype: 'worker', role: 'builder', custom: 1 });
    assert.deepEqual(spawning, {});
    assert.deepEqual(f.Memory.creeps['worker-spawn-3'], { pending: true });
});

test('recovers missing archetype and role without overwriting an existing assignment', () => {
    const f = fixture();
    const worker = f.creep('worker-spawn-4', {});
    const hauler = f.creep('hauler-spawn-5', { jobTargetId: 'keep' }, { body: ['carry', 'move'] });
    const existing = f.creep('custom', { archetype: 'worker', role: 'upgrader', jobTargetId: 'keep' });
    f.run();
    assert.deepEqual(worker, { archetype: 'worker', role: 'builder' });
    assert.deepEqual(hauler, { archetype: 'hauler', role: 'harvester', jobTargetId: 'keep' });
    assert.deepEqual(existing, { archetype: 'worker', role: 'upgrader', jobTargetId: 'keep' });
    const first = structuredClone(f.Memory.creeps);
    f.run();
    assert.deepEqual(f.Memory.creeps, first);
});

test('recovers a remote hauling assignment only for an unambiguous enabled room', () => {
    const f = fixture();
    f.Memory.rooms.home = { plan: { remoteRooms: { north: { enabled: true, mode: 'harvest' }, south: { enabled: false, mode: 'harvest' } } } };
    const missing = f.creep('remoteHauler-spawn-6', { homeRoom: 'home' });
    const assigned = f.creep('remoteHauler-spawn-7', { homeRoom: 'home', remoteRoom: 'existing', remoteMode: 'harvest' });
    f.run();
    assert.equal(missing.remoteRoom, 'north');
    assert.equal(missing.remoteMode, 'harvest');
    assert.equal(missing.role, 'harvester');
    assert.equal(assigned.remoteRoom, 'existing');
    assert.equal(assigned.remoteMode, 'harvest');
});

test('does not invent remote assignments when multiple or no enabled rooms exist', () => {
    const f = fixture();
    f.Memory.rooms.ambiguous = { plan: { remoteRooms: { a: { enabled: true, mode: 'harvest' }, b: { enabled: true, mode: 'harvest' } } } };
    f.Memory.rooms.disabled = { plan: { remoteRooms: { a: { enabled: false, mode: 'harvest' } } } };
    for (const [i, homeRoom] of ['ambiguous', 'disabled', 'missing', undefined].entries()) {
        f.creep('remoteHauler-spawn-' + (i + 8), { homeRoom });
    }
    f.run();
    for (const memory of Object.values(f.Memory.creeps)) {
        assert.equal(memory.remoteRoom, undefined);
        assert.equal(memory.remoteMode, undefined);
    }
});
