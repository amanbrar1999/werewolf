import { act } from '../lib/socket.js';
import { Choice } from './primitives.jsx';

export function LeaderActions({ g }) {
  const { S } = g;
  if (!S.me.host || g.leaderTab !== 'leader') return null;
  const masonReport = S.settings.masons && ['day', 'vote'].includes(S.phase) && S.step !== 'hunter';
  const drunkReport = S.settings.powers.villagedrunk && ['day', 'vote'].includes(S.phase) && S.step !== 'hunter';
  return (
    <section className="panel">
      <p className="eyebrow">Leader actions</p>
      <div className="actions">
        {S.phase === 'day' ? (
          <button className="button primary full" onClick={() => act('endDay')}>Call the next night</button>
        ) : null}
        {S.phase === 'vote' && S.nomination && !S.nomination.started ? (
          <>
            <button className="button primary full" onClick={() => act('startVote')}>
              ⚖ Start the vote</button>
            <button className="button full" onClick={() => act('dismissVote')}>
              Dismiss — back to discussion</button>
          </>
        ) : null}
        <button className="button" onClick={() => g.leaderTap('restart')}>
          {g.armedLeaderAction === 'restart' ? 'Tap again to restart' : '↺ Restart game'}</button>
        {S.settings.powers.shyamster && S.settings.tanners > 0 ? (
          <button className="button danger" onClick={() => g.leaderTap('shyamsterReveal')}>
            {g.armedLeaderAction === 'shyamsterReveal'
              ? 'Tap again — Tanner wins'
              : `🎭 ${g.roleName('shyamster')} revealed the Tanner`}</button>
        ) : null}
        <button className="button danger" onClick={() => g.leaderTap('endGame')}>
          {g.armedLeaderAction === 'endGame' ? 'Tap again to end game' : '■ End game'}</button>
      </div>
      {masonReport ? (
        <>
          <div className="rule-line" />
          <p className="eyebrow">The forbidden word</p>
          <p className="lede">Report whoever said "Mason" out loud. If they're a Mason, all Masons die;
            anyone else dies alone. Two taps to confirm.</p>
          <div className="choice-grid">
            {S.players.filter(p => p.alive).map(player => (
              <Choice key={player.id} player={player} glyph="🤐"
                selected={g.armedMasonReport === player.id}
                note={g.armedMasonReport === player.id ? 'tap again to report' : ''}
                mark={g.armedMasonReport === player.id ? '⚠' : '→'}
                onClick={() => g.masonReportTap(player.id)} />
            ))}
          </div>
        </>
      ) : null}
      {drunkReport ? (
        <>
          <div className="rule-line" />
          <p className="eyebrow">Village Drunk talked</p>
          <p className="lede">The Village Drunk may only gesture and make noises during the day.
            Report whoever talked: if they are the Village Drunk, they die tonight;
            a report on anyone else does nothing. Two taps to confirm.</p>
          <div className="choice-grid">
            {S.players.filter(p => p.alive).map(player => (
              <Choice key={player.id} player={player} glyph="🍺"
                selected={g.armedDrunkReport === player.id}
                note={g.armedDrunkReport === player.id ? 'tap again to report' : ''}
                mark={g.armedDrunkReport === player.id ? '⚠' : '→'}
                onClick={() => g.drunkReportTap(player.id)} />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
