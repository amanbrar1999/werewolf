import { useRef } from 'react';
import { act } from '../lib/socket.js';
import { winnerFaction } from '../lib/theme.js';
import { WinAmbient, GameOverOverlay } from './WinAnimation.jsx';
import { Shell } from './Shell.jsx';
import { OwnHand } from './OwnHand.jsx';
import { PlayerList } from './PlayerList.jsx';
import { EventLog, PlayByPlay } from './EventLog.jsx';
import { VoteResult } from './VoteResult.jsx';

// Structured recap: who the wolves were and how each fell, then a
// round-by-round timeline of deaths and votes.
export function GameSummary({ g }) {
  const summary = g.S.gameSummary;
  if (!summary) return null;
  const timeline = summary.timeline || [];
  const votes = summary.votes || [];
  const wolves = (summary.cards || []).filter(c => c.allegiance === 'werewolf');
  const fateOf = name => {
    const death = timeline.find(d => d.player === name);
    if (!death) return 'survived to the end';
    const when = death.phase === 'night' ? `Night ${death.round}` : `Day ${death.round}`;
    return death.cause === 'Village vote'
      ? `voted out on ${when}` : `died ${when} (${g.vanillaText(death.cause)})`;
  };
  const rounds = [...new Set([
    ...timeline.map(d => d.round), ...votes.map(v => v.day),
  ])].sort((a, b) => a - b);
  return (
    <section className="panel">
      <div className="panel-head"><div>
        <p className="eyebrow">Game summary</p>
        <h3 className="panel-title">How it went down</h3></div></div>
      {(summary.winExplanation?.lines || []).length ? (
        <div className="wolf-summary">
          <p className="hand-label">🏆 Why they won</p>
          {summary.winExplanation.lines.map((line, i) => (
            <p key={i} className="wolf-row">{g.vanillaText(line)}</p>
          ))}
        </div>
      ) : null}
      {(summary.charms || []).length ? (
        <div className="wolf-summary">
          <p className="hand-label">🎶 Pied Piper charm progression</p>
          {summary.charms.map((c, i) => (
            <p key={i} className="wolf-row">
              Night {c.night}: <strong>{c.piper}</strong> charmed{' '}
              {c.targets.map(t => (c.again || []).includes(t) ? `${t} (again)` : t).join(' and ')}
            </p>
          ))}
          {(summary.charmedLiving || []).length ? (
            <p className="wolf-row">Still charmed at the end: {summary.charmedLiving.join(', ')}</p>
          ) : null}
        </div>
      ) : null}
      {wolves.length ? (
        <div className="wolf-summary">
          <p className="hand-label">🐺 The werewolves</p>
          {wolves.map(w => (
            <p key={w.player} className="wolf-row">
              <strong>{w.player}</strong>
              {w.power ? ` (${g.roleName(w.power)})` : ''}
              {w.startedAsleep ? (w.wokeNight ? ` · sleeping wolf, woke Night ${w.wokeNight}` : ' · sleeping wolf, never woke') : ''}
              {' '}— {fateOf(w.player)}
            </p>
          ))}
        </div>
      ) : null}
      {rounds.map(round => (
        <div className="summary-round" key={round}>
          <p className="hand-label">Round {round}</p>
          {timeline.filter(d => d.round === round && d.phase === 'night').map((d, i) => (
            <p key={`n${i}`} className={`summary-death${d.allegiance === 'werewolf' ? ' wolf' : ''}`}>
              ☾ Night {round}: <strong>{d.player}</strong> ({g.roleName(d.allegiance)}
              {d.power ? ` · ${g.roleName(d.power)}` : ''}) — {g.vanillaText(d.cause)}
            </p>
          ))}
          {votes.filter(v => v.day === round).map((v, i) => (
            <div key={`v${i}`}>
              <p className={`summary-death${v.targetAllegiance === 'werewolf' && v.passed && !v.princeSurvived ? ' wolf' : ''}`}>
                ☀ Day {round}: <strong>{v.target}</strong> ({g.roleName(v.targetAllegiance)}
                {v.targetPower ? ` · ${g.roleName(v.targetPower)}` : ''}) nominated by {v.nominatedBy},
                seconded by {v.secondedBy}
                {v.passed && !v.princeSurvived && v.targetAllegiance === 'werewolf'
                  ? ' — 🐺 a wolf was voted out!' : ''}
              </p>
              <VoteResult g={g} vote={v} compact />
            </div>
          ))}
          {timeline.filter(d => d.round === round && d.phase === 'day' && d.cause !== 'Village vote').map((d, i) => (
            <p key={`d${i}`} className={`summary-death${d.allegiance === 'werewolf' ? ' wolf' : ''}`}>
              ☀ Day {round}: <strong>{d.player}</strong> ({g.roleName(d.allegiance)}
              {d.power ? ` · ${g.roleName(d.power)}` : ''}) — {g.vanillaText(d.cause)}
            </p>
          ))}
        </div>
      ))}
      {(summary.guardianAngelWins || []).length ? (
        <div className="wolf-summary">
          <p className="hand-label">🪽 Guardian Angel additionally wins</p>
          {summary.guardianAngelWins.map((win, i) => (
            <p key={i} className="wolf-row">
              <strong>{win.guardian}</strong> guarded <strong>{win.ward}</strong>, who survived to the end.
            </p>
          ))}
        </div>
      ) : null}
      {!rounds.length ? <p className="footnote">No deaths or votes were recorded.</p> : null}
    </section>
  );
}

export function EndGame({ g }) {
  const { S } = g;
  const mountedAt = useRef(performance.now());
  const seq = g.winSeq;
  return (
    <Shell g={g} code={S.code}>
      <WinAmbient faction={winnerFaction(S.winner)} tv={false}
        startedAt={seq ? seq.ambientStartedAt : mountedAt.current}
        reducedMotion={g.reducedMotion} />
      {seq && ['waiting','playing','revealing'].includes(seq.stage) ? (
        <GameOverOverlay tv={false} stage={seq.stage}
          startedAt={seq.startedAt} waitingSince={seq.waitingSince}
          onSkip={g.skipWinSequence} />
      ) : null}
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
            {(S.gameSummary?.winExplanation?.lines || []).slice(0, 1).map((line, i) => (
              <p key={i} className="lede">{g.vanillaText(line)}</p>
            ))}
            {(S.gameSummary?.guardianAngelWins || []).map((win, i) => (
              <p key={i} className="lede">🪽 {win.guardian} the Guardian Angel additionally wins — their ward {win.ward} survived.</p>
            ))}
            {S.me.host ? (
              <div className="actions">
                <button className="button primary full" onClick={() => act('again')}>
                  ↺ Back to Set the table</button>
              </div>
            ) : <p className="footnote">The party leader can reset back to Set the table for another game.</p>}
          </section>
          <GameSummary g={g} />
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
