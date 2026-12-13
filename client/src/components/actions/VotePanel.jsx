import { act } from '../../lib/socket.js';
import { Notice, Panel } from '../primitives.jsx';

// Village vote: ballot, forced ballots, Binillionaire bribe, Raven mark.
export function VotePanel({ g, alive, findName }) {
  const { S } = g;
  const { me, nomination: n } = S;
    const target = S.players.find(p => p.id === n.target);
    if (!n.started) {
      // Defense: seconded, but ballots stay locked until the party
      // leader opens the vote.
      return (
        <Panel eyebrow="Day · defense"
          title={`${findName(n.target)}, defend yourself.`}
          lede={`${findName(n.by)} nominated ${findName(n.target)}, seconded by ${findName(n.secondedBy)}. Voting has not started — the village hears the defense first.`}>
          <div className="end-banner">
            <p style={{ margin: 0, color: 'var(--cream)' }}>
              <strong>{findName(n.target)}</strong> is up for the vote.
              {me.id === n.target ? ' Make your case to the village.' : ' Listen before you decide.'}
            </p>
          </div>
          {me.host ? (
            <div className="actions">
              <button className="button primary full" onClick={() => act('startVote')}>
                ⚖ Start the vote</button>
              <button className="button full" onClick={() => act('dismissVote')}>
                Dismiss — back to discussion</button>
            </div>
          ) : (
            <Notice icon="⏳" style={{ marginTop: 12 }}>
              Waiting for the party leader to start the vote.</Notice>
          )}
        </Panel>
      );
    }
    const voted = Number(n.cast || 0);
    const eligible = alive.filter(p => !p.silenced);
    const eligibleTotal = eligible.length;
    // Who has voted is public; choices stay secret until resolution.
    const waitingOn = eligible.filter(p => !p.hasVoted);
    const silenced = alive.filter(p => p.silenced);
    // Weighted tally, matching the server pass condition exactly. Raven
    // mark is public; a bribe shows only as anonymous extra weight.
    const ravenMarked = S.ravenMarks?.includes(n.target) || S.ravenMark === n.target;
    const bribeExtra = n.bribeActive ? 2 : 0;
    const weightedTotal = eligibleTotal + bribeExtra;
    const threshold = Math.floor(weightedTotal / 2) + 1;
    const yesBallotsNeeded = Math.max(1, Math.ceil((threshold - bribeExtra) / (ravenMarked ? 2 : 1)));
    const progress = eligibleTotal ? Math.min(100, voted / eligibleTotal * 100) : 0;
    const bribe = me.power === 'binillionaire' && !me.binillionaireUsed &&
        me.vote === undefined ? (
      <>
        <Notice icon={me.silenced ? '⊘' : '💰'} style={{ marginTop: 16 }}>
          {me.silenced
            ? 'You are silenced today — silence blocks daytime powers, so you cannot bribe.'
            : `${g.roleName('binillionaire')}: secretly bribe the village and your ballot counts as three votes. Once per game.`}</Notice>
        <div className="actions">
          <button className="button full" disabled={me.silenced}
            onClick={() => act('bribe')}>💰 Bribe the village</button>
        </div>
      </>
    ) : me.bribed ? (
      <Notice icon="💰" style={{ marginTop: 16 }}>
        Bribe placed. Your ballot counts as three votes.</Notice>
    ) : null;
    let ballot;
    if (me.silenced) {
      ballot = <Notice icon="⊘" style={{ marginTop: 16 }}>
        You are silenced today. Your ballot is skipped.</Notice>;
    } else if (me.vote === undefined) {
      if (me.power === 'villageidiot') {
        ballot = <>
          <Notice icon="🤪" style={{ marginTop: 16 }}>
            You’re {g.roleName('villageidiot')} — you always vote yes.</Notice>
          <div className="vote-buttons">
            <button className="button vote-yes" onClick={() => act('vote', { value: true })}>
              Yes, vote out {target?.name || 'player'}</button>
          </div>
        </>;
      } else if (me.power === 'pacifist') {
        ballot = <>
          <Notice icon="🕊️" style={{ marginTop: 16 }}>You’re the Pacifist — you always vote no.</Notice>
          <div className="vote-buttons">
            <button className="button vote-no" onClick={() => act('vote', { value: false })}>
              No, let them stay</button>
          </div>
        </>;
      } else {
        ballot = (
          <div className="vote-buttons">
            <button className="button vote-yes" onClick={() => act('vote', { value: true })}>
              Yes, vote out {target?.name || 'player'}</button>
            <button className="button vote-no" onClick={() => act('vote', { value: false })}>
              No, let them stay</button>
          </div>
        );
      }
    } else {
      ballot = (
        <div className={`ballot-locked ${me.vote ? 'yes' : 'no'}`}>
          {me.vote ? '✓ You voted YES' : '✗ You voted NO'} — locked in.
          Everyone's ballots are revealed when the village is done.
        </div>
      );
    }
    return (
      <Panel eyebrow={`Village vote · ${Math.max(0, 2 - Number(S.dayEliminations || 0))} deaths remaining today`}
        title={`Vote on ${findName(n.target)}.`}
        lede={`A majority is ${threshold} weighted yes votes of ${weightedTotal}. Silenced players do not count. Who has voted is public; choices stay private until everyone eligible votes.`}>
        <div className="vote-meter"><span style={{ width: `${progress}%` }} /></div>
        <div className="deck-summary" style={{ margin: 0, padding: 0, border: 0 }}>
          <span>{voted} of {eligibleTotal} eligible ballots in</span>
          <span>{threshold} weighted yes needed{ravenMarked || bribeExtra ? ` (as few as ${yesBallotsNeeded} yes ballots with bonuses)` : ''}</span>
        </div>
        <div className="vote-status">
          <p className="vote-waiting">
            {waitingOn.length
              ? <>⏳ Waiting on: <strong>{waitingOn.map(p => p.name).join(', ')}</strong></>
              : '✓ Everyone eligible has voted.'}
          </p>
          <div className="vote-status-chips">
            {eligible.map(p => (
              <span key={p.id} className={`ballot-chip ${p.hasVoted ? 'voted' : 'none'}`}>
                {p.hasVoted ? '✓' : '⏳'} {p.name}{p.id === me.id ? ' (you)' : ''}
              </span>
            ))}
            {silenced.map(p => (
              <span key={p.id} className="ballot-chip none">⊘ {p.name} (silenced)</span>
            ))}
          </div>
        </div>
        {ravenMarked ? (
          <Notice icon="🐦‍⬛" style={{ marginTop: 12 }}>
            The Raven marked this player — yes votes against them count double today.</Notice>
        ) : null}
        {n.bribeActive && !me.bribed ? (
          <Notice icon="💰" style={{ marginTop: 12 }}>
            A bribe is in play — one ballot counts as three votes. The tally above already includes it.</Notice>
        ) : null}
        {bribe}{ballot}
      </Panel>
    );
}
