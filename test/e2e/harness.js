'use strict';
// Deterministic in-process harness: real handlers + engine + view, fake
// sockets, exact allegiance/power assignment per seat.
//
// Why in-process instead of socket.io against a spawned server?
//   * Permutation breadth needs EXACT deals ("seat 3 is a villager
//     Bodyguard, seat 4 is the Terrorist"). The production deal is crypto-
//     shuffled with no seed hook, and adding a test-mode backdoor to the
//     server was rejected: test hooks in production code are a leak risk.
//     Here we join real players through the real join handler, apply real
//     settings, then assign cards directly to room state (the same fields
//     the start handler sets) and drive every subsequent action through
//     the real `act` handler. No production code is modified.
//   * The deal itself is covered separately by statistical tests that run
//     the real start handler many times (suites/deal.js).
//   * UI truth stays with test/ui-playthrough.js (real browser clicks).
// Every emitted state snapshot is cloned and checked against the hidden-
// information invariants (invariants.js) at emit time.
process.env.PROMPT_PAUSE_MS = '0';
process.env.CLOSE_PROMPT_PAUSE_MS = '0';
process.env.ROLE_STEP_PAUSE_MS = '0';

const assert = require('node:assert/strict');
const createView = require('../../server/view');
const createEngine = require('../../server/engine');
const registerHandlers = require('../../server/handlers');
const { POWERS } = require('../../server/powers');
const { checkStateInvariants, checkSpectatorInvariants } = require('./invariants');

let socketSeq = 0;
class FakeSocket {
  constructor(io) {
    this.id = `sock-${++socketSeq}`;
    this.handlers = {};
    this.events = [];
    io.sockets.set(this.id, this);
  }
  on(event, fn) { this.handlers[event] = fn; }
  emitFromClient(event, payload, reply) {
    return this.handlers[event]?.(payload, reply || (() => {}));
  }
}

class Game {
  constructor() {
    this.rooms = new Map();
    this.violations = [];
    this.sockets = new Map();
    const io = {
      sockets: this.sockets,
      on: (event, fn) => { if (event === 'connection') this.onConnection = fn; },
      to: id => ({
        emit: (event, payload) => {
          const socket = this.sockets.get(id);
          if (!socket) return;
          const snapshot = structuredClone(payload);
          socket.events.push({ event, payload: snapshot });
          if (event === 'state' && this.room) {
            if (snapshot.spectator)
              checkSpectatorInvariants(this.room, snapshot, this.violations);
            else checkStateInvariants(this.room, snapshot, this.violations);
          }
        },
      }),
    };
    this.io = io;
    const { view, update } = createView(io);
    this.view = view; this.update = update;
    this.engine = createEngine({ io, update });
    registerHandlers({ io, rooms: this.rooms, update, engine: this.engine });
    this.clients = []; // {name, socket, player (server object)}
  }

  get room() { return [...this.rooms.values()][0]; }
  player(name) { return this.room.players.find(p => p.name === name); }
  client(name) { return this.clients.find(c => c.name === name); }
  stateOf(name) {
    const events = this.client(name).socket.events.filter(e => e.event === 'state');
    return events[events.length - 1]?.payload;
  }
  saysOf(name) {
    return this.client(name).socket.events.filter(e => e.event === 'say').map(e => e.payload);
  }
  soundsOf(name) {
    return this.client(name).socket.events.filter(e => e.event === 'sound').map(e => e.payload);
  }
  aliveNames() { return this.room.players.filter(p => p.alive).map(p => p.name); }
  deadNames() { return this.room.players.filter(p => !p.alive).map(p => p.name); }

  connect(name, code = '', token = '') {
    const socket = new FakeSocket(this.io);
    this.onConnection(socket);
    let reply;
    socket.emitFromClient('join', { name, code, token }, r => { reply = r; });
    const client = { name, socket, reply };
    this.clients.push(client);
    return client;
  }

