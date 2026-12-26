import { isSingle } from '../lib/roles.js';

export function SpectatePanel({ g }) {
  const { S } = g;
  if (!S.spectate) return null;
  const events = [...S.spectate.events].reverse();
  return (
    <section className="panel">
      <p className="eyebrow">Spectator · full information</p>
      <h3 className="panel-title">Every card, revealed to the dead.</h3>
      <div className="player-list">
        {S.spectate.cards.map(c => (
          <div className="player-row" key={c.id}>
            <span className="player-copy">
              <span className="player-name">{c.name}{c.alive ? '' : ' 💀'}</span>
              <span className="player-meta">
                {isSingle(S)
                  ? (c.power ? `${g.vanillaText(c.power)}${c.allegiance === 'werewolf' ? ' (Werewolf)' : ''}`
                    : c.allegiance ? g.roleName(c.allegiance) : '—')
                  : <>{c.allegiance ? g.roleName(c.allegiance) : '—'}
                    {c.power ? ` · ${g.vanillaText(c.power)}` : ''}</>}</span>
            </span>
          </div>
        ))}
      </div>
      <h3 style={{ marginTop: 16 }}>Play-by-play</h3>
      <div className="reading-list">
        {events.length ? events.map((e, i) => (
          <div className="reading-row" key={i}><strong>{e.kind || ''}</strong>{g.vanillaText(e.text || '')}</div>
        )) : <p className="footnote">Nothing yet.</p>}
      </div>
    </section>
  );
}
