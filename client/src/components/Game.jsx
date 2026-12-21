import { Shell } from './Shell.jsx';
import { OwnHand } from './OwnHand.jsx';
import { StatusBanners } from './StatusBanners.jsx';
import { PlayerList } from './PlayerList.jsx';
import { EventLog } from './EventLog.jsx';
import { SpectatePanel } from './SpectatePanel.jsx';
import { LeaderActions } from './LeaderActions.jsx';
import { CutthroatPanel, BinibroPanel } from './PowerPanels.jsx';
import { GameActions } from './actions/GameActions.jsx';
import { DraftPanel } from './DraftPanel.jsx';

const phaseCopy = {
  draft: ['The draft', 'One player at a time, in a secret order, chooses from three cards. Nobody sees anyone else’s offers or picks.'],
  reveal: ['Cards are dealt', 'Your hand starts hidden — tap “Show my card” to look it over. When everyone is ready, the first night begins.'],
  night: ['Night has fallen', 'Listen to the leader’s prompts and keep the village quiet.'],
  day: ['The village wakes', 'Talk it over, then nominate someone. At most two deaths today — chains can exceed that, then night falls.'],
  vote: ['Make your choice', 'A majority means more than half of the living players who are not silenced.'],
};

export function Game({ g }) {
  const { S } = g;
  const [title, detail] = g.endHold
    ? ['The village', S.announcement || '']
    : phaseCopy[S.phase] || ['The village waits', ''];
  const icon = S.phase === 'night' ? '☾' : S.phase === 'day' ? '☀' : S.phase === 'vote' ? '⚖' : '✦';
  const alive = S.players.filter(p => p.alive);
  const readyCount = S.players.filter(p => p.ready).length;
  const showLeaderTabs = S.me.host && !g.endHold && !['lobby', 'over'].includes(S.phase);
  const showDeadTabs = !g.endHold && !S.me.alive && S.spectate;
  return (
    <Shell g={g} code={S.code}>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">{S.phase === 'reveal' ? 'Deal complete' : `The village · ${S.phase}`}</p>
          <h1>{title}</h1><p className="lede">{detail}</p>
        </div>
        <div className="hero-aside"><span className="phase-chip">{icon} {S.phase}</span></div>
      </section>
      <div className="layout">
        <div className="stack">
          {showLeaderTabs ? (
            <div className="tab-bar" role="tablist">
              <button className={`tab${g.leaderTab === 'game' ? ' active' : ''}`}
                onClick={() => g.setLeaderTab('game')}>Game</button>
              <button className={`tab${g.leaderTab === 'leader' ? ' active' : ''}`}
                onClick={() => g.setLeaderTab('leader')}>Leader actions</button>
            </div>
          ) : null}
          {showDeadTabs ? (
            <div className="tab-bar" role="tablist">
              <button className={`tab${g.deadTab === 'hand' ? ' active' : ''}`}
                onClick={() => g.setDeadTab('hand')}>Your hand</button>
              <button className={`tab${g.deadTab === 'all' ? ' active' : ''}`}
                onClick={() => g.setDeadTab('all')}>All information</button>
            </div>
          ) : null}
          {g.leaderTab === 'leader' && S.me.host
            ? <LeaderActions g={g} />
            : !S.me.alive && g.deadTab === 'all' && S.spectate
              ? <SpectatePanel g={g} />
              : S.phase === 'draft'
                ? <DraftPanel g={g} />
                : <><StatusBanners g={g} /><OwnHand g={g} />{g.endHold ? null : <><CutthroatPanel g={g} /><BinibroPanel g={g} /></>}<GameActions g={g} /></>}
          <EventLog g={g} />
        </div>
        <aside className="stack">
          <section className="panel">
            <div className="panel-head">
              <div><p className="eyebrow">The village</p><h3 className="panel-title">{S.phase === 'reveal' ? 'Ready check' : 'Still standing'}</h3></div>
              <span className="count-pill">{S.phase === 'reveal' ? `${readyCount}/${S.players.length} ready` : `${alive.length} alive`}</span>
            </div>
            <PlayerList g={g} showCards={false} />
          </section>
        </aside>
      </div>
    </Shell>
  );
}

// Temporary pop-ups for information that matters to you, so it can't be
// missed in a panel: new readings, being silenced/charmed/marked/nominated,
