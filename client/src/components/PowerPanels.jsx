import { Choice, Notice } from './primitives.jsx';

// Daytime once-per-game power panels shown above the game actions.
export function CutthroatPanel({ g }) {
  const { S } = g;
  const { me, phase, step } = S;
  if (!me.alive || me.power !== 'cutthroat' || me.cutthroatUsed ||
      !['day', 'vote'].includes(phase) || step === 'hunter') return null;
  // Nearest living neighbour each side — dead seats are skipped, so the
  // kill transfers to the new neighbour when the old one dies.
  const seats = [...S.players].filter(p => p.alive).sort((a, b) => a.seat - b.seat);
  const index = seats.findIndex(p => p.id === me.id);
  const adjacentIds = index < 0 || seats.length < 2 ? [] : [...new Set([
    seats[(index - 1 + seats.length) % seats.length].id,
    seats[(index + 1) % seats.length].id,
  ])];
  const targets = S.players.filter(p => p.alive && adjacentIds.includes(p.id));
  return (
    <section className="panel">
      <p className="eyebrow">Cutthroat · once per game</p><h3>Strike at an adjacent seat</h3>
      <p className="lede">Strike your nearest living neighbour on either side — dead seats are skipped, so a new neighbour becomes targetable when the old one dies. You may use this during discussion, a defense, or an active vote — daytime only. The vote then continues without the dead (their ballots are removed); if the vote target dies, the vote is cancelled.</p>
      {me.silenced ? <Notice icon="⊘">You are silenced today — silence blocks daytime powers, so you cannot strike.</Notice> : null}
      {targets.length ? (
        <div className="choice-grid">
          {targets.map(player => (
            <Choice key={player.id} player={player} glyph="🗡" disabled={me.silenced}
              selected={!me.silenced && g.armedCutthroat === player.id}
              note={g.armedCutthroat === player.id ? 'tap again to strike' : ''}
              mark={g.armedCutthroat === player.id ? '⚠' : '→'}
              onClick={() => g.cutthroatTap(player.id)} />
          ))}
        </div>
      ) : <div className="notice">No adjacent living player can be targeted right now.</div>}
    </section>
  );
}

export function BinibroPanel({ g }) {
  const { S } = g;
  const { me, phase, step } = S;
  if (!me.alive || me.power !== 'binibro' || me.binibroUsed ||
      !['day', 'vote'].includes(phase) || step === 'hunter') return null;
  return (
    <section className="panel">
      <p className="eyebrow">{g.roleName('binibro')} · once per game</p><h3>Spin the wheel</h3>
      <p className="lede">A random living player dies. It could be anyone — including you. This interrupts an active vote.</p>
      {me.silenced ? <Notice icon="⊘">You are silenced today — silence blocks daytime powers, so you cannot spin.</Notice> : null}
      <div className="actions">
        <button className="button danger full" disabled={me.silenced} onClick={g.binibroTap}>
          {!me.silenced && g.armedVishvegas ? '🎰 Tap again to spin — no take-backs' : '🎰 Spin the wheel'}</button>
      </div>
    </section>
  );
}
