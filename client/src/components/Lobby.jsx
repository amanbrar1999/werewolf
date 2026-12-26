import { useState } from 'react';
import { roleInfo, cardIllustration } from '../lib/cards.js';
import { builderSide, sideToggleable, captionFor } from '../lib/roles.js';
import { act } from '../lib/socket.js';
import { CardFace, Notice } from './primitives.jsx';
import { PlayerList } from './PlayerList.jsx';
import { RoundTable } from './RoundTable.jsx';
import { Shell } from './Shell.jsx';

// Lobby / setup information architecture (Aman, Dec 26 — the setup
// screen had grown bloated):
//   Primary, always visible: seat count, non-default setting chips,
//   the deck builder (allegiance cards, or single-role groups),
//   deck summary + balance + Automatic, and the deal button.
//   Collapsible: each power/role group (selected cards stay visible
//   as chips on the collapsed header) and one "Game settings" section
//   holding card mode, draft mode, sleeping wolves, first-night kill,
//   and role names — its header chips show every non-default value, so
//   leader and non-leaders alike can see the setup at a glance and
//   reach any option in at most two taps. Non-leaders get the same
//   structure read-only, updating live.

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

// Collapsible deck group: header carries the selected count and the
// selected cards as chips, so a collapsed group still shows exactly
// what is in the deck.
function DeckGroup({ title, note, selectedChips, children }) {
  return (
    <details className="deck-group">
      <summary>
        <span className="deck-group-title">{title}</span>
        <span className="count-pill">{selectedChips.length} in deck</span>
        {selectedChips.length ? (
          <span className="chip-row">{selectedChips.map(chip => (
            <span className="setup-chip" key={chip}>{chip}</span>))}</span>
        ) : <span className="deck-group-none">None selected</span>}
      </summary>
      <div className="deck-group-body">
        {note ? <p className="footnote">{note}</p> : null}
        {children}
      </div>
    </details>
  );
}

