import { useState } from 'react';
import { roleInfo, cardIllustration } from '../lib/cards.js';
import { act } from '../lib/socket.js';
import { CardFace, Notice } from './primitives.jsx';
import { PlayerList } from './PlayerList.jsx';
import { RoundTable } from './RoundTable.jsx';
import { Shell } from './Shell.jsx';

function QtyControls({ id, amount, onChange, readOnly }) {
  if (readOnly) return (
    <div className="quantity readonly" aria-label={`${amount} ${id} cards`}>
      <strong>{amount} {amount === 1 ? 'card' : 'cards'}</strong>
    </div>
  );
  return (
    <div className="quantity">
      <button className="button icon-button" aria-label={`Remove one ${id}`}
        onClick={() => onChange(id, -1)} disabled={amount <= 0}>−</button>
      <strong>{amount} {amount === 1 ? 'card' : 'cards'}</strong>
      <button className="button icon-button" aria-label={`Add one ${id}`}
        onClick={() => onChange(id, 1)}>+</button>
    </div>
  );
}

function DeckFan({ count }) {
  const n = Math.min(8, count);
  return (
    <span className="deck-fan" aria-label={`${count} cards`}>
      {Array.from({ length: n }, (_, i) => (
        <span className="deck-back" key={i}
          style={{ zIndex: i, transform: `translateX(${i * -7}px) rotate(${(i - n / 2) * 3}deg)` }}>
          {i === n - 1 ? '✦' : ''}</span>
      ))}
    </span>
  );
}

