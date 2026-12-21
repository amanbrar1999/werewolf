import { act } from '../../lib/socket.js';
import { Choice, Notice, Panel } from '../primitives.jsx';
import { NightActions, MediumDeadPanel } from './NightActions.jsx';
import { DayActions } from './DayActions.jsx';
import { VotePanel } from './VotePanel.jsx';
import { VoteResult } from '../VoteResult.jsx';

// Dispatcher for the main action panel: reveal, Hunter shot, dead
// players, then the phase-specific panels.
export function GameActions({ g }) {
  const { S } = g;
  const { me, phase, step } = S;
  const alive = S.players.filter(p => p.alive);
  const others = alive.filter(p => p.id !== me.id);
  const findName = id => S.players.find(p => p.id === id)?.name || 'Unknown player';

  // Pre-spiel hold: last action is being narrated; show its result
  // on the normal day screen, no live actions, no spoiler.
  if (g.endHold) {
    return (
      <Panel eyebrow="The village" title={S.announcement || 'The day ends.'}
        lede="">
        {S.lastVote ? <VoteResult g={g} vote={S.lastVote} compact /> : null}
      </Panel>
    );
  }
  if (phase === 'reveal') {
    return (
      <Panel eyebrow="First night is near" title="Read your cards."
        lede="Your hand starts hidden — tap “Show my card” above to read it. When you’re ready, tap below and turn your attention to the table.">
        {me.ready
          ? <Notice icon="✓">You’re ready. Waiting on {S.players.filter(p => !p.ready).map(p => p.name).join(', ') || 'everyone else'}.</Notice>
          : <button className="button primary full" onClick={() => act('ready')}>
              I’m ready for nightfall <span aria-hidden="true">→</span></button>}
        <p className="footnote">{S.players.filter(p => p.ready).length}/{S.players.length} ready
          {S.players.some(p => !p.ready)
            ? ` — still to ready up: ${S.players.filter(p => !p.ready && p.id !== me.id).map(p => p.name).join(', ') || 'just you'}`
            : ''}</p>
      </Panel>
    );
  }
  if (me.hunterPending) {
    return (
      <Panel eyebrow="Hunter’s last shot" title="Choose someone to take with you."
        lede="You may choose any living player, no matter how you died.">
        <div className="choice-grid">
          {alive.map(player => (
            <Choice key={player.id} player={player}
              onClick={() => act('hunter', { target: player.id })} />
          ))}
        </div>
      </Panel>
    );
  }
  if (step === 'hunter') {
    return <Panel eyebrow="A final shot" title="The Hunter is choosing."
      lede="The village waits for their choice." />;
  }
  if (!me.alive && phase === 'night' && step === 'medium')
    return <MediumDeadPanel g={g} alive={alive} />;
  if (!me.alive) {
    // Death ends your game, not the party leader's moderator job: a dead
    // leader still opens/dismisses the vote after a defense, withdraws
    // nominations, and calls the night.
    if (me.host && phase === 'vote' && S.nomination && !S.nomination.started)
      return <VotePanel g={g} alive={alive} findName={findName} />;
    const nominations = S.nominations || [];
    return (
      <Panel eyebrow="Your story continues" title="You’re out of the village."
        lede="Keep your cards to yourself and stay quiet while the living players finish the game.">
        {me.host && phase === 'day' ? (
          <div className="actions">
            {nominations.map(x => (
              <button key={`${x.by}-${x.target}`} className="button full"
                onClick={() => act('withdraw', { target: x.target })}>
                Withdraw nomination of {findName(x.target)}</button>
            ))}
            <button className="button primary full" onClick={() => act('endDay')}>Call the next night</button>
          </div>
        ) : null}
      </Panel>
    );
  }

  if (phase === 'night')
    return <NightActions g={g} alive={alive} others={others} findName={findName} />;
  if (phase === 'day')
    return <DayActions g={g} alive={alive} findName={findName} />;
  if (phase === 'vote')
    return <VotePanel g={g} alive={alive} findName={findName} />;
  return null;
}
