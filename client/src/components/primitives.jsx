import { roleInfo, cardIllustration } from '../lib/cards.js';
import { act } from '../lib/socket.js';

// Shared building blocks: cards, notices, choice buttons, panels.
// kind/caption/typeLabel/name override the defaults for the unified
// single-role card (side color + win condition on one card).
export function CardFace({ g, id, quantity = null, shake = false,
  kind = null, caption = null, typeLabel = null, name = null }) {
  const card = roleInfo[id] || { name: id, kind: 'villager', caption: '', type: '' };
  const countText = quantity === null ? (card.type === 'POWER' ? 'POWER' : 'ROLE') : `× ${quantity}`;
  const displayName = name || g.roleName(id);
  return (
    <article className={`playing-card ${kind || card.kind}${shake ? ' shake' : ''}`} aria-label={`${displayName} card`}>
      <div className="card-topline"><span>{typeLabel || card.type}</span>
        <span className="card-number">{countText.startsWith('×') ? countText.slice(2) : '✦'}</span></div>
      <div className="card-art" dangerouslySetInnerHTML={{ __html: cardIllustration(id) }} />
      <p className="card-name">{displayName}</p><div className="card-rule" />
      <p className="card-description">{g.vanillaText(caption ?? card.caption)}</p>
    </article>
  );
}

export function Notice({ icon, children, style }) {
  return <div className="notice" style={style}><span className="notice-icon">{icon}</span><span>{children}</span></div>;
}

export function Choice({ player, glyph = '✦', note, mark = '→', selected, disabled, onClick }) {
  return (
    <button className={`choice${selected ? ' selected' : ''}`} disabled={disabled} onClick={onClick}>
      <span className="choice-glyph">{glyph}</span>
      <span className="choice-name">{player.name}{note ? <><br /><span className="choice-note">{note}</span></> : null}</span>
      {mark ? <span className="choice-mark">{mark}</span> : null}
    </button>
  );
}

export function ActionChoice({ player, note, onPick }) {
  return <Choice player={player} glyph={player.wolf ? '🐺' : '✦'} note={note}
    onClick={() => onPick(player.id)} />;
}

export function Panel({ eyebrow, title, lede, children }) {
  return (
    <section className="panel">
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      {title ? <h2>{title}</h2> : null}
      {lede ? <p className="lede">{lede}</p> : null}
      {children}
    </section>
  );
}

export function SeenPanel({ eyebrow, title, seen, g }) {
  return (
    <Panel eyebrow={eyebrow} title={title}>
      <div className="end-banner">
        <p style={{ margin: 0, color: 'var(--cream)', fontSize: 16 }}>{g.vanillaText(seen || '')}</p>
      </div>
      <div className="actions">
        <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
      </div>
    </Panel>
  );
}

export function TwoChoice({ g, eyebrow, title, secondTitle = 'Choose the second.', lede, pool, glyph, firstLabel, changeLabel, extra, noteFor }) {
  const first = g.S.players.find(p => p.id === g.firstPick);
  if (!first) {
    return (
      <Panel eyebrow={eyebrow} title={title} lede={lede}>
        <div className="choice-grid">
          {pool.map(player => (
            <Choice key={player.id} player={player} glyph={glyph}
              note={noteFor ? noteFor(player) : ''}
              onClick={() => g.setFirstPick(player.id)} />
          ))}
        </div>
        {extra}
      </Panel>
    );
  }
  return (
    <Panel eyebrow={eyebrow} title={secondTitle} lede={<>{firstLabel} <strong>{first.name}</strong>.</>}>
      <div className="actions">
        <button className="button small" onClick={() => g.setFirstPick(null)}>{changeLabel}</button>
      </div>
      <div className="choice-grid">
        {pool.filter(p => p.id !== first.id).map(player => (
          <Choice key={player.id} player={player} glyph={glyph}
            note={noteFor ? noteFor(player) : ''}
            onClick={() => act('power', { target: first.id, target2: player.id })} />
        ))}
      </div>
    </Panel>
  );
}
