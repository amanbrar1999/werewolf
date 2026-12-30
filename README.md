# Werewolf

A narrator-free, in-person Werewolf game. Everyone sits around the same table
and joins one lobby from their phones — the cards are dealt on screen, the
night prompts are spoken aloud — on the party leader's device by default, and any player can flip the Narrator toggle in the header to hear them too, which makes remote play work — and nobody has to sit out as
the moderator.

Every death also gets a story: after the dawn, vote, or daytime death
announcement, the narrator tells a short, usually ridiculous tale about
the fallen player ("Binil was walking to Nepal when Mount Everest fell
on them…"), and the story is written into the village log. The tales are
pure flavor — they never hint at how anyone actually died.

## Running it

```sh
npm install
npm run build
npm start
```

The client is React + Vite (`client/`); `npm run build` outputs to
`public/`, which the server serves. For client development with hot
reload, run `npm start` in one terminal and `npm run dev` in another.

The game is served at <http://localhost:3000> (set `PORT` to use a different
port). To play with phones on the same Wi-Fi network, open
`http://<your-computer's-LAN-IP>:3000` on each phone. There's also a
`render.yaml` for deploying to [Render](https://render.com) as a free web
service.

Game state lives in memory only, so restarting the server ends all active
lobbies.

## How to play

1. One player creates a lobby and shares the four-letter code. Everyone else
   joins with that code. You need at least four players.
2. The party leader builds the deck: how many Werewolf, Tanner, Minion, and Pied Piper allegiance
   cards (the rest are Villagers), and which power cards are in play. The
   leader can also arrange the seat order to match the circle around the
   table — some powers care about who sits beside whom.
3. Cards are dealt privately to each phone. Allegiance and power are separate
   cards, and a player may get no power at all.
4. **Night:** everyone closes their eyes. The leader's device speaks the
   prompts ("Werewolves, open your eyes…"). The werewolves must agree on one
   victim, then each power wakes in turn. Every role is called every night
   whether it's in the deck or not, so the prompts never leak who's alive.
5. **Day:** dawn announces who died (and whether the Bear growled). The
   village discusses, then nominates and seconds a player to face a vote.
   A strict majority of living, non-silenced players eliminates them. Up to
   two players can be voted out per day.
6. When the game ends, every card is revealed along with a full play-by-play
   of everything that happened.

### Watch on TV

Got a spare screen? Open **Watch on TV** on the home page (or bookmark
`?spectate=CODE` with your lobby code) on a TV, or AirPlay that tab to one.
The spectator screen joins with just the lobby code — no seat, no cards —
and shows only what the whole room already knows, in large type: the phase
and round, who's alive, the ready check, nominations, the defense and vote
(ballot count only, never the ballots), the public log, and the narrator's
last line. It can join in any phase and can never act. Its narrator toggle
defaults off so it doesn't double-speak with the party leader's device;
flip it on if the TV should do the talking instead.

### Winning

- **Villagers** win when no living werewolves remain.
- **Werewolves** win when they (plus any Minion) match or outnumber everyone else alive — unless the village still has a way to kill a wolf at parity, like a werewolf Village Idiot forced to vote yes or a living Hunter. A lone werewolf against a lone Bodyguard ends it on the spot.
- **Tanner** is a lone role who wins only by being voted out.
- **Minion** knows who the werewolves are (they don't know the Minion) and wins with them. The Seer reads the Minion as not a werewolf, and the Bear doesn't growl at them.
- **Pied Piper** (at most one) charms two players each night (they learn of it at dawn, not during the night) and wins alone once every other living player is charmed.

## Power cards

Most powers can land on any allegiance — a Werewolf or Tanner can hold them
too. The exceptions are noted.

| Power | What it does |
| --- | --- |
| **Distractor** | Villager only. Called first each night: distract one player (never the same twice in a row). If they use a targeted night action tonight, it affects you instead — and they aren't told. The wolf pack kill, the White Wolf hunt, and Cupid's lovers cannot be distracted. |
| **Silversmith** | Villager only. Night one, give another player a silver bullet; they learn of it at dawn (not that night) and may shoot one player from the next night on — called last every night, one shot ever, anonymous — or hold. A distracted holder's shot lands on the Distractor. |
| **Village Drunk** | Villager only. May only gesture and make noises during the day; if the leader reports they talked, they die the following night. |
| **Cupid** | First night only: choose two lovers, yourself included. The lovers learn who each other are. If one lover dies, the other dies of a broken heart. If the lovers are the last two players standing, they win together, whatever their allegiances — even a Werewolf and a Villager. |
| **Seer** | Each night, check one player and learn only whether they're a werewolf. |
| **Seedhir** (Double Seer) | Each night, check two other players and learn whether each is a werewolf — but exactly one of the two readings is incorrect, and you don't know which. |
| **Soothsayer** | First night only: pick two players and learn whether they're on the same side — werewolf or not werewolf (Tanner, Minion, and Pied Piper count as not werewolf). |
| **Mentalist** | Once per game, on any night you choose: pick two players and learn whether they're on the same side — werewolf or not werewolf. Like the Soothsayer, but you choose the night. |
| **Masons** | Villager-only, always dealt as a pair. The two Masons learn each other's identity on the first night. Nobody may say "Mason" out loud: self-report with the button if you do — a Mason saying it kills both Masons, anyone else dies alone. |
| **Fox** | Each night, learn if a player or either living neighbor is a werewolf. If none of them is, the power is spent. |
| **Bodyguard** | Each night, protect one player from the werewolves — yourself included, but never the same person two nights in a row. If the wolves pick your protected player, they survive the night. |
| **Witch** | One potion per game: kill one player at night, or save everyone from that night's deaths. |
| **Silencer** | Each night, silence one player: they can't speak, nominate, second, or vote the next day. |
| **Hunter** | When you die, for any reason, take one living player with you. |
| **Cutthroat** | Once per game, kill a player in an adjacent seat — during the night, discussion, or a vote. |
| **Tough Girl** | Survives the first werewolf attack, then dies at dawn after the following night. |
| **Bear** | Passive. At dawn the Bear growls if a living werewolf sits beside them. "Beside" is judged at daybreak, after the night's deaths — the circle of living players closes up over empty seats. |
| **Diseased** | Never dealt to a werewolf. If the werewolves kill you, they are too sick to kill anyone the following night. |
| **Angel** | Win alone if you die during the first night or first day. After that, win with your allegiance. |
| **Raven** | Each night, mark a player. Votes against them count double the next day, and the mark is public. |
| **Cursed** | Villager only. If the werewolves attack you, you turn into a werewolf instead of dying. |
| **Prince Naman** (Prince) | The first time the village votes you out, you survive and are publicly revealed. The second time, you die. |
| **Prince that was Promised** | Like Prince Naman — but when you survive that first vote, your allegiance is publicly revealed too. Nothing is revealed before then. The second time, you die. |
| **Lycan** | Villager only. The Seer reads you as a werewolf, the Bear growls at you, and the Fox smells wolf on you — but you're a villager. |
| **Pacifist** | Always votes no to eliminate the nominated player. Can land on any allegiance. |
| **Village Idiot** | Always votes yes to eliminate the nominated player. Can land on any allegiance. |
| **Knight with the Rusty Sword** | If the werewolves kill you, the nearest werewolf beside you dies at dawn after the following night. |
| **White Wolf** | Werewolf only. Every second night, may kill another werewolf. Wins alone as the last player standing. |
| **Kamikaze Wolf** | Werewolf-only. If the Seer checks them, both die that night. |
| **Medium** | Villager only. Each night the dead may signal you one gesture (👉 👍 👎 🐺 ⚠️ ❤️ 🤷) and point at a living player. You see who signaled what, live and in your hand history — but you cannot reply. |
| **Guardian Angel** | Villager only. Secretly assigned a random other villager-side ward at the deal. One automatic heal negates the ward's first death from any cause (only the ward is saved). If the ward is alive at the end, the Guardian Angel additionally wins, even if dead; a draw grants no Guardian win. |

## Development

```sh
npm test
```

The tests simulate full multiplayer games over socket.io — win conditions,
reconnects, turn validation, hidden-information leaks, and every power.

`test/ui-playthrough.js` is a scripted end-to-end UI playthrough: it drives
the built client in a real browser (one context per player) through two
games covering the lobby, every active night step, voting, and the end
screen, screenshotting each major step. Run `npm run build` first, then
`node test/ui-playthrough.js`. It needs puppeteer, which is deliberately
not a repo dependency — see the header comment for how it is resolved.

The server (`server.js` + `server/`, Express + socket.io) is authoritative:
it owns the lobby, roles, phases, and votes, and each client (React, in
`client/`) only receives the state that player is allowed to know. New
powers go in the `POWERS` registry in `server/powers.js`. See `AGENTS.md`
for the full design notes.

## Credits

The great horned owl hoots in the nightfall sound effect
(`client/public/sfx/night.flac` / `night.mp3`) are adapted from
[XC450919](https://xeno-canto.org/450919), a Great Horned Owl recording by
Michael & Katie LaTour, via Wikimedia Commons, licensed under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The adapted
nightfall sound files are likewise licensed under CC BY-SA 4.0.