  // Public TV spectator: no seat, public payload only (invariants scan
  // every emitted spectator state at emit time, like player states).
  spectate(code) {
    const socket = new FakeSocket(this.io);
    this.onConnection(socket);
    let reply;
    socket.emitFromClient('spectate', { code }, r => { reply = r; });
    const client = { name: 'TV', socket, reply, spectator: true };
    this.clients.push(client);
    return client;
  }
  spectatorState(client) {
    const events = client.socket.events.filter(e => e.event === 'state');
    return events[events.length - 1]?.payload;
  }
  spectatorStates(client) {
    return client.socket.events.filter(e => e.event === 'state').map(e => e.payload);
  }
  spectatorAct(client, type, fields = {}) {
    let reply;
    const result = client.socket.emitFromClient('act', { type, ...fields },
      r => { reply = r; });
    return { result, reply: () => reply };
  }

  // seats: [{allegiance, power?}] in seat order; names P1..Pn unless given.
  // opts: {firstNightKill=true, vanillaNames, extraPowers:[ids selected in
  // setup but not dealt], settings:{...overrides}, phase:'reveal'|'day',
  // nightNumber, room:{...field overrides}, playerFields:{name:{...}}}
  static create(seats, opts = {}) {
    const game = new Game();
    const names = seats.map((s, i) => s.name || `P${i + 1}`);
    const host = game.connect(names[0]);
    assert.equal(host.reply.error, undefined, host.reply.error);
    for (let i = 1; i < names.length; i++) {
      const c = game.connect(names[i], host.reply.code);
      assert.equal(c.reply.error, undefined, c.reply.error);
    }
    const room = game.room;
    const count = allegiance => seats.filter(s => s.allegiance === allegiance).length;
    const powers = {};
    for (const s of seats) if (s.power) powers[s.power] = 1;
    for (const id of opts.extraPowers || []) powers[id] = 1;
    game.act(names[0], 'settings', {
      value: {
        werewolves: count('werewolf'),
        sleepingWolves: seats.filter(s => s.asleep).length,
        tanners: count('tanner'),
        minions: count('minion'), piedpiper: count('piedpiper'),
        masons: count('mason'), firstNightKill: opts.firstNightKill !== false,
        vanillaNames: !!opts.vanillaNames, powers,
        ...(opts.settings || {}),
      },
    });
    // Exact deal: same per-player fields the start handler initializes.
    room.players.forEach((p, i) => Object.assign(p, {
      allegiance: seats[i].allegiance, power: seats[i].power || null,
      alive: seats[i].alive !== false, ready: false, seen: null, readings: [],
      lastPowerActionNight: null, witchUsed: false, cutthroatUsed: false,
      binibroUsed: false, binillionaireUsed: false, toughGirlWounded: false,
      foxLost: false, princeRevealed: false, promisedPrinceRevealed: false, shyamsterUsed: false,
      isVyshnanator: false, vyshnanated: null, silversmithGiven: false, lastProtectedId: null,
      lastSilencedId: null, lastDistractedId: null, lastPiperNight: null,
      guardianWardId: null, guardianHealUsed: false, guardianSavedCount: 0, mediumMessages: [], mediumSignalSeq: 0,
      alphaUsed: false, convertedNight: null,
      asleep: !!seats[i].asleep, startedAsleep: !!seats[i].asleep, wokeNight: null,
      ...(opts.playerFields?.[p.name] || {}),
    }));
    room.masons = room.players.filter(p => p.allegiance === 'mason').map(p => p.id);
    Object.assign(room, {
      phase: opts.phase || 'reveal', log: [], winner: null,
      nightNumber: opts.nightNumber || 0, dayEliminations: 0,
      masonsRevealed: false, pendingHunter: null, silencedId: null,
      silences: [], protectedId: null, protectedIds: [], lastProtectedId: null,
      lovers: null, prevLovers: null, loversSetNight: null, knightRevenge: null, charmed: [], charmCounts: {},
      lastCharmNight: {}, charmNights: {}, silverBullets: [], ravenMark: null,
      ravenMarks: [], wolvesSickDue: null, playByPlay: [], gameSummary: null,
      nomination: null, step: null, drainedId: null, distractions: [], nightDeaths: [], mediumSubmissions: [],
      nightSave: false, picks: {},
      ...(opts.room || {}),
    });
    game.update(room);
    return game;
  }

