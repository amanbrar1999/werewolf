import { useRef } from 'react';
import { winnerFaction } from '../lib/theme.js';
import { WinAmbient, GameOverOverlay } from './WinAnimation.jsx';
import { EventLog, PlayByPlay } from './EventLog.jsx';
import { GameSummary } from './EndGame.jsx';
import { VoteResult } from './VoteResult.jsx';
import { SoundSettings } from './SoundSettings.jsx';

// Public spectator / TV display (AirPlay a spare tab to the room's TV).
// During play the server only sends public information to this view —
// no seat, no cards. At game over it reveals everything (all cards +
// secret play-by-play), like the phones (Aman, 2026-12-13).
export function Tv({ g }) {
  const { S } = g;
  const mountedAt = useRef(performance.now());
  const seq = g.winSeq;
  const nameOf = seat => S.players.find(p => p.seat === seat)?.name || 'Someone';
  const alive = S.players.filter(p => p.alive);
  const dead = S.players.filter(p => !p.alive);
  const readyCount = S.players.filter(p => p.ready).length;
  const waiting = S.players.filter(p => !p.ready);
  const n = S.nomination;

  const phaseTitle = {
    lobby: 'Gathering the village',
    draft: 'The draft',
    reveal: 'Cards are dealt',
    night: `Night ${S.nightNumber}`,
    day: `Day ${S.nightNumber}`,
    vote: n && !n.started ? 'The defense' : 'The vote',
    over: g.vanillaText(S.winner || 'The game is over'),
  }[S.phase] || 'The village waits';
  const phaseDetail = {
    lobby: `Join on your phones with lobby code ${S.code}.`,
    draft: 'Cards are being drafted one player at a time, in a secret order.',
    reveal: 'Look at your cards. The first night begins when everyone is ready.',
    night: 'Everyone, close your eyes. Listen for the narrator.',
    day: 'The village discusses. Nominate, second, then vote.',
    vote: n && !n.started
      ? 'Hear the defense. Ballots open when the party leader starts the vote.'
      : 'Ballots are secret until everyone has voted.',
    over: 'Every card is revealed — here is how it really went down.',
  }[S.phase] || '';
  const icon = S.phase === 'night' ? '☾'
    : S.phase === 'day' ? '☀'
    : S.phase === 'vote' ? '⚖'
    : S.phase === 'over' ? '✦' : '☾';

  return (
    <div className="tv">
      {S.phase === 'over' ? (
        <WinAmbient faction={winnerFaction(S.winner)} tv
          startedAt={seq ? seq.ambientStartedAt : mountedAt.current}
          reducedMotion={g.reducedMotion} />
      ) : null}
      {S.phase === 'over' && seq && ['waiting','playing','revealing'].includes(seq.stage) ? (
        <GameOverOverlay tv stage={seq.stage}
          startedAt={seq.startedAt} waitingSince={seq.waitingSince}
          onSkip={g.skipWinSequence} />
      ) : null}
      <header className="tv-topbar">
        <div className="tv-brand">
          <span className="brand-mark" aria-hidden="true">☾</span>
          <span><span className="brand-title">Werewolf</span><br />
            <span className="brand-subtitle">Spectator · TV</span></span>
        </div>
        <div className="tv-controls">
          <SoundSettings g={g} />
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
        {S.phase === 'over' && S.gameSummary?.winExplanation?.lines?.[0] ? (
          <p className="tv-prompt tv-announcement">
            {g.vanillaText(S.gameSummary.winExplanation.lines[0])}</p>
        ) : null}
        {/* Big sentence: the latest announcement (dawn deaths, vote
            outcome, daytime kill, save) — dynamic name lines included,
            not only the narrator's fixed dictation (Aman, Dec 13). It
            persists through the day; the current narrator line (night
            prompt, death story, reminder) sits under it. At night the
            announcement hides so stale day news doesn't sit over the
            night prompts; dawn replaces it. */}
        {S.announcement && ['day', 'vote', 'over'].includes(S.phase) ? (
          <p className="tv-prompt tv-announcement">{g.vanillaText(S.announcement)}</p>
        ) : null}
        {S.narratorPrompt && !['lobby', 'over'].includes(S.phase) &&
          S.narratorPrompt !== S.announcement ? (
          <p className="tv-narrator-line">“{g.vanillaText(S.narratorPrompt)}”</p>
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

      <div className={`tv-layout${S.phase === 'over' ? ' tv-layout-over' : ''}`}>
        <section className="panel tv-village">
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
              const card = S.phase === 'over'
                ? S.gameSummary?.cards?.find(c => c.player === player.name) : null;
              const status = card
                ? `${g.roleName(card.allegiance)}${card.power ? ` · ${g.roleName(card.power)}` : ''} — ${player.alive ? 'survived' : 'eliminated'}`
                : S.phase === 'reveal'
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

        <div className="stack tv-side">
          {S.phase === 'over' && S.gameSummary ? (
            <>
              <div className="tv-summary-wrap"><GameSummary g={g} /></div>
              <div className="tv-playbyplay-wrap"><PlayByPlay g={g} /></div>
            </>
          ) : null}
          <div className="tv-log-wrap"><EventLog g={g} /></div>
        </div>
      </div>
    </div>
  );
}
