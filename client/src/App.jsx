import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { roleInfo, cardIllustration } from './cards.js';
import { soundOn, setSound, ensureAudio, playSound } from './audio.js';

const socket = io();

// Friend-group pun names and their vanilla equivalents, toggled in setup.
const VANILLA_NAMES = {
  vyshnanator: 'Copycat', terrorist: 'Bomb',
  binibro: 'Roulette', binillionaire: 'Billionaire', shyamster: 'Tanner-Knower',
  vytlingwolf: "Wolf in Sheep's Clothing",
  knight: 'Knight with the Rusty Sword', villageidiot: 'Village Idiot',
};
const PUN_TEXT = [
  [/Vyshnanator/g, 'Copycat'],
  [/Terrorist/g, 'Bomb'], [/Vishvegas/g, 'Roulette'], [/Binillionaire/g, 'Billionaire'],
  [/Shyamster/g, 'Tanner-Knower'], [/Vampire/g, 'Vampire'],
  [/Vytlingwolf/g, "Wolf in Sheep's Clothing"],
  [/Shovdog Millionaire/g, 'Knight with the Rusty Sword'], [/King Vraj/g, 'Village Idiot'],
];

const phaseCopy = {
  reveal: ['Cards are dealt', 'Look over your hand. When everyone is ready, the first night begins.'],
  night: ['Night has fallen', 'Listen to the leader’s prompts and keep the village quiet.'],
  day: ['The village wakes', 'Talk it over, then nominate someone. The village can vote out up to two players today.'],
  vote: ['Make your choice', 'A majority means more than half of the living players who are not silenced.'],
};

function act(type, extra = {}) {
  socket.emit('act', { type, ...extra }, response => {
    if (response) alert(typeof response === 'string' ? response : response.error || 'Something went wrong.');
  });
}

function CardFace({ g, id, quantity = null, shake = false }) {
  const card = roleInfo[id] || { name: id, kind: 'villager', caption: '', type: '' };
  const countText = quantity === null ? (card.type === 'POWER' ? 'POWER' : 'ROLE') : `× ${quantity}`;
  return (
    <article className={`playing-card ${card.kind}${shake ? ' shake' : ''}`} aria-label={`${g.roleName(id)} card`}>
      <div className="card-topline"><span>{card.type}</span>
        <span className="card-number">{countText.startsWith('×') ? countText.slice(2) : '✦'}</span></div>
      <div className="card-art" dangerouslySetInnerHTML={{ __html: cardIllustration(id) }} />
      <p className="card-name">{g.roleName(id)}</p><div className="card-rule" />
      <p className="card-description">{g.vanillaText(card.caption)}</p>
    </article>
  );
}

function Notice({ icon, children, style }) {
  return <div className="notice" style={style}><span className="notice-icon">{icon}</span><span>{children}</span></div>;
}

function Choice({ player, glyph = '✦', note, mark = '→', selected, disabled, onClick }) {
  return (
    <button className={`choice${selected ? ' selected' : ''}`} disabled={disabled} onClick={onClick}>
      <span className="choice-glyph">{glyph}</span>
      <span className="choice-name">{player.name}{note ? <><br /><span className="choice-note">{note}</span></> : null}</span>
      {mark ? <span className="choice-mark">{mark}</span> : null}
    </button>
  );
}

function ActionChoice({ player, note, onPick }) {
  return <Choice player={player} glyph={player.wolf ? '🐺' : '✦'} note={note}
    onClick={() => onPick(player.id)} />;
}

