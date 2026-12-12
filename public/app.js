const socket = io();
const app = document.getElementById('app');
let S = null;
let soothsayerFirst = null;
let masonConfirm = false;
let armedNomination = null;
let deadTab = 'hand';
let armedLeaderAction = null;
let armedCutthroat = null;
let leaderTab = 'game';
let armedMasonReport = null;
let armedVishvegas = false;
// Friend-group pun names and their vanilla equivalents, toggled in setup.
const VANILLA_NAMES = {
vyshnanator: 'Copycat', terrorist: 'Bomb',
  binibro: 'Roulette', binillionaire: 'Billionaire', shyamster: 'Tanner-Knower', vytlingwolf: "Wolf in Sheep's Clothing",
  knight: 'Knight with the Rusty Sword', villageidiot: 'Village Idiot',
};
const PUN_TEXT = [
  [/Vyshnanator/g, 'Copycat'],
  [/Terrorist/g, 'Bomb'], [/Vishvegas/g, 'Roulette'], [/Binillionaire/g, 'Billionaire'], [/Shyamster/g, 'Tanner-Knower'],
  [/Vampire/g, 'Vampire'], [/Vytlingwolf/g, "Wolf in Sheep's Clothing"],
  [/Shovdog Millionaire/g, 'Knight with the Rusty Sword'], [/King Vraj/g, 'Village Idiot'],
];
function vanilla() { return !!S?.settings?.vanillaNames; }
function roleName(id) {
  if (vanilla() && VANILLA_NAMES[id]) return VANILLA_NAMES[id];
  return roleInfo[id]?.name || id;
}
function vanillaText(text) {
  if (!vanilla() || !text) return text;
  return PUN_TEXT.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), String(text));
}

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const phaseCopy = {
  reveal: ['Cards are dealt', 'Look over your hand. When everyone is ready, the first night begins.'],
  night: ['Night has fallen', 'Listen to the leader’s prompts and keep the village quiet.'],
  day: ['The village wakes', 'Talk it over, then nominate someone. The village can vote out up to two players today.'],
  vote: ['Make your choice', 'A majority means more than half of the living players who are not silenced.'],
};