  act(name, type, fields = {}) {
    const client = this.client(name);
    const payload = { type, ...fields };
    if (fields.targetName) { payload.target = this.player(fields.targetName)?.id; delete payload.targetName; }
    if (fields.target2Name) { payload.target2 = this.player(fields.target2Name)?.id; delete payload.target2Name; }
    let reply;
    const result = client.socket.emitFromClient('act', payload, r => { reply = r; });
    return { result, reply: () => reply };
  }

  async waitFor(predicate, label, timeoutMs = 4000) {
    const started = Date.now();
    for (;;) {
      if (predicate(this)) return;
      if (Date.now() - started > timeoutMs)
        throw new Error(`waitFor timed out: ${label} (phase=${this.room.phase} step=${this.room.step} night=${this.room.nightNumber} alive=${this.aliveNames()})`);
      await new Promise(r => setTimeout(r, 2));
    }
  }
  waitStep(step) { return this.waitFor(g => g.room.phase === 'night' && g.room.step === step, `step ${step}`); }
  waitPhase(phase) { return this.waitFor(g => g.room.phase === phase, `phase ${phase}`); }

  assertNoViolations() {
    assert.deepEqual(this.violations, [],
      `hidden-info/invariant violations:\n${this.violations.slice(0, 10).join('\n')}`);
  }

  // ---- night driver -----------------------------------------------------
  // Drives one full night with sensible defaults; plan hooks override:
  // plan = { wolfTarget, wolfTargets:{name:targetName}, copyTarget,
  //   targets:{step: targetName|[a,b]}, witch:'keep'|'save'|['kill',name],
  //   whiteWolf: targetName|'spare', hunterTarget, onStep(step, game)->bool handled,
  //   random: rngFn (fuzz: random legal choices), skipSteps:Set }
  async runNight(plan = {}) {
    if (this.room.phase === 'reveal') {
      for (const c of this.clients) this.act(c.name, 'ready');
    } else if (this.room.phase === 'day') {
      this.act(this.clients[0].name, 'endDay');
    }
    await this.waitFor(g => g.room.phase === 'night', 'night begins');
    const nightNo = this.room.nightNumber;
    let guard = 0;
    while (this.room.phase === 'night' && this.room.nightNumber === nightNo) {
      if (++guard > 500) throw new Error(`night driver guard tripped (step=${this.room.step} night=${nightNo} picks=${JSON.stringify(this.room.picks)} players=${this.room.players.map(p => `${p.name}:${p.allegiance}/${p.power || '-'}${p.isVyshnanator ? '*' : ''}${p.alive ? '' : '(dead)'}`).join(' ')})`);
      if (this.room.pendingHunter) { this.hunterAct(plan); await tick(); continue; }
      const step = this.room.step;
      if (!step) { await tick(); continue; }
      if (plan.onStep && await plan.onStep(step, this)) { await tick(); continue; }
      await this.defaultStepAction(step, plan);
      await tick();
    }
    // Death chains (Hunter) can continue into day/over.
    let guard2 = 0;
    while (this.room.pendingHunter) {
      if (++guard2 > 50) throw new Error('hunter chain guard tripped');
      this.hunterAct(plan); await tick();
    }
    await tick(5);
    return this.room.phase;
  }

  hunterAct(plan) {
    const hunter = this.room.players.find(p => p.id === this.room.pendingHunter);
    const living = this.room.players.filter(p => p.alive);
    const target = (plan.hunterTarget && this.player(plan.hunterTarget)?.alive)
      ? plan.hunterTarget
      : (plan.random ? living[Math.floor(plan.random() * living.length)].name
        : living[0]?.name);
    if (target) this.act(hunter.name, 'hunter', { targetName: target });
  }

  holdersOf(step) {
    return this.room.players.filter(p => p.alive &&
      (step === 'vyshnanator' ? (p.power === 'vyshnanator' || p.isVyshnanator)
        : step === 'piedpiper' ? p.allegiance === 'piedpiper'
        : step === 'silverbullet' ? this.room.silverBullets?.some(b => !b.spent &&
            b.holderId === p.id && (b.givenNight ?? 0) < this.room.nightNumber)
        : p.power === step && !p.isVyshnanator));
  }

