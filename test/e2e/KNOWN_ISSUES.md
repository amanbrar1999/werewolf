# Known issues found by the permutation framework

Status as of 2026-12-12 evening: **all issues below are FIXED** per
Aman's rulings (PRs #84/#85 and the UI/rules PR). Entries kept as the
historical record; their tests now run as ordinary passing tests.
Remaining judgment calls are listed at the end.

Severity: **S1** game hangs/cannot proceed · **S2** wrong outcome or
leaked/stale state · **S3** UI/copy defect.

---

## S1 — game hangs

### KI-14 · Copied-power step hangs after the original holder dies
Found by fuzz (5/500 games). Night 1 Vyshnanator copies Raven; original
Raven later dies. The Raven step is still called (correct anti-leak), but
the engine's `someoneAwake` check counts the copy (`power === 'raven'`),
while the copy may only act at the Vyshnanator step — nobody can close
the Raven step. Applies to every copied active power (Seer, Bodyguard,
Witch, …) once the original is dead and the copy alive.
Repro test: `known-issues :: KI-14 …`. Likely fix direction (not applied):
awake = living holder who is not the copy, or let the copy close the step.

### KI-13 · Wolves-only endgames never end; targetless wolf night
Found by fuzz (21/500 games — the most frequent hang).
(a) Sole survivor is a Vytlingwolf: parity counts them as a villager
(0 effective wolves vs 1 "other" — themself) and `w !== 0` blocks the
village win, so play continues into a wolves step with no legal target
(self-picks are rejected).
(b) Two wolves remain and one is King Vraj (parity path, so no wolf win):
each can only pick the other, agreement is impossible, night hangs.
Rules question: lone Vytlingwolf = Werewolves win? Wolves-only with a
parity path = Werewolves win once no non-wolf remains?

### KI-8 · Drained Vyshnanator stalls the night (client)
Vyshnanator copies Seer night 1; Vampire drains them night 2. The client
remaps the step to the stolen power, but the drained-panel condition
compares `step === me.power` (stolen id ≠ `vyshnanator`), so the stolen
panel renders with dead clicks and no Done button. Server-side `done`
would work; the UI never offers it.

## S2 — wrong outcome / stale state

### KI-1 · Leader restart / end-game / Shyamster-reveal unreachable at night
The `act` handler's night branch swallows every action type during the
night phase, so `restart`, `endGame`, and `shyamsterReveal` (KI-12) sent
at night are silently ignored — despite leader actions being designed
for any phase. Host must wait for dawn to reset a stuck game (which,
combined with KI-13/KI-14/KI-8 hangs, can mean no recovery at all).

### KI-2 · Leader restart/end ignored while Hunter choice is pending
The pending-Hunter branch returns for every non-Hunter action, so the
leader cannot restart or end the game until the Hunter shoots.

### KI-3 · Silenced players can bribe / Cutthroat / spin Vishvegas
Silence blocks nominate/second/vote server-side, but `bribe`, `cutthroat`,
and `binibro` have no silenced check (the UI hides the bribe button, so
this needs a raw socket action or a stale client). Rules question: does
silence bar daytime powers and the bribe, or only speaking/voting? The
bribe is vote-adjacent, so it reads as a bug either way.

### KI-4 · Vishvegas/Binillionaire spent flags survive redeal
`binibroUsed`/`binillionaireUsed` are reset in neither `start` nor
`restart` (unlike witch/cutthroat). Same player dealt the power next
game: the spin panel / bribe button never appears. Reachable in normal
play: spin in game 1, leader resets, same seat dealt Vishvegas again.

### KI-5 · Failed start partially deals cards into the lobby
Deck with a villager-only power but no villager/mason seat: `start`
assigns allegiances and some powers, then errors. Phase stays lobby but
players' views now show dealt allegiances/powers, and a later successful
start reshuffles over the residue. Also reachable via lobby UI? The
lobby's canDeal check doesn't model villager-only eligibility, so yes:
e.g. 2 wolves + 2 tanners + 2 minions + Lycan in a 6-player lobby.

### KI-6 · Copied White Wolf sees an empty pack
A non-wolf Vyshnanator who copies White Wolf gets no `wolf` flags in
their view (flags are gated on werewolf allegiance), so the even-night
panel lists no targets — only Spare. They can never use the stolen kill.
Rules question: should the copy see the pack (leaks wolf identities to a
villager) or is Spare-only intended?

## S3 — UI / copy

### KI-7 · Toasts: repeated identical log lines never re-toast; pun names in vanilla mode
Toast diffing dedupes log lines by string inclusion, so the second
"No Bear growl was heard today." (and any repeated vote/silence line)
never toasts. Toast text also renders raw, so Vishvegas/King Vraj appear
in toasts while vanilla mode converts everywhere else.

### KI-9 · Two-tap arms never expire or reset (except leader actions)
Nomination/Cutthroat/Vishvegas/Mason-report arms persist across phase,
night, restart, and target death. Tap a nomination target once, host
calls night, next day one tap on the same player nominates with no
confirm. Same for a one-tap Vishvegas spin the next day.

### KI-10 · Dead host can't reach Leader actions from All-information
Both tab bars render, but the all-information branch wins over the
leader tab; Leader actions appears dead until switching back to Your
hand. Matters most exactly when the host is dead and the game is stuck.

### KI-11 · Lobby deck math omits masons in two places
Villager auto-count note and the over-deck warning sum
wolves+tanners+minions+piper without masons, so a deck pushed over the
seat count by masons shows "Werewolves must start outnumbered" instead
of the real problem. (canDeal itself counts masons correctly.)

