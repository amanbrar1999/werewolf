import { useState } from 'react';
import { cardIllustration } from '../lib/cards.js';
import { act } from '../lib/socket.js';
import { isSingle, singleRoleLabel } from '../lib/roles.js';

export function PlayerList({ g, showCards, seatControls = false, removeControls = false }) {
  const { S } = g;
  const [armedRemove, setArmedRemove] = useState(null);
  const aroundTable = [...S.players].sort((a, b) => a.seat - b.seat);
  return (
    <div className="player-list">
      {aroundTable.map((player, index) => {
        const isMe = player.id === S.me.id;
        const allegiance = player.cards?.[0];
        const power = player.cards?.[1];
        const status = showCards
          ? isSingle(S)
            ? (allegiance ? singleRoleLabel(g, allegiance, power) : 'No role')
            : `${allegiance ? g.roleName(allegiance) : 'No allegiance'} · ${power ? g.roleName(power) : 'No power'}`
          : S.phase === 'reveal' ? (player.ready ? '✓ Ready' : 'Not ready yet')
          : S.phase === 'lobby' ? 'At the table'
          : player.alive === false ? 'Eliminated'
          : player.silenced ? 'Silenced today' : 'Alive';
        return (
          <div className={`player-row${S.phase === 'reveal' ? (player.ready ? ' is-ready' : ' not-ready') : ''}`} key={player.id}>
            <span className="avatar" aria-label={`Seat ${index + 1}`}>{index + 1}</span>
            <span className="player-copy">
              <span className="player-name">{player.name}
                {isMe ? <span className="you-tag">You</span> : null}
                {player.wolf && !isMe ? <span className="you-tag">🐺 Pack</span> : null}
              </span>
              <span className="player-meta">{status}{player.id === S.players[0].id ? ' · Leader' : ''}
                {player.promisedPrince && player.publicAllegiance
                  ? ` · Prince that was Promised · Allegiance: ${g.roleName(player.publicAllegiance)}`
                  : player.prince ? ` · ${g.roleName('prince')}` : ''}</span>
            </span>
            <span className={`status-dot${player.alive === false ? ' out' : ''}${S.phase === 'reveal' ? (player.ready ? ' ready' : ' waiting') : ''}`}
              aria-label={S.phase === 'reveal' ? (player.ready ? 'ready' : 'not ready yet')
                : player.alive === false ? 'eliminated' : 'living'} />
            {showCards ? (
              <span className="player-cards">
                {(isSingle(S) ? [power || allegiance].filter(Boolean)
                  : (player.cards || []).filter(Boolean)).map(card => (
                  <span className="mini-card" key={card} role="img" aria-label={g.roleName(card)}
                    title={g.roleName(card)} dangerouslySetInnerHTML={{ __html: cardIllustration(card) }} />
                ))}
              </span>
            ) : null}
            {removeControls && !isMe && player.id !== S.players[0].id ? (
              <button className={`button small remove-button${armedRemove === player.id ? ' danger' : ''}`}
                aria-label={`Remove ${player.name} from the lobby`}
                onClick={() => {
                  if (armedRemove === player.id) {
                    setArmedRemove(null);
                    act('removePlayer', { target: player.id });
                  } else setArmedRemove(player.id);
                }}>{armedRemove === player.id ? 'Tap again' : 'Remove'}</button>
            ) : null}
            {seatControls ? (
              <span className="seat-controls">
                <button className="seat-button" aria-label={`Move ${player.name} one seat earlier`}
                  onClick={() => act('moveSeat', { target: player.id, value: -1 })}>↑</button>
                <button className="seat-button" aria-label={`Move ${player.name} one seat later`}
                  onClick={() => act('moveSeat', { target: player.id, value: 1 })}>↓</button>
              </span>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
