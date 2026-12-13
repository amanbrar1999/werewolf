import { act } from '../../lib/socket.js';
import { Choice, Notice, Panel } from '../primitives.jsx';

// Day discussion: nomination, second, withdraw, call night.
export function DayActions({ g, others, findName }) {
  const { S } = g;
  const { me, nomination: n } = S;
    const remaining = Math.max(0, 2 - Number(S.dayEliminations || 0));
    if (!n) {
      return (
        <Panel eyebrow="Day · open discussion" title="Who should face the vote?"
          lede={`Up to two deaths today — chains can exceed it, then the day ends. ${remaining} ${remaining === 1 ? 'death' : 'deaths'} remaining. A nomination needs a second before voting starts.`}>
          {me.silenced
            ? <Notice icon="⊘">You are silenced today. You cannot speak, nominate, second, or vote.</Notice>
            : <>
                <div className="choice-grid">
                  {others.map(player => (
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
    const canSecond = me.id !== n.by && me.id !== n.target && !me.silenced;
    return (
      <Panel eyebrow={`Day · ${remaining} deaths remaining`}
        title={`${findName(n.target)} is nominated.`}
        lede={`${findName(n.by)} nominated ${findName(n.target)}. A different player must second it to open the vote.`}>
        <div className="end-banner">
          <p style={{ margin: 0, color: 'var(--cream)' }}>
            <strong>{findName(n.by)}</strong> has named <strong>{findName(n.target)}</strong>.</p>
        </div>
        {me.silenced
          ? <div className="notice" style={{ marginTop: 12 }}>
              You are silenced today and cannot second or vote.</div>
          : null}
        <div className="actions">
          {canSecond
            ? <button className="button primary" onClick={() => act('second')}>Second this nomination</button>
            : null}
          {!me.silenced && (me.id === n.by || me.host)
            ? <button className="button" onClick={() => act('withdraw')}>Withdraw nomination</button>
            : null}
        </div>
        {me.host ? <>
          <p className="footnote">You can call night without another vote.</p>
          <button className="button full" onClick={() => act('endDay')}>Call night</button>
        </> : null}
      </Panel>
    );
}
