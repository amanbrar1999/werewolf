import { act } from '../lib/socket.js';
import { Shell } from './Shell.jsx';
import { OwnHand } from './OwnHand.jsx';
import { PlayerList } from './PlayerList.jsx';
import { EventLog, PlayByPlay } from './EventLog.jsx';

export function EndGame({ g }) {
  const { S } = g;
  return (
    <Shell g={g} code={S.code}>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">The cards are revealed</p><h1>The game is over.</h1>
          <p className="lede">The village can finally turn over every card.</p>
        </div>
        <span className="phase-chip">Final hand</span>
      </section>
      <div className="layout">
        <div className="stack">
          <section className="end-banner">
            <p className="eyebrow">The outcome</p>
            <h2>{g.vanillaText(S.winner || 'The village is quiet.')}</h2>
            {S.me.host ? (
              <div className="actions">
                <button className="button primary full" onClick={() => act('again')}>
                  ↺ Back to Set the table</button>
              </div>
            ) : <p className="footnote">The party leader can reset back to Set the table for another game.</p>}
          </section>
          <PlayByPlay g={g} />
          <section className="panel">
            <div className="panel-head"><div>
              <p className="eyebrow">Every hand revealed</p>
              <h3 className="panel-title">Cards at the table</h3></div></div>
            <PlayerList g={g} showCards />
          </section>
        </div>
        <aside className="stack"><OwnHand g={g} /><EventLog g={g} /></aside>
      </div>
    </Shell>
  );
}