function cutthroatTap(id) {
  if (armedCutthroat === id) { armedCutthroat = null; act('cutthroat', { target: id }); }
  else { armedCutthroat = id; render(); }
}
function leaderTap(action) {
  if (armedLeaderAction === action) {
    armedLeaderAction = null;
    act(action);
  } else {
    armedLeaderAction = action;
    render();
    setTimeout(() => { if (armedLeaderAction === action) { armedLeaderAction = null; render(); } }, 4000);
  }
}
function nominateTap(id) {
  // Two taps to nominate, so a fat finger can't accuse someone by accident.
  if (armedNomination === id) {
    armedNomination = null;
    act('nominate', { target: id });
  } else {
    armedNomination = id;
    render();
  }
}
function act(type, extra = {}) {
  socket.emit('act', { type, ...extra }, response => {
    if (response) alert(typeof response === 'string' ? response : response.error || 'Something went wrong.');
  });
}
function cardFace(id, quantity = null, options = {}) {
  const card = roleInfo[id] || { name: id, kind: 'villager', caption: '', type: '' };
  const klass = `playing-card ${card.kind}${options.shake ? ' shake' : ''}`;
  const countText = quantity === null ? (card.type === 'POWER' ? 'POWER' : 'ROLE') : `× ${quantity}`;
  return `<article class="${klass}" aria-label="${esc(roleName(id))} card">
    <div class="card-topline"><span>${esc(card.type)}</span><span class="card-number">${countText.startsWith('×') ? esc(countText.slice(2)) : '✦'}</span></div>
    <div class="card-art">${cardIllustration(id)}</div>
    <p class="card-name">${esc(roleName(id))}</p><div class="card-rule"></div>
    <p class="card-description">${esc(card.caption)}</p>
  </article>`;
}
function roleReference() {
  const count = S.players.length;
  const wolves = Number(S.settings.werewolves || 0);
  const tanners = Number(S.settings.tanners || 0);
  const minions = Number(S.settings.minions || 0);
  const piedpiper = Number(S.settings.piedpiper || 0);
  const masons = Number(S.settings.masons || 0);
  const villagers = Math.max(0, count - wolves - tanners - minions - piedpiper - masons);
  const selected = S.powers.filter(power => S.settings.powers[power.id]);
  return `<details class="role-reference">
    <summary>Roles in play</summary>
    <div class="role-drawer">
      <h3>Allegiance cards · ${count} total</h3>
      <div class="role-counts">
        <div class="role-count-row"><span>Werewolf</span><strong>${wolves}</strong></div>
        <div class="role-count-row"><span>Villager</span><strong>${villagers}</strong></div>
        <div class="role-count-row"><span>Tanner</span><strong>${tanners}</strong></div>
        <div class="role-count-row"><span>Minion</span><strong>${minions}</strong></div>
        <div class="role-count-row"><span>Pied Piper</span><strong>${piedpiper}</strong></div>
        <div class="role-count-row"><span>Mason</span><strong>${masons}</strong></div>
      </div>
      <div class="rule-line"></div>
      <h3>Power cards · ${selected.length} total</h3>
      ${selected.length ? `<div class="role-entry-list">${selected.map(power => `<div class="role-entry"><strong>${esc(roleName(power.id))}</strong><small>${esc(vanillaText(roleInfo[power.id]?.caption || ''))}</small></div>`).join('')}</div>` : '<p class="footnote">No powers selected.</p>'}
      <p class="footnote">This shows the deck composition, not who holds each card. Player cards stay private until the game ends.</p>
    </div>
  </details>`;
}
function narratorOn() {
  // Default: only the party leader narrates. A manual toggle is remembered
  // for this tab/session only — a saved preference from hosting an earlier
  // game (or another tab on the same browser) must not turn narration on
  // for every player.
  const saved = sessionStorage.getItem('ww_narrator');
  if (saved !== null) return saved === '1';
  return !!S?.me?.host;
}
function toggleNarrator() {
  const next = !narratorOn();
  sessionStorage.setItem('ww_narrator', next ? '1' : '0');
  if ('speechSynthesis' in window) {
    speechSynthesis.cancel();
    if (next) speechSynthesis.speak(new SpeechSynthesisUtterance('Narrator on.'));
  }
  render();
}
function shell(content, code = null) {
  return `<div class="shell">
    <header class="topbar">
      <a class="brand" href="#" onclick="event.preventDefault(); if(!S) home()">
        <span class="brand-mark" aria-hidden="true">☾</span>
        <span><span class="brand-title">Werewolf</span><br><span class="brand-subtitle">A village after dark</span></span>
      </a>
      ${code && S ? roleReference() : ''}
      ${S ? `<button class="button small" onclick="toggleNarrator()" aria-pressed="${narratorOn()}">${narratorOn() ? '🔊' : '🔇'} Narrator</button><button class="button small" onclick="toggleSound()" aria-pressed="${soundOn()}">${soundOn() ? '🎵' : '🔇'} Sound</button>` : ''}
      ${code ? `<div class="room-chip"><span>Lobby</span><strong>${esc(code)}</strong></div>` : '<span class="room-chip">Gather your village</span>'}
    </header>
    <div class="main">${vanillaText(content)}</div>
  </div>`;
}
function home() {
  S = null;
  app.innerHTML = shell(`<section class="hero"><div class="hero-copy"><p class="eyebrow">No narrator needed</p><h1>The village is listening.</h1><p class="lede">Gather around the table. The cards are dealt on your phones, the leader’s device guides the night, and every choice belongs to the village.</p></div></section>
    <div class="join-grid">
      <section class="panel lobby-card"><p class="eyebrow">Start a table</p><h2>Gather the village</h2><p class="lede">Create a lobby and share its four-letter code with everyone at the table.</p>
        <div class="field"><label for="player-name-create">Your name</label><input class="input" id="player-name-create" maxlength="20" autocomplete="nickname" placeholder="What should we call you?"></div>
        <button class="button primary full" onclick="join(true)">Create a lobby <span aria-hidden="true">↗</span></button>
      </section>
      <section class="panel"><p class="eyebrow">Join a table</p><h2>Take your seat</h2><p class="lede">Enter the code shown on the party leader’s screen.</p>
        <div class="field"><label for="player-name-join">Your name</label><input class="input" id="player-name-join" maxlength="20" autocomplete="nickname" placeholder="What should we call you?"></div>
        <div class="field"><label for="lobby-code">Lobby code</label><input class="input" id="lobby-code" maxlength="4" autocomplete="off" placeholder="e.g. MOON" style="text-transform:uppercase;letter-spacing:.18em"></div>
        <button class="button full" onclick="join(false)">Join the lobby <span aria-hidden="true">→</span></button>
        <p class="footnote">Disconnected? Join again with the same name and lobby code to reclaim your seat, even mid-game.</p>
      </section>
    </div>
    <p class="footnote">For the best experience, each player should use a separate browser tab or phone.</p>`);
  const savedName = sessionStorage.getItem('ww_name') || '';
  document.getElementById('player-name-create').value = savedName;
  document.getElementById('player-name-join').value = savedName;
}
function join(create) {
  const nameInput = document.getElementById(create ? 'player-name-create' : 'player-name-join');
  const name = nameInput.value.trim();
  const code = create ? '' : document.getElementById('lobby-code').value.trim().toUpperCase();
  if (!name) { nameInput.focus(); return; }
  if (!create && !code) { document.getElementById('lobby-code').focus(); return; }
  sessionStorage.setItem('ww_name', name);
  ensureAudio();
  if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  socket.emit('join', { name, code }, response => {
    if (response.error) { alert(response.error); return; }
    sessionStorage.setItem('ww', JSON.stringify(response));
  });
}
function toggleVanillaNames() {
  act('settings', { value: { ...S.settings, vanillaNames: !S.settings.vanillaNames } });
}
function toggleFirstNightKill() {
  act('settings', { value: { ...S.settings, firstNightKill: !S.settings.firstNightKill } });
}
function changeRole(id, delta) {
  const settings = { ...S.settings, powers: { ...S.settings.powers } };
  const key = id === 'werewolf' ? 'werewolves' : id === 'minion' ? 'minions' : id === 'piedpiper' ? 'piedpiper' : id === 'mason' ? 'masons' : 'tanners';
  settings[key] = id === 'mason'
    ? (delta > 0 ? 2 : 0)
    : Math.max(0, Math.min(id === 'piedpiper' ? 1 : 20, Number(settings[key] || 0) + delta));
  act('settings', { value: settings });
}
function togglePower(id) {
  const settings = { ...S.settings, powers: { ...S.settings.powers, [id]: !S.settings.powers[id] } };
  act('settings', { value: settings });
}
async function copyCode() {
  try { await navigator.clipboard.writeText(S.code); alert(`Lobby code ${S.code} copied.`); }
  catch { alert(`Share this lobby code: ${S.code}`); }
}
function qtyControls(id, amount) {
  return `<div class="quantity"><button class="button icon-button" aria-label="Remove one ${id}" onclick="changeRole('${id}',-1)" ${amount <= 0 ? 'disabled' : ''}>−</button><strong>${amount} ${amount === 1 ? 'card' : 'cards'}</strong><button class="button icon-button" aria-label="Add one ${id}" onclick="changeRole('${id}',1)">+</button></div>`;
}
function roleDeckCard(id, count, controls) {
  return `<div class="deck-item">${cardFace(id, count)}${controls}</div>`;
}
function deckFan(count) {
  const n = Math.min(8, count);
  return `<span class="deck-fan" aria-label="${count} cards">${Array.from({ length: n }, (_, i) => `<span class="deck-back" style="z-index:${i};transform:translateX(${i * -7}px) rotate(${(i - n / 2) * 3}deg)">${i === n - 1 ? '✦' : ''}</span>`).join('')}</span>`;
}
function lobby() {
  const { me, players, settings, code } = S;
  const count = players.length;
  const wolves = Number(settings.werewolves), tanners = Number(settings.tanners), minions = Number(settings.minions || 0), piedpiper = Number(settings.piedpiper || 0), masons = Number(settings.masons || 0);
  const villagers = Math.max(0, count - wolves - tanners - minions - piedpiper - masons);
  const selectedPowers = S.powers.filter(power => settings.powers[power.id]);
  const powerGroups = [
    { title: 'Villager-only powers', note: 'Always dealt with Villager allegiance.', items: S.powers.filter(power => roleInfo[power.id]?.villagerOnly) },
    { title: 'Werewolf-only powers', note: 'Always dealt with Werewolf allegiance.', items: S.powers.filter(power => roleInfo[power.id]?.wolfOnly) },
    { title: 'Powers for both sides', note: 'Can go to Villagers or Werewolves; they may also be dealt to a Tanner.', items: S.powers.filter(power => !roleInfo[power.id]?.villagerOnly && !roleInfo[power.id]?.wolfOnly) },
  ];
  const powerCardCount = selectedPowers.length;
  const masonNeedsPair = false;
  const wolfOnlyPowerCount = selectedPowers.filter(power => roleInfo[power.id]?.wolfOnly).length;
  const wolfOnlyNeedsWerewolves = wolfOnlyPowerCount > wolves;
  const canDeal = count >= 4 && wolves >= 1 && wolves + tanners + minions + piedpiper + masons <= count && wolves < count - wolves && !masonNeedsPair && !wolfOnlyNeedsWerewolves && powerCardCount <= count;
  const deckCount = wolves + tanners + minions + piedpiper + masons + villagers;
  const readyCount = players.filter(player => player.ready).length;
  const setup = me.host ? `<section class="panel">
    <div class="panel-head"><div><p class="eyebrow">Build the deck</p><h2 class="panel-title">Choose your cards</h2><p>Pick the allegiance cards, then add any powers you want in play. The deck is shuffled and dealt to every phone.</p></div><span class="count-pill">${count} ${count === 1 ? 'seat' : 'seats'}</span></div>
    <div class="deck-grid">
      ${roleDeckCard('werewolf', wolves, qtyControls('werewolf', wolves))}
      ${roleDeckCard('tanner', tanners, qtyControls('tanner', tanners))}
      ${roleDeckCard('minion', minions, qtyControls('minion', minions))}
      ${roleDeckCard('piedpiper', piedpiper, qtyControls('piedpiper', piedpiper))}
      ${roleDeckCard('mason', masons, qtyControls('mason', masons))}
      ${roleDeckCard('villager', villagers, `<div class="auto-count">${count >= wolves + tanners + minions + piedpiper ? 'Fills the remaining seats' : 'Need more seats for this deck'}</div>`)}
    </div>
    <div class="rule-line"></div>
    <div class="panel-head"><div><p class="eyebrow">Optional cards</p><h3 class="panel-title">Powers in the deck</h3><p>Power cards are dealt separately, so Masons can hold powers too.</p></div></div>
    <div class="power-groups">${powerGroups.map(group => `<section class="power-group"><div class="power-group-head"><h4>${group.title}</h4><p>${group.note}</p></div><div class="power-grid">${group.items.map(power => `<button type="button" class="power-option ${settings.powers[power.id] ? 'selected' : ''}" aria-pressed="${Boolean(settings.powers[power.id])}" onclick="togglePower('${power.id}')">
      <span class="power-art" aria-hidden="true">${cardIllustration(power.id)}</span><span><strong>${esc(roleName(power.id))}</strong><small>${esc(vanillaText(roleInfo[power.id]?.caption || 'A secret ability for the night.'))}</small></span><span class="power-check" aria-hidden="true">${settings.powers[power.id] ? '✓' : '+'}</span>
    </button>`).join('')}</div></section>`).join('')}</div>
    <div class="deck-summary"><span><strong>${deckCount}</strong> allegiance cards · <strong>${powerCardCount}</strong> power cards</span>${deckFan(deckCount + powerCardCount)}</div>
    ${!canDeal ? `<div class="notice" style="margin-top:14px"><span class="notice-icon">!</span><span>${count < 4 ? 'Invite at least four players to begin.' : wolves < 1 ? 'Choose at least one werewolf.' : wolves + tanners + minions + piedpiper > count ? 'There are more allegiance cards than players.' : masonNeedsPair ? 'Masons come in pairs — add at least two Mason cards.' : wolfOnlyNeedsWerewolves ? 'Add one Werewolf for each wolf-only power.' : powerCardCount > count ? 'There are more power cards than players.' : 'Werewolves must start outnumbered by everyone else.'}</span></div>` : ''}
    <div class="actions"><button class="button primary full" onclick="act('start')" ${canDeal ? '' : 'disabled'}>Shuffle &amp; deal the cards <span aria-hidden="true">↗</span></button></div>
    <div class="notice" style="margin-top:14px"><span class="notice-icon">🏷️</span><span>Role names: ${settings.vanillaNames ? 'vanilla (Copycat, Bomb, Roulette…)' : 'friend-group puns (Vyshnanator, Terrorist, Vishvegas…)'} <button class="button small" onclick="toggleVanillaNames()">${settings.vanillaNames ? 'Use pun names' : 'Use vanilla names'}</button></span></div>
    <div class="notice" style="margin-top:14px"><span class="notice-icon">🌙</span><span>First night: werewolves ${settings.firstNightKill ? 'may kill' : 'recognize each other but do not kill'}. <button class="button small" onclick="toggleFirstNightKill()">${settings.firstNightKill ? 'Turn kill off' : 'Allow first-night kill'}</button></span></div><p class="footnote">Everyone else receives a Villager card. Masons are villagers who recognize each other and can hold powers. Wolf-only powers go to Werewolves; other powers may land on any allegiance.</p>
  </section>` : `<section class="panel"><p class="eyebrow">The party leader is building the deck</p><h2>Cards are on the table</h2><p class="lede">Once everyone has joined, the leader will choose the cards and deal the hands.</p><div class="hand" style="margin-top:18px">${cardFace('werewolf')}${cardFace('villager')}${cardFace('seer')}</div></section>`;
  return shell(`<section class="hero"><div class="hero-copy"><p class="eyebrow">Lobby · ${esc(code)}</p><h1>Set the table.</h1><p class="lede">${me.host ? 'Build the card deck and deal when your village is ready.' : 'You have a seat. Wait for the party leader to finish the deck.'}</p></div><div class="hero-aside"><span class="phase-chip">${count} ${count === 1 ? 'player' : 'players'} joined</span></div></section>
    <div class="layout"><div class="stack">${setup}<section class="panel"><div class="panel-head"><div><p class="eyebrow">Share the invitation</p><h3 class="panel-title">Lobby code</h3><p>Everyone at the table joins with this code.</p></div></div><div class="code-box"><strong>${esc(code)}</strong><button class="button small" onclick="copyCode()">Copy code</button></div></section></div>
    <aside class="stack"><section class="panel"><div class="panel-head"><div><p class="eyebrow">Around the table</p><h3 class="panel-title">Seat order</h3><p>${me.host ? 'Arrange these seats to match your circle around the table.' : 'Seat numbers follow the circle around the table.'}</p></div><span class="count-pill">${readyCount}/${count} ready</span></div>${playerList(false, me.host)}</section></aside></div>`, code);
}
function playerList(showCards, seatControls = false) {
  const { players, me } = S;
  const aroundTable = [...players].sort((a, b) => a.seat - b.seat);
  return `<div class="player-list">${aroundTable.map((player, index) => {
    const isMe = player.id === me.id;
    const allegiance = player.cards?.[0];
    const power = player.cards?.[1];
    const status = showCards ? `${allegiance ? roleInfo[allegiance]?.name : 'No allegiance'} · ${power ? roleInfo[power]?.name || power : 'No power'}` : S.phase === 'lobby' ? (player.ready ? 'Ready' : 'At the table') : player.alive === false ? 'Eliminated' : `${player.silenced ? 'Silenced today' : 'Alive'}`;
    const cards = showCards ? `<span class="player-cards">${(player.cards || []).filter(Boolean).map(card => `<span class="mini-card" role="img" aria-label="${esc(roleInfo[card]?.name || card)}" title="${esc(roleInfo[card]?.name || card)}">${cardIllustration(card)}</span>`).join('')}</span>` : '';
    const controls = seatControls ? `<span class="seat-controls"><button class="seat-button" aria-label="Move ${esc(player.name)} one seat earlier" onclick="act('moveSeat',{target:'${player.id}',value:-1})">↑</button><button class="seat-button" aria-label="Move ${esc(player.name)} one seat later" onclick="act('moveSeat',{target:'${player.id}',value:1})">↓</button></span>` : '';
    return `<div class="player-row"><span class="avatar" aria-label="Seat ${index + 1}">${index + 1}</span><span class="player-copy"><span class="player-name">${esc(player.name)} ${isMe ? '<span class="you-tag">You</span>' : ''}${player.wolf && !isMe ? ' <span class="you-tag">🐺 Pack</span>' : ''}</span><span class="player-meta">${status}${player.id === S.players[0].id ? ' · Leader' : ''}</span></span><span class="status-dot ${player.alive === false ? 'out' : ''}" aria-label="${player.alive === false ? 'eliminated' : 'living'}"></span>${cards}${controls}</div>`;
  }).join('')}</div>`;
}
function ownHand() {
  const role = S.me.allegiance;
  const power = S.me.power;
  const masonNames = (S.me.masons || []).map(id => esc(S.players.find(player => player.id === id)?.name || 'Mason'));
  const charmedNotice = S.me.charmed && S.me.allegiance !== 'piedpiper';
  const loverName = S.me.lover ? esc(S.players.find(player => player.id === S.me.lover)?.name || 'your lover') : '';
  const wolfNames = (S.me.wolves || []).map(id => esc(S.players.find(player => player.id === id)?.name || 'Werewolf'));
  const packNames = S.me.allegiance === 'werewolf'
    ? S.players.filter(player => player.wolf && player.id !== S.me.id).map(player => esc(player.name))
    : [];
  const readings = S.me.readings || [];
  const readingHistory = readings.length ? `<div class="reading-list" aria-label="Your private role readings"><p class="hand-label" style="margin:0">Your private readings</p>${readings.map(reading => `<div class="reading-row"><strong>${esc(reading.power)} · Night ${Number(reading.night)}</strong>${esc(reading.text)}</div>`).join('')}</div>` : '';
  return `<section class="panel"><div class="panel-head"><div><p class="eyebrow">Your hand</p><h2 class="panel-title">Keep these close.</h2><p>Your cards are face-up on your phone. Other players can only see their own.</p></div><span class="count-pill">${S.me.alive ? 'In play' : 'Eliminated'}</span></div><p class="hand-label">Allegiance card</p><div class="hand">${cardFace(role, null, { shake: S.phase === 'reveal' })}${power ? `<div><p class="hand-label">Power card</p>${cardFace(power, null, { shake: S.phase === 'reveal' })}</div>` : ''}</div>${masonNames.length ? `<div class="notice" style="margin-top:12px"><span class="notice-icon">◈</span><span>Your fellow Mason${masonNames.length === 1 ? ' is' : 's are'} ${masonNames.join(', ')}.</span></div>` : ''}${S.me.power === 'shyamster' ? `<div class="notice" style="margin-top:12px"><span class="notice-icon">🎭</span><span>${S.me.tannerId ? `The Tanner is <strong>${esc(S.players.find(p => p.id === S.me.tannerId)?.name || 'someone')}</strong>. Steer the village away from hanging them — but never explicitly reveal who they are, or the Tanner wins immediately.` : 'There is no Tanner in this game.'}</span></div>` : ''}${charmedNotice ? `<div class="notice" style="margin-top:12px"><span class="notice-icon">🎵</span><span>You have been charmed by the Pied Piper. If everyone living is charmed, the Piper wins.</span></div>` : ''}${loverName ? `<div class="notice" style="margin-top:12px"><span class="notice-icon">💘</span><span>You and <strong>${loverName}</strong> are lovers. If one of you dies, the other dies too. Survive together to the end to win together.</span></div>` : ''}${wolfNames.length ? `<div class="notice" style="margin-top:12px"><span class="notice-icon">🐺</span><span>The werewolf${wolfNames.length === 1 ? ' is' : 'ves are'} ${wolfNames.join(', ')}. They don’t know you’re the Minion — help them win.</span></div>` : ''}${S.me.allegiance === 'werewolf' ? `<div class="notice" style="margin-top:12px"><span class="notice-icon">🐺</span><span>${packNames.length ? `Your pack: ${packNames.join(', ')}.` : 'You are the only werewolf.'}</span></div>` : ''}${readingHistory}</section>`;
}
function actionChoice(player, type, note = '') {
  return `<button class="choice" onclick="act('${type}',{target:'${player.id}'})"><span class="choice-glyph">${player.wolf ? '🐺' : '✦'}</span><span class="choice-name">${esc(player.name)}${note ? `<br><span class="choice-note">${note}</span>` : ''}</span><span class="choice-mark">→</span></button>`;
}
function chooseSoothsayerFirst(id) { soothsayerFirst = id; render(); }
function resetSoothsayerFirst() { soothsayerFirst = null; render(); }
function cutthroatPanel() {
  const { me, phase, step } = S;
  if (!me.alive || me.power !== 'cutthroat' || me.cutthroatUsed ||
      !['day', 'vote'].includes(phase) || step === 'hunter') return '';
  const seats = [...S.players].sort((a, b) => a.seat - b.seat);
  const index = seats.findIndex(player => player.id === me.id);
  const adjacentIds = index < 0 || seats.length < 2 ? [] : [
    seats[(index - 1 + seats.length) % seats.length].id,
    seats[(index + 1) % seats.length].id,
  ];
  const targets = S.players.filter(player => player.alive && adjacentIds.includes(player.id));
  return `<section class="panel"><p class="eyebrow">Cutthroat · once per game</p><h3>Strike at an adjacent seat</h3><p class="lede">You may use this during discussion or voting — daytime only. This kill interrupts an active vote.</p>${targets.length ? `<div class="choice-grid">${targets.map(player => `<button class="choice ${armedCutthroat === player.id ? 'selected' : ''}" onclick="cutthroatTap('${player.id}')"><span class="choice-glyph">🗡</span><span class="choice-name">${esc(player.name)}${armedCutthroat === player.id ? '<br><span class="choice-note">tap again to strike</span>' : ''}</span><span class="choice-mark">${armedCutthroat === player.id ? '⚠' : '→'}</span></button>`).join('')}</div>` : '<div class="notice">No adjacent living player can be targeted right now.</div>'}</section>`;
}
function binibroPanel() {
  const { me, phase, step } = S;
  if (!me.alive || me.power !== 'binibro' || me.binibroUsed ||
      !['day', 'vote'].includes(phase) || step === 'hunter') return '';
  return `<section class="panel"><p class="eyebrow">Vishvegas · once per game</p><h3>Spin the wheel</h3><p class="lede">A random living player dies. It could be anyone — including you. This interrupts an active vote.</p><div class="actions"><button class="button danger full" onclick="binibroTap()">${armedVishvegas ? '🎰 Tap again to spin — no take-backs' : '🎰 Spin the wheel'}</button></div></section>`;
}
function binibroTap() {
  if (armedVishvegas) { armedVishvegas = false; act('binibro'); }
  else { armedVishvegas = true; render(); }
}
function masonWordPanel() {
  if (!S.settings.masons || !S.me.alive ||
      !['day', 'vote'].includes(S.phase) || S.step === 'hunter') return '';
  if (!masonConfirm)
    return `<section class="panel"><p class="eyebrow">The forbidden word</p><p class="lede">Nobody may say "Mason" out loud. If you did, own up — the narrator is listening.</p><button class="button" onclick="masonConfirm = true; render()">I said "Mason"</button></section>`;
  return `<section class="panel"><p class="eyebrow">The forbidden word</p><p class="lede">This cannot be undone. ${S.me.allegiance === 'mason' ? 'All Masons will die.' : 'You will die.'}</p><div class="actions"><button class="button danger" onclick="masonConfirm = false; act('saidMason')">Yes, I said it</button><button class="button" onclick="masonConfirm = false; render()">Never mind</button></div></section>`;
}
function alivePanel() {
  const alive = S.players.filter(player => player.alive);
  return `<section class="panel"><div class="panel-head"><div><p class="eyebrow">The village</p><h3 class="panel-title">Still standing</h3></div><span class="count-pill">${alive.length} alive</span></div>${playerList(false)}</section>`;
}
function gameActions() {
  const { me, phase, step, nomination: n } = S;
  const alive = S.players.filter(player => player.alive);
  const others = alive.filter(player => player.id !== me.id);
  const findName = id => esc(S.players.find(player => player.id === id)?.name || 'Unknown player');
  if (phase === 'reveal') {
    return `<section class="panel"><p class="eyebrow">First night is near</p><h2>Read your cards.</h2><p class="lede">Your cards stay visible on this phone. When you’re ready, tap below and turn your attention to the table.</p>${me.ready ? `<div class="notice"><span class="notice-icon">✓</span><span>You’re ready. Waiting for everyone else to settle in.</span></div>` : `<button class="button primary full" onclick="act('ready')">I’m ready for nightfall <span aria-hidden="true">→</span></button>`}</section>`;
  }
  if (me.hunterPending) {
    return `<section class="panel"><p class="eyebrow">Hunter’s last shot</p><h2>Choose someone to take with you.</h2><p class="lede">You may choose any living player, no matter how you died.</p><div class="choice-grid">${alive.map(player => `<button class="choice" onclick="act('hunter',{target:'${player.id}'})"><span class="choice-glyph">✦</span><span class="choice-name">${esc(player.name)}</span><span class="choice-mark">→</span></button>`).join('')}</div></section>`;
  }
  if (step === 'hunter') return `<section class="panel"><p class="eyebrow">A final shot</p><h2>The Hunter is choosing.</h2><p class="lede">The village waits for their choice.</p></section>`;
  if (!me.alive) {
    return `<section class="panel"><p class="eyebrow">Your story continues</p><h2>You’re out of the village.</h2><p class="lede">Keep your cards to yourself and stay quiet while the living players finish the game.</p>${me.host && phase === 'day' ? `<div class="actions"><button class="button primary full" onclick="act('endDay')">Call the next night</button></div>` : ''}</section>`;
  }
  if (phase === 'night') {
    if (step === 'masons' && me.allegiance === 'mason') {
      const partnerNames = (me.masons || []).map(id => findName(id));
      return `<section class="panel"><p class="eyebrow">Masons awake · first night</p><h2>You know each other now.</h2><div class="end-banner"><p style="margin:0;color:var(--cream)">Your fellow Mason is <strong>${partnerNames[0] || 'the other Mason'}</strong>. Remember this for the rest of the game.</p></div><p class="footnote">The leader will close this night step shortly.</p></section>`;
    }
    if (step === 'wolves' && me.allegiance === 'werewolf' && S.nightNumber === 1 && S.settings.firstNightKill === false) {
      return `<section class="panel"><p class="eyebrow">Werewolves awake · first night</p><h2>Recognize your pack.</h2><p class="lede">There is no kill on the first night. Your pack: ${S.players.filter(p => p.wolf && p.id !== me.id).map(p => esc(p.name)).join(', ') || 'just you'}. Tap ready when you know them — the night continues once every werewolf is ready.</p><div class="actions">${me.wolfReady ? '<div class="notice"><span class="notice-icon">✓</span><span>Ready. Waiting for the rest of the pack.</span></div>' : `<button class="button primary full" onclick="act('wolfReady')">I know my pack — ready</button>`}</div></section>`;
    }
    if (step === 'wolves' && me.allegiance === 'werewolf') {
      const targets = alive.filter(player => player.id !== me.id);
      const pickers = S.players.filter(player => player.wolf && player.pick);
      const selected = pickers.length ? S.players.find(player => player.id === pickers[0].pick)?.id : null;
      return `<section class="panel"><p class="eyebrow">Werewolves awake</p><h2>Agree on a target.</h2><p class="lede">Every living werewolf must choose the same victim. Your picks are visible to the pack only.</p>${pickers.length ? `<div class="notice" style="margin-bottom:15px"><span class="notice-icon">✦</span><span>${pickers.map(p => `${esc(p.name)} chose ${findName(p.pick)}`).join(' · ')}</span></div>` : ''}<div class="choice-grid">${targets.map(player => `<button class="choice ${player.id === selected ? 'selected' : ''}" onclick="act('pick',{target:'${player.id}'})"><span class="choice-glyph">${player.id === selected ? '✓' : '✦'}</span><span class="choice-name">${esc(player.name)}<br><span class="choice-note">${pickers.filter(p => p.pick === player.id).length} pack picks</span></span></button>`).join('')}</div></section>`;
    }
    if (step === 'vyshnanator' && (me.power === 'vyshnanator' || me.vyshnanated)) {
      if (me.vyshnanated) return `<section class="panel"><p class="eyebrow">Vyshnanator</p><h2>Copy complete.</h2><div class="end-banner"><p style="margin:0;color:var(--cream);font-size:16px">${esc(vanillaText(me.seen || ''))}</p></div><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
      return `<section class="panel"><p class="eyebrow">Vyshnanator · first night</p><h2>Choose someone to copy.</h2><p class="lede">You gain a copy of their power card for the rest of the game. If they have none, you get nothing.</p><div class="choice-grid">${others.map(player => actionChoice(player, 'power')).join('')}</div></section>`;
    }
    if (step === 'vishvampire' && me.power === 'vishvampire') {
      if (me.powerActed) return `<section class="panel"><p class="eyebrow">Vampire</p><h2>Drained.</h2><div class="end-banner"><p style="margin:0;color:var(--cream);font-size:16px">${esc(vanillaText(me.seen || ''))}</p></div><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
      return `<section class="panel"><p class="eyebrow">Vampire awake</p><h2>Choose someone to drain.</h2><p class="lede">Their power will not work tonight, and you'll learn what it is.</p><div class="choice-grid">${others.map(player => actionChoice(player, 'power')).join('')}</div></section>`;
    }
    if (me.drained && step === me.power && !me.powerActed) {
      return `<section class="panel"><p class="eyebrow">Drained</p><h2>Your power fails tonight.</h2><p class="lede">Something fed on you in the dark. Rest until dawn.</p><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
    }
    if (step === 'seer' && me.power === 'seer') {
      if (me.powerActed) return `<section class="panel"><p class="eyebrow">Seer’s vision</p><h2>The answer is yours.</h2><div class="end-banner"><p style="margin:0;color:var(--cream);font-size:16px">${esc(vanillaText(me.seen))}</p></div><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
      return `<section class="panel"><p class="eyebrow">Seer awake</p><h2>Choose one to inspect.</h2><p class="lede">The card will tell you only whether this player is a werewolf.</p><div class="choice-grid">${others.map(player => actionChoice(player, 'power')).join('')}</div></section>`;
    }
    if (step === 'whitewolf' && me.power === 'whitewolf') {
      if (S.nightNumber % 2 === 1 || me.powerActed) return `<section class="panel"><p class="eyebrow">White Wolf</p><h2>${me.powerActed ? 'The pack is thinner tonight.' : 'Not tonight.'}</h2><p class="lede">${me.powerActed ? 'Your chosen werewolf will not see dawn.' : 'You may hunt your own pack every second night.'}</p><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
      const pack = alive.filter(player => player.wolf && player.id !== me.id);
      return `<section class="panel"><p class="eyebrow">White Wolf awake</p><h2>Hunt your own pack?</h2><p class="lede">Choose a werewolf to kill tonight, or spare them. Win alone as the last player standing.</p><div class="choice-grid">${pack.map(player => actionChoice(player, 'power')).join('')}</div><div class="actions"><button class="button full" onclick="act('done')">Spare them tonight</button></div></section>`;
    }
    if (step === 'fox' && me.power === 'fox') {
      if (me.powerActed) return `<section class="panel"><p class="eyebrow">Fox’s nose</p><h2>The scent is yours.</h2><div class="end-banner"><p style="margin:0;color:var(--cream);font-size:16px">${esc(vanillaText(me.seen))}</p></div><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
      if (me.foxLost) return `<section class="panel"><p class="eyebrow">Fox asleep</p><h2>Your nose has gone quiet.</h2><p class="lede">The power is spent. Rest until dawn.</p><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
      return `<section class="panel"><p class="eyebrow">Fox awake</p><h2>Choose one to sniff out.</h2><p class="lede">You’ll learn whether this player or either living neighbor is a werewolf. If none of them is, your power is spent.</p><div class="choice-grid">${others.map(player => actionChoice(player, 'power')).join('')}</div></section>`;
    }
    if (step === 'raven' && me.power === 'raven') {
      return `<section class="panel"><p class="eyebrow">Raven awake</p><h2>Choose one to mark.</h2><p class="lede">Votes against them count double tomorrow, and the village will know they were marked.</p><div class="choice-grid">${others.map(player => actionChoice(player, 'power')).join('')}</div></section>`;
    }
    if (step === 'piedpiper' && me.allegiance === 'piedpiper') {
      const first = S.players.find(player => player.id === soothsayerFirst);
      if (!first) return `<section class="panel"><p class="eyebrow">Pied Piper awake</p><h2>Choose two to charm.</h2><p class="lede">Charmed players learn they are charmed. Charm every living player to win alone.</p><div class="choice-grid">${others.map(player => `<button class="choice" onclick="chooseSoothsayerFirst('${player.id}')"><span class="choice-glyph">🎵</span><span class="choice-name">${esc(player.name)}</span><span class="choice-mark">→</span></button>`).join('')}</div></section>`;
      return `<section class="panel"><p class="eyebrow">Pied Piper awake</p><h2>Choose the second.</h2><p class="lede">First: <strong>${esc(first.name)}</strong>.</p><div class="actions"><button class="button small" onclick="resetSoothsayerFirst()">Change first</button></div><div class="choice-grid">${others.filter(player => player.id !== first.id).map(player => `<button class="choice" onclick="act('power',{target:'${first.id}',target2:'${player.id}'})"><span class="choice-glyph">🎵</span><span class="choice-name">${esc(player.name)}</span><span class="choice-mark">→</span></button>`).join('')}</div></section>`;
    }
    if (step === 'cupid' && me.power === 'cupid') {
      const first = S.players.find(player => player.id === soothsayerFirst);
      if (!first) return `<section class="panel"><p class="eyebrow">Cupid · first night</p><h2>Choose two lovers.</h2><p class="lede">If one lover dies, the other dies too. If they are the last two standing, they win together — whatever their allegiances. You may choose yourself.</p><div class="choice-grid">${alive.map(player => `<button class="choice" onclick="chooseSoothsayerFirst('${player.id}')"><span class="choice-glyph">💘</span><span class="choice-name">${esc(player.name)}${player.id === me.id ? '<br><span class="choice-note">yourself</span>' : ''}</span><span class="choice-mark">→</span></button>`).join('')}</div></section>`;
      return `<section class="panel"><p class="eyebrow">Cupid · first night</p><h2>Choose the second lover.</h2><p class="lede">First lover: <strong>${esc(first.name)}</strong>.</p><div class="actions"><button class="button small" onclick="resetSoothsayerFirst()">Change first lover</button></div><div class="choice-grid">${alive.filter(player => player.id !== first.id).map(player => `<button class="choice" onclick="act('power',{target:'${first.id}',target2:'${player.id}'})"><span class="choice-glyph">💘</span><span class="choice-name">${esc(player.name)}${player.id === me.id ? '<br><span class="choice-note">yourself</span>' : ''}</span><span class="choice-mark">→</span></button>`).join('')}</div></section>`;
    }
    if (step === 'nightsoothsayer' && me.power === 'nightsoothsayer' && me.shyamsterUsed && !me.powerActed) {
      return `<section class="panel"><p class="eyebrow">Night Soothsayer · power spent</p><h2>Your one reading is done.</h2><p class="lede">Rest until dawn.</p><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
    }
    if ((step === 'soothsayer' && me.power === 'soothsayer') || (step === 'nightsoothsayer' && me.power === 'nightsoothsayer')) {
      if (me.powerActed) return `<section class="panel"><p class="eyebrow">${me.power === 'nightsoothsayer' ? 'Night Soothsayer · once, any night' : 'Soothsayer · first night'}</p><h2>Your reading is clear.</h2><div class="end-banner"><p style="margin:0;color:var(--cream);font-size:16px">${esc(vanillaText(me.seen))}</p></div><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
      const first = S.players.find(player => player.id === soothsayerFirst);
      if (!first) return `<section class="panel"><p class="eyebrow">${me.power === 'nightsoothsayer' ? 'Night Soothsayer · once, any night' : 'Soothsayer · first night'}</p><h2>Choose two people.</h2><p class="lede">You’ll learn if they share a side: werewolf or not werewolf. Tanner, Minion, and Pied Piper count as not werewolf.${me.power === 'nightsoothsayer' ? ' You can only do this once — or wait for a later night.' : ''}</p><div class="choice-grid">${others.map(player => `<button class="choice" onclick="chooseSoothsayerFirst('${player.id}')"><span class="choice-glyph">✦</span><span class="choice-name">${esc(player.name)}</span><span class="choice-mark">→</span></button>`).join('')}</div>${me.power === 'nightsoothsayer' ? '<div class="actions"><button class="button full" onclick="act(\'done\')">Wait for a later night</button></div>' : ''}</section>`;
      return `<section class="panel"><p class="eyebrow">${me.power === 'nightsoothsayer' ? 'Night Soothsayer · once, any night' : 'Soothsayer · first night'}</p><h2>Choose the second person.</h2><p class="lede">First choice: <strong>${esc(first.name)}</strong>.</p><div class="actions"><button class="button small" onclick="resetSoothsayerFirst()">Change first choice</button></div><div class="choice-grid">${others.filter(player => player.id !== first.id).map(player => `<button class="choice" onclick="act('power',{target:'${first.id}',target2:'${player.id}'})"><span class="choice-glyph">✦</span><span class="choice-name">${esc(player.name)}</span><span class="choice-mark">→</span></button>`).join('')}</div></section>`;
    }
    if (step === 'witch' && me.power === 'witch') {
      if (me.witchUsed) return `<section class="panel"><p class="eyebrow">Witch · potion spent</p><h2>Close your eyes.</h2><div class="actions"><button class="button primary full" onclick="act('done')">Close your eyes</button></div></section>`;
      return `<section class="panel"><p class="eyebrow">Witch · once per game</p><h2>Use one potion or wait.</h2><p class="lede">Kill one player, save everyone who would die tonight, or keep your potion for another night.</p><h3>Kill a player</h3><div class="choice-grid">${others.map(player => `<button class="choice" onclick="act('witch',{value:'kill',target:'${player.id}'})"><span class="choice-glyph">✦</span><span class="choice-name">${esc(player.name)}</span><span class="choice-mark">→</span></button>`).join('')}</div><div class="actions"><button class="button danger" onclick="act('witch',{value:'save'})">Save everyone from tonight’s deaths</button><button class="button" onclick="act('done')">Keep my potion</button></div></section>`;
    }
    if (step === 'bodyguard' && me.power === 'bodyguard') {
      return `<section class="panel"><p class="eyebrow">Bodyguard · nightly</p><h2>Choose someone to protect.</h2><p class="lede">If the werewolves pick them tonight, they survive the night. You may protect yourself, but not the same person two nights in a row.</p><div class="choice-grid">${alive.map(player => player.id === me.lastProtected
        ? `<button class="choice" disabled><span class="choice-glyph">🛡</span><span class="choice-name">${esc(player.name)}<br><span class="choice-note">protected last night</span></span></button>`
        : actionChoice(player, 'power', player.id === me.id ? 'yourself' : '')).join('')}</div></section>`;
    }
    if (step === 'silencer' && me.power === 'silencer') {
      return `<section class="panel"><p class="eyebrow">Silencer · nightly</p><h2>Choose someone to silence.</h2><p class="lede">They cannot speak, nominate, second, or vote during the coming day. You may silence yourself, but not the same person two nights in a row — or silence no one.</p><div class="choice-grid">${alive.map(player => player.id === me.lastSilenced
        ? `<button class="choice" disabled><span class="choice-glyph">⊘</span><span class="choice-name">${esc(player.name)}<br><span class="choice-note">silenced last night</span></span></button>`
        : actionChoice(player, 'power', player.id === me.id ? 'yourself' : '')).join('')}</div><div class="actions"><button class="button full" onclick="act('done')">Silence no one tonight</button></div></section>`;
    }
    return `<section class="panel"><p class="eyebrow">Night · listen for your cue</p><h2>The village is sleeping.</h2><div class="notice"><span class="notice-icon">☾</span><span>Leave your phone face-up and listen to the party leader’s prompts. The night will move on its own.</span></div></section>`;
  }
  if (phase === 'day') {
    const remaining = Math.max(0, 2 - Number(S.dayEliminations || 0));
    if (!n) return `<section class="panel"><p class="eyebrow">Day · open discussion</p><h2>Who should face the vote?</h2><p class="lede">Up to two players can be voted out today. ${remaining} ${remaining === 1 ? 'elimination' : 'eliminations'} remaining. A nomination needs a second before voting starts.</p>${me.silenced ? '<div class="notice"><span class="notice-icon">⊘</span><span>You are silenced today. You cannot speak, nominate, second, or vote.</span></div>' : `<div class="choice-grid">${others.map(player => `<button class="choice ${armedNomination === player.id ? 'selected' : ''}" onclick="nominateTap('${player.id}')"><span class="choice-glyph">${player.wolf ? '🐺' : '✦'}</span><span class="choice-name">${esc(player.name)}${armedNomination === player.id ? '<br><span class="choice-note">tap again to nominate</span>' : ''}</span><span class="choice-mark">${armedNomination === player.id ? '⚠' : '→'}</span></button>`).join('')}</div>${armedNomination ? '<p class="footnote">Tap the same player again to confirm the nomination, or tap someone else to change your mind.</p>' : ''}`}${me.host ? `<div class="rule-line"></div><button class="button full" onclick="act('endDay')">Call night</button>` : ''}</section>`;
    const canSecond = me.id !== n.by && me.id !== n.target && !me.silenced;
    return `<section class="panel"><p class="eyebrow">Day · ${remaining} eliminations remaining</p><h2>${findName(n.target)} is nominated.</h2><p class="lede">${findName(n.by)} nominated ${findName(n.target)}. A different player must second it to open the vote.</p><div class="end-banner"><p style="margin:0;color:var(--cream)"><strong>${findName(n.by)}</strong> has named <strong>${findName(n.target)}</strong>.</p></div>${me.silenced ? '<div class="notice" style="margin-top:12px">You are silenced today and cannot second or vote.</div>' : ''}<div class="actions">${canSecond ? `<button class="button primary" onclick="act('second')">Second this nomination</button>` : ''}${!me.silenced && (me.id === n.by || me.host) ? `<button class="button" onclick="act('withdraw')">Withdraw nomination</button>` : ''}</div>${me.host ? `<p class="footnote">You can call night without another vote.</p><button class="button full" onclick="act('endDay')">Call night</button>` : ''}</section>`;
  }
  if (phase === 'vote') {
    const target = S.players.find(player => player.id === n.target);
    const voted = Number(n.cast || 0), eligibleTotal = alive.filter(player => !player.silenced).length;
    const threshold = Math.floor(eligibleTotal / 2) + 1;
    const progress = eligibleTotal ? Math.min(100, voted / eligibleTotal * 100) : 0;
    const bribeButton = me.power === 'binillionaire' && !me.binillionaireUsed && me.vote === undefined && !me.silenced
      ? `<div class="notice" style="margin-top:16px"><span class="notice-icon">💰</span><span>Binillionaire: secretly bribe the village and your ballot counts as three votes. Once per game.</span></div><div class="actions"><button class="button full" onclick="act('bribe')">💰 Bribe the village</button></div>`
      : me.bribed ? '<div class="notice" style="margin-top:16px"><span class="notice-icon">💰</span><span>Bribe placed. Your ballot counts as three votes.</span></div>' : '';
    const ballot = bribeButton + (me.silenced ? '<div class="notice" style="margin-top:16px"><span class="notice-icon">⊘</span><span>You are silenced today. Your ballot is skipped.</span></div>' : me.vote === undefined ? (me.power === 'villageidiot' ? `<div class="notice" style="margin-top:16px"><span class="notice-icon">🤪</span><span>You’re King Vraj — you always vote yes.</span></div><div class="vote-buttons"><button class="button danger" onclick="act('vote',{value:true})">Yes, vote out ${esc(target?.name || 'player')}</button></div>` : me.power === 'pacifist' ? `<div class="notice" style="margin-top:16px"><span class="notice-icon">🕊️</span><span>You’re the Pacifist — you always vote no.</span></div><div class="vote-buttons"><button class="button" onclick="act('vote',{value:false})">No, let them stay</button></div>` : `<div class="vote-buttons"><button class="button danger" onclick="act('vote',{value:true})">Yes, vote out ${esc(target?.name || 'player')}</button><button class="button" onclick="act('vote',{value:false})">No, let them stay</button></div>`) : '<div class="notice" style="margin-top:16px"><span class="notice-icon">✓</span><span>Your ballot is locked in. Keep it private until the village is done.</span></div>');
    return `<section class="panel"><p class="eyebrow">Village vote · ${Math.max(0, 2 - Number(S.dayEliminations || 0))} eliminations remaining today</p><h2>Vote on ${findName(n.target)}.</h2><p class="lede">A majority is ${threshold} of ${eligibleTotal} eligible living voters. Silenced players do not count toward the threshold. Your ballot stays private until everyone eligible votes.</p><div class="vote-meter"><span style="width:${progress}%"></span></div><div class="deck-summary" style="margin:0;padding:0;border:0"><span>${voted} of ${eligibleTotal} eligible ballots in</span><span>${threshold} yes votes needed</span></div>${S.ravenMark === n.target ? '<div class="notice" style="margin-top:12px"><span class="notice-icon">🐦‍⬛</span><span>The Raven marked this player — votes against them count double today.</span></div>' : ''}${ballot}</section>`;
  }
  return '';
}
function endGame() {
  const winner = S.winner || 'The village is quiet.';
  return shell(`<section class="hero"><div class="hero-copy"><p class="eyebrow">The cards are revealed</p><h1>The game is over.</h1><p class="lede">The village can finally turn over every card.</p></div><span class="phase-chip">Final hand</span></section>
    <div class="layout"><div class="stack"><section class="end-banner"><p class="eyebrow">The outcome</p><h2>${esc(winner)}</h2>${S.me.host ? `<div class="actions"><button class="button primary full" onclick="act('again')">↺ Back to Set the table</button></div>` : '<p class="footnote">The party leader can reset back to Set the table for another game.</p>'}</section>${playByPlay()}<section class="panel"><div class="panel-head"><div><p class="eyebrow">Every hand revealed</p><h3 class="panel-title">Cards at the table</h3></div></div>${playerList(true)}</section></div>
    <aside class="stack">${ownHand()}${eventLog()}</aside></div>`, S.code);
}
function playByPlay() {
  const events = S.gameSummary?.events || [];
  return `<section class="panel"><div class="panel-head"><div><p class="eyebrow">Everything that happened</p><h3 class="panel-title">Full play-by-play</h3><p>Private actions and votes are revealed now, in the order they happened.</p></div><span class="count-pill">${events.length} events</span></div>${events.length ? `<div class="play-by-play">${events.map((event, index) => `<div class="play-event ${event.kind === 'Secret revealed' ? 'secret' : ''}"><span class="play-number">${String(index + 1).padStart(2, '0')}</span><span class="play-copy"><span class="play-kind">${esc(event.kind)}</span>${esc(vanillaText(event.text))}</span></div>`).join('')}</div>` : '<div class="empty-state">No play-by-play events were recorded.</div>'}</section>`;
}
function eventLog() {
  return `<section class="panel"><div class="panel-head"><div><p class="eyebrow">From the village</p><h3 class="panel-title">Night &amp; day</h3></div></div>${S.log.length ? `<div class="log-list">${S.log.map(line => `<div class="log-item"><span class="log-mark">${line.startsWith('The Bear growled') || line.startsWith('No Bear growl') ? '🐻' : '✦'}</span><span>${esc(vanillaText(line))}</span></div>`).join('')}</div>` : '<div class="empty-state">No events yet.</div>'}</section>`;
}
function spectatePanel() {
  if (!S.spectate) return '';
  const cards = S.spectate.cards.map(c => `<div class="player-row"><span class="player-copy"><span class="player-name">${esc(c.name)}${c.alive ? '' : ' 💀'}</span><span class="player-meta">${esc(roleInfo[c.allegiance]?.name || c.allegiance || '—')}${c.power ? ` · ${esc(c.power)}` : ''}</span></span></div>`).join('');
  const events = [...S.spectate.events].reverse().map(e => `<div class="reading-row"><strong>${esc(e.kind || '')}</strong>${esc(e.text || '')}</div>`).join('');
  return `<section class="panel"><p class="eyebrow">Spectator · full information</p><h3 class="panel-title">Every card, revealed to the dead.</h3><div class="player-list">${cards}</div><h3 style="margin-top:16px">Play-by-play</h3><div class="reading-list">${events || '<p class="footnote">Nothing yet.</p>'}</div></section>`;
}
function leaderTabs() {
  if (!S.me.host || ['lobby', 'over'].includes(S.phase)) return '';
  return `<div class="tab-bar" role="tablist"><button class="tab ${leaderTab === 'game' ? 'active' : ''}" onclick="leaderTab = 'game'; render()">Game</button><button class="tab ${leaderTab === 'leader' ? 'active' : ''}" onclick="leaderTab = 'leader'; render()">Leader actions</button></div>`;
}
function leaderActions() {
  if (!S.me.host || leaderTab !== 'leader') return '';
  const masonReport = S.settings.masons && ['day', 'vote'].includes(S.phase) && S.step !== 'hunter'
    ? `<div class="rule-line"></div><p class="eyebrow">The forbidden word</p><p class="lede">Report whoever said "Mason" out loud. If they're a Mason, all Masons die; anyone else dies alone. Two taps to confirm.</p><div class="choice-grid">${S.players.filter(p => p.alive).map(player => `<button class="choice ${armedMasonReport === player.id ? 'selected' : ''}" onclick="masonReportTap('${player.id}')"><span class="choice-glyph">🤐</span><span class="choice-name">${esc(player.name)}${armedMasonReport === player.id ? '<br><span class="choice-note">tap again to report</span>' : ''}</span><span class="choice-mark">${armedMasonReport === player.id ? '⚠' : '→'}</span></button>`).join('')}</div>`
    : '';
  return `<section class="panel"><p class="eyebrow">Leader actions</p>
    <div class="actions">
      ${S.phase === 'day' ? `<button class="button primary full" onclick="act('endDay')">Call the next night</button>` : ''}
      <button class="button" onclick="leaderTap('restart')">${armedLeaderAction === 'restart' ? 'Tap again to restart' : '↺ Restart game'}</button>
      ${S.settings.powers.shyamster && S.settings.tanners > 0 ? `<button class="button danger" onclick="leaderTap('shyamsterReveal')">${armedLeaderAction === 'shyamsterReveal' ? 'Tap again — Tanner wins' : '🎭 Shyamster revealed the Tanner'}</button>` : ''}
      <button class="button danger" onclick="leaderTap('endGame')">${armedLeaderAction === 'endGame' ? 'Tap again to end game' : '■ End game'}</button>
    </div>${masonReport}</section>`;
}
function masonReportTap(id) {
  if (armedMasonReport === id) { armedMasonReport = null; act('saidMason', { target: id }); }
  else { armedMasonReport = id; render(); }
}
function deadTabs() {
  if (S.me.alive || !S.spectate) return '';
  return `<div class="tab-bar" role="tablist"><button class="tab ${deadTab === 'hand' ? 'active' : ''}" onclick="deadTab = 'hand'; render()">Your hand</button><button class="tab ${deadTab === 'all' ? 'active' : ''}" onclick="deadTab = 'all'; render()">All information</button></div>`;
}
function game() {
  const [title, detail] = phaseCopy[S.phase] || ['The village waits', ''];
  const icon = S.phase === 'night' ? '☾' : S.phase === 'day' ? '☀' : S.phase === 'vote' ? '⚖' : '✦';
  return shell(`<section class="hero"><div class="hero-copy"><p class="eyebrow">${S.phase === 'reveal' ? 'Deal complete' : `The village · ${S.phase}`}</p><h1>${title}</h1><p class="lede">${detail}</p></div><div class="hero-aside"><span class="phase-chip">${icon} ${S.phase}</span></div></section>
    <div class="layout"><div class="stack">${leaderTabs()}${deadTabs()}${!S.me.alive && deadTab === 'all' && S.spectate ? spectatePanel() : `${leaderTab === 'leader' && S.me.host ? leaderActions() : `${ownHand()}${cutthroatPanel()}${binibroPanel()}${gameActions()}`}`}${eventLog()}</div><aside class="stack">${alivePanel()}</aside></div>`, S.code);
}
function render() {
  if (!S) return home();
  if (S.phase === 'lobby') app.innerHTML = lobby();
  else if (S.phase === 'over') app.innerHTML = endGame();
  else app.innerHTML = game();
}

// Temporary pop-ups for information that matters to you, so it can't be
// missed in a panel: new readings, being silenced/charmed/marked/nominated,
// deaths, and dawn news.
let prevState = null;
function toast(icon, text) {
  let box = document.getElementById('toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span class="toast-icon">${icon}</span><span>${esc(text)}</span>`;
  el.onclick = () => el.remove();
  box.appendChild(el);
  setTimeout(() => el.classList.add('show'), 20);
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 400); }, 6000);
}
function diffToasts(prev, next) {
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
socket.on('state', state => {
  if (prevState && (prevState.step !== state.step || prevState.phase !== state.phase || prevState.nightNumber !== state.nightNumber))
    soothsayerFirst = null;
  diffToasts(prevState, state); prevState = state; S = state; render();
});
socket.on('sound', name => playSound(name));
socket.on('say', rawText => {
  const text = vanillaText(rawText);
  if (!('speechSynthesis' in window) || !narratorOn()) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.9;
  speechSynthesis.speak(utterance);
});
socket.on('connect', () => {
  const saved = JSON.parse(sessionStorage.getItem('ww') || 'null');
  if (saved) socket.emit('join', saved, response => {
    if (response.error) { sessionStorage.removeItem('ww'); home(); }
  });
  else home();
});
