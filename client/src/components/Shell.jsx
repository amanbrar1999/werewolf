import { roleInfo } from '../lib/cards.js';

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
  return (
    <details className="role-reference">
      <summary>Roles in play</summary>
      <div className="role-drawer">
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
            <button className="button small" onClick={g.toggleNarrator} aria-pressed={g.narratorOn}>
              {g.narratorOn ? '🔊' : '🔇'} Narrator</button>
            <button className="button small" onClick={g.toggleSound} aria-pressed={g.soundOn}>
              {g.soundOn ? '🎵' : '🔇'} Sound</button>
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
