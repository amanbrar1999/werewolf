# Permutation e2e framework

Comprehensive game-permutation testing for Werewolf, built 2026-12-12 at
Aman's request: cover as many permutations as feasible and **flag**
issues — fixes wait for his go-ahead (see `KNOWN_ISSUES.md`).

## Layers

| Layer | Command | What it proves | Runtime |
|---|---|---|---|
| Permutation suites (this dir) | `npm run test:e2e` | Exact-deal scenarios through the real handlers/engine/view; hidden-info invariants on every emitted state | ~45s |
| Fuzz | `npm run test:e2e:fuzz` (500 games) | Random decks/actions: no leaks, hangs, crashes; games terminate | ~2min |
| Simulated games (existing) | `npm test` | Socket-level scripted games against a spawned server | ~10s |
| UI playthrough (existing) | `npm run build && node test/ui-playthrough.js` | Real browser clicks, screenshots; needs puppeteer outside repo deps | minutes |

Filters: `node test/e2e/index.js --suite detectors --filter drained`,
`--list` to enumerate. `FUZZ_GAMES=n FUZZ_SEED=s` for fuzz sizing.
Note: the production deal and Vishvegas use crypto randomness, so a fuzz
seed reproduces deck selection + action choices, not the deal; failures
print the full seat dump needed to write an exact repro.

## Design

**Exact deals without production test hooks.** Permutations need "seat 3
is a villager Bodyguard". The production shuffle is crypto-random with
no seed, and a test-mode backdoor in the server was rejected (leak risk).
Instead `harness.js` joins real players through the real join handler,
applies real settings, assigns cards directly to room state (the same
fields `start` sets), and drives every action through the real `act`
handler with fake sockets. No production code is modified. The deal
itself is covered statistically: 300 full-deck deals through the real
`start` handler asserting every restriction.

**Invariants on every snapshot.** `invariants.js` clones and checks
every state the server emits, in every scenario and fuzz game: no other
player's allegiance/power/cards/readings, wolf flags/picks only for the
pack, votes and briber identity secret, gated `me.*` fields only for
eligible holders, spectator payload only for the dead, no secret actions
in the public log.

**Combinatorial strategy.** Full cross-product (~30 powers × 6
allegiances × target types × timing × modifiers) is infeasible and
mostly redundant. Coverage is: (1) exhaustive one-factor matrices where
the rule is a matrix (detectors × subject variants, parity paths,
drained × active powers, Vyshnanator × every copied power); (2) a
pairwise covering-array generator (`runner.pairwise`, property-tested)
for interaction factors; (3) targeted scenarios for known-risky pairs
(Witch×Tough Girl, Terrorist chains, copy×original-death); (4) seeded
fuzz for the long tail. The fuzz layer found KI-13/KI-14 in its first
500 games.

**Known issues are strict xfails.** A test with `{knownIssue: 'KI-n'}`
encodes desired behavior and must fail today; if it starts passing the
run fails (XPASS) until the marker and `KNOWN_ISSUES.md` are updated.
This keeps the issue list honest without blocking the suite.

## Coverage matrix

| Area | Covered | How |
|---|---|---|
| Detectors (Seer/Fox/Bear/Sooth/NightSooth) | ✅ matrix | 14 subject variants (all allegiances, Lycan, Vytlingwolf, Kamikaze, Cursed…); Fox trio positions + dead-seat wrap; Bear adjacency/silenced/drained/dead/not-selected |
| Every active power | ✅ | target types, self/repeat rejection, skip/pass, once-per-game, first-night rules (`powers.js`) |
| Drained × active powers | ✅ exhaustive | every post-Vampire power: no effect, no consumption, no reading; Cupid/Vyshnanator order fact; Piper charm unaffected |
| Silenced interactions | ✅ | nominate/second/vote blocked; bribe/cutthroat/vishvegas flagged KI-3; Bear; threshold exclusion |
| Deal restrictions | ✅ statistical | 300 full-deck deals; settings clamping; start validation matrix; join validation |
| Death chains | ✅ | Terrorist adjacency/chain/wrap, Hunter night-anonymous vs day-named + chain, lovers, Prince, Angel timing, Tough Girl×Witch/Bodyguard, Cursed, Shovdog timing/save, Diseased, Mason word, day total-deaths cap |
| Win conditions | ✅ matrix | every parity path + spent variants, Minion/Vytlingwolf counting, Piper timing, Tanner, lovers, White Wolf, Tough Girl lone |
| Voting | ✅ | strict majority, forced ballots, Raven/Bribe weights + anonymity, bribe timing/no-vote, nomination guards, ballot finality/secrecy |
| Night sequence/narration | ✅ | selected-only, dead/spent still called, passive never, first-night no-kill + pack confirm, Bodyguard skip |
| Vyshnanator | ✅ exhaustive copies | copies every power + powerless; both act; duplicate Bodyguard; copy-step hang KI-14 |
| Session | ✅ | reconnect token/name, stale socket, restart/end (KI-1/KI-2), spectator, play-by-play compaction, redeal flag reset (KI-4) |
| Client contracts | ✅ static | card/caption/illustration per role, vanilla naming incl. captions, toast triggers (KI-7) |
| UI clicks | ⚠️ existing playthrough | two scripted games, 84 checks, screenshots; not per-permutation |
| Narrator/sound toggles, tab reset, two-tap confirms | ⚠️ UI playthrough + KI-9/KI-10 | browser-only behaviors; source-contract xfails where honest |
| Disconnect stalls, lobby leave/kick | ❌ | known product gaps (AGENTS.md), not tested |
| Timing indistinguishability (dead-role pauses) | ❌ | pauses zeroed in harness; would need wall-clock assertions |

## Adding a scenario

```js
const { test } = require('../runner');
const { Game, seat, villagers } = require('../harness');

test('powers', 'bodyguard saves the seer', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'bodyguard'),
    seat('villager', 'seer'), ...villagers(3)]);
  await g.runNight({ wolfTarget: 'P3', targets: { bodyguard: 'P3', seer: 'P1' } });
  assert.ok(g.player('P3').alive);
  g.assertNoViolations(); // always: leak invariants for the whole scenario
});
```

`runNight(plan)` drives a full night with defaults; plan hooks:
`wolfTarget(s)`, `copyTarget`, `targets:{step: name|[a,b]}`,
`witch:'keep'|'save'|['kill',name]`, `whiteWolf`, `hunterTarget`,
`skipSilencer`, `waitNightSoothsayer`, `onStep(step,g)` for manual
control, `random:rng` for fuzz-style choices. `voteOut(target, yesNames)`
drives nomination→second→ballots. Exact starting phase via
`Game.create(seats, {phase:'day', nightNumber:1})`.
