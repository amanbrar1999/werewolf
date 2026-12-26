import { useEffect, useState } from 'react';
import { act } from '../lib/socket.js';
import { CardFace, Panel } from './primitives.jsx';
import { roleInfo } from '../lib/cards.js';
import { sideKind, sideLabel, winCondition } from '../lib/roles.js';

// Draft mode (Aman + Vyshna, Dec 15): sequential picks in a hidden
// random order. Only the current picker sees offers (choice of 3 from
// the remaining pool, 10s before auto-select); everyone else sees the
// identical waiting screen — no order, no progress, no names.
export function DraftPanel({ g }) {
  const { S } = g;
  const draft = S.draft;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!draft?.yourTurn) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [draft?.yourTurn, draft?.deadline]);
  if (!draft) return null;
  const what = draft.pass === 'role' ? 'role' : draft.pass === 'allegiance' ? 'allegiance' : 'power';
  if (!draft.yourTurn) {
    return (
      <Panel eyebrow="Draft" title="Drafting…"
        lede={`Cards are being drafted one player at a time, in a secret order. Your turn to choose a ${what} card will appear here — keep your phone handy.`}>
        <p className="draft-waiting" role="status">🃏 Someone is choosing…</p>
      </Panel>
    );
  }
  const seconds = Math.max(0, Math.ceil(((draft.deadline || now) - now) / 1000));
  return (
    <Panel eyebrow="Draft" title={`Choose your ${what} card`}
      lede={`Pick one of these three from the remaining pool. ${seconds}s before one is auto-selected. Nobody else can see your offers or your pick.`}>
      <div className="draft-offers">
        {(draft.offers || []).map((id, i) => (
          <button type="button" key={`${id || 'none'}-${i}`} className="draft-offer"
            onClick={() => act('draftPick', { value: id })}>
            {id && draft.pass === 'role' ? (() => {
              const [roleId, side] = id.split('@');
              const allegiance = side || roleId;
              return <CardFace g={g} id={roleId} kind={sideKind(allegiance)}
                typeLabel={`ROLE · ${sideLabel(allegiance).toUpperCase()}`}
                caption={`${roleInfo[roleId]?.caption || ''} ${winCondition(allegiance)}`} />;
            })() : id ? <CardFace g={g} id={id} /> : (
              <article className="playing-card villager" aria-label="No power card">
                <div className="card-topline"><span>POWER</span><span className="card-number">✦</span></div>
                <p className="card-name">No power</p><div className="card-rule" />
                <p className="card-description">Just your allegiance card this game.</p>
              </article>
            )}
          </button>
        ))}
      </div>
    </Panel>
  );
}