export function Lobby({ g }) {
  const { S } = g;
  const [armedLeave, setArmedLeave] = useState(false);
  const { me, players, settings, code } = S;
  const count = players.length;
  const wolves = Number(settings.werewolves), tanners = Number(settings.tanners);
  const minions = Number(settings.minions || 0), piedpiper = Number(settings.piedpiper || 0);
  const masons = Number(settings.masons || 0);
  const sleeping = Math.min(wolves, Number(settings.sleepingWolves || 0));
  const villagers = Math.max(0, count - wolves - tanners - minions - piedpiper - masons);
  const selectedPowers = S.powers.filter(power => settings.powers[power.id]);
  const powerGroups = [
    { title: 'Villager-only powers', note: 'Always dealt with Villager allegiance.',
      items: S.powers.filter(power => roleInfo[power.id]?.villagerOnly) },
    { title: 'Werewolf-only powers', note: 'Always dealt with Werewolf allegiance.',
      items: S.powers.filter(power => roleInfo[power.id]?.wolfOnly) },
    { title: 'Powers for both sides', note: 'Can go to Villagers or Werewolves; they may also be dealt to a Tanner.',
      items: S.powers.filter(power => !roleInfo[power.id]?.villagerOnly && !roleInfo[power.id]?.wolfOnly) },
  ];
  const powerCardCount = selectedPowers.length;
  const wolfOnlyPowerCount = selectedPowers.filter(power => roleInfo[power.id]?.wolfOnly).length;
  const wolfOnlyNeedsWerewolves = wolfOnlyPowerCount > wolves - sleeping;
  const villagerSide = count - wolves - tanners - minions - piedpiper;
  const guardianNeedsWard = Boolean(settings.powers.guardianangel) && villagerSide < 2;
  const canDeal = count >= 4 && wolves >= 1 &&
    wolves + tanners + minions + piedpiper + masons <= count &&
    wolves < count - wolves && !wolfOnlyNeedsWerewolves && !guardianNeedsWard &&
    powerCardCount <= count - piedpiper;
  const deckCount = wolves + tanners + minions + piedpiper + masons + villagers;

  const changeRole = (id, delta) => {
    const next = { ...settings, powers: { ...settings.powers } };
    const key = id === 'werewolf' ? 'werewolves' : id === 'minion' ? 'minions'
      : id === 'piedpiper' ? 'piedpiper' : id === 'mason' ? 'masons' : 'tanners';
    next[key] = id === 'mason'
      ? (delta > 0 ? 2 : 0)
      : Math.max(0, Math.min(id === 'piedpiper' ? 1 : 20, Number(next[key] || 0) + delta));
    act('settings', { value: next });
  };
  const togglePower = id => act('settings',
    { value: { ...settings, powers: { ...settings.powers, [id]: !settings.powers[id] } } });
  const deckItem = (id, n, controls) => (
    <div className="deck-item" key={id}><CardFace g={g} id={id} quantity={n} />{controls}</div>
  );

  const readOnly = !me.host;
  const setup = (
    <section className="panel setup-panel">
      <div className="panel-head">
        <div><p className="eyebrow">{readOnly ? 'Setup phase' : 'Build the deck'}</p>
          <h2 className="panel-title">{readOnly ? 'The deck being built' : 'Choose your cards'}</h2>
          <p>{readOnly
            ? 'This is the same setup the party leader sees, updating live as they change it. It is read-only — wait for the leader to start the game.'
            : 'Pick the allegiance cards, then add any powers you want in play. The deck is shuffled and dealt to every phone.'}</p></div>
        <span className="count-pill">{count} {count === 1 ? 'seat' : 'seats'}</span>
      </div>
      {readOnly ? (
        <div className="setup-waiting" role="status">
          <span aria-hidden="true">⏳</span>
          <span><strong>Setup phase.</strong> Waiting for the party leader to finish the deck and start the game.</span>
        </div>
      ) : null}
      <div className="deck-grid">
        {deckItem('werewolf', wolves, <QtyControls id="werewolf" amount={wolves} onChange={changeRole} readOnly={readOnly} />)}
        {deckItem('tanner', tanners, <QtyControls id="tanner" amount={tanners} onChange={changeRole} readOnly={readOnly} />)}
        {deckItem('minion', minions, <QtyControls id="minion" amount={minions} onChange={changeRole} readOnly={readOnly} />)}
        {deckItem('piedpiper', piedpiper, <QtyControls id="piedpiper" amount={piedpiper} onChange={changeRole} readOnly={readOnly} />)}
        {deckItem('mason', masons, <QtyControls id="mason" amount={masons} onChange={changeRole} readOnly={readOnly} />)}
        {deckItem('villager', villagers,
          <div className="auto-count">{count >= wolves + tanners + minions + piedpiper + masons
            ? 'Fills the remaining seats' : 'Need more seats for this deck'}</div>)}
      </div>
      <div className="rule-line" />
      <div className="panel-head"><div>
        <p className="eyebrow">Optional cards</p><h3 className="panel-title">Powers in the deck</h3>
        <p>Power cards are dealt separately, so Masons can hold powers too. The Pied Piper never gets an additional power.</p></div></div>
      <div className="power-groups">
        {powerGroups.map(group => (
          <section className="power-group" key={group.title}>
            <div className="power-group-head"><h4>{group.title}</h4><p>{group.note}</p></div>
            <div className="power-grid">
              {group.items.map(power => (
                <button type="button" key={power.id}
                  className={`power-option${settings.powers[power.id] ? ' selected' : ''}${readOnly ? ' readonly' : ''}`}
                  aria-pressed={Boolean(settings.powers[power.id])}
                  disabled={readOnly}
                  onClick={() => togglePower(power.id)}>
                  <span className="power-art" aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: cardIllustration(power.id) }} />
                  <span><strong>{g.roleName(power.id)}
                    {S.balance?.sideWeights?.[power.id] ? (() => {
                      const [v, w] = S.balance.sideWeights[power.id];
                      const fmt = n => (n > 0 ? '+' : '') + n;
                      const info = roleInfo[power.id];
                      return (
                        <span className="weight-chip"
                          title="Balance weight: villager-side / wolf-side">
                          {info?.wolfOnly ? '–' : fmt(v)} / {info?.villagerOnly ? '–' : fmt(w)}
                        </span>);
                    })() : null}</strong>
                    <small>{g.vanillaText(roleInfo[power.id]?.caption || 'A secret ability for the night.')}</small></span>
                  <span className="power-check" aria-hidden="true">{settings.powers[power.id] ? '✓' : readOnly ? '—' : '+'}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      <div className="deck-summary">
        <span><strong>{deckCount}</strong> allegiance cards · <strong>{powerCardCount}</strong> power cards</span>
        <DeckFan count={deckCount + powerCardCount} />
      </div>
      {S.balance ? (
        <div className="balance-meter" role="status">
          <div className="balance-head">
            <span>⚖️ Deck balance</span>
            <strong>{S.balance.total > 0 ? '+' : ''}{S.balance.total} · {S.balance.label}</strong>
          </div>
          <div className="balance-bar" aria-hidden="true">
            <span className="balance-fill" style={{
              left: S.balance.total < 0 ? `${50 + Math.max(-50, S.balance.total * 2.5)}%` : '50%',
              width: `${Math.min(50, Math.abs(S.balance.total) * 2.5)}%`,
              background: Math.abs(S.balance.total) <= 2 ? '#9db380'
                : S.balance.total > 0 ? '#7aa2c9' : '#c96a5a',
            }} />
            <span className="balance-center" />
          </div>
          <small>Negative favors the werewolves, positive favors the village.
            Each power shows villager-side / wolf-side weights; the net total uses
            the expected value over the allegiance they could land on.</small>
          {readOnly ? null : (
            <button className="button small" onClick={() => act('autoDeck')}>
              🎲 Automatic: build a balanced deck</button>
          )}
        </div>
      ) : null}
      {!canDeal ? (
        <Notice icon="!" style={{ marginTop: 14 }}>
          {count < 4 ? 'Invite at least four players to begin.'
            : wolves < 1 ? 'Choose at least one werewolf.'
            : wolves + tanners + minions + piedpiper + masons > count ? 'There are more allegiance cards than players.'
            : wolfOnlyNeedsWerewolves ? (sleeping
              ? 'Wolf-only powers need awake werewolves — add a werewolf or reduce sleeping wolves.'
              : 'Add one Werewolf for each wolf-only power.')
            : guardianNeedsWard ? 'The Guardian Angel needs another Villager or Mason to guard — add a villager-side card.'
            : powerCardCount > count - piedpiper ? (piedpiper
              ? 'The Pied Piper gets no additional power — remove a power card or add a player.'
              : 'There are more power cards than players.')
            : 'Werewolves must start outnumbered by everyone else.'}
        </Notice>
      ) : null}
      {readOnly ? (
        <div className="setup-waiting" role="status">
          <span aria-hidden="true">⏳</span>
          <span>{canDeal
            ? 'Deck is ready — waiting for the party leader to shuffle and deal.'
            : 'Waiting for the party leader to finish setting up.'}</span>
        </div>
      ) : (
        <div className="actions">
          <button className="button primary full" onClick={() => act('start')} disabled={!canDeal}>
            {settings.draftMode && settings.draftMode !== 'off'
              ? <>Start the draft <span aria-hidden="true">↗</span></>
              : <>Shuffle &amp; deal the cards <span aria-hidden="true">↗</span></>}</button>
        </div>
      )}
      <div className="notice" style={{ marginTop: 14 }}>
        <span className="notice-icon">🏷️</span>
        <span>Role names: {settings.vanillaNames
          ? 'vanilla (Copycat, Bomb, Roulette…)'
          : 'friend-group puns (Vyshnanator, Terrorist, Vishvegas…)'}</span>
        {readOnly ? null : (
          <button className="button small" onClick={() =>
            act('settings', { value: { ...settings, vanillaNames: !settings.vanillaNames } })}>
            {settings.vanillaNames ? 'Use pun names' : 'Use vanilla names'}</button>
        )}
      </div>
      <div className="notice" style={{ marginTop: 14 }}>
        <span className="notice-icon">🌙</span>
        <span>First night: werewolves {settings.firstNightKill
          ? 'may kill' : 'recognize each other but do not kill'}.</span>
        {readOnly ? null : (
          <button className="button small" onClick={() =>
            act('settings', { value: { ...settings, firstNightKill: !settings.firstNightKill } })}>
            {settings.firstNightKill ? 'Turn kill off' : 'Allow first-night kill'}</button>
        )}
      </div>
      <div className="notice" style={{ marginTop: 14 }}>
        <span className="notice-icon">🐺💤</span>
        <span>Sleeping wolves: <strong>{sleeping} of {wolves}</strong> werewolves start
          asleep, believing they are villagers. One wakes at random each night and
          joins the pack; until then the pack does not see them, detectors still
          read them as werewolves, and they count toward parity.</span>
        {readOnly ? null : (
          <span className="quantity">
            <button className="button icon-button" aria-label="One fewer sleeping wolf"
              disabled={sleeping <= 0}
              onClick={() => act('settings', { value: { ...settings, sleepingWolves: sleeping - 1 } })}>−</button>
            <strong>{sleeping}</strong>
            <button className="button icon-button" aria-label="One more sleeping wolf"
              disabled={sleeping >= wolves}
              onClick={() => act('settings', { value: { ...settings, sleepingWolves: sleeping + 1 } })}>+</button>
          </span>
        )}
      </div>
      <div className="notice" style={{ marginTop: 14 }}>
        <span className="notice-icon">🃏</span>
        <span>Draft mode: {settings.draftMode === 'allegiance'
          ? 'players draft their allegiance card (choice of 3, secret order, 10s per pick); powers are dealt at random.'
          : settings.draftMode === 'power'
            ? 'players draft their power card (choice of 3, secret order, 10s per pick); allegiances are dealt at random.'
            : settings.draftMode === 'both'
              ? 'players draft allegiance, then power, in two passes (choice of 3, secret order, 10s per pick).'
              : 'off — cards are shuffled and dealt at random.'}</span>
        {readOnly ? null : (
          <span className="draft-mode-picker" role="group" aria-label="Draft mode">
            {[['off', 'Off'], ['allegiance', 'Allegiance'], ['power', 'Power'], ['both', 'Both']].map(([mode, label]) => (
              <button key={mode} type="button"
                className={`button small${(settings.draftMode || 'off') === mode ? ' primary' : ''}`}
                aria-pressed={(settings.draftMode || 'off') === mode}
                onClick={() => act('settings', { value: { ...settings, draftMode: mode } })}>
                {label}</button>
            ))}
          </span>
        )}
      </div>
      <p className="footnote">Everyone else receives a Villager card. Masons are villagers who recognize each other and can hold powers — but nobody may claim to be a Mason or say the word during the day. Wolf-only powers go to Werewolves; other powers may land on any allegiance except the Pied Piper, who gets no additional power.</p>
    </section>
  );

  async function copyCode() {
    try { await navigator.clipboard.writeText(code); alert(`Lobby code ${code} copied.`); }
    catch { alert(`Share this lobby code: ${code}`); }
  }

  return (
    <Shell g={g} code={code}>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">Lobby · {code}</p><h1>Set the table.</h1>
          <p className="lede">{me.host
            ? 'Build the card deck and deal when your village is ready.'
            : 'Setup phase — you have a seat. Watch the deck come together and wait for the party leader to start.'}</p>
        </div>
        <div className="hero-aside">
          <span className="phase-chip">{count} {count === 1 ? 'player' : 'players'} joined</span></div>
      </section>
      <div className="layout">
        <div className="stack">
          {setup}
          <section className="panel">
            <div className="panel-head"><div>
              <p className="eyebrow">Share the invitation</p><h3 className="panel-title">Lobby code</h3>
              <p>Everyone at the table joins with this code.</p></div></div>
            <div className="code-box"><strong>{code}</strong>
              <button className="button small" onClick={copyCode}>Copy code</button></div>
          </section>
          <section className="panel">
            <div className="panel-head"><div>
              <p className="eyebrow">Change of plans?</p><h3 className="panel-title">Leave lobby</h3>
              <p>{me.host
                ? (count > 1
                  ? 'Leadership passes to the next player at the table.'
                  : 'You are the last player — leaving closes this lobby.')
                : 'Your seat is removed; you can rejoin with the code while setup lasts.'}</p></div></div>
            <button className="button danger full" onClick={() => {
              if (armedLeave) g.leaveLobby(); else setArmedLeave(true);
            }}>{armedLeave ? 'Tap again to leave' : 'Leave lobby'}</button>
          </section>
        </div>
        <aside className="stack">
          <section className="panel">
            <div className="panel-head">
              <div><p className="eyebrow">Around the table</p><h3 className="panel-title">Seat order</h3>
                <p>{me.host
                  ? 'Drag players around the round table to match your circle.'
                  : 'Seat numbers follow the circle around the table.'}</p></div>
              <span className="count-pill">{count} at the table</span>
            </div>
            <RoundTable g={g} />
            <PlayerList g={g} showCards={false} seatControls={me.host} removeControls={me.host} />
          </section>
        </aside>
      </div>
    </Shell>
  );
}
