import { act } from '../../lib/socket.js';
import { Choice, Notice, Panel } from '../primitives.jsx';
import { VoteResult } from '../VoteResult.jsx';

// Day discussion: multiple open nominations at once; the first one
// seconded goes to a defense, then the leader opens the vote.
export function DayActions({ g, alive, findName }) {
  const { S } = g;
  const { me } = S;
  const nominations = S.nominations || [];
  const remaining = Math.max(0, 2 - Number(S.dayEliminations || 0));
  const myNomination = nominations.find(x => x.by === me.id);
  const nominatedIds = new Set(nominations.map(x => x.target));
  // Self-nomination is allowed; you appear in your own choice list.
  const choices = alive.filter(p => !nominatedIds.has(p.id));
  return (
    <Panel eyebrow="Day · open discussion" title="Who should face the vote?"
      lede={`Up to two deaths today — chains can exceed it, then the day ends. ${remaining} ${remaining === 1 ? 'death' : 'deaths'} remaining. Several players can be nominated at once; the first nomination seconded goes to a defense, then the party leader opens the vote.`}>
      {S.lastVote ? <VoteResult g={g} vote={S.lastVote} compact /> : null}
      {nominations.length ? (
        <div className="nomination-list">
          {nominations.map(x => {
            const canSecond = !me.silenced && me.id !== x.by;
            return (
              <div className="nomination-row" key={`${x.by}-${x.target}`}>
                <p>
                  <strong>{findName(x.by)}</strong> nominated{' '}
                  <strong className="nomination-target">{findName(x.target)}</strong>
                </p>
                <div className="nomination-actions">
                  {canSecond ? (
                    <button className="button primary small"
                      onClick={() => act('second', { target: x.target })}>
                      Second</button>
                  ) : null}
                  {!me.silenced && (me.id === x.by || me.host) ? (
                    <button className="button small"
                      onClick={() => act('withdraw', { target: x.target })}>
                      Withdraw</button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      {me.silenced
        ? <Notice icon="⊘">You are silenced today. You cannot speak, nominate, second, vote, or use daytime powers.</Notice>
        : myNomination
          ? <Notice icon="✦">Your nomination of {findName(myNomination.target)} is open.
              Withdraw it if you want to nominate someone else.</Notice>
          : <>
              <p className="hand-label" style={{ marginTop: nominations.length ? 16 : 0 }}>
                Nominate someone</p>
              <div className="choice-grid">
                {choices.map(player => (
                  <Choice key={player.id} player={player} glyph={player.wolf ? '🐺' : '✦'}
                    selected={g.armedNomination === player.id}
                    note={g.armedNomination === player.id ? 'tap again to nominate' : ''}
                    mark={g.armedNomination === player.id ? '⚠' : '→'}
                    onClick={() => g.nominateTap(player.id)} />
                ))}
              </div>
              {g.armedNomination
                ? <p className="footnote">Tap the same player again to confirm the nomination, or tap someone else to change your mind.</p>
                : null}
            </>}
      {me.host ? <>
        <div className="rule-line" />
        <button className="button full" onClick={() => act('endDay')}>Call night</button>
      </> : null}
    </Panel>
  );
}
