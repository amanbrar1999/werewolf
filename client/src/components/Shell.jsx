import { roleInfo } from '../lib/cards.js';
import { isSingle, builderSide } from '../lib/roles.js';
import { SoundSettings } from './SoundSettings.jsx';

function RoleReference({ g }) {
  const { S } = g;
  const count = S.players.length;
  const wolves = Number(S.settings.werewolves || 0);
  const tanners = Number(S.settings.tanners || 0);
  const minions = Number(S.settings.minions || 0);
  const piedpiper = Number(S.settings.piedpiper || 0);
  const masons = Number(S.settings.masons || 0);
  const villagers = Math.max(0, count - wolves - tanners - minions - piedpiper - masons);
  const selected = S.powers.filter(power => S.settings.powers[power.id]);
  const rows = [['Werewolf', wolves], ['Villager', villagers], ['Tanner', tanners],
    ['Minion', minions], ['Pied Piper', piedpiper], ['Mason', masons]];
  const single = isSingle(S);
  const roles = S.settings.roles || {};
  const explicit = Object.values(roles).reduce((sum, n) => sum + Number(n || 0), 0);
  const roleRows = single ? [
    ...['werewolf', 'tanner', 'minion', 'piedpiper', 'mason']
      .filter(id => roles[id]).map(id => [g.roleName(id), roles[id]]),
    ...(count - explicit > 0 ? [[g.roleName('villager'), count - explicit]] : []),
    ...selected.map(power => [
      `${g.roleName(power.id)} (${builderSide(power.id, S.settings.roleSides) === 'werewolf' ? 'Werewolf' : 'Villager'} side)`, 1]),
  ] : [];
  return (
    <details className="role-reference">
      <summary>Roles &amp; rules</summary>
      <div className="role-drawer">
        {single ? (<>
          <h3>Role cards · {count} total</h3>
          <div className="role-counts">
            {roleRows.map(([name, n]) => (
              <div className="role-count-row" key={name}><span>{name}</span><strong>{n}</strong></div>
            ))}
          </div>
          <div className="rule-line" />
          <h3>Special roles · {selected.length} total</h3>
          {selected.length ? (
            <div className="role-entry-list">
              {selected.map(power => (
                <div className="role-entry" key={power.id}>
                  <strong>{g.roleName(power.id)} ({builderSide(power.id, S.settings.roleSides) === 'werewolf' ? 'Werewolf' : 'Villager'} side)</strong>
                  <small>{g.vanillaText(roleInfo[power.id]?.caption || '')}</small>
                </div>
              ))}
            </div>
          ) : <p className="footnote">No special roles selected.</p>}
        </>) : (<>
        <h3>Allegiance cards · {count} total</h3>
        <div className="role-counts">
          {rows.map(([name, n]) => (
            <div className="role-count-row" key={name}><span>{name}</span><strong>{n}</strong></div>
          ))}
        </div>
        <div className="rule-line" />
        <h3>Power cards · {selected.length} total</h3>
        {selected.length ? (
          <div className="role-entry-list">
            {selected.map(power => (
              <div className="role-entry" key={power.id}>
                <strong>{g.roleName(power.id)}</strong>
                <small>{g.vanillaText(roleInfo[power.id]?.caption || '')}</small>
              </div>
            ))}
          </div>
        ) : <p className="footnote">No powers selected.</p>}
        </>)}

        <div className="rule-line" />
        <h3>Edge-case rules</h3>
        <div className="role-entry-list">
          {[
            ...(single ? [['Single role cards', 'One unified role card per player: the role name plus its side color (red werewolf, blue villager, beige Tanner, purple Minion). Any-side roles sit on the side the leader chose in setup; Tanner, Minion, Pied Piper, and Masons hold no extra power. Draft mode drafts whole role cards in one pass, and only plain Werewolf cards can start asleep. Conversions still work: an Alpha-turned player becomes a plain Werewolf, a turned Cursed keeps the Cursed name on the werewolf side, and a ' + g.roleName('vyshnanator') + ' copy shows the copied role on their own side.']] : []),
            ['Win precedence', 'If everyone dies, it is a draw — no faction wins, even if the same chain would have triggered another win. Angel (first round) and Tanner (voted out) win on the spot. Last-two Lovers beat the Pied Piper. Piper wins when everyone else living is charmed. Wolves-only left standing is a Werewolves win, even a lone ' + g.roleName('vytlingwolf') + '.'],
            ['Two deaths a day', 'The limit caps total deaths, not just votes. A chain (' + g.roleName('terrorist') + ' explosion, Hunter, lover) may exceed two and completes — then night falls and no more deaths are allowed that day.'],
            ['Parity', 'Werewolves win at parity unless the village can still kill a wolf: wolf-side ' + g.roleName('villageidiot') + ', Tanner/Piper wildcard, or a village Hunter, unused Cutthroat/Witch, ' + g.roleName('knight') + ' (or its pending revenge), Silencer, or Raven.'],
            ['Cutthroat mid-vote', 'The Cutthroat strikes their nearest living neighbour on either side — dead seats are skipped, so the kill transfers to the new neighbour when the old one dies. They may strike during discussion, a defense, or an active vote. The defense/vote continues without the dead: their ballots (forced ballots and a dead briber\'s bribe included) are removed and the majority recomputes over living, non-silenced voters; if everyone left has voted, the vote resolves at once. If the vote target dies, the vote is cancelled back to discussion. A dead nominator/seconder does not cancel it. The kill counts toward the two-deaths-a-day cap, chains included.'],
            ['Silence', 'A silenced player cannot speak, nominate, second, vote, bribe, or use daytime powers (Cutthroat, ' + g.roleName('binibro') + ').'],
            ['Distractor', 'Called first each night, before the wolves. The distracted player\'s targeted night action lands on the Distractor instead — Seer/Fox/Soothsayer readings, Bodyguard, Silencer, Raven, Vampire drain, Witch kill, Piper charm, even a ' + g.roleName('vyshnanator') + ' copy — and the actor is not told (readings name who they chose, but describe the Distractor). Never the same person twice in a row. Exceptions: the wolf pack kill, the White Wolf hunt, and Cupid\'s lovers cannot be distracted; neither can the Witch\'s save, daytime powers, or the Hunter\'s shot.'],
            ['Drain', 'Each Vampire drains one player; two Vampires can drain two. A drained power does not work that night — including the Witch — and the Vampire does not learn what they drained, or even whether there was a power. The Piper\'s charm is an allegiance, not a power, and still works. A drained ' + g.roleName('vytlingwolf') + ' loses their camouflage for the night: every detector reads them as a werewolf.'],
            [g.roleName('seedhir'), 'Checks two other living players each night and is told whether each is a werewolf — exactly one of the two readings is incorrect, and the ' + g.roleName('seedhir') + ' does not know which. Readings are binary like the Seer (Lycan reads werewolf, ' + g.roleName('vytlingwolf') + ' reads not unless drained that night), targets may repeat across nights, and checking a Kamikaze Wolf does not trigger it — only a Seer check does. With fewer than two other living players there is no reading, but the step is still called.'],
            [g.roleName('vyshnanator'), 'Copies one power on night one only, respecting allegiance restrictions — a restricted power will not take hold. The copy is dormant on the copy night (and the following day): it wakes on night two, and from then on both the copy and the original act each night. A copied first-night-only power (Cupid, Soothsayer, Silversmith) gets its one shot on night two instead — a copied Cupid\'s lovers replace the original pair. The narrator only ever calls ' + g.roleName('vyshnanator') + ', with the same line every night ("choose someone to copy or use your ability"), so the table cannot tell copying from using the stolen power.'],
            ['Raven mark', 'Hidden until dawn. Yes votes against the marked player count double (true double, not +2). A bribed ballot counts as three votes; the display shows the weight, never who bribed.'],
            ['Pied Piper', 'Charms two a night (one if only one other player remains) and never receives an additional power card. Charmed players are told at dawn, not during the night (re-charms included). Piper + one uncharmed villager goes to night; Piper + one wolf is a Werewolves win.'],
            ['Alpha Wolf', 'Werewolf-only, wakes with the pack — no separate call. Once per game the Alpha privately arms a conversion during the pack step (only the Alpha sees the toggle): that night\'s victim becomes a werewolf instead of dying, loses their old power, learns at dawn, and wakes with the pack from the next night. Bodyguard protection or the Witch\'s blanket save stops the conversion and still spends it; a Vampire drain on the Alpha blocks it and the pack kill lands normally; sick wolves (Diseased) never reach the victim, so the power is kept. The Guardian Angel heal negates deaths, not conversions.'],
            ['Deck balance & automatic mode', 'Every card has a balance weight: positive favors the village, negative favors the werewolves, and a deck summing near zero is balanced. Because everyone holds an allegiance card AND a power card, a power\'s weight depends on which side it lands on — a Seer dealt to a werewolf helps the pack — so the lobby shows each power\'s villager-side / wolf-side weights (a dash for a side it cannot land on), and the deck\'s net total uses the expected value over the allegiances it could be dealt to. The leader can tap "Automatic: build a balanced deck" to have a near-zero deck built for the current table size, reroll it, tweak it by hand, or deal it as-is.'],
            ['Sleeping wolves', 'The leader may set some werewolves to start asleep: they see a Villager card, hold powers dealt as a villager (never a wolf-only power), and do not know what they are. One random living sleeping wolf wakes silently at the start of each night and joins the pack that night — no narrator line, so nobody can tell who or how many remain asleep. The pack only ever sees awake wolves and may even target a sleeping one; the Minion knows the whole pack, sleeping included. Detectors (Seer, Fox, Bear, Soothsayer) read a sleeping wolf as a werewolf, and sleeping wolves count toward parity and must be eliminated for a village win. The pack kills only once someone is awake. A sleeping wolf keeps their power after waking; being publicly revealed by the Prince that was Promised wakes them on the spot.'],
            ['Draft mode', 'Optional lobby setting: instead of a shuffled deal, players draft allegiance, power, or both (two passes, allegiance first). Picks are sequential in a random order nobody is shown; on your turn you privately choose from 3 cards drawn from the remaining pool, with 10 seconds before one is auto-selected. Offers and picks are never shown to anyone else, and cards stay hidden until the reveal. Power offers respect allegiance restrictions and always keep the remaining deck dealable; the Pied Piper still receives no power. Deck composition is unchanged, so the balance meter stands.'],
            ['Pack chat', 'While the werewolves are awake, living werewolves can send each other emoji-only messages from their pack panel. The Minion is not in the chat, nobody else ever sees it during play, and it clears each night.'],
            ['First night', 'Werewolves recognize their pack and do not kill (unless the lobby toggle allows it). The Witch may still kill on night one.'],
            ['Detectors', 'Every check is binary: werewolf or not. Lycan reads as werewolf; ' + g.roleName('vytlingwolf') + ', Minion, Tanner, Piper, and Masons read as not — except a ' + g.roleName('vytlingwolf') + ' drained by a Vampire that night, who reads as a werewolf.'],
            ['Masons', 'You cannot claim to be a Mason. Nobody may say "Mason" out loud during the day or a vote — the party leader reports whoever does. A Mason who says it dooms all Masons; anyone else dies alone.'],
            [g.roleName('prince'), 'Survives the first vote that would eliminate them, publicly revealed, and the elimination slot is spent; the second successful vote eliminates them. Exception: a Tanner holding ' + g.roleName('prince') + ' does not survive — the first vote-out eliminates them and the Tanner wins immediately.'],
            ['Prince that was Promised', 'Identical to ' + g.roleName('prince') + ' until the first vote that would eliminate them: they survive, and both the power and their allegiance are publicly revealed (' + g.roleName('prince') + ' reveals only the power). Nothing is public before that survival. The second successful vote eliminates them. Exception: a Tanner holding Prince that was Promised does not survive — the first vote-out eliminates them and the Tanner wins immediately.'],
            ['Medium', 'Villager-only. Each night the Medium is called (alive or dead, so timing leaks nothing) and every dead player may signal one gesture (👉 👍 👎 🐺 ⚠️ ❤️ 🤷), optionally pointing at a living player, revisable until the step ends. The Medium sees each signal live with the dead player\'s name and keeps the history in their hand; there is no reply. A drained Medium receives nothing that night. The dead panel appears only during the Medium step.'],
            ['Guardian Angel', 'Villager-only. Secretly assigned a random other Villager/Mason ward at the deal. One automatic heal negates the ward\'s first death from any cause (vote, night kill, explosion, Hunter, broken heart) — only the ward is saved, the rest of a chain still dies, and the public line never names the Guardian. The heal works even if the Guardian is dead. If the ward is alive at game end, the Guardian additionally wins whatever faction won, even if dead; a draw grants no Guardian win.'],
            ['Silversmith', 'Villager only. Night one, another player (never the Silversmith) receives the silver bullet; they are told at dawn, not that night, and cannot shoot until the next night. The holder is not called on night one (the bullet cannot fire yet); from night two they are called last, after the Pied Piper, and may shoot one other living player or hold — one shot ever, anonymous at dawn. A drained holder cannot shoot that night (bullet unspent); the Witch\'s blanket save stops the shot but the bullet is spent; Bodyguard protection does not. If the holder dies, the bullet is lost, but a holder the wolves target still shoots that night. A drained Silversmith on night one gives no bullet. A ' + g.roleName('vyshnanator') + ' copy gives a second bullet on night two.'],
            ['Village Drunk', 'Villager-only. The Drunk may only gesture and make noises during the day — no talking. The party leader reports whoever talked (Leader actions, two taps): if that player is the Village Drunk, they die the following night, announced at dawn; a report on anyone else does nothing, and the report itself never reveals who the Drunk is. The Witch save and the Bodyguard do not prevent the penalty.'],
            ['Death stories', 'For every death in the night — whatever caused it — the narrator tells a short, usually ridiculous tale about the fallen player after the dawn announcement, and it is written into the village log. Daytime deaths (votes, daytime kills) get no story. The stories are pure flavor — they never hint at what caused the death or what card anyone held.'],
            ['Leader recovery', 'The party leader can restart or end the game in any phase, even mid-night.'],
            ['Watch on TV', 'Anyone with the lobby code can open the public spectator screen (home page or ?spectate=CODE) in any phase. It has no seat and no cards and only ever shows what the whole room knows — never a card, a ballot, or who bribed.'],
          ].map(([title, text]) => (
            <div className="role-entry" key={title}>
              <strong>{title}</strong><small>{text}</small>
            </div>
          ))}
        </div>
        <p className="footnote">This shows the deck composition, not who holds each card. Player cards stay private until the game ends.</p>
      </div>
    </details>
  );
}

export function Shell({ g, code, children }) {
  const { S } = g;
  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={e => { e.preventDefault(); if (!S) g.goHome(); }}>
          <span className="brand-mark" aria-hidden="true">☾</span>
          <span><span className="brand-title">Werewolf</span><br />
            <span className="brand-subtitle">A village after dark</span></span>
        </a>
        {code && S ? <RoleReference g={g} /> : null}
        {S ? (
          <>
            <SoundSettings g={g} />
            {g.wakeLockActive ? (
              <span className="wake-chip" role="status"
                title="Screen wake lock held — this phone won't sleep during the game"
                aria-label="Screen will stay awake during the game">☀ awake</span>
            ) : null}
          </>
        ) : null}
        {code
          ? <div className="room-chip"><span>Lobby</span><strong>{code}</strong></div>
          : <span className="room-chip">Gather your village</span>}
      </header>
      <div className="main">{children}</div>
    </div>
  );
}