function PlayerList({ g, showCards, seatControls = false }) {
  const { S } = g;
  const aroundTable = [...S.players].sort((a, b) => a.seat - b.seat);
  return (
    <div className="player-list">
      {aroundTable.map((player, index) => {
        const isMe = player.id === S.me.id;
        const allegiance = player.cards?.[0];
        const power = player.cards?.[1];
        const status = showCards
          ? `${allegiance ? g.roleName(allegiance) : 'No allegiance'} · ${power ? g.roleName(power) : 'No power'}`
          : S.phase === 'lobby' ? (player.ready ? 'Ready' : 'At the table')
          : player.alive === false ? 'Eliminated'
          : player.silenced ? 'Silenced today' : 'Alive';
        return (
          <div className="player-row" key={player.id}>
            <span className="avatar" aria-label={`Seat ${index + 1}`}>{index + 1}</span>
            <span className="player-copy">
              <span className="player-name">{player.name}
                {isMe ? <span className="you-tag">You</span> : null}
                {player.wolf && !isMe ? <span className="you-tag">🐺 Pack</span> : null}
              </span>
              <span className="player-meta">{status}{player.id === S.players[0].id ? ' · Leader' : ''}</span>
            </span>
            <span className={`status-dot${player.alive === false ? ' out' : ''}`}
              aria-label={player.alive === false ? 'eliminated' : 'living'} />
            {showCards ? (
              <span className="player-cards">
                {(player.cards || []).filter(Boolean).map(card => (
                  <span className="mini-card" key={card} role="img" aria-label={g.roleName(card)}
                    title={g.roleName(card)} dangerouslySetInnerHTML={{ __html: cardIllustration(card) }} />
                ))}
              </span>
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

function RoleReference({ g }) {
  const { S } = g;
  const count = S.players.length;
  const wolves = Number(S.settings.werewolves || 0);
  const tanners = Number(S.settings.tanners || 0);
  const minions = Number(S.settings.minions || 0);
  const piedpiper = Number(S.settings.piedpiper || 0);
  const masons = Number(S.settings.masons || 0);
  const villagers = Math.max(0, count - wolves - tanners - minions - piedpiper - masons);
  const selected = S.powers.filter(power => S.settings.powers[power.id]);
  const rows = [['Werewolf', wolves], ['Villager', villagers], ['Tanner', tanners],
    ['Minion', minions], ['Pied Piper', piedpiper], ['Mason', masons]];
  return (
    <details className="role-reference">
      <summary>Roles in play</summary>
      <div className="role-drawer">
        <h3>Allegiance cards · {count} total</h3>
        <div className="role-counts">
          {rows.map(([name, n]) => (
            <div className="role-count-row" key={name}><span>{name}</span><strong>{n}</strong></div>
          ))}
        </div>
        <div className="rule-line" />
        <h3>Power cards · {selected.length} total</h3>
        {selected.length ? (
          <div className="role-entry-list">
            {selected.map(power => (
              <div className="role-entry" key={power.id}>
                <strong>{g.roleName(power.id)}</strong>
                <small>{g.vanillaText(roleInfo[power.id]?.caption || '')}</small>
              </div>
            ))}
          </div>
        ) : <p className="footnote">No powers selected.</p>}
        <p className="footnote">This shows the deck composition, not who holds each card. Player cards stay private until the game ends.</p>
      </div>
    </details>
  );
}

function Shell({ g, code, children }) {
  const { S } = g;
  return (
    <div className="shell">
      <header className="topbar">
        <a className="brand" href="#" onClick={e => { e.preventDefault(); if (!S) g.goHome(); }}>
          <span className="brand-mark" aria-hidden="true">☾</span>
          <span><span className="brand-title">Werewolf</span><br />
            <span className="brand-subtitle">A village after dark</span></span>
        </a>
        {code && S ? <RoleReference g={g} /> : null}
        {S ? (
          <>
            <button className="button small" onClick={g.toggleNarrator} aria-pressed={g.narratorOn}>
              {g.narratorOn ? '🔊' : '🔇'} Narrator</button>
            <button className="button small" onClick={g.toggleSound} aria-pressed={g.soundOn}>
              {g.soundOn ? '🎵' : '🔇'} Sound</button>
          </>
        ) : null}
        {code
          ? <div className="room-chip"><span>Lobby</span><strong>{code}</strong></div>
          : <span className="room-chip">Gather your village</span>}
      </header>
      <div className="main">{children}</div>
    </div>
  );
}

function Home({ g }) {
  const [createName, setCreateName] = useState(() => sessionStorage.getItem('ww_name') || '');
  const [joinName, setJoinName] = useState(() => sessionStorage.getItem('ww_name') || '');
  const [code, setCode] = useState('');
  const createRef = useRef(null);
  const joinRef = useRef(null);
  const codeRef = useRef(null);

  function join(create) {
    const name = (create ? createName : joinName).trim();
    const lobbyCode = create ? '' : code.trim().toUpperCase();
    if (!name) { (create ? createRef : joinRef).current?.focus(); return; }
    if (!create && !lobbyCode) { codeRef.current?.focus(); return; }
    sessionStorage.setItem('ww_name', name);
    ensureAudio();
    if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    socket.emit('join', { name, code: lobbyCode }, response => {
      if (response.error) { alert(response.error); return; }
      sessionStorage.setItem('ww', JSON.stringify(response));
    });
  }
  const enter = create => e => { if (e.key === 'Enter') join(create); };

  return (
    <Shell g={g}>
      <section className="hero"><div className="hero-copy">
        <p className="eyebrow">No narrator needed</p>
        <h1>The village is listening.</h1>
        <p className="lede">Gather around the table. The cards are dealt on your phones, the leader’s device guides the night, and every choice belongs to the village.</p>
      </div></section>
      <div className="join-grid">
        <section className="panel lobby-card">
          <p className="eyebrow">Start a table</p><h2>Gather the village</h2>
          <p className="lede">Create a lobby and share its four-letter code with everyone at the table.</p>
          <div className="field"><label htmlFor="player-name-create">Your name</label>
            <input className="input" id="player-name-create" maxLength="20" autoComplete="nickname"
              placeholder="What should we call you?" value={createName} ref={createRef}
              onChange={e => setCreateName(e.target.value)} onKeyDown={enter(true)} /></div>
          <button className="button primary full" onClick={() => join(true)}>
            Create a lobby <span aria-hidden="true">↗</span></button>
        </section>
        <section className="panel">
          <p className="eyebrow">Join a table</p><h2>Take your seat</h2>
          <p className="lede">Enter the code shown on the party leader’s screen.</p>
          <div className="field"><label htmlFor="player-name-join">Your name</label>
            <input className="input" id="player-name-join" maxLength="20" autoComplete="nickname"
              placeholder="What should we call you?" value={joinName} ref={joinRef}
              onChange={e => setJoinName(e.target.value)} onKeyDown={enter(false)} /></div>
          <div className="field"><label htmlFor="lobby-code">Lobby code</label>
            <input className="input" id="lobby-code" maxLength="4" autoComplete="off"
              placeholder="e.g. MOON" style={{ textTransform: 'uppercase', letterSpacing: '.18em' }}
              value={code} ref={codeRef}
              onChange={e => setCode(e.target.value)} onKeyDown={enter(false)} /></div>
          <button className="button full" onClick={() => join(false)}>
            Join the lobby <span aria-hidden="true">→</span></button>
          <p className="footnote">Disconnected? Join again with the same name and lobby code to reclaim your seat, even mid-game.</p>
        </section>
      </div>
      <p className="footnote">For the best experience, each player should use a separate browser tab or phone.</p>
    </Shell>
  );
}

function QtyControls({ id, amount, onChange }) {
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

function Lobby({ g }) {
  const { S } = g;
  const { me, players, settings, code } = S;
  const count = players.length;
  const wolves = Number(settings.werewolves), tanners = Number(settings.tanners);
  const minions = Number(settings.minions || 0), piedpiper = Number(settings.piedpiper || 0);
  const masons = Number(settings.masons || 0);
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
  const wolfOnlyNeedsWerewolves = wolfOnlyPowerCount > wolves;
  const canDeal = count >= 4 && wolves >= 1 &&
    wolves + tanners + minions + piedpiper + masons <= count &&
    wolves < count - wolves && !wolfOnlyNeedsWerewolves && powerCardCount <= count;
  const deckCount = wolves + tanners + minions + piedpiper + masons + villagers;
  const readyCount = players.filter(player => player.ready).length;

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

  const setup = me.host ? (
    <section className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Build the deck</p><h2 className="panel-title">Choose your cards</h2>
          <p>Pick the allegiance cards, then add any powers you want in play. The deck is shuffled and dealt to every phone.</p></div>
        <span className="count-pill">{count} {count === 1 ? 'seat' : 'seats'}</span>
      </div>
      <div className="deck-grid">
        {deckItem('werewolf', wolves, <QtyControls id="werewolf" amount={wolves} onChange={changeRole} />)}
        {deckItem('tanner', tanners, <QtyControls id="tanner" amount={tanners} onChange={changeRole} />)}
        {deckItem('minion', minions, <QtyControls id="minion" amount={minions} onChange={changeRole} />)}
        {deckItem('piedpiper', piedpiper, <QtyControls id="piedpiper" amount={piedpiper} onChange={changeRole} />)}
        {deckItem('mason', masons, <QtyControls id="mason" amount={masons} onChange={changeRole} />)}
        {deckItem('villager', villagers,
          <div className="auto-count">{count >= wolves + tanners + minions + piedpiper
            ? 'Fills the remaining seats' : 'Need more seats for this deck'}</div>)}
      </div>
      <div className="rule-line" />
      <div className="panel-head"><div>
        <p className="eyebrow">Optional cards</p><h3 className="panel-title">Powers in the deck</h3>
        <p>Power cards are dealt separately, so Masons can hold powers too.</p></div></div>
      <div className="power-groups">
        {powerGroups.map(group => (
          <section className="power-group" key={group.title}>
            <div className="power-group-head"><h4>{group.title}</h4><p>{group.note}</p></div>
            <div className="power-grid">
              {group.items.map(power => (
                <button type="button" key={power.id}
                  className={`power-option${settings.powers[power.id] ? ' selected' : ''}`}
                  aria-pressed={Boolean(settings.powers[power.id])}
                  onClick={() => togglePower(power.id)}>
                  <span className="power-art" aria-hidden="true"
                    dangerouslySetInnerHTML={{ __html: cardIllustration(power.id) }} />
                  <span><strong>{g.roleName(power.id)}</strong>
                    <small>{g.vanillaText(roleInfo[power.id]?.caption || 'A secret ability for the night.')}</small></span>
                  <span className="power-check" aria-hidden="true">{settings.powers[power.id] ? '✓' : '+'}</span>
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
      {!canDeal ? (
        <Notice icon="!" style={{ marginTop: 14 }}>
          {count < 4 ? 'Invite at least four players to begin.'
            : wolves < 1 ? 'Choose at least one werewolf.'
            : wolves + tanners + minions + piedpiper > count ? 'There are more allegiance cards than players.'
            : wolfOnlyNeedsWerewolves ? 'Add one Werewolf for each wolf-only power.'
            : powerCardCount > count ? 'There are more power cards than players.'
            : 'Werewolves must start outnumbered by everyone else.'}
        </Notice>
      ) : null}
      <div className="actions">
        <button className="button primary full" onClick={() => act('start')} disabled={!canDeal}>
          Shuffle &amp; deal the cards <span aria-hidden="true">↗</span></button>
      </div>
      <div className="notice" style={{ marginTop: 14 }}>
        <span className="notice-icon">🏷️</span>
        <span>Role names: {settings.vanillaNames
          ? 'vanilla (Copycat, Bomb, Roulette…)'
          : 'friend-group puns (Vyshnanator, Terrorist, Vishvegas…)'}</span>
        <button className="button small" onClick={() =>
          act('settings', { value: { ...settings, vanillaNames: !settings.vanillaNames } })}>
          {settings.vanillaNames ? 'Use pun names' : 'Use vanilla names'}</button>
      </div>
      <div className="notice" style={{ marginTop: 14 }}>
        <span className="notice-icon">🌙</span>
        <span>First night: werewolves {settings.firstNightKill
          ? 'may kill' : 'recognize each other but do not kill'}.</span>
        <button className="button small" onClick={() =>
          act('settings', { value: { ...settings, firstNightKill: !settings.firstNightKill } })}>
          {settings.firstNightKill ? 'Turn kill off' : 'Allow first-night kill'}</button>
      </div>
      <p className="footnote">Everyone else receives a Villager card. Masons are villagers who recognize each other and can hold powers. Wolf-only powers go to Werewolves; other powers may land on any allegiance.</p>
    </section>
  ) : (
    <section className="panel">
      <p className="eyebrow">The party leader is building the deck</p>
      <h2>Cards are on the table</h2>
      <p className="lede">Once everyone has joined, the leader will choose the cards and deal the hands.</p>
      <div className="hand" style={{ marginTop: 18 }}>
        <CardFace g={g} id="werewolf" /><CardFace g={g} id="villager" /><CardFace g={g} id="seer" />
      </div>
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
            : 'You have a seat. Wait for the party leader to finish the deck.'}</p>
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
        </div>
        <aside className="stack">
          <section className="panel">
            <div className="panel-head">
              <div><p className="eyebrow">Around the table</p><h3 className="panel-title">Seat order</h3>
                <p>{me.host
                  ? 'Arrange these seats to match your circle around the table.'
                  : 'Seat numbers follow the circle around the table.'}</p></div>
              <span className="count-pill">{readyCount}/{count} ready</span>
            </div>
            <PlayerList g={g} showCards={false} seatControls={me.host} />
          </section>
        </aside>
      </div>
    </Shell>
  );
}

function OwnHand({ g }) {
  const { S } = g;
  const nameOf = id => S.players.find(p => p.id === id)?.name;
  const masonNames = (S.me.masons || []).map(id => nameOf(id) || 'Mason');
  const charmedNotice = S.me.charmed && S.me.allegiance !== 'piedpiper';
  const loverName = S.me.lover ? nameOf(S.me.lover) || 'your lover' : '';
  const wolfNames = (S.me.wolves || []).map(id => nameOf(id) || 'Werewolf');
  const packNames = S.me.allegiance === 'werewolf'
    ? S.players.filter(p => p.wolf && p.id !== S.me.id).map(p => p.name) : [];
  const readings = S.me.readings || [];
  return (
    <section className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Your hand</p><h2 className="panel-title">Keep these close.</h2>
          <p>Your cards are face-up on your phone. Other players can only see their own.</p></div>
        <span className="count-pill">{S.me.alive ? 'In play' : 'Eliminated'}</span>
      </div>
      <p className="hand-label">Allegiance card</p>
      <div className="hand">
        <CardFace g={g} id={S.me.allegiance} shake={S.phase === 'reveal'} />
        {S.me.power ? (
          <div><p className="hand-label">Power card</p>
            <CardFace g={g} id={S.me.power} shake={S.phase === 'reveal'} /></div>
        ) : null}
      </div>
      {masonNames.length ? (
        <Notice icon="◈" style={{ marginTop: 12 }}>
          Your fellow Mason{masonNames.length === 1 ? ' is' : 's are'} {masonNames.join(', ')}.</Notice>
      ) : null}
      {S.me.power === 'shyamster' ? (
        <Notice icon="🎭" style={{ marginTop: 12 }}>
          {S.me.tannerId
            ? <>The Tanner is <strong>{nameOf(S.me.tannerId) || 'someone'}</strong>. Steer the village
                away from hanging them — but never explicitly reveal who they are, or the Tanner wins immediately.</>
            : 'There is no Tanner in this game.'}
        </Notice>
      ) : null}
      {charmedNotice ? (
        <Notice icon="🎵" style={{ marginTop: 12 }}>
          You have been charmed by the Pied Piper. If everyone living is charmed, the Piper wins.</Notice>
      ) : null}
      {loverName ? (
        <Notice icon="💘" style={{ marginTop: 12 }}>
          You and <strong>{loverName}</strong> are lovers. If one of you dies, the other dies too.
          Survive together to the end to win together.</Notice>
      ) : null}
      {wolfNames.length ? (
        <Notice icon="🐺" style={{ marginTop: 12 }}>
          The werewolf{wolfNames.length === 1 ? ' is' : 'ves are'} {wolfNames.join(', ')}.
          They don’t know you’re the Minion — help them win.</Notice>
      ) : null}
      {S.me.allegiance === 'werewolf' ? (
        <Notice icon="🐺" style={{ marginTop: 12 }}>
          {packNames.length ? `Your pack: ${packNames.join(', ')}.` : 'You are the only werewolf.'}</Notice>
      ) : null}
      {readings.length ? (
        <div className="reading-list" aria-label="Your private role readings">
          <p className="hand-label" style={{ margin: 0 }}>Your private readings</p>
          {readings.map((reading, i) => (
            <div className="reading-row" key={i}>
              <strong>{g.vanillaText(reading.power)} · Night {Number(reading.night)}</strong>
              {g.vanillaText(reading.text)}</div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function CutthroatPanel({ g }) {
  const { S } = g;
  const { me, phase, step } = S;
  if (!me.alive || me.power !== 'cutthroat' || me.cutthroatUsed ||
      !['day', 'vote'].includes(phase) || step === 'hunter') return null;
  const seats = [...S.players].sort((a, b) => a.seat - b.seat);
  const index = seats.findIndex(p => p.id === me.id);
  const adjacentIds = index < 0 || seats.length < 2 ? [] : [
    seats[(index - 1 + seats.length) % seats.length].id,
    seats[(index + 1) % seats.length].id,
  ];
  const targets = S.players.filter(p => p.alive && adjacentIds.includes(p.id));
  return (
    <section className="panel">
      <p className="eyebrow">Cutthroat · once per game</p><h3>Strike at an adjacent seat</h3>
      <p className="lede">You may use this during discussion or voting — daytime only. This kill interrupts an active vote.</p>
      {targets.length ? (
        <div className="choice-grid">
          {targets.map(player => (
            <Choice key={player.id} player={player} glyph="🗡"
              selected={g.armedCutthroat === player.id}
              note={g.armedCutthroat === player.id ? 'tap again to strike' : ''}
              mark={g.armedCutthroat === player.id ? '⚠' : '→'}
              onClick={() => g.cutthroatTap(player.id)} />
          ))}
        </div>
      ) : <div className="notice">No adjacent living player can be targeted right now.</div>}
    </section>
  );
}

function BinibroPanel({ g }) {
  const { S } = g;
  const { me, phase, step } = S;
  if (!me.alive || me.power !== 'binibro' || me.binibroUsed ||
      !['day', 'vote'].includes(phase) || step === 'hunter') return null;
  return (
    <section className="panel">
      <p className="eyebrow">{g.roleName('binibro')} · once per game</p><h3>Spin the wheel</h3>
      <p className="lede">A random living player dies. It could be anyone — including you. This interrupts an active vote.</p>
      <div className="actions">
        <button className="button danger full" onClick={g.binibroTap}>
          {g.armedVishvegas ? '🎰 Tap again to spin — no take-backs' : '🎰 Spin the wheel'}</button>
      </div>
    </section>
  );
}

function EventLog({ g }) {
  const { S } = g;
  return (
    <section className="panel">
      <div className="panel-head"><div>
        <p className="eyebrow">From the village</p><h3 className="panel-title">Night &amp; day</h3></div></div>
      {S.log.length ? (
        <div className="log-list">
          {S.log.map((line, i) => (
            <div className="log-item" key={i}>
              <span className="log-mark">
                {line.startsWith('The Bear growled') || line.startsWith('No Bear growl') ? '🐻' : '✦'}</span>
              <span>{g.vanillaText(line)}</span>
            </div>
          ))}
        </div>
      ) : <div className="empty-state">No events yet.</div>}
    </section>
  );
}

function PlayByPlay({ g }) {
  const events = g.S.gameSummary?.events || [];
  return (
    <section className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Everything that happened</p>
          <h3 className="panel-title">Full play-by-play</h3>
          <p>Private actions and votes are revealed now, in the order they happened.</p></div>
        <span className="count-pill">{events.length} events</span>
      </div>
      {events.length ? (
        <div className="play-by-play">
          {events.map((event, index) => (
            <div className={`play-event${event.kind === 'Secret revealed' ? ' secret' : ''}`} key={index}>
              <span className="play-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="play-copy"><span className="play-kind">{event.kind}</span>
                {g.vanillaText(event.text)}</span>
            </div>
          ))}
        </div>
      ) : <div className="empty-state">No play-by-play events were recorded.</div>}
    </section>
  );
}

function SpectatePanel({ g }) {
  const { S } = g;
  if (!S.spectate) return null;
  const events = [...S.spectate.events].reverse();
  return (
    <section className="panel">
      <p className="eyebrow">Spectator · full information</p>
      <h3 className="panel-title">Every card, revealed to the dead.</h3>
      <div className="player-list">
        {S.spectate.cards.map(c => (
          <div className="player-row" key={c.id}>
            <span className="player-copy">
              <span className="player-name">{c.name}{c.alive ? '' : ' 💀'}</span>
              <span className="player-meta">
                {c.allegiance ? g.roleName(c.allegiance) : '—'}
                {c.power ? ` · ${g.vanillaText(c.power)}` : ''}</span>
            </span>
          </div>
        ))}
      </div>
      <h3 style={{ marginTop: 16 }}>Play-by-play</h3>
      <div className="reading-list">
        {events.length ? events.map((e, i) => (
          <div className="reading-row" key={i}><strong>{e.kind || ''}</strong>{g.vanillaText(e.text || '')}</div>
        )) : <p className="footnote">Nothing yet.</p>}
      </div>
    </section>
  );
}

function LeaderActions({ g }) {
  const { S } = g;
  if (!S.me.host || g.leaderTab !== 'leader') return null;
  const masonReport = S.settings.masons && ['day', 'vote'].includes(S.phase) && S.step !== 'hunter';
  return (
    <section className="panel">
      <p className="eyebrow">Leader actions</p>
      <div className="actions">
        {S.phase === 'day' ? (
          <button className="button primary full" onClick={() => act('endDay')}>Call the next night</button>
        ) : null}
        <button className="button" onClick={() => g.leaderTap('restart')}>
          {g.armedLeaderAction === 'restart' ? 'Tap again to restart' : '↺ Restart game'}</button>
        {S.settings.powers.shyamster && S.settings.tanners > 0 ? (
          <button className="button danger" onClick={() => g.leaderTap('shyamsterReveal')}>
            {g.armedLeaderAction === 'shyamsterReveal'
              ? 'Tap again — Tanner wins'
              : `🎭 ${g.roleName('shyamster')} revealed the Tanner`}</button>
        ) : null}
        <button className="button danger" onClick={() => g.leaderTap('endGame')}>
          {g.armedLeaderAction === 'endGame' ? 'Tap again to end game' : '■ End game'}</button>
      </div>
      {masonReport ? (
        <>
          <div className="rule-line" />
          <p className="eyebrow">The forbidden word</p>
          <p className="lede">Report whoever said "Mason" out loud. If they're a Mason, all Masons die;
            anyone else dies alone. Two taps to confirm.</p>
          <div className="choice-grid">
            {S.players.filter(p => p.alive).map(player => (
              <Choice key={player.id} player={player} glyph="🤐"
                selected={g.armedMasonReport === player.id}
                note={g.armedMasonReport === player.id ? 'tap again to report' : ''}
                mark={g.armedMasonReport === player.id ? '⚠' : '→'}
                onClick={() => g.masonReportTap(player.id)} />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

function EndGame({ g }) {
  const { S } = g;
  return (
    <Shell g={g} code={S.code}>
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">The cards are revealed</p><h1>The game is over.</h1>
          <p className="lede">The village can finally turn over every card.</p>
        </div>
        <span className="phase-chip">Final hand</span>
      </section>
      <div className="layout">
        <div className="stack">
          <section className="end-banner">
            <p className="eyebrow">The outcome</p>
            <h2>{g.vanillaText(S.winner || 'The village is quiet.')}</h2>
            {S.me.host ? (
              <div className="actions">
                <button className="button primary full" onClick={() => act('again')}>
                  ↺ Back to Set the table</button>
              </div>
            ) : <p className="footnote">The party leader can reset back to Set the table for another game.</p>}
          </section>
          <PlayByPlay g={g} />
          <section className="panel">
            <div className="panel-head"><div>
              <p className="eyebrow">Every hand revealed</p>
              <h3 className="panel-title">Cards at the table</h3></div></div>
            <PlayerList g={g} showCards />
          </section>
        </div>
        <aside className="stack"><OwnHand g={g} /><EventLog g={g} /></aside>
      </div>
    </Shell>
  );
}

function Panel({ eyebrow, title, lede, children }) {
  return (
    <section className="panel">
      {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
      {title ? <h2>{title}</h2> : null}
      {lede ? <p className="lede">{lede}</p> : null}
      {children}
    </section>
  );
}

function SeenPanel({ eyebrow, title, seen, g }) {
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

function TwoChoice({ g, eyebrow, title, secondTitle = 'Choose the second.', lede, pool, glyph, firstLabel, changeLabel, extra, noteFor }) {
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

function GameActions({ g }) {
  const { S } = g;
  const { me, phase, step, nomination: n } = S;
  const alive = S.players.filter(p => p.alive);
  const others = alive.filter(p => p.id !== me.id);
  const findName = id => S.players.find(p => p.id === id)?.name || 'Unknown player';
  const powerPick = id => act('power', { target: id });

  if (phase === 'reveal') {
    return (
      <Panel eyebrow="First night is near" title="Read your cards."
        lede="Your cards stay visible on this phone. When you’re ready, tap below and turn your attention to the table.">
        {me.ready
          ? <Notice icon="✓">You’re ready. Waiting for everyone else to settle in.</Notice>
          : <button className="button primary full" onClick={() => act('ready')}>
              I’m ready for nightfall <span aria-hidden="true">→</span></button>}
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
  if (!me.alive) {
    return (
      <Panel eyebrow="Your story continues" title="You’re out of the village."
        lede="Keep your cards to yourself and stay quiet while the living players finish the game.">
        {me.host && phase === 'day' ? (
          <div className="actions">
            <button className="button primary full" onClick={() => act('endDay')}>Call the next night</button>
          </div>
        ) : null}
      </Panel>
    );
  }

  if (phase === 'night') {
    if (step === 'masons' && me.allegiance === 'mason') {
      const partnerNames = (me.masons || []).map(findName);
      return (
        <Panel eyebrow="Masons awake · first night" title="You know each other now.">
          <div className="end-banner">
            <p style={{ margin: 0, color: 'var(--cream)' }}>
              Your fellow Mason is <strong>{partnerNames[0] || 'the other Mason'}</strong>.
              Remember this for the rest of the game.</p>
          </div>
          <p className="footnote">The leader will close this night step shortly.</p>
        </Panel>
      );
    }
    if (step === 'wolves' && me.allegiance === 'werewolf' &&
        S.nightNumber === 1 && S.settings.firstNightKill === false) {
      const pack = S.players.filter(p => p.wolf && p.id !== me.id).map(p => p.name).join(', ') || 'just you';
      return (
        <Panel eyebrow="Werewolves awake · first night" title="Recognize your pack."
          lede={`There is no kill on the first night. Your pack: ${pack}. Tap ready when you know them — the night continues once every werewolf is ready.`}>
          <div className="actions">
            {me.wolfReady
              ? <Notice icon="✓">Ready. Waiting for the rest of the pack.</Notice>
              : <button className="button primary full" onClick={() => act('wolfReady')}>
                  I know my pack — ready</button>}
          </div>
        </Panel>
      );
    }
    if (step === 'wolves' && me.allegiance === 'werewolf') {
      const targets = alive.filter(p => p.id !== me.id);
      const pickers = S.players.filter(p => p.wolf && p.pick);
      const selected = pickers.length ? S.players.find(p => p.id === pickers[0].pick)?.id : null;
      return (
        <Panel eyebrow="Werewolves awake" title="Agree on a target."
          lede="Every living werewolf must choose the same victim. Your picks are visible to the pack only.">
          {pickers.length ? (
            <Notice icon="✦" style={{ marginBottom: 15 }}>
              {pickers.map(p => `${p.name} chose ${findName(p.pick)}`).join(' · ')}</Notice>
          ) : null}
          <div className="choice-grid">
            {targets.map(player => (
              <Choice key={player.id} player={player}
                glyph={player.id === selected ? '✓' : '✦'}
                selected={player.id === selected} mark=""
                note={`${pickers.filter(p => p.pick === player.id).length} pack picks`}
                onClick={() => act('pick', { target: player.id })} />
            ))}
          </div>
        </Panel>
      );
    }
    if (step === 'vyshnanator' && (me.power === 'vyshnanator' || me.vyshnanated)) {
      if (me.vyshnanated)
        return <SeenPanel g={g} eyebrow={g.roleName('vyshnanator')} title="Copy complete." seen={me.seen} />;
      return (
        <Panel eyebrow={`${g.roleName('vyshnanator')} · first night`} title="Choose someone to copy."
          lede="You gain a copy of their power card for the rest of the game. If they have none, you get nothing.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'vishvampire' && me.power === 'vishvampire') {
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow="Vampire" title="Drained." seen={me.seen} />;
      return (
        <Panel eyebrow="Vampire awake" title="Choose someone to drain."
          lede="Their power will not work tonight, and you'll learn what it is.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (me.drained && step === me.power && !me.powerActed) {
      return (
        <Panel eyebrow="Drained" title="Your power fails tonight."
          lede="Something fed on you in the dark. Rest until dawn.">
          <div className="actions">
            <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
          </div>
        </Panel>
      );
    }
    if (step === 'seer' && me.power === 'seer') {
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow="Seer’s vision" title="The answer is yours." seen={me.seen} />;
      return (
        <Panel eyebrow="Seer awake" title="Choose one to inspect."
          lede="The card will tell you only whether this player is a werewolf.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'whitewolf' && me.power === 'whitewolf') {
      if (S.nightNumber % 2 === 1 || me.powerActed) {
        return (
          <Panel eyebrow="White Wolf"
            title={me.powerActed ? 'The pack is thinner tonight.' : 'Not tonight.'}
            lede={me.powerActed
              ? 'Your chosen werewolf will not see dawn.'
              : 'You may hunt your own pack every second night.'}>
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
            </div>
          </Panel>
        );
      }
      const pack = alive.filter(p => p.wolf && p.id !== me.id);
      return (
        <Panel eyebrow="White Wolf awake" title="Hunt your own pack?"
          lede="Choose a werewolf to kill tonight, or spare them. Win alone as the last player standing.">
          <div className="choice-grid">
            {pack.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
          <div className="actions">
            <button className="button full" onClick={() => act('done')}>Spare them tonight</button>
          </div>
        </Panel>
      );
    }
    if (step === 'fox' && me.power === 'fox') {
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow="Fox’s nose" title="The scent is yours." seen={me.seen} />;
      if (me.foxLost) {
        return (
          <Panel eyebrow="Fox asleep" title="Your nose has gone quiet."
            lede="The power is spent. Rest until dawn.">
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
            </div>
          </Panel>
        );
      }
      return (
        <Panel eyebrow="Fox awake" title="Choose one to sniff out."
          lede="You’ll learn whether this player or either living neighbor is a werewolf. If none of them is, your power is spent.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'raven' && me.power === 'raven') {
      return (
        <Panel eyebrow="Raven awake" title="Choose one to mark."
          lede="Votes against them count double tomorrow, and the village will know they were marked.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'piedpiper' && me.allegiance === 'piedpiper') {
      return <TwoChoice g={g} eyebrow="Pied Piper awake" title="Choose two to charm."
        lede="Charmed players learn they are charmed. Charm every living player to win alone."
        pool={others} glyph="🎵" firstLabel="First:" changeLabel="Change first" />;
    }
    if (step === 'cupid' && me.power === 'cupid') {
      return <TwoChoice g={g} eyebrow="Cupid · first night" title="Choose two lovers."
        lede="If one lover dies, the other dies too. If they are the last two standing, they win together — whatever their allegiances. You may choose yourself."
        pool={alive} glyph="💘" secondTitle="Choose the second lover." firstLabel="First lover:" changeLabel="Change first lover"
        noteFor={p => (p.id === me.id ? 'yourself' : '')} />;
    }
    if (step === 'nightsoothsayer' && me.power === 'nightsoothsayer' &&
        me.shyamsterUsed && !me.powerActed) {
      return (
        <Panel eyebrow="Night Soothsayer · power spent" title="Your one reading is done."
          lede="Rest until dawn.">
          <div className="actions">
            <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
          </div>
        </Panel>
      );
    }
    if ((step === 'soothsayer' && me.power === 'soothsayer') ||
        (step === 'nightsoothsayer' && me.power === 'nightsoothsayer')) {
      const eyebrow = me.power === 'nightsoothsayer'
        ? 'Night Soothsayer · once, any night' : 'Soothsayer · first night';
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow={eyebrow} title="Your reading is clear." seen={me.seen} />;
      return <TwoChoice g={g} eyebrow={eyebrow} title="Choose two people."
        lede={`You’ll learn if they share a side: werewolf or not werewolf. Tanner, Minion, and Pied Piper count as not werewolf.${me.power === 'nightsoothsayer' ? ' You can only do this once — or wait for a later night.' : ''}`}
        pool={others} glyph="✦" secondTitle="Choose the second person." firstLabel="First choice:" changeLabel="Change first choice"
        extra={me.power === 'nightsoothsayer' ? (
          <div className="actions">
            <button className="button full" onClick={() => act('done')}>Wait for a later night</button>
          </div>
        ) : null} />;
    }
    if (step === 'witch' && me.power === 'witch') {
      if (me.witchUsed) {
        return (
          <Panel eyebrow="Witch · potion spent" title="Close your eyes.">
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
            </div>
          </Panel>
        );
      }
      return (
        <Panel eyebrow="Witch · once per game" title="Use one potion or wait."
          lede="Kill one player, save everyone who would die tonight, or keep your potion for another night.">
          <h3>Kill a player</h3>
          <div className="choice-grid">
            {others.map(player => (
              <Choice key={player.id} player={player}
                onClick={() => act('witch', { value: 'kill', target: player.id })} />
            ))}
          </div>
          <div className="actions">
            <button className="button danger" onClick={() => act('witch', { value: 'save' })}>
              Save everyone from tonight’s deaths</button>
            <button className="button" onClick={() => act('done')}>Keep my potion</button>
          </div>
        </Panel>
      );
    }
    if (step === 'bodyguard' && me.power === 'bodyguard') {
      return (
        <Panel eyebrow="Bodyguard · nightly" title="Choose someone to protect."
          lede="If the werewolves pick them tonight, they survive the night. You may protect yourself, but not the same person two nights in a row.">
          <div className="choice-grid">
            {alive.map(player => player.id === me.lastProtected
              ? <Choice key={player.id} player={player} glyph="🛡" disabled mark=""
                  note="protected last night" />
              : <ActionChoice key={player.id} player={player} onPick={powerPick}
                  note={player.id === me.id ? 'yourself' : ''} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'silencer' && me.power === 'silencer') {
      return (
        <Panel eyebrow="Silencer · nightly" title="Choose someone to silence."
          lede="They cannot speak, nominate, second, or vote during the coming day. You may silence yourself, but not the same person two nights in a row — or silence no one.">
          <div className="choice-grid">
            {alive.map(player => player.id === me.lastSilenced
              ? <Choice key={player.id} player={player} glyph="⊘" disabled mark=""
                  note="silenced last night" />
              : <ActionChoice key={player.id} player={player} onPick={powerPick}
                  note={player.id === me.id ? 'yourself' : ''} />)}
          </div>
          <div className="actions">
            <button className="button full" onClick={() => act('done')}>Silence no one tonight</button>
          </div>
        </Panel>
      );
    }
    return (
      <Panel eyebrow="Night · listen for your cue" title="The village is sleeping.">
        <Notice icon="☾">Leave your phone face-up and listen to the party leader’s prompts.
          The night will move on its own.</Notice>
      </Panel>
    );
  }

  if (phase === 'day') {
    const remaining = Math.max(0, 2 - Number(S.dayEliminations || 0));
    if (!n) {
      return (
        <Panel eyebrow="Day · open discussion" title="Who should face the vote?"
          lede={`Up to two players can be voted out today. ${remaining} ${remaining === 1 ? 'elimination' : 'eliminations'} remaining. A nomination needs a second before voting starts.`}>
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
      <Panel eyebrow={`Day · ${remaining} eliminations remaining`}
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

  if (phase === 'vote') {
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
  return null;
}

function Game({ g }) {
  const { S } = g;
  const [title, detail] = phaseCopy[S.phase] || ['The village waits', ''];
  const icon = S.phase === 'night' ? '☾' : S.phase === 'day' ? '☀' : S.phase === 'vote' ? '⚖' : '✦';
  const alive = S.players.filter(p => p.alive);
  const showLeaderTabs = S.me.host && !['lobby', 'over'].includes(S.phase);
  const showDeadTabs = !S.me.alive && S.spectate;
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
          {!S.me.alive && g.deadTab === 'all' && S.spectate
            ? <SpectatePanel g={g} />
            : g.leaderTab === 'leader' && S.me.host
              ? <LeaderActions g={g} />
              : <><OwnHand g={g} /><CutthroatPanel g={g} /><BinibroPanel g={g} /><GameActions g={g} /></>}
          <EventLog g={g} />
        </div>
        <aside className="stack">
          <section className="panel">
            <div className="panel-head">
              <div><p className="eyebrow">The village</p><h3 className="panel-title">Still standing</h3></div>
              <span className="count-pill">{alive.length} alive</span>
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
// deaths, and dawn news.
function diffToasts(prev, next, toast) {
  if (!prev || prev.code !== next.code) return;
  const name = id => next.players.find(p => p.id === id)?.name || 'Someone';
  const readings = next.me.readings || [];
  if (readings.length > (prev.me.readings || []).length)
    toast('🔮', readings[readings.length - 1].text);
  if (next.me.charmed && !prev.me.charmed)
    toast('🎵', 'You have been charmed by the Pied Piper.');
  if (next.me.silenced && !prev.me.silenced)
    toast('⊘', 'You are silenced today — no speaking or voting.');
  if (next.ravenMark === next.me.id && prev.ravenMark !== next.me.id)
    toast('🐦‍⬛', 'The Raven marked you. Votes against you count double today.');
  if (next.me.lover && !prev.me.lover)
    toast('💘', `You and ${name(next.me.lover)} are lovers.`);
  if ((next.me.masons || []).length && !(prev.me.masons || []).length)
    toast('◈', `Your fellow Mason is ${next.me.masons.map(name).join(', ')}.`);
  if (next.nomination?.target === next.me.id && prev.nomination?.target !== next.me.id)
    toast('⚠', `${name(next.nomination.by)} nominated you.`);
  if (prev.me.alive && !next.me.alive)
    toast('💀', 'You died. You can now see all information in the spectator tab.');
  const newLog = (next.log || []).filter(line => !(prev.log || []).includes(line));
  for (const line of newLog.slice(0, 3)) {
    if (/killed|died|voted out|silenced|Raven marked|Bear growl|Prince/.test(line))
      toast('✦', line);
  }
}

export default function App() {
  const [S, setS] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [firstPick, setFirstPick] = useState(null);
  const [armedNomination, setArmedNomination] = useState(null);
  const [armedCutthroat, setArmedCutthroat] = useState(null);
  const [armedVishvegas, setArmedVishvegas] = useState(false);
  const [armedMasonReport, setArmedMasonReport] = useState(null);
  const [armedLeaderAction, setArmedLeaderAction] = useState(null);
  const [leaderTab, setLeaderTab] = useState('game');
  const [deadTab, setDeadTab] = useState('hand');
  const [sound, setSoundState] = useState(() => soundOn());
  const [narratorPref, setNarratorPref] = useState(() => sessionStorage.getItem('ww_narrator'));

  const stateRef = useRef(null);
  const prevRef = useRef(null);
  const toastId = useRef(0);

  // Default: only the party leader narrates. A manual toggle is remembered
  // for this tab/session only — a saved preference from hosting an earlier
  // game (or another tab on the same browser) must not turn narration on
  // for every player.
  const narratorOn = narratorPref !== null ? narratorPref === '1' : !!S?.me?.host;
  const narratorRef = useRef(narratorOn);
  narratorRef.current = narratorOn;

  const vanilla = !!S?.settings?.vanillaNames;
  const roleName = id =>
    (vanilla && VANILLA_NAMES[id]) || roleInfo[id]?.name || id;
  const vanillaText = text => {
    if (!vanilla || !text) return text;
    return PUN_TEXT.reduce((out, [pattern, replacement]) =>
      out.replace(pattern, replacement), String(text));
  };
  const vanillaRef = useRef(vanilla);
  vanillaRef.current = vanilla;

  function toast(icon, text) {
    const id = ++toastId.current;
    setToasts(list => [...list, { id, icon, text, show: false }]);
    setTimeout(() => setToasts(list =>
      list.map(t => (t.id === id ? { ...t, show: true } : t))), 20);
    setTimeout(() => {
      setToasts(list => list.map(t => (t.id === id ? { ...t, show: false } : t)));
      setTimeout(() => setToasts(list => list.filter(t => t.id !== id)), 400);
    }, 6000);
  }

  useEffect(() => {
    const onState = state => {
      const prev = prevRef.current;
      if (prev && (prev.step !== state.step || prev.phase !== state.phase ||
          prev.nightNumber !== state.nightNumber))
        setFirstPick(null);
      diffToasts(prev, state, toast);
      prevRef.current = state;
      stateRef.current = state;
      setS(state);
    };
    const onSound = name => playSound(name);
    const onSay = rawText => {
      const text = vanillaRef.current
        ? PUN_TEXT.reduce((out, [pattern, replacement]) =>
            out.replace(pattern, replacement), String(rawText))
        : rawText;
      if (!('speechSynthesis' in window) || !narratorRef.current) return;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 0.9;
      speechSynthesis.speak(utterance);
    };
    const onConnect = () => {
      const saved = JSON.parse(sessionStorage.getItem('ww') || 'null');
      if (saved) socket.emit('join', saved, response => {
        if (response.error) { sessionStorage.removeItem('ww'); setS(null); }
      });
      else setS(null);
    };
    socket.on('state', onState);
    socket.on('sound', onSound);
    socket.on('say', onSay);
    socket.on('connect', onConnect);
    if (socket.connected) onConnect();
    return () => {
      socket.off('state', onState);
      socket.off('sound', onSound);
      socket.off('say', onSay);
      socket.off('connect', onConnect);
    };
  }, []);

  const g = {
    S, roleName, vanillaText,
    narratorOn, soundOn: sound,
    firstPick, setFirstPick,
    armedNomination, armedCutthroat, armedVishvegas, armedMasonReport, armedLeaderAction,
    leaderTab, setLeaderTab, deadTab, setDeadTab,
    goHome: () => setS(null),
    toggleNarrator() {
      const next = !narratorOn;
      sessionStorage.setItem('ww_narrator', next ? '1' : '0');
      setNarratorPref(next ? '1' : '0');
      if ('speechSynthesis' in window) {
        speechSynthesis.cancel();
        if (next) speechSynthesis.speak(new SpeechSynthesisUtterance('Narrator on.'));
      }
    },
    toggleSound() {
      const next = !sound;
      setSound(next);
      setSoundState(next);
    },
    // Two taps to nominate, so a fat finger can't accuse someone by accident.
    nominateTap(id) {
      if (armedNomination === id) { setArmedNomination(null); act('nominate', { target: id }); }
      else setArmedNomination(id);
    },
    cutthroatTap(id) {
      if (armedCutthroat === id) { setArmedCutthroat(null); act('cutthroat', { target: id }); }
      else setArmedCutthroat(id);
    },
    binibroTap() {
      if (armedVishvegas) { setArmedVishvegas(false); act('binibro'); }
      else setArmedVishvegas(true);
    },
    masonReportTap(id) {
      if (armedMasonReport === id) { setArmedMasonReport(null); act('saidMason', { target: id }); }
      else setArmedMasonReport(id);
    },
    leaderTap(action) {
      if (armedLeaderAction === action) {
        setArmedLeaderAction(null);
        act(action);
      } else {
        setArmedLeaderAction(action);
        setTimeout(() => setArmedLeaderAction(current =>
          current === action ? null : current), 4000);
      }
    },
  };

  return (
    <>
      {!S ? <Home g={g} />
        : S.phase === 'lobby' ? <Lobby g={g} />
        : S.phase === 'over' ? <EndGame g={g} />
        : <Game g={g} />}
      <div id="toasts">
        {toasts.map(t => (
          <div key={t.id} className={`toast${t.show ? ' show' : ''}`}
            onClick={() => setToasts(list => list.filter(x => x.id !== t.id))}>
            <span className="toast-icon">{t.icon}</span><span>{t.text}</span>
          </div>
        ))}
      </div>
    </>
  );
}