### Minor observations (no test; verify before fixing)
- Narrator speech queue is never flushed on restart/end — stale prompts
  keep speaking into the next game; session narrator pref overrides the
  host-default in later games in the same tab.
- Vote tally display assumes the briber votes yes; a bribe-then-no ballot
  inflates the server denominator with no bonus, so displayed math is
  wrong for that ballot. Rules question: should a no-bribe inflate?
- Spectate/end cards show the Vyshnanator's stolen power as their card;
  the original Vyshnanator card is lost from the reveal.
- Day header copy still says "vote out up to two players" vs the
  total-deaths rule.
- `me.drained` stays set in the view through the following day (UI only
  reads it at the power's night step; a drained passive holder's client
  payload still carries it).
- Toast overlay is click-capturing for 6s at top-center, eating
  header/tab taps (the UI playthrough's retry loop is the symptom).

---

## Found by code audit + verified by exact tests (second batch)

### KI-18 · Pied Piper + one other player: night hangs (S1)
Piper + werewolf (or any one other) remain; parity exception keeps the
game going, nomination is impossible with 2 players, and at night the
Piper step requires charming two distinct others with no Done/skip path.
Host end/restart is the only rescue — and see KI-1 (unreachable at night).

### KI-15 · Terrorist doesn't explode when shot by Hunter or broken-hearted (S2)
Card says "dies by any means", but the Hunter-target and lover-partner
death branches queue only Hunter, not Terrorist. Adjacent questions:
explosion uses fixed seat neighbors (dead seat-neighbor shields the next
living player; Bear/Fox use nearest living), and Hunter choices resolve
before explosions/lover deaths in chain ordering.

### KI-16 · Vampire drain: copy overwrites, drained Witch acts server-side (S2)
Two Vampires (copy + original): single `drainedId` slot, second drain
overwrites the first — first target's power works despite being told it
won't. Bodyguard/Silencer/Raven were array-ified for copies; drain
wasn't. Drained Witch kill/save is accepted server-side (UI hides the
panel). Drained Piper charm also works — currently treated as intended
(allegiance, not power); confirm. Drain also can't block Cupid/
Vyshnanator (they act earlier) yet the message claims it will, and
draining passive/daytime powers blocks nothing except Bear. Rules
question: exactly what should drain stop?

### KI-17 · Vyshnanator can re-copy on later nights (S2)
Copying a powerless player (or skipping) night 1 leaves
`power='vyshnanator'`, so the copy picker works again night 2+ until
they hit a power. Card says first night only. Strictly stronger: lets
them wait for information before choosing.

### KI-19 · Sick wolves still wound the Tough Girl (S2)
Wolves eat Diseased, next night pick Tough Girl: kill correctly doesn't
land and Cursed correctly doesn't turn, but Tough Girl is wounded and
dies a night later from an attack that never happened.

### KI-20 · Silencer-copy death resurrects a cancelled silence (S2)
Copy silences X, original silences Y, original dies that night: dawn
cleanup removes the original's entry but stale `silencedId=Y` keeps Y
silenced too. Related question: repeat-target bans (Bodyguard/Silencer)
never expire — skip/drained nights don't reset "two nights in a row".

### KI-21 · Raven mark leaks at night; zero-yes elimination (S2/S3)
`ravenMark(s)` are sent to everyone ungated by phase, so the marked
player (and every payload) knows during the night, before the dawn
announcement; night deaths similarly broadcast before dawn. Math:
+2 bonus means 3 eligible voters all voting No still eliminates the
marked player (0+2 > 1.5); card says votes "count double" (+1 per yes)
while AGENTS.md says +2 bonus — specs disagree, confirm which.

### KI-22 · Win precedence: Piper beats Lovers; Knight parity path illusory (S2)
Lovers = Piper + villager, last two standing, villager charmed: code
checks Piper before Lovers, contradicting the stated lovers precedence.
Knight at parity: revenge fires dawn after the following night, but
parity checkWin at the Knight's death dawn ends the game first, so the
Knight exception only delays the loss; Witch save on the revenge night
silently deletes the sword instead of postponing it.

### KI-23 · Copies ignore allegiance restrictions (S2, rules question)
Werewolf copies Shyamster and learns the Tanner's identity. Villager
copies White Wolf: can kill wolves, and sole-survivor triggers "White
Wolf wins" instead of Villagers. Villager copies Vytlingwolf: distorts
parity both ways. Copy Cupid overwrites the original lovers pair.
Copying once-per-game powers grants a second charge (two Witch saves
possible) — consistent with "both act", confirm for Witch.

### More minor observations
- Restart/end during a narrator wake-pause can leak the stale night
  loop into the lobby (prompts broadcast, stale step in view) — gen
  guard is only checked after steps complete. (KI-1 family.)
- Two Binillionaires (copy + original) bribing the same vote: second
  overwrites first, first bribe consumed for nothing.
- First-night no-kill stops only the wolf kill: Witch can kill night 1,
  Angel can win off it. Confirm that's intended vs "information only".


## Remaining judgment calls (not guess-fixed)
- Repeat-target bans (Bodyguard/Silencer) never expire on skip/drained
  nights — "two nights in a row" still compares to the last actual pick.
- Bribe-then-no: denominator inflates by 2 with no yes bonus (ballot
  counts as three either way); display matches the server math.
- Copying once-per-game powers grants a second charge (consistent with
  both-act from night two; copy dormant on night one per Aman Dec 13);
  copy Cupid can overwrite the original lovers pair on night two.
- Drained Piper charm still works (allegiance, not a power).
- Narrator session pref still overrides host-default in later games in
  the same tab (queue is now flushed on lobby/over).