  async defaultStepAction(step, plan) {
    const room = this.room;
    const living = room.players.filter(p => p.alive);
    const choose = (actor, filter = () => true) => {
      const planned = plan.targets?.[step];
      if (planned && !Array.isArray(planned)) return planned;
      const pool = living.filter(p => filter(p));
      if (!pool.length) return null;
      return (plan.random ? pool[Math.floor(plan.random() * pool.length)] : pool[0]).name;
    };
    if (step === 'wolves') {
      const wolvesAlive = living.filter(p => p.allegiance === 'werewolf' && !p.asleep);
      if (room.nightNumber === 1 && room.settings.firstNightKill === false) {
        for (const w of wolvesAlive) this.act(w.name, 'wolfReady');
      } else {
        // Alpha Wolf conversion: plan.alphaConvert arms every living
        // Alpha holder before picks; fuzz arms it sometimes.
        for (const w of wolvesAlive.filter(p => p.power === 'alphawolf' && !p.alphaUsed))
          if (plan.alphaConvert || (plan.random && plan.random() < 0.3))
            this.act(w.name, 'alphaConvert', { value: true });
        const common = plan.wolfTarget ||
          choose(wolvesAlive[0], p => p.allegiance !== 'werewolf' || p.asleep) ||
          living.find(p => p.allegiance !== 'werewolf')?.name;
        for (const w of wolvesAlive) {
          const target = plan.wolfTargets?.[w.name] || common;
          if (target && target !== w.name) this.act(w.name, 'pick', { targetName: target });
        }
      }
      return;
    }
    if (step === 'masons') return; // automatic pause step
    if (step === 'medium' && plan.random) {
      const gestures = ['👉', '👍', '👎', '🐺', '⚠️', '❤️', '🤷'];
      for (const dead of room.players.filter(p => !p.alive))
        if (plan.random() < 0.7)
          this.act(dead.name, 'mediumSignal', {
            value: gestures[Math.floor(plan.random() * gestures.length)],
            targetName: living[Math.floor(plan.random() * living.length)]?.name });
    }
    const holders = this.holdersOf(step);
    if (!holders.length) { await tick(3); return; } // dead/absent: auto-advance
    for (const actor of holders) {
      if (room.step !== step) break; // an earlier holder closed the step
      const drained = (room.drainedIds?.includes(actor.id) || room.drainedId === actor.id) && step !== 'piedpiper';
      const done = () => this.act(actor.name, 'done');
      if (drained) { done(); continue; }
      const power = step === 'vyshnanator' && actor.isVyshnanator ? actor.power : step;
      if (step === 'vyshnanator' && !actor.isVyshnanator) {
        const target = plan.copyTarget || choose(actor, p => p !== actor);
        this.act(actor.name, 'power', { targetName: target });
        // Copy night: the stolen power is dormant until night two, so
        // the copy just closes their eyes (stolenAction dones).
        await tick(2);
        if (room.step === 'vyshnanator') await this.stolenAction(actor, plan, choose);
        continue;
      }
      if (step === 'piedpiper') {
        const planned = plan.targets?.piedpiper;
        const others = living.filter(p => p !== actor);
        const uncharmed = others.filter(p => !room.charmed?.includes(p.id));
        const pool = uncharmed.length >= 2 ? uncharmed : others;
        const [a, b] = Array.isArray(planned) ? planned
          : plan.random && pool.length > 2
            ? [pool[Math.floor(plan.random() * pool.length)].name,
               pool[Math.floor(plan.random() * pool.length)].name]
            : [pool[0]?.name, pool[1]?.name];
        if (a && b && (a !== b || others.length === 1)) this.act(actor.name, 'power', { targetName: a, target2Name: b });
        continue;
      }
      await this.powerAction(actor, power, plan, choose, step);
    }
  }

  async stolenAction(actor, plan, choose) {
    const power = actor.power;
    if (!power || power === 'vyshnanator' || POWERS[power]?.passive) {
      this.act(actor.name, 'done'); return;
    }
    await this.powerAction(actor, power, plan, choose, 'vyshnanator');
  }

