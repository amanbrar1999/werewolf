# Werewolf project guide

## Code layout

- `server.js` — bootstrap only (express, socket.io, wiring).
- `server/powers.js` — every power definition: night order, prompts, act logic. Add new powers here.
- `server/engine.js` — night sequence, deaths, votes, win checks.
- `server/handlers.js` — socket join/reconnect and player actions.
- `server/view.js` — per-player private state; the only place state leaves the server.
- `server/log.js` — end-game play-by-play recording. `server/util.js` — shared helpers and prompt pauses.
- `public/index.html` — shell. `public/styles.css` — all styling. `public/cards.js` — card names, captions, artwork. `public/audio.js` — synthesized sound effects. `public/app.js` — client rendering and actions.
- Sound effects only ever mark public events (night/dawn, bear growl, vote start/result, Prince reveal, each victory type) and are broadcast to everyone; each device toggles them independently. Never emit a sound tied to hidden information.

## Product design

- This is a narrator-free, in-person Werewolf game. Players sit together and join the same lobby from their phones.
- Mobile phones are the primary interface. Keep layouts readable and usable at 320px width: no horizontal page overflow, comfortable tap targets, safe-area padding, and cards that remain legible on small screens.
- The server is authoritative. It owns the lobby, roles, game phases, votes, and win checks; clients receive only the state each player is allowed to know.
- The party leader configures allegiance counts and which powers are in the deck. Remaining allegiance cards are villagers. Players may receive no power card.
- Players have numbered seats in a circular order. The leader can arrange that order in the lobby to match the people around the table; the order locks when the game starts.
- The product title is “Werewolf.” Allegiance cards use red for Werewolf, blue for Villager, beige for Tanner, and purple for Minion.
- At night, living werewolves must agree on one victim, including on the first night. Narrator prompts (close/open your eyes, dawn announcements) are broadcast to every player; each device has a Narrator toggle in the header, on by default for the leader and off for everyone else; a manual toggle is remembered for that tab/session only, so hosting an earlier game never turns narration on for a later non-leader seat. Remote players can turn it on to follow by ear.
- A Seer checks one player each night and learns only whether that player is a werewolf. The Seer acts on a night they are killed, and the Seer prompt still happens after the Seer has died so the table cannot infer their status.
- Private Seer and Soothsayer readings are retained in the owner's reading history and remain visible on that player's screen throughout the game, including after elimination. No other player receives this history.
- The Diseased is a passive power that is never dealt to a werewolf (any other allegiance is fine). If the werewolves kill the Diseased, they are too sick to kill anyone the following night; their pick that night simply does not land. Other night deaths still happen.
- The Angel is a passive power that can land on any allegiance. If the Angel dies during the first night or first day, by any cause, they win alone immediately. After the first round they win with their allegiance.
- The Raven wakes each night and marks another player. The mark is public at dawn, and votes against the marked player count double that day (a +2 bonus toward the strict-majority threshold). The mark clears the following night.
- The Cursed is a villager-only passive power. If the werewolves attack the Cursed and the kill is not prevented by the Bodyguard or the Witch's save, the Cursed becomes a werewolf instead of dying; the pack sees them as a wolf from then on and they win with the werewolves. Dawn reports no death from the attack.
- The Pied Piper is an allegiance card (at most one in the deck), not a power; the leader sets it in the deck builder and the Piper may also hold a power card. The Pied Piper wakes each night and charms two other living players. Charmed players learn they are charmed. If the Pied Piper is alive and every other living player is charmed, the Pied Piper wins alone; this is checked at dawn and after votes, ahead of the Villager and Werewolf wins.
- The Prince is a passive power that can land on any allegiance. The first time a vote would eliminate them, they survive, are publicly revealed as the Prince, and the elimination slot is spent. The second successful vote eliminates them normally.
- The Lycan is a villager-only passive power. The Lycan is a Villager, but the Seer reads them as a werewolf, the Bear growls when they are beside it, and the Fox's trio check smells wolf on them. The Soothsayer groups them with the werewolves, matching the Seer.
- The Village Idiot is a passive power that can land on any allegiance. Their ballot in every elimination vote is always yes, whatever their client sends. The Pacifist is the mirror: their ballot is always no. Being silenced still skips either ballot entirely.
- The Knight with the Rusty Sword is passive. If the werewolves kill the Knight (not prevented by the Bodyguard or the Witch's save), the nearest living werewolf beside the Knight in the seat circle dies at dawn after the following night. Death by any other cause triggers nothing.
- The White Wolf is a werewolf-only power. On every second night (nights 2, 4, ...) they may kill another werewolf, or spare the pack. If the White Wolf is the last player standing, they win alone; a normal werewolf outnumber win is still a Werewolves win.
- The Fox wakes each night and chooses a player, learning whether that player or either of their nearest living neighbors is a werewolf. If none of the three is a werewolf, the Fox's power is spent for the rest of the game.
- Cupid acts on the first night only, choosing two lovers (Cupid may choose themselves). Lovers learn each other's identity. If one lover dies, the other dies too, whatever the cause. If the lovers are the last two players standing, they win together regardless of allegiance; this takes precedence over the other win conditions.
- A Soothsayer acts on the first night only, choosing two other players and learning whether they share an allegiance. Tanner counts as Villager for this check.
- A Witch may use one potion per game: kill one player that night, or blanket-save everyone from all deaths that night. The Witch may keep the potion unused.
- A Bodyguard chooses one player each night to protect from the werewolves, and may protect themselves, but never the same person two nights in a row. If the werewolves pick that player, they do not die from the attack that night (and a protected Tough Girl is not wounded). Protection does not stop other causes of death.
- A Silencer chooses one player each night. That player cannot speak, nominate, second, or vote during the following day and is excluded from the majority threshold.
- A Hunter chooses one living player to take with them whenever they die, regardless of the cause. Hunter deaths can trigger another Hunter choice.
- Tough Girl survives the first wolf attack and dies at dawn after the following night. A Witch's blanket save can prevent that night's deaths. If exactly one Werewolf and one Villager-aligned Tough Girl remain, Villagers win.
- Kamikaze Wolf is dealt only to a Werewolf. If the Seer checks them, both die that night.
- A Cutthroat may once per game kill one living player in either adjacent seat, at any point during the night, discussion, or vote. The kill interrupts an active nomination or vote. A Cutthroat kill is not a vote elimination.
- Masons is a paired power: enabling it adds exactly two Masons cards. Both are guaranteed to have Villager allegiance and learn each other's identity during the first night only. Nobody may say the word "Mason" out loud: during day or vote, any player can self-report with the "I said Mason" button (with a confirm step). If a Mason reports, both living Masons die; anyone else dies alone. These deaths count toward the two-deaths-per-day limit, so reaching two brings on the night.
- The lobby groups powers by allegiance restriction: Masons is Villager-only, Kamikaze Wolf is Werewolf-only, and all other powers may be dealt to either side or to a Tanner.
- Bear is a passive power card. At dawn, everyone sees either a growl (if a living Bear has a living werewolf beside them) or a quiet signal. Beside is judged on the daybreak state, after that night's deaths: the circle of living players closes up over empty seats, so the Bear's neighbors are the nearest living players on either side. A dead or absent Bear never growls; the quiet signal must not reveal whether the Bear is dead or in play. The Bear does not take an action or wake during the night.
- Only powers selected during setup are narrated at night; unselected roles are never called, and passive powers have no prompt. A selected power is still called every night after its holder dies (with a short randomized pause), so the prompt sequence never leaks who is gone. First-night-only powers are only prompted on the first night.
- During the day, one living player nominates another living player and a different living player seconds the nomination. A vote follows. Up to two passed votes can eliminate players per day; after the second elimination, night begins. Failed votes do not count toward that limit.
- A majority is strictly more than half of the living players who are not silenced. The nominee counts if they are eligible to vote. A passed vote eliminates its target.
- The Tanner is a lone role and wins only when eliminated by a vote.
- The Minion is an allegiance card, not a power. The leader sets how many Minion cards are in the deck; a Minion may also hold a power card. The Minion knows who the werewolves are from the deal; the werewolves do not know the Minion, and may kill them at night by mistake. The Minion wins with the werewolves and counts on their side when checking whether the werewolves outnumber everyone else. Every detector is binary — werewolf or not: the Seer reads the Minion as not a werewolf, the Bear does not growl at them, and the Soothsayer groups them with the villagers. Villagers still win by eliminating every werewolf, Minion alive or not.
- Werewolves win when living werewolves (plus any living Minions) strictly outnumber all other living players. Merely matching them does not end the game: at parity the village may still carry an elimination vote, for example when a werewolf holds the Village Idiot power and must vote yes, or a Tanner would rather hang a wolf. Villagers win when no living werewolves remain.
- Each player sees their own allegiance and power cards face-up on their phone as soon as the deck is dealt. Other players' cards remain private until the game ends.
- At game end, everyone receives the full final card roster and a chronological play-by-play. It includes night calls and actions, Bear signals, nominations, seconders, individual ballots, eliminations, power-triggered kills, and the winner. Keep the log server-side during play; reveal it only with the end-game summary. Spoken table discussion is not recorded.
- New powers may be added to the `POWERS` registry in `server.js`; powers that change kills or votes will need lifecycle hooks before they are implemented.

## Development

- Run `npm install` to install dependencies and `npm start` to serve the game at `http://localhost:3000`.
- Run `npm test` for simulated multiplayer games covering win conditions, reconnect behavior, turn validation, vote privacy, hidden information, the end-game play-by-play reveal, Bear seat detection, Minion allegiance and parity, Cupid lovers, Fox sniff, White Wolf, Knight revenge, Village Idiot and Pacifist votes, Lycan readings, Prince vote survival, Pied Piper charm win, Cursed turning, Raven mark, Angel first-round win, Diseased sick wolves, Mason pairing and forbidden-word deaths, Tough Girl timing and parity, Kamikaze Wolf dealing and Seer interaction, Bodyguard protection, the other powers, and two vote eliminations.
- Game state is currently held in memory. A process restart ends all active lobbies.
- Reconnecting: a player who closes their tab rejoins by entering the same lobby code and the same name (case-insensitive), which reattaches them to their seat and cards even mid-game; the session token also restores them automatically on reload. Anyone with the code and a player's name can reclaim that seat, which is acceptable for a party game.
- Known follow-up gaps: a disconnected player can stall play; there is no lobby leave or kick action; and future powers that modify kills or votes need hooks.
