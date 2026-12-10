# Werewolf project guide

## Product design

- This is a narrator-free, in-person Werewolf game. Players sit together and join the same lobby from their phones.
- The server is authoritative. It owns the lobby, roles, game phases, votes, and win checks; clients receive only the state each player is allowed to know.
- The party leader configures allegiance counts and which powers are in the deck. Remaining allegiance cards are villagers. Players may receive no power card.
- Players have numbered seats in a circular order. The leader can arrange that order in the lobby to match the people around the table; the order locks when the game starts.
- At night, living werewolves must agree on one victim, including on the first night. The leader's device speaks the close/open-your-eyes prompts.
- A Seer checks one player each night and learns only whether that player is a werewolf. The Seer acts on a night they are killed, and the Seer prompt still happens after the Seer has died so the table cannot infer their status.
- Masons is a paired power: enabling it adds exactly two Masons cards. Both are guaranteed to have Villager allegiance and learn each other's identity during the first night only.
- Bear is a passive power card. At dawn, a living Bear holder causes a public growl if either immediately adjacent seat in the circular order is occupied by a living werewolf. The Bear does not take an action or wake during the night.
- During the day, one living player nominates another living player and a different living player seconds the nomination. A vote follows.
- A majority is strictly more than half of all living players, including the nominee. A passed vote eliminates its target.
- The Tanner is a lone role and wins only when eliminated by a vote.
- Werewolves win when living werewolves equal or outnumber all other living players. Villagers win when no living werewolves remain.
- Each player sees their own allegiance and power cards face-up on their phone as soon as the deck is dealt. Other players' cards remain private until the game ends.
- New powers may be added to the `POWERS` registry in `server.js`; powers that change kills or votes will need lifecycle hooks before they are implemented.

## Development

- Run `npm install` to install dependencies and `npm start` to serve the game at `http://localhost:3000`.
- Run `npm test` for simulated multiplayer games covering win conditions, reconnect behavior, turn validation, vote privacy, hidden information, Bear seat detection, and Mason pairing.
- Game state is currently held in memory. A process restart ends all active lobbies.
- Known follow-up gaps: closing a tab can lose a seat if its session token is unavailable; a disconnected player can stall play; there is no lobby leave or kick action; and future powers that modify kills or votes need hooks.
