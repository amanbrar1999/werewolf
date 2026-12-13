import { EventLog } from './EventLog.jsx';
import { VoteResult } from './VoteResult.jsx';
import { NarratorVoicePicker } from './NarratorVoicePicker.jsx';

// Public spectator / TV display (AirPlay a spare tab to the room's TV).
// The server only ever sends public information to this view — no seat,
// no cards — so everything here is safe to show the whole table.
export function Tv({ g }) {
  const { S } = g;
  const nameOf = seat => S.players.find(p => p.seat === seat)?.name || 'Someone';
  const alive = S.players.filter(p => p.alive);
  const dead = S.players.filter(p => !p.alive);
  const readyCount = S.players.filter(p => p.ready).length;
  const waiting = S.players.filter(p => !p.ready);
  const n = S.nomination;

  const phaseTitle = {
    lobby: 'Gathering the village',
    reveal: 'Cards are dealt',
    night: `Night ${S.nightNumber}`,
    day: `Day ${S.nightNumber}`,
    vote: n && !n.started ? 'The defense' : 'The vote',
    over: g.vanillaText(S.winner || 'The game is over'),
  }[S.phase] || 'The village waits';
  const phaseDetail = {
    lobby: `Join on your phones with lobby code ${S.code}.`,
    reveal: 'Look at your cards. The first night begins when everyone is ready.',
    night: 'Everyone, close your eyes. Listen for the narrator.',
    day: 'The village discusses. Nominate, second, then vote.',
    vote: n && !n.started
      ? 'Hear the defense. Ballots open when the party leader starts the vote.'
      : 'Ballots are secret until everyone has voted.',
    over: 'The cards stay on the phones — this screen only ever showed what the whole room knew.',
  }[S.phase] || '';
  const icon = S.phase === 'night' ? '☾'
    : S.phase === 'day' ? '☀'
    : S.phase === 'vote' ? '⚖'
    : S.phase === 'over' ? '✦' : '☾';

  return (
    <div className="tv">
      <header className="tv-topbar">
        <div className="tv-brand">
          <span className="brand-mark" aria-hidden="true">☾</span>
          <span><span className="brand-title">Werewolf</span><br />
            <span className="brand-subtitle">Spectator · TV</span></span>
        </div>
        <div className="tv-controls">
          <button className="button" onClick={g.toggleNarrator} aria-pressed={g.narratorOn}>
            {g.narratorOn ? '🔊' : '🔇'} Narrator {g.narratorOn ? 'on' : 'off'}</button>
          <NarratorVoicePicker g={g} />
          <button className="button" onClick={g.toggleSound} aria-pressed={g.soundOn}>
            {g.soundOn ? '🎵' : '🔇'} Sound</button>
          <a className="button tv-exit" href="/">Leave TV view</a>
        </div>
        <div className="room-chip tv-code"><span>Lobby</span><strong>{S.code}</strong></div>
      </header>

      <section className="tv-hero">
        <p className="eyebrow">{icon} {S.phase === 'lobby' ? 'Lobby'
          : S.phase === 'reveal' ? 'Ready check'
          : S.phase === 'over' ? 'The outcome'
          : `Round ${S.nightNumber}`}</p>
        <h1>{phaseTitle}</h1>
        <p className="tv-detail">{phaseDetail}</p>
        {S.narratorPrompt && !['lobby', 'over'].includes(S.phase) ? (
          <p className="tv-prompt">“{g.vanillaText(S.narratorPrompt)}”</p>
        ) : null}
      </section>

      {S.phase === 'reveal' ? (
        <section className="panel tv-status">
          <p className="tv-status-line">
            <strong>{readyCount}/{S.players.length} ready</strong>
            {waiting.length
              ? <> — waiting on {waiting.map(p => p.name).join(', ')}</>
              : ' — everyone is ready'}</p>
        </section>
      ) : null}

      {S.hunterPending ? (
        <section className="panel tv-status">
          <p className="tv-status-line">🏹 The Hunter is choosing who to take with them…</p>
        </section>
      ) : null}

      {S.nominations?.length ? (
        <section className="panel tv-status">
          {S.nominations.map(x => (
            <p className="tv-status-line" key={`${x.by}-${x.target}`}>
              ⚠ <strong>{nameOf(x.by)}</strong> nominated <strong>{nameOf(x.target)}</strong>
              {' '}— needs a second</p>
          ))}
        </section>
      ) : null}

      {n ? (
        <section className="panel tv-status">
          <p className="tv-status-line">
            ⚖ <strong>{nameOf(n.target)}</strong> is on trial
            {' '}(nominated by {nameOf(n.by)}, seconded by {nameOf(n.secondedBy)})</p>
          {n.started ? (
            <p className="tv-status-line">
              {n.cast}/{n.eligible} ballots cast
              {n.bribeActive ? ' · a bribed ballot counts as three votes' : ''}
              {S.players.some(p => p.hasVoted === false)
                ? ` · waiting on ${S.players.filter(p => p.hasVoted === false).map(p => p.name).join(', ')}`
                : ''}</p>
          ) : (
            <p className="tv-status-line">Defense first — ballots are still locked.</p>
          )}
        </section>
      ) : null}

      {!n && S.lastVote && ['day', 'vote'].includes(S.phase) ? (
        <section className="panel tv-status">
          <VoteResult g={g} vote={S.lastVote} />
        </section>
      ) : null}

      <div className="tv-layout">
        <section className="panel">
          <div className="panel-head">
            <div><p className="eyebrow">The village</p>
              <h3 className="panel-title">
                {S.phase === 'lobby' ? 'At the table'
                  : S.phase === 'reveal' ? 'Ready check' : 'Still standing'}</h3></div>
            <span className="count-pill">
              {S.phase === 'reveal' ? `${readyCount}/${S.players.length} ready`
                : S.phase === 'lobby' ? `${S.players.length} seated`
                : `${alive.length} alive · ${dead.length} out`}</span>
          </div>
          <div className="tv-players">
            {S.players.map(player => {
              const marked = player.alive && S.ravenMarks?.includes(player.seat);
              const status = S.phase === 'reveal'
                ? (player.ready ? '✓ Ready' : 'Not ready yet')
                : S.phase === 'lobby' ? 'At the table'
                : !player.alive ? 'Eliminated'
                : player.silenced ? 'Silenced today' : 'Alive';
              return (
                <div key={player.seat}
                  className={`tv-player${!player.alive && !['lobby', 'reveal'].includes(S.phase) ? ' out' : ''}${S.phase === 'reveal' ? (player.ready ? ' is-ready' : ' not-ready') : ''}`}>
                  <span className="tv-seat" aria-label={`Seat ${player.seat + 1}`}>
                    {player.seat + 1}</span>
                  <span className="tv-player-copy">
                    <span className="tv-player-name"><span className="tv-name-text">{player.name}</span>
                      {player.leader ? <span className="you-tag">Leader</span> : null}
                      {player.prince ? <span className="you-tag">👑 {g.roleName('prince')}</span> : null}
                      {player.promisedPrince ? <span className="you-tag">👑 Prince that was Promised · {player.publicAllegiance}</span> : null}
                      {marked ? <span className="you-tag">🐦‍⬛ Marked</span> : null}
                    </span>
                    <span className="tv-player-meta">{status}</span>
                  </span>
                </div>
              );
            })}
          </div>
          {S.phase === 'lobby' ? (
            <p className="footnote">Watching only — this screen has no seat and no cards.
              Anyone can open it with the lobby code, in any phase.</p>
          ) : null}
        </section>

        <div className="stack">
          {S.phase === 'over' && S.publicSummary ? (
            <section className="panel">
              <div className="panel-head"><div>
                <p className="eyebrow">Public summary</p>
                <h3 className="panel-title">How it went down</h3></div></div>
              {S.publicSummary.deaths.length ? S.publicSummary.deaths.map((d, i) => (
                <p className="summary-death tv-summary-line" key={i}>
                  {d.phase === 'night' ? '☾' : '☀'} {d.phase === 'night' ? 'Night' : 'Day'} {d.round}:{' '}
                  <strong>{d.player}</strong> — {g.vanillaText(d.cause)}
                </p>
              )) : <p className="footnote">No deaths were recorded.</p>}
              {S.publicSummary.ballots.map((vote, i) => (
                <VoteResult g={g} key={i} vote={vote} compact />
              ))}
            </section>
          ) : null}
          <EventLog g={g} />
        </div>
      </div>
    </div>
  );
}