  async powerAction(actor, power, plan, choose, step) {
    const room = this.room;
    const living = room.players.filter(p => p.alive);
    const done = () => this.act(actor.name, 'done');
    const planned = plan.targets?.[step] ?? plan.targets?.[power];
    switch (power) {
      case 'cupid': case 'soothsayer': case 'nightsoothsayer': case 'seedhir': {
        if (power === 'nightsoothsayer' && (plan.waitNightSoothsayer || actor.shyamsterUsed)) { done(); return; }
        const pool = living.filter(p => power === 'cupid' || p !== actor);
        const [a, b] = Array.isArray(planned) ? planned : [pool[0]?.name, pool[1]?.name];
        this.act(actor.name, 'power', { targetName: a, target2Name: b });
        done(); return;
      }
      case 'witch': {
        const w = plan.witch || 'keep';
        if (actor.witchUsed || w === 'keep') done();
        else if (w === 'save') this.act(actor.name, 'witch', { value: 'save' });
        else if (Array.isArray(w) && w[0] === 'kill')
          this.act(actor.name, 'witch', { value: 'kill', targetName: w[1] });
        return;
      }
      case 'whitewolf': {
        const target = plan.whiteWolf && plan.whiteWolf !== 'spare' ? plan.whiteWolf : null;
        if (target && room.nightNumber % 2 === 0) {
          this.act(actor.name, 'power', { targetName: target }); done();
        } else done();
        return;
      }
      case 'bodyguard': {
        const target = planned || choose(actor, p => p.id !== actor.lastProtectedId);
        this.act(actor.name, 'power', { targetName: target }); return; // auto-done
      }
      case 'silencer': {
        if (plan.skipSilencer) { done(); return; }
        const target = planned || choose(actor, p => p.id !== actor.lastSilencedId);
        this.act(actor.name, 'power', { targetName: target }); return;
      }
      case 'silverbullet': {
        const target = plan.silverBullet && plan.silverBullet !== 'hold' ? plan.silverBullet : null;
        if (target && target !== actor.name) this.act(actor.name, 'silverbullet', { targetName: target });
        else done();
        return;
      }
      case 'distractor': {
        const target = planned || choose(actor, p => p !== actor && p.id !== actor.lastDistractedId);
        if (!target || target === actor.name) { done(); return; }
        this.act(actor.name, 'power', { targetName: target }); return; // auto-done
      }
      case 'raven': {
        const target = planned || choose(actor, p => p !== actor);
        this.act(actor.name, 'power', { targetName: target }); return;
      }
      case 'cupid': return;
      default: {
        // seer, fox, vishvampire, and any future single-target active power
        if (power === 'fox' && actor.foxLost) { done(); return; }
        const target = planned || choose(actor, p => p !== actor);
        this.act(actor.name, 'power', { targetName: target });
        done(); return;
      }
    }
  }

  // ---- day helpers ------------------------------------------------------
  async voteOut(targetName, yesNames) {
    const living = this.room.players.filter(p => p.alive);
    const nominator = living.find(p => p.name !== targetName &&
      !this.stateOf(p.name).me.silenced);
    const seconder = living.find(p => p.name !== targetName && p !== nominator &&
      !this.stateOf(p.name).me.silenced);
    this.act(nominator.name, 'nominate', { targetName });
    this.act(seconder.name, 'second', { targetName });
    await this.waitPhase('vote');
    this.act(this.room.players[0].name, 'startVote'); // leader opens ballots after defense
    for (const p of living) {
      if (this.stateOf(p.name).me.silenced) continue;
      this.act(p.name, 'vote', { value: yesNames ? yesNames.includes(p.name) : true });
      await tick(1);
      if (this.room.pendingHunter) this.hunterAct({});
    }
    await tick(5);
    let guard = 0;
    while (this.room.pendingHunter && ++guard < 50) { this.hunterAct({}); await tick(); }
  }
}

const tick = (n = 1) => new Promise(r => setTimeout(r, n));
const seat = (allegiance, power, extra = {}) => ({ allegiance, power, ...extra });
const villagers = n => Array.from({ length: n }, () => seat('villager'));

module.exports = { Game, seat, villagers, tick, POWERS };
