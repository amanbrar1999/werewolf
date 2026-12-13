import { act } from '../../lib/socket.js';
import { Notice, Panel } from '../primitives.jsx';

// Village vote: ballot, forced ballots, Binillionaire bribe, Raven mark.
export function VotePanel({ g, alive, findName }) {
  const { S } = g;
  const { me, nomination: n } = S;
    const target = S.players.find(p => p.id === n.target);
    const voted = Number(n.cast || 0);
    const eligibleTotal = alive.filter(p => !p.silenced).length;
    const threshold = Math.floor(eligibleTotal / 2) + 1;
    const progress = eligibleTotal ? Math.min(100, voted / eligibleTotal * 100) : 0;
    const bribe = me.power === 'binillionaire' && !me.binillionaireUsed &&
        me.vote === undefined && !me.silenced ? (
      <>
        <Notice icon="💰" style={{ marginTop: 16 }}>
          {g.roleName('binillionaire')}: secretly bribe the village and your ballot counts as
          three votes. Once per game.</Notice>
        <div className="actions">
          <button className="button full" onClick={() => act('bribe')}>💰 Bribe the village</button>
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
            <button className="button danger" onClick={() => act('vote', { value: true })}>
              Yes, vote out {target?.name || 'player'}</button>
          </div>
        </>;
      } else if (me.power === 'pacifist') {
        ballot = <>
          <Notice icon="🕊️" style={{ marginTop: 16 }}>You’re the Pacifist — you always vote no.</Notice>
          <div className="vote-buttons">
            <button className="button" onClick={() => act('vote', { value: false })}>
              No, let them stay</button>
          </div>
        </>;
      } else {
        ballot = (
          <div className="vote-buttons">
            <button className="button danger" onClick={() => act('vote', { value: true })}>
              Yes, vote out {target?.name || 'player'}</button>
            <button className="button" onClick={() => act('vote', { value: false })}>
              No, let them stay</button>
          </div>
        );
      }
    } else {
      ballot = <Notice icon="✓" style={{ marginTop: 16 }}>
        Your ballot is locked in. Keep it private until the village is done.</Notice>;
    }
    return (
      <Panel eyebrow={`Village vote · ${Math.max(0, 2 - Number(S.dayEliminations || 0))} eliminations remaining today`}
        title={`Vote on ${findName(n.target)}.`}
        lede={`A majority is ${threshold} of ${eligibleTotal} eligible living voters. Silenced players do not count toward the threshold. Your ballot stays private until everyone eligible votes.`}>
        <div className="vote-meter"><span style={{ width: `${progress}%` }} /></div>
        <div className="deck-summary" style={{ margin: 0, padding: 0, border: 0 }}>
          <span>{voted} of {eligibleTotal} eligible ballots in</span>
          <span>{threshold} yes votes needed</span>
        </div>
        {S.ravenMark === n.target ? (
          <Notice icon="🐦‍⬛" style={{ marginTop: 12 }}>
            The Raven marked this player — votes against them count double today.</Notice>
        ) : null}
        {bribe}{ballot}
      </Panel>
    );
}