export function Lobby({ g }) {
  const { S } = g;
  const [armedLeave, setArmedLeave] = useState(false);
  const { me, players, settings, code } = S;
  const count = players.length;
  const single = settings.cardMode === 'single';
  const roles = settings.roles || {};
  const roleSides = settings.roleSides || {};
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
  // Single-role deck math: explicit roles + plain Villager filler.
  const explicitRoles = Object.values(roles).reduce((sum, n) => sum + Number(n || 0), 0);
  const plainWerewolves = Number(roles.werewolf || 0);
  const villagerFiller = count - explicitRoles;
  const rolesOverflow = single && villagerFiller < 0;
  const sleepingNeedsPlain = single && sleeping > plainWerewolves;
  const canDeal = count >= 4 && wolves >= 1 &&
    wolves + tanners + minions + piedpiper + masons <= count &&
    wolves < count - wolves && !wolfOnlyNeedsWerewolves && !guardianNeedsWard &&
    powerCardCount <= count - piedpiper && !rolesOverflow && !sleepingNeedsPlain;
  const deckCount = wolves + tanners + minions + piedpiper + masons + villagers;

  const readOnly = !me.host;
  const send = next => act('settings', { value: next });
  const changeRole = (id, delta) => {
    const next = { ...settings, powers: { ...settings.powers } };
    const key = id === 'werewolf' ? 'werewolves' : id === 'minion' ? 'minions'
      : id === 'piedpiper' ? 'piedpiper' : id === 'mason' ? 'masons' : 'tanners';
    next[key] = id === 'mason'
      ? (delta > 0 ? 2 : 0)
      : Math.max(0, Math.min(id === 'piedpiper' ? 1 : 20, Number(next[key] || 0) + delta));
    send(next);
  };
  const togglePower = id => send(
    { ...settings, powers: { ...settings.powers, [id]: !settings.powers[id] } });
  const deckItem = (id, n, controls) => (
    <div className="deck-item" key={id}><CardFace g={g} id={id} quantity={n} />{controls}</div>
  );

  // ---- single-role builder ----
  const roleCap = id => id === 'mason' ? 2 : id === 'piedpiper' ? 1
    : roleInfo[id]?.type === 'POWER' ? 1 : 20;
  const changeSingleRole = (id, delta) => {
    const next = { ...roles };
    const step = id === 'mason' ? 2 : 1;
    const value = Math.max(0, Math.min(roleCap(id), Number(next[id] || 0) + delta * step));
    if (value) next[id] = value; else delete next[id];
    send({ ...settings, roles: next });
  };
  const setRoleSide = (id, side) => {
    const next = { ...roleSides };
    if (side === 'werewolf') next[id] = 'werewolf'; else delete next[id];
    send({ ...settings, roleSides: next });
  };
  const weightChip = id => {
    const weights = S.balance?.sideWeights?.[id];
    if (!weights) return null;
    const [v, w] = weights;
    const fmt = n => (n > 0 ? '+' : '') + n;
    if (single) {
      const side = builderSide(id, roleSides);
      return <span className="weight-chip" title={`Balance weight on the ${side} side`}>
        {fmt(side === 'werewolf' ? w : v)}</span>;
    }
    const info = roleInfo[id];
    return (
      <span className="weight-chip" title="Balance weight: villager-side / wolf-side">
        {info?.wolfOnly ? '–' : fmt(v)} / {info?.villagerOnly ? '–' : fmt(w)}
      </span>);
  };
  const roleRow = id => {
    const amount = Number(roles[id] || 0);
    const side = roleInfo[id]?.type === 'POWER' ? builderSide(id, roleSides) : null;
    return (
      <div className={`role-row${amount ? ' selected' : ''}${side === 'werewolf' ? ' wolf-side' : ''}`} key={id}>
        <span className="power-art" aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: cardIllustration(id) }} />
        <span className="role-row-copy">
          <strong>{g.roleName(id)}{roleInfo[id]?.type === 'POWER' ? weightChip(id) : null}</strong>
          <small>{g.vanillaText(captionFor(id))}</small>
          {sideToggleable(id) && !readOnly ? (
            <span className="side-toggle" role="group" aria-label={`${g.roleName(id)} side`}>
              {[['villager', 'Villager side'], ['werewolf', 'Werewolf side']].map(([value, label]) => (
                <button key={value} type="button"
                  className={`button small${side === value ? ' primary' : ''}`}
                  aria-pressed={side === value}
                  onClick={() => setRoleSide(id, value)}>{label}</button>
              ))}
            </span>
          ) : sideToggleable(id) ? (
            <small className="role-side-note">{side === 'werewolf' ? 'Werewolf side' : 'Villager side'}</small>
          ) : null}
        </span>
        {readOnly ? (
          <span className="quantity readonly"><strong>× {amount}</strong></span>
        ) : (
          <span className="quantity role-quantity">
            <button className="button icon-button" aria-label={`Remove one ${id} role`}
              onClick={() => changeSingleRole(id, -1)} disabled={amount <= 0}>−</button>
            <strong>{amount}</strong>
            <button className="button icon-button" aria-label={`Add one ${id} role`}
              onClick={() => changeSingleRole(id, 1)} disabled={amount >= roleCap(id)}>+</button>
          </span>
        )}
      </div>
    );
  };
  const powerIds = S.powers.map(p => p.id);
  const singleGroups = [
    { title: 'Villager side',
      note: 'Blue cards. Plain Villagers fill the remaining seats.',
      ids: ['villager', ...powerIds.filter(id => builderSide(id, roleSides) === 'villager')],
      chips: [
        ...(villagerFiller > 0 ? [`${g.roleName('villager')} × ${villagerFiller}`] : []),
        ...powerIds.filter(id => roles[id] && builderSide(id, roleSides) === 'villager')
          .map(id => g.roleName(id)),
      ] },
    { title: 'Werewolf side',
      note: 'Red cards. Wolf-side roles wake with the pack.',
      ids: ['werewolf', ...powerIds.filter(id => builderSide(id, roleSides) === 'werewolf')],
      chips: [
        ...(plainWerewolves ? [`${g.roleName('werewolf')} × ${plainWerewolves}`] : []),
        ...powerIds.filter(id => roles[id] && builderSide(id, roleSides) === 'werewolf')
          .map(id => g.roleName(id)),
      ] },
    { title: 'Neutral & special',
      note: 'Tanner, Minion, Pied Piper, and the Mason pair are plain roles in single-role mode — they hold no extra power. Sleeping wolves are set in Game settings and need plain Werewolf cards.',
      ids: ['tanner', 'minion', 'piedpiper', 'mason'],
      chips: ['tanner', 'minion', 'piedpiper', 'mason']
        .filter(id => roles[id])
        .map(id => roles[id] > 1 ? `${g.roleName(id)} × ${roles[id]}` : g.roleName(id)) },
  ];

  // Non-default settings at a glance (card mode always shown so the
  // toggle is discoverable; the rest only when they differ).
  const settingChips = [
    single ? '🃏 Single role cards' : '🃏 Allegiance + Power cards',
    ...(settings.draftMode && settings.draftMode !== 'off'
      ? [`Draft: ${settings.draftMode}`] : []),
    ...(sleeping ? [`Sleeping wolves: ${sleeping}`] : []),
    ...(settings.firstNightKill ? ['First-night kill on'] : []),
    ...(settings.vanillaNames ? ['Vanilla names'] : []),
  ];

  const setup = (
    <section className="panel setup-panel">
      <div className="panel-head">
        <div><p className="eyebrow">{readOnly ? 'Setup phase' : 'Build the deck'}</p>
          <h2 className="panel-title">{readOnly ? 'The deck being built' : 'Choose your cards'}</h2>
          <p>{readOnly
            ? 'This is the same setup the party leader sees, updating live as they change it. It is read-only — wait for the leader to start the game.'
            : single
              ? 'One role card per player. Pick the roles; plain Villagers fill the remaining seats.'
              : 'Pick the allegiance cards, then add any powers you want in play. The deck is shuffled and dealt to every phone.'}</p></div>
        <span className="count-pill">{count} {count === 1 ? 'seat' : 'seats'}</span>
      </div>
      {readOnly ? (
        <div className="setup-waiting" role="status">
          <span aria-hidden="true">⏳</span>
          <span><strong>Setup phase.</strong> Waiting for the party leader to finish the deck and start the game.</span>
        </div>
      ) : null}
      <div className="chip-row setup-chips" aria-label="Current game settings">
        {settingChips.map(chip => <span className="setup-chip" key={chip}>{chip}</span>)}
      </div>

      {single ? (
        <div className="power-groups">
          {singleGroups.map(group => (
            <DeckGroup key={group.title} title={group.title} note={group.note}
              selectedChips={group.chips}>
              <div className="role-rows">
                {group.ids.map(id => id === 'villager' ? (
                  <div className="role-row selected" key={id}>
                    <span className="power-art" aria-hidden="true"
                      dangerouslySetInnerHTML={{ __html: cardIllustration(id) }} />
                    <span className="role-row-copy">
                      <strong>{g.roleName(id)}</strong>
                      <small>{g.vanillaText(captionFor(id))}</small>
                    </span>
                    <span className="auto-count">
                      {villagerFiller >= 0
                        ? `× ${villagerFiller} · fills the remaining seats`
                        : 'Need more seats for this deck'}</span>
                  </div>
                ) : roleRow(id))}
              </div>
            </DeckGroup>
          ))}
        </div>
      ) : (<>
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
            <DeckGroup key={group.title} title={group.title} note={group.note}
              selectedChips={group.items.filter(p => settings.powers[p.id])
                .map(p => g.roleName(p.id))}>
              <div className="power-grid">
                {group.items.map(power => (
                  <button type="button" key={power.id}
                    className={`power-option${settings.powers[power.id] ? ' selected' : ''}${readOnly ? ' readonly' : ''}`}
                    aria-pressed={Boolean(settings.powers[power.id])}
                    disabled={readOnly}
                    onClick={() => togglePower(power.id)}>
                    <span className="power-art" aria-hidden="true"
                      dangerouslySetInnerHTML={{ __html: cardIllustration(power.id) }} />
                    <span><strong>{g.roleName(power.id)}{weightChip(power.id)}</strong>
                      <small>{g.vanillaText(roleInfo[power.id]?.caption || 'A secret ability for the night.')}</small></span>
                    <span className="power-check" aria-hidden="true">{settings.powers[power.id] ? '✓' : readOnly ? '—' : '+'}</span>
                  </button>
                ))}
              </div>
            </DeckGroup>
          ))}
        </div>
      </>)}

      <div className="deck-summary">
        <span>{single
          ? <><strong>{count}</strong> role cards · <strong>{powerCardCount}</strong> special roles</>
          : <><strong>{deckCount}</strong> allegiance cards · <strong>{powerCardCount}</strong> power cards</>}</span>
        <DeckFan count={single ? count : deckCount + powerCardCount} />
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
          <small>{single
            ? 'Negative favors the werewolves, positive favors the village. Each role shows its exact weight on the side it sits.'
            : 'Negative favors the werewolves, positive favors the village. Each power shows villager-side / wolf-side weights; the net total uses the expected value over the allegiance they could land on.'}</small>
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
            : rolesOverflow ? 'There are more role cards than players — remove a role or add a player.'
            : sleepingNeedsPlain ? 'Sleeping wolves need plain Werewolf cards — add one or reduce sleeping wolves.'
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

      <details className="deck-group game-settings">
        <summary>
          <span className="deck-group-title">⚙ Game settings</span>
          <span className="chip-row">
            {settingChips.slice(1).length
              ? settingChips.slice(1).map(chip => (
                <span className="setup-chip" key={chip}>{chip}</span>))
              : <span className="setup-chip">All defaults</span>}
          </span>
        </summary>
        <div className="deck-group-body">
          <div className="setting-row">
            <span className="setting-copy">
              <strong>🃏 Cards</strong>
              <small>{single
                ? 'Single role: one unified role card per player (Seer, Werewolf, Hunter…).'
                : 'Allegiance + Power: everyone holds an allegiance card and maybe a power card.'}</small>
            </span>
            {readOnly ? null : (
              <span className="draft-mode-picker" role="group" aria-label="Card mode">
                {[['two', 'Allegiance + Power'], ['single', 'Single role']].map(([mode, label]) => (
                  <button key={mode} type="button"
                    className={`button small${(settings.cardMode || 'two') === mode ? ' primary' : ''}`}
                    aria-pressed={(settings.cardMode || 'two') === mode}
                    onClick={() => send({ ...settings, cardMode: mode })}>
                    {label}</button>
                ))}
              </span>
            )}
          </div>
          <div className="setting-row">
            <span className="setting-copy">
              <strong>🃏 Draft mode</strong>
              <small>{settings.draftMode === 'allegiance'
                ? single
                  ? 'Players draft their role card (choice of 3, secret order, 10s per pick).'
                  : 'Players draft their allegiance card (choice of 3, secret order, 10s per pick); powers are dealt at random.'
                : settings.draftMode === 'power'
                  ? single
                    ? 'Players draft their role card (choice of 3, secret order, 10s per pick).'
                    : 'Players draft their power card (choice of 3, secret order, 10s per pick); allegiances are dealt at random.'
                  : settings.draftMode === 'both'
                    ? single
                      ? 'Players draft their role card (choice of 3, secret order, 10s per pick).'
                      : 'Players draft allegiance, then power, in two passes (choice of 3, secret order, 10s per pick).'
                    : 'Off — cards are shuffled and dealt at random.'}</small>
            </span>
            {readOnly ? null : (
              <span className="draft-mode-picker" role="group" aria-label="Draft mode">
                {[['off', 'Off'], ['allegiance', 'Allegiance'], ['power', 'Power'], ['both', 'Both']].map(([mode, label]) => (
                  <button key={mode} type="button"
                    className={`button small${(settings.draftMode || 'off') === mode ? ' primary' : ''}`}
                    aria-pressed={(settings.draftMode || 'off') === mode}
                    onClick={() => send({ ...settings, draftMode: mode })}>
                    {label}</button>
                ))}
              </span>
            )}
          </div>
          <div className="setting-row">
            <span className="setting-copy">
              <strong>🐺💤 Sleeping wolves: {sleeping} of {wolves}</strong>
              <small>Werewolves who start asleep, believing they are villagers. One wakes at random each night and joins the pack; until then the pack does not see them, detectors still read them as werewolves, and they count toward parity.{single ? ' Only plain Werewolf cards can start asleep.' : ''}</small>
            </span>
            {readOnly ? null : (
              <span className="quantity">
                <button className="button icon-button" aria-label="One fewer sleeping wolf"
                  disabled={sleeping <= 0}
                  onClick={() => send({ ...settings, sleepingWolves: sleeping - 1 })}>−</button>
                <strong>{sleeping}</strong>
                <button className="button icon-button" aria-label="One more sleeping wolf"
                  disabled={sleeping >= (single ? plainWerewolves : wolves)}
                  onClick={() => send({ ...settings, sleepingWolves: sleeping + 1 })}>+</button>
              </span>
            )}
          </div>
          <div className="setting-row">
            <span className="setting-copy">
              <strong>🌙 First night</strong>
              <small>Werewolves {settings.firstNightKill
                ? 'may kill' : 'recognize each other but do not kill'}.</small>
            </span>
            {readOnly ? null : (
              <button className="button small" onClick={() =>
                send({ ...settings, firstNightKill: !settings.firstNightKill })}>
                {settings.firstNightKill ? 'Turn kill off' : 'Allow first-night kill'}</button>
            )}
          </div>
          <div className="setting-row">
            <span className="setting-copy">
              <strong>🏷️ Role names</strong>
              <small>{settings.vanillaNames
                ? 'Vanilla (Copycat, Bomb, Roulette…)'
                : 'Friend-group puns (Vyshnanator, Terrorist, Vishvegas…)'}</small>
            </span>
            {readOnly ? null : (
              <button className="button small" onClick={() =>
                send({ ...settings, vanillaNames: !settings.vanillaNames })}>
                {settings.vanillaNames ? 'Use pun names' : 'Use vanilla names'}</button>
            )}
          </div>
        </div>
      </details>
      <p className="footnote">{single
        ? 'Everyone else receives a plain Villager card. Masons are villagers who recognize each other — but nobody may claim to be a Mason or say the word during the day. Any-side roles sit on the side you choose; the Pied Piper, Tanner, and Minion hold no extra power.'
        : 'Everyone else receives a Villager card. Masons are villagers who recognize each other and can hold powers — but nobody may claim to be a Mason or say the word during the day. Wolf-only powers go to Werewolves; other powers may land on any allegiance except the Pied Piper, who gets no additional power.'}</p>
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
