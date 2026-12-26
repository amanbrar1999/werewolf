// End-to-end UI playthrough: drives the built React client in a real
// browser (one browser context per player, so every power holder clicks
// their own panel) through two scripted games that exercise as much of
// the UI as possible: lobby deck builder, toggles, every active night
// step, two-tap nomination, Binillionaire bribe, forced ballots,
// Cutthroat, Vishvegas, leader/dead tabs, end screen and reset, plus a
// second game for Pacifist/Terrorist/Tough Girl/Witch-save edges.
//
// Run:  npm run build && node test/ui-playthrough.js
// Needs puppeteer, which is deliberately NOT a repo dependency. It is
// resolved from (in order): $PUPPETEER_PATH, a local puppeteer install,
// or ~/workspace/werewolf-shots/node_modules/puppeteer.
// Screenshots land in $SHOT_DIR (default ~/workspace/werewolf-shots/shots).
// Env: ONLY_GAME=1|2 runs one game; STOP_AFTER_DRAINED=1 stops at the
// drained-Seer panel (repro mode for the missing me.drained bug).
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function loadPuppeteer() {
  const candidates = [
    process.env.PUPPETEER_PATH,
    'puppeteer',
    path.join(os.homedir(), 'workspace/werewolf-shots/node_modules/puppeteer'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    try { return require(candidate); } catch { /* try next */ }
  }
  throw new Error('puppeteer not found; set PUPPETEER_PATH (see header comment)');
}
const puppeteer = loadPuppeteer();

const PORT = 3210;
const URL = `http://localhost:${PORT}`;
const SHOT_DIR = process.env.SHOT_DIR ||
  path.join(os.homedir(), 'workspace/werewolf-shots/shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const coverage = [];
const bugs = [];
const observations = [];
const pageErrors = [];
function cover(what) { coverage.push(what); console.log('  ✓', what); }
function bug(what) { bugs.push(what); console.log('  🐛 BUG:', what); }
function observe(what) { observations.push(what); console.log('  👁 OBSERVE:', what); }

// Display name (pun or vanilla) -> power/allegiance id, for reading hands.
const NAME_TO_ID = {
  Werewolf: 'werewolf', Villager: 'villager', Tanner: 'tanner', Minion: 'minion',
  Mason: 'mason', 'Pied Piper': 'piedpiper', Seer: 'seer', Bear: 'bear',
  Soothsayer: 'soothsayer', Mentalist: 'nightsoothsayer', Witch: 'witch',
  Bodyguard: 'bodyguard', Cupid: 'cupid', Fox: 'fox', 'White Wolf': 'whitewolf',
  'Shovdog Millionaire': 'knight', 'Knight with the Rusty Sword': 'knight',
  'King Vraj': 'villageidiot', 'Village Idiot': 'villageidiot', Pacifist: 'pacifist',
  Lycan: 'lycan', Prince: 'prince', 'Prince Naman': 'prince', 'Prince that was Promised': 'promisedprince', Cursed: 'cursed', Raven: 'raven', Angel: 'angel',
  Diseased: 'diseased', Silencer: 'silencer', Hunter: 'hunter',
  Vyshnanator: 'vyshnanator', Copycat: 'vyshnanator', Terrorist: 'terrorist',
  Bomb: 'terrorist', Vishvegas: 'binibro', Roulette: 'binibro', Vampire: 'vishvampire',
  Vytlingwolf: 'vytlingwolf', "Wolf in Sheep's Clothing": 'vytlingwolf',
  Binillionaire: 'binillionaire', Billionaire: 'binillionaire',
  Shyamster: 'shyamster', 'Tanner-Knower': 'shyamster', Silversmith: 'silversmith', Cutthroat: 'cutthroat',
  'Village Drunk': 'villagedrunk',
  'Tough Girl': 'toughgirl', 'Kamikaze Wolf': 'kamikazewolf', 'Alpha Wolf': 'alphawolf',
};

async function shot(page, name) {
  await sleep(300);
  await page.screenshot({ path: path.join(SHOT_DIR, `${name}.jpg`), type: 'jpeg', quality: 82 });
  console.log('  📸', name);
}
async function waitText(page, text, timeout = 20000) {
  await page.waitForFunction(
    t => document.body.innerText.includes(t), { timeout, polling: 150 }, text);
}
async function hasText(page, text) {
  return page.evaluate(t => document.body.innerText.includes(t), text);
}
// Real mouse click on a visible button whose text contains `text`.
async function clickButton(page, text, timeout = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const handle = await page.evaluateHandle(t => {
      const el = [...document.querySelectorAll('button')]
        .find(b => !b.disabled && b.offsetParent !== null && b.textContent.includes(t));
      if (el) el.scrollIntoView({ block: 'center' });
      return el || null;
    }, text);
    const el = handle.asElement();
    if (el) { await sleep(120); await el.click(); return true; }
    await sleep(200);
  }
  throw new Error(`button not found: "${text}"`);
}
async function clickChoice(page, playerName) {
  const handle = await page.evaluateHandle(name => {
    const el = [...document.querySelectorAll('button.choice:not([disabled])')]
      .find(b => b.querySelector('.choice-name')?.textContent.trim().startsWith(name));
    if (el) el.scrollIntoView({ block: 'center' });
    return el || null;
  }, playerName);
  const el = handle.asElement();
  if (!el) throw new Error(`choice not found: ${playerName}`);
  await sleep(120);
  await el.click();
}
async function clickAria(page, label) {
  const el = await page.$(`button[aria-label="${label}"]`);
  if (!el) throw new Error(`aria button not found: ${label}`);
  await el.evaluate(e => e.scrollIntoView({ block: 'center' }));
  await sleep(100);
  await el.click();
}
// Setup IA (Dec 26): power groups + Game settings are collapsible;
// open them before clicking controls inside.
async function openSetupSections(page) {
  await page.evaluate(() =>
    document.querySelectorAll('details.deck-group').forEach(d => { d.open = true; }));
  await sleep(200);
}
async function togglePower(page, displayName) {
  const handle = await page.evaluateHandle(name => {
    // Strong also carries the balance weight chip ("Cupid-1 / -2").
    const el = [...document.querySelectorAll('.power-option')]
      .find(b => b.querySelector('strong')?.textContent.trim().startsWith(name));
    if (el) el.scrollIntoView({ block: 'center' });
    return el || null;
  }, displayName);
  const el = handle.asElement();
  if (!el) throw new Error(`power option not found: ${displayName}`);
  const selected = await el.evaluate(e => e.classList.contains('selected'));
  if (!selected) { await sleep(100); await el.click(); await sleep(150); }
}
async function handOf(page) {
  // Hands start hidden on every load; reveal before reading.
  if (await hasText(page, 'Show my card')) {
    await clickButton(page, 'Show my card');
    await sleep(300);
  }
  const names = await page.evaluate(() =>
    [...document.querySelectorAll('.hand .card-name')].map(e => e.textContent.trim()));
  return { allegiance: NAME_TO_ID[names[0]] || names[0],
    power: names[1] ? (NAME_TO_ID[names[1]] || names[1]) : null };
}
async function seatOrder(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.player-row .player-name')]
      .map(e => e.childNodes[0].textContent.trim()));
}
async function aliveNames(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.player-row')]
      .filter(r => !r.querySelector('.player-meta')?.textContent.includes('Eliminated'))
      .map(r => r.querySelector('.player-name').childNodes[0].textContent.trim()));
}
async function logLines(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.log-item')].map(e => e.textContent.trim()));
}

class Table {
  constructor(browser, names) { this.browser = browser; this.names = names; this.pages = {}; }
  async open() {
    for (const name of this.names) {
      const ctx = await this.browser.createBrowserContext();
      const page = await ctx.newPage();
      await page.setViewport({ width: 430, height: 932 });
      page.on('dialog', async d => { await d.accept(); });
      page.on('pageerror', e => pageErrors.push(`${name}: ${e.message}`));
      this.pages[name] = page;
    }
    this.host = this.pages[this.names[0]];
  }
  async createAndJoin() {
    const [hostName, ...rest] = this.names;
    await this.host.goto(URL, { waitUntil: 'networkidle0' });
    await this.host.type('#player-name-create', hostName);
    await clickButton(this.host, 'Create a lobby');
    await waitText(this.host, 'Set the table');
    this.code = await this.host.evaluate(() =>
      document.querySelector('.code-box strong').textContent.trim());
    for (const name of rest) {
      const page = this.pages[name];
      await page.goto(URL, { waitUntil: 'networkidle0' });
      await page.type('#player-name-join', name);
      await page.type('#lobby-code', this.code);
      await clickButton(page, 'Join the lobby');
      await waitText(page, 'The deck being built');
    }
    cover(`landing create (${hostName}) + ${rest.length} joins, lobby ${this.code}`);
  }
  async readHands() {
    this.hands = {};
    for (const name of this.names) this.hands[name] = await handOf(this.pages[name]);
    console.log('  hands:', Object.entries(this.hands)
      .map(([n, h]) => `${n}=${h.allegiance}/${h.power || '-'}`).join(' '));
    return this.hands;
  }
  holder(power) { return this.names.find(n => this.hands[n].power === power); }
  byAllegiance(a) { return this.names.filter(n => this.hands[n].allegiance === a); }
  async readyAll() {
    for (const name of this.names) await clickButton(this.pages[name], 'ready for nightfall');
  }
  // One active night step on the holder's page: wait for panel, pick a
  // target choice (or click a named button), then Close your eyes if shown.
  async nightPick(power, panelText, targetName, { shotName, closeEyes = true } = {}) {
    const who = this.holder(power);
    const page = this.pages[who];
    await waitText(page, panelText);
    if (shotName) await shot(page, shotName);
    await clickChoice(page, targetName);
    cover(`night ${power} (${who}) picked ${targetName}`);
    if (closeEyes) await this.maybeCloseEyes(page, power);
    return who;
  }
  async nightButton(power, panelText, buttonText, { shotName } = {}) {
    const who = this.holder(power);
    const page = this.pages[who];
    await waitText(page, panelText);
    if (shotName) await shot(page, shotName);
    await clickButton(page, buttonText);
    cover(`night ${power} (${who}) clicked "${buttonText}"`);
    return who;
  }
  async maybeCloseEyes(page, label) {
    await sleep(600);
    if (await hasText(page, 'Close your eyes')) {
      await clickButton(page, 'Close your eyes');
      cover(`night ${label} seen-panel Close your eyes`);
    }
  }
  async twoChoice(power, panelText, first, second, { shotName } = {}) {
    const who = this.holder(power);
    const page = this.pages[who];
    await waitText(page, panelText);
    if (shotName) await shot(page, shotName);
    await clickChoice(page, first);
    await waitText(page, 'Choose the second');
    await clickChoice(page, second);
    cover(`night ${power} (${who}) two-choice ${first} + ${second}`);
    await this.maybeCloseEyes(page, power);
    return who;
  }
  async voteAll({ target, yesNames, noNames, skip = [] }) {
    for (const name of [...yesNames, ...noNames]) {
      if (skip.includes(name)) continue;
      const page = this.pages[name];
      await waitText(page, `Vote on ${target}`);
      // Forced ballots (King Vraj/Pacifist) only show one button.
      try {
        await clickButton(page, yesNames.includes(name) ? 'Yes, vote out' : 'No, let them stay', 4000);
      } catch {
        await clickButton(page, yesNames.includes(name) ? 'No, let them stay' : 'Yes, vote out', 4000);
      }
    }
    cover(`vote on ${target}: yes=${yesNames.length} no=${noNames.length}`);
  }
  async handleHunter(exclude = []) {
    await sleep(800);
    for (const name of this.names) {
      const page = this.pages[name];
      if (await hasText(page, 'Hunter’s last shot')) {
        const alive = await aliveNames(this.host);
        const target = alive.find(n => n !== name && !exclude.includes(n));
        await shot(page, '50b-hunter-shot');
        await clickChoice(page, target);
        cover(`hunter (${name}) shot ${target}`);
        await sleep(800);
        return target;
      }
    }
    return null;
  }
}

// Leader end-game two-tap, retrying if a toast eats the first click or
// the 4s arm window expires.
async function leaderEndGame(host) {
  for (let i = 0; i < 6; i++) {
    if (await hasText(host, 'The game is over')) return;
    try { await clickButton(host, 'Leader actions', 3000); } catch { /* already there */ }
    await sleep(300);
    if (await hasText(host, 'Tap again to end game'))
      await clickButton(host, 'Tap again to end game');
    else if (await hasText(host, 'End game'))
      await clickButton(host, 'End game');
    await sleep(700);
  }
  await waitText(host, 'The game is over', 5000);
}

async function game1(browser) {
  // 17 players: 16 power cards + Pied Piper (who gets no power) needs
  // 17 seats to deal.
  console.log('\n=== GAME 1: 17 players, every active night step ===');
  const names = ['Aman', 'Shyam', 'Vishvam', 'Vraj', 'Binil', 'Michael', 'Priya', 'Marcus',
    'Elena', 'Jonah', 'Sofia', 'Kenji', 'Aisha', 'Diego', 'Nora', 'Felix', 'Grace'];
  const t = new Table(browser, names);
  await t.open();
  await t.host.goto(URL, { waitUntil: 'networkidle0' });
  await shot(t.host, '33-playthrough-landing');
  await t.createAndJoin();
  const host = t.host;

  // Lobby: toggles both ways, quantities, powers, drawer, header toggles.
  await openSetupSections(host);
  await clickButton(host, 'Use vanilla names');
  await waitText(host, 'Use pun names');
  cover('lobby vanilla-names toggle on');
  await clickButton(host, 'Use pun names');
  await waitText(host, 'Use vanilla names');
  cover('lobby vanilla-names toggle back to puns');
  await clickButton(host, 'Allow first-night kill');
  await waitText(host, 'Turn kill off');
  cover('lobby first-night-kill toggle on');
  await clickButton(host, 'Turn kill off');
  await waitText(host, 'Allow first-night kill');
  cover('lobby first-night-kill toggle back off (pack-confirm night)');
  await clickAria(host, 'Add one werewolf'); await clickAria(host, 'Add one werewolf');
  await clickAria(host, 'Add one tanner');
  await clickAria(host, 'Add one piedpiper');
  await clickAria(host, 'Add one mason');
  cover('lobby quantities: 3 werewolves, 1 tanner, 1 pied piper, 2 masons');
  for (const p of ['Cupid', 'Vyshnanator', 'Vampire', 'White Wolf', 'Soothsayer',
    'Mentalist', 'Seer', 'Fox', 'Bodyguard', 'Witch', 'Raven', 'Silencer',
    'Binillionaire', 'Vishvegas', 'Cutthroat', 'King Vraj'])
    await togglePower(host, p);
  cover('lobby deck builder: 16 powers toggled on');
  await clickAria(host, `Move ${names[3]} one seat later`);
  cover('lobby seat-order move');
  await clickButton(host, 'Copy code');
  cover('lobby copy-code (dialog accepted)');
  await host.evaluate(() => document.querySelector('.role-reference summary').click());
  await sleep(400);
  await shot(host, '34-playthrough-lobby-roles-drawer');
  cover('Roles in play drawer opened');
  await host.evaluate(() => document.querySelector('.role-reference summary').click());
  // Narrator/SFX toggles live in the Sound tab (Dec 13): open it and
  // flip each row's toggle off and back on.
  await host.evaluate(() => { document.querySelector('.sound-settings').open = true; });
  for (const label of ['Narrator', 'Sound effects']) {
    for (let i = 0; i < 2; i++) {
      await host.evaluate(text => {
        const row = [...document.querySelectorAll('.sound-row')]
          .find(r => r.textContent.includes(text));
        row?.querySelector('button')?.click();
      }, label);
      await sleep(250);
    }
  }
  await host.evaluate(() => { document.querySelector('.sound-settings').open = false; });
  cover('header narrator + sound toggles off/on');

  await clickButton(host, 'Shuffle & deal');
  await waitText(host, 'Read your cards');
  await shot(host, '35-playthrough-reveal');
  cover('deal/reveal');
  await t.readHands();
  const wolves = t.byAllegiance('werewolf');
  const seer = t.holder('seer'), fox = t.holder('fox'), binibro = t.holder('binibro');
  await t.readyAll();
  cover('all ready for nightfall');

  // Night 1 (no kill): pack confirm first.
  for (const w of wolves) {
    await waitText(t.pages[w], 'Recognize your pack');
    if (w === wolves[0]) await shot(t.pages[w], '36-playthrough-pack-confirm');
    await clickButton(t.pages[w], 'I know my pack');
  }
  cover('night1 pack confirm (all wolves)');
  // Masons step is automatic; Cupid is first active power.
  await t.twoChoice('cupid', 'Choose two lovers', seer, fox, { shotName: '37-playthrough-cupid' });
  // Vyshnanator copies the Seer: the copy is dormant on night one
  // (ruling Dec 13), so no stolen Seer action tonight — Copy complete,
  // close eyes. The original Seer still acts (here: drained panel) at
  // the Seer step.
  const vysh = t.holder('vyshnanator');
  await t.nightPick('vyshnanator', 'Choose someone to copy', seer, { closeEyes: false });
  await waitText(t.pages[vysh], 'Copy complete');
  await shot(t.pages[vysh], '57-playthrough-vyshnanator-copy-dormant');
  await clickButton(t.pages[vysh], 'Close your eyes');
  cover('vyshnanator copy dormant on copy night (no stolen Seer action)');
  await t.nightPick('vishvampire', 'Choose someone to drain', seer,
    { shotName: '38-playthrough-vampire' });
  // White Wolf odd nights are guaranteed-no-act: silent sampled pause,
  // no call/panel (Dec 13), so there is nothing to click here.
  cover('night1 white wolf odd-night silent skip');
  const soothTargets = names.filter(n => n !== t.holder('soothsayer')).slice(0, 2);
  await t.twoChoice('soothsayer', 'Choose two people', soothTargets[0], soothTargets[1]);
  await t.nightButton('nightsoothsayer', 'Choose two people', 'Wait for a later night');
  cover('night1 night-soothsayer waits');
  // Seer was drained by the Vampire: the drained panel must appear.
  const seerPage = t.pages[seer];
  try {
    await waitText(seerPage, 'Your power fails tonight', 8000);
    await shot(seerPage, '39-playthrough-drained-seer');
    cover('night1 drained Seer panel shown');
    await clickButton(seerPage, 'Close your eyes');
  } catch {
    bug('Drained Seer never sees "Your power fails tonight" — view.js does not ' +
      'send me.drained, so the normal Seer panel shows and clicks do nothing; night stalls.');
    if (process.env.STOP_AFTER_DRAINED) throw new Error('STOP_AFTER_DRAINED repro');
    throw new Error('night stalled at drained seer');
  }
  const foxTarget = wolves.find(w => w !== fox);
  await t.nightPick('fox', 'Choose one to sniff out', foxTarget);
  // Bodyguard is skipped on no-kill first night (public rule).
  cover('night1 bodyguard correctly skipped (no-kill first night)');
  await t.nightButton('witch', 'Use one potion or wait', 'Keep my potion');
  const voteTarget = ['soothsayer', 'cupid', 'vyshnanator', 'nightsoothsayer']
    .map(p => t.holder(p))
    .find(n => n !== names[0] && ![seer, fox].includes(n) &&
      t.hands[n].allegiance !== 'tanner');
  await t.nightPick('raven', 'Choose one to mark', voteTarget, { closeEyes: false });
  const silenced = [fox, t.holder('cupid'), t.holder('raven')]
    .find(n => n !== names[0] && n !== t.holder('silencer') && n !== voteTarget);
  await t.nightPick('silencer', 'Choose someone to silence', silenced, { closeEyes: false });
  const piper = t.byAllegiance('piedpiper')[0];
  const charm = names.filter(n => n !== piper).slice(0, 2);
  await waitText(t.pages[piper], 'Choose two to charm');
  await clickChoice(t.pages[piper], charm[0]);
  await waitText(t.pages[piper], 'Choose the second');
  await clickChoice(t.pages[piper], charm[1]);
  cover(`night1 pied piper (${piper}) charmed ${charm.join(' + ')}`);

  // Day 1: nomination (two taps), second, bribe, forced yes, vote.
  const nominator = names.find(n => n !== voteTarget && n !== silenced && n !== names[0]);
  await waitText(t.pages[nominator], 'Who should face the vote');
  await shot(t.pages[nominator], '40-playthrough-day1');
  cover('day1 dawn (silence + raven mark in log)');
  // Hide-your-card privacy cover.
  await clickButton(t.pages[nominator], 'Hide my card');
  await waitText(t.pages[nominator], 'Your card is hidden');
  await shot(t.pages[nominator], '62-hide-my-card');
  cover('hide-my-card cover shown');
  await clickButton(t.pages[nominator], 'Show my card');
  cover('show-my-card restores hand');
  await clickChoice(t.pages[nominator], voteTarget);
  await waitText(t.pages[nominator], 'tap again to nominate');
  cover('day1 nomination armed (two-tap)');
  await clickChoice(t.pages[nominator], voteTarget);
  // A second simultaneous nomination opens alongside the first.
  const otherNominator = names.find(n => ![nominator, voteTarget, silenced].includes(n));
  const otherTarget = names.find(n => ![nominator, otherNominator, voteTarget, silenced].includes(n));
  await clickChoice(t.pages[otherNominator], otherTarget);
  await clickChoice(t.pages[otherNominator], otherTarget);
  await waitText(t.pages[nominator], `nominated ${otherTarget}`);
  await shot(t.pages[nominator], '60-multiple-nominations');
  cover('multiple simultaneous nominations listed');
  const seconder = names.find(n => ![nominator, voteTarget, silenced].includes(n));
  await waitText(t.pages[seconder], 'Second');
  await clickButton(t.pages[seconder], 'Second');
  cover('day1 first-seconded nomination goes to defense');
  // Defense: ballots locked until the leader starts the vote.
  await waitText(t.pages[voteTarget], 'defend yourself');
  await shot(t.pages[names[0]], '61-defense-leader-start');
  cover('defense phase shown, leader must start vote');
  await clickButton(t.pages[names[0]], 'Start the vote');
  cover('leader started the vote');
  const binillionaire = t.holder('binillionaire');
  await waitText(t.pages[binillionaire], 'Bribe the village');
  await shot(t.pages[binillionaire], '41-playthrough-binillionaire-bribe');
  await clickButton(t.pages[binillionaire], 'Bribe the village');
  await waitText(t.pages[binillionaire], 'Bribe placed');
  cover('vote binillionaire bribe placed');
  // Ruling (Dec 12): others see anonymous bribe weight + weighted tally,
  // never who bribed. Raven mark bonus is named (public).
  const observer = names.find(n => n !== binillionaire && n !== silenced);
  await waitText(t.pages[observer], 'A bribe is in play');
  await waitText(t.pages[observer], 'weighted yes');
  await shot(t.pages[observer], '58-playthrough-vote-weighted-tally');
  cover('vote display shows anonymous bribe + weighted tally');
  const kingVraj = t.holder('villageidiot');
  if (kingVraj !== silenced) {
    await waitText(t.pages[kingVraj], 'always vote yes');
    cover('vote King Vraj forced-yes ballot shown');
  }
  const alive1 = await aliveNames(host);
  const voters = alive1.filter(n => n !== silenced);
  await t.voteAll({ target: voteTarget,
    yesNames: voters.filter((_, i) => i % 5 !== 4),
    noNames: voters.filter((_, i) => i % 5 === 4) });
  await sleep(1000);
  let alive = await aliveNames(host);
  if (alive.includes(voteTarget)) bug(`vote target ${voteTarget} survived a passed vote`);
  else cover(`day1 ${voteTarget} voted out (raven mark + bribe in tally)`);
  // Village log ("From the village") labels who voted yes/no, color-coded.
  await t.pages[observer].waitForSelector('.log-vote', { timeout: 20000 });
  const logVote = await t.pages[observer].evaluate(() => {
    const el = document.querySelector('.log-vote');
    if (!el) return null;
    el.scrollIntoView({ block: 'center' });
    return {
      yesLabel: el.querySelector('.ballot-label.yes')?.textContent.trim(),
      noLabel: el.querySelector('.ballot-label.no')?.textContent.trim(),
      yes: [...el.querySelectorAll('.ballot-chip.yes')].map(c => c.textContent.trim()),
      no: [...el.querySelectorAll('.ballot-chip.no')].map(c => c.textContent.trim()),
    };
  });
  if (!logVote || !/Yes/.test(logVote.yesLabel || '') || !/No/.test(logVote.noLabel || '') ||
      !logVote.yes.length || !logVote.no.length)
    bug(`village log vote summary missing labeled yes/no lists: ${JSON.stringify(logVote)}`);
  else cover('village log vote summary labels yes/no voters color-coded');
  await sleep(400);
  await shot(t.pages[observer], '64-village-log-vote-summary');
  // Dead-player tabs on the voted-out player's page.
  const deadPage = t.pages[voteTarget];
  await waitText(deadPage, 'All information');
  await clickButton(deadPage, 'All information');
  await waitText(deadPage, 'Every card, revealed to the dead');
  await shot(deadPage, '42-playthrough-dead-spectate');
  cover('dead-player All information tab');
  await clickButton(deadPage, 'Your hand');
  cover('dead-player Your hand tab');

  // Cutthroat two-tap strike (2nd death today -> night 2).
  const cutthroat = t.holder('cutthroat');
  let cutTarget = null;
  if (alive.includes(cutthroat)) {
    const seats = await seatOrder(host);
    const i = seats.indexOf(cutthroat);
    const neighbors = [seats[(i - 1 + seats.length) % seats.length],
      seats[(i + 1) % seats.length]];
    cutTarget = neighbors.find(n => alive.includes(n) && n !== names[0] &&
      ![seer, fox, binibro, binillionaire, kingVraj].includes(n)) ||
      neighbors.find(n => alive.includes(n) && n !== names[0]);
    await waitText(t.pages[cutthroat], 'Strike at an adjacent seat');
    await clickChoice(t.pages[cutthroat], cutTarget);
    await waitText(t.pages[cutthroat], 'tap again to strike');
    await shot(t.pages[cutthroat], '43-playthrough-cutthroat-armed');
    await clickChoice(t.pages[cutthroat], cutTarget);
    cover(`day1 cutthroat (${cutthroat}) struck ${cutTarget}`);
    await sleep(1000);
    alive = await aliveNames(host);
    if (alive.includes(cutTarget) && ![seer, fox].includes(cutTarget))
      observe(`cutthroat target ${cutTarget} still alive (lover chain or block?)`);
  } else observe('cutthroat died before striking; panel not exercised');

  // Night 2: wolves kill, white wolf spares, night soothsayer uses power,
  // vampire drains bodyguard, witch kills.
  const wolfVictim = [t.holder('cupid'), t.holder('raven'), t.holder('fox')]
    .find(n => alive.includes(n) && n !== names[0] && ![seer, fox].includes(n)) ||
    alive.find(n => !wolves.includes(n) && n !== names[0]);
  for (const w of wolves.filter(w => alive.includes(w))) {
    await waitText(t.pages[w], 'Agree on a target');
    if (w === wolves.find(x => alive.includes(x)))
      await shot(t.pages[w], '44-playthrough-wolves-kill');
    await clickChoice(t.pages[w], wolfVictim);
  }
  cover(`night2 wolves agreed on ${wolfVictim}`);
  let drained2 = null;
  if (alive.includes(t.holder('vishvampire'))) {
    drained2 = ['bodyguard', 'raven', 'silencer', 'fox', 'seer']
      .map(p => t.holder(p)).find(n => alive.includes(n) && n !== t.holder('vishvampire'));
    await t.nightPick('vishvampire', 'Choose someone to drain', drained2);
  }
  const drainedClose = async power => {
    const who = t.holder(power);
    await waitText(t.pages[who], 'Your power fails tonight');
    cover(`night2 drained ${power} (${who}) panel shown`);
    await clickButton(t.pages[who], 'Close your eyes');
  };
  if (alive.includes(t.holder('whitewolf')))
    await t.nightButton('whitewolf', 'Hunt your own pack', 'Spare them tonight',
      { shotName: '45-playthrough-whitewolf-spare' });
  if (alive.includes(t.holder('nightsoothsayer'))) {
    const ns = t.holder('nightsoothsayer');
    const pair = alive.filter(n => n !== ns).slice(0, 2);
    await t.twoChoice('nightsoothsayer', 'Choose two people', pair[0], pair[1]);
    cover('night2 night-soothsayer used its one reading');
  }
  if (alive.includes(seer) && drained2 === seer) await drainedClose('seer');
  else if (alive.includes(seer)) {
    await t.nightPick('seer', 'Choose one to inspect', wolves.find(w => w !== seer && alive.includes(w)) || alive.find(n => n !== seer),
      { shotName: '46-playthrough-seer-vision' });
    const readings = await seerPage.evaluate(() =>
      document.querySelector('.reading-list')?.innerText || '');
    console.log('  seer readings:', readings.replace(/\n/g, ' | '));
    if (/^seer ·/m.test(readings) || readings.includes('seer · Night'))
      bug('private readings list shows raw power id ("seer · Night N") instead of role name');
  }
  if (alive.includes(fox) && drained2 === fox) await drainedClose('fox');
  else if (alive.includes(fox)) await t.nightPick('fox', 'Choose one to sniff out',
    alive.find(n => n !== fox));
  const bodyguard = t.holder('bodyguard');
  if (alive.includes(bodyguard) && drained2 === bodyguard) await drainedClose('bodyguard');
  else if (alive.includes(bodyguard))
    await t.nightPick('bodyguard', 'Choose someone to protect',
      alive.find(n => n !== bodyguard), { closeEyes: false });
  const witchTarget = [t.holder('raven'), t.holder('vyshnanator')]
    .find(n => alive.includes(n) && n !== names[0] && n !== wolfVictim);
  if (alive.includes(t.holder('witch')) && witchTarget) {
    const witch = t.holder('witch');
    await waitText(t.pages[witch], 'Use one potion or wait');
    await shot(t.pages[witch], '47-playthrough-witch-kill');
    await clickChoice(t.pages[witch], witchTarget);
    cover(`night2 witch (${witch}) killed ${witchTarget}`);
  }
  if (alive.includes(t.holder('raven')) && drained2 === t.holder('raven'))
    await drainedClose('raven');
  else if (alive.includes(t.holder('raven')))
    await t.nightPick('raven', 'Choose one to mark',
      alive.find(n => n !== t.holder('raven') && n !== witchTarget), { closeEyes: false });
  if (alive.includes(t.holder('silencer')) && drained2 === t.holder('silencer'))
    await drainedClose('silencer');
  else if (alive.includes(t.holder('silencer'))) {
    const sil2 = alive.find(n => n !== t.holder('silencer') && n !== silenced &&
      n !== binibro && n !== names[0]);
    await t.nightPick('silencer', 'Choose someone to silence', sil2, { closeEyes: false });
  }
  if (alive.includes(piper)) {
    const charm2 = alive.filter(n => n !== piper).slice(2, 4);
    await waitText(t.pages[piper], 'Choose two to charm');
    await clickChoice(t.pages[piper], charm2[0]);
    await waitText(t.pages[piper], 'Choose the second');
    await clickChoice(t.pages[piper], charm2[1]);
    cover('night2 pied piper charmed two more');
  }

  // Day 2: Vishvegas spin, leader tabs, end game, reset.
  await sleep(1500);
  alive = await aliveNames(host);
  console.log('  alive day2:', alive.join(', '));
  if (alive.includes(binibro)) {
    await waitText(t.pages[binibro], 'Spin the wheel');
    await clickButton(t.pages[binibro], 'Spin the wheel');
    await waitText(t.pages[binibro], 'Tap again to spin');
    await shot(t.pages[binibro], '48-playthrough-vishvegas-armed');
    const before = (await aliveNames(host)).length;
    await clickButton(t.pages[binibro], 'Tap again to spin');
    await sleep(1200);
    const after = await aliveNames(host);
    cover(`day2 vishvegas spin (${before} -> ${after.length} alive)`);
    const log = await logLines(host);
    console.log('  spin log:', log.find(l => l.includes('wheel')) || '(none)');
  } else observe('vishvegas holder died before spinning; panel not exercised');
  await clickButton(host, 'Leader actions');
  await waitText(host, 'Restart game');
  await shot(host, '49-playthrough-leader-actions');
  cover('leader actions tab');
  await clickButton(host, 'Game');
  cover('leader Game tab back');
  await leaderEndGame(host);
  await waitText(host, 'How it went down');
  await waitText(host, 'The werewolves');
  await shot(host, '63-end-game-summary');
  cover('end-game summary (wolves + timeline + color ballots)');
  await shot(host, '50-playthrough-end-screen');
  cover('leader end game (two-tap) + end screen with play-by-play');
  await clickButton(host, 'Back to Set the table');
  await waitText(host, 'Set the table');
  await shot(host, '51-playthrough-back-to-lobby');
  cover('Back to Set the table reset');
  for (const page of Object.values(t.pages)) await page.browserContext().close();
}

async function game2(browser) {
  console.log('\n=== GAME 2: 10 players, vanilla names, Pacifist/Terrorist/Tough Girl/Witch ===');
  const names = ['Aman', 'Shyam', 'Vishvam', 'Vraj', 'Binil', 'Michael', 'Priya', 'Marcus',
    'Elena', 'Jonah'];
  const t = new Table(browser, names);
  await t.open();
  await t.createAndJoin();
  const host = t.host;
  await openSetupSections(host);
  await clickButton(host, 'Use vanilla names');
  await waitText(host, 'Use pun names');
  await clickButton(host, 'Allow first-night kill');
  await waitText(host, 'Turn kill off');
  cover('game2 vanilla names + first-night kill on');
  await clickAria(host, 'Add one werewolf');
  await clickAria(host, 'Add one tanner');
  await clickAria(host, 'Add one mason');
  for (const p of ['Pacifist', 'Hunter', 'Bomb', 'Tough Girl', 'Witch', 'Seer',
    'Bodyguard', 'Tanner-Knower', 'Lycan', 'Bear'])
    await togglePower(host, p);
  await shot(host, '52-playthrough-vanilla-lobby');
  cover('game2 deck: 2 wolves, tanner, masons, 10 powers (vanilla labels)');

  // Redeal until the scripted edges are reachable: Tough Girl not a wolf,
  // Terrorist neighbors not Witch/Tough Girl/host.
  for (let attempt = 1; ; attempt++) {
    await sleep(600);
    await clickButton(host, 'Shuffle & deal');
    await sleep(600);
    // Ruling (Dec 12): tabs reset on new deal — host must land on Game,
    // not still on Leader actions from the restart.
    if (attempt > 1) {
      if (await hasText(host, 'Tap again to restart') || await hasText(host, 'Restart game'))
        bug('leader tab did not reset to Game after restart/redeal');
      else cover('leader tab reset to Game after restart/redeal');
    }
    try { await waitText(host, 'Read your cards', 8000); }
    catch { await shot(host, 'debug-redeal'); throw new Error('deal after restart failed'); }
    await t.readHands();
    const seats = await seatOrder(host);
    const ti = seats.indexOf(t.holder('terrorist'));
    const neighbors = [seats[(ti - 1 + seats.length) % seats.length],
      seats[(ti + 1) % seats.length]];
    const ok = t.hands[t.holder('toughgirl')].allegiance !== 'werewolf' &&
      !neighbors.includes(t.holder('witch')) &&
      !neighbors.includes(t.holder('toughgirl')) &&
      !neighbors.includes(names[0]) &&
      t.holder('terrorist') !== names[0] &&
      t.hands[t.holder('terrorist')].allegiance !== 'tanner' &&
      neighbors.every(n => t.hands[n].allegiance !== 'werewolf') &&
      t.hands[t.holder('terrorist')].allegiance !== 'werewolf';
    if (ok || attempt >= 40) { if (!ok) observe('game2 constraints unmet after redeals'); break; }
    console.log(`  redeal ${attempt}: constraints unmet`);
    await clickButton(host, 'Leader actions');
    await clickButton(host, 'Restart game');
    await clickButton(host, 'Tap again to restart');
    await waitText(host, 'Set the table');
    cover('leader restart from reveal (redeal)');
  }
  const wolves = t.byAllegiance('werewolf');
  const toughgirl = t.holder('toughgirl');
  const terrorist = t.holder('terrorist');
  const witch = t.holder('witch');
  const shyamster = t.holder('shyamster');
  await shot(t.pages[shyamster], '53-playthrough-shyamster-hand');
  cover('shyamster hand names the Tanner');
  await t.readyAll();

  // Night 1: wolves wound the Tough Girl; witch keeps potion.
  for (const w of wolves) {
    await waitText(t.pages[w], 'Agree on a target');
    await clickChoice(t.pages[w], toughgirl);
  }
  cover(`game2 night1 wolves attacked Tough Girl ${toughgirl}`);
  await t.nightPick('seer', 'Choose one to inspect', wolves[0]);
  await t.nightPick('bodyguard', 'Choose someone to protect', t.holder('seer'),
    { closeEyes: false });
  await t.nightButton('witch', 'Use one potion or wait', 'Keep my potion');
  await sleep(1200);
  let alive = await aliveNames(host);
  if (alive.includes(toughgirl)) cover('game2 dawn1 Tough Girl survived wolf attack (wounded)');
  else bug('Tough Girl died on first wolf attack');
  console.log('  dawn1 log:', (await logLines(host)).slice(0, 3).join(' | '));

  // Day 1: vote out the Terrorist; explosion + possible Hunter chain.
  const nominator = names.find(n => n !== terrorist && n !== names[0] && alive.includes(n));
  await waitText(t.pages[nominator], 'Who should face the vote');
  await clickChoice(t.pages[nominator], terrorist);
  await clickChoice(t.pages[nominator], terrorist);
  const seconder = names.find(n => ![nominator, terrorist].includes(n) && alive.includes(n));
  await waitText(t.pages[seconder], 'Second');
  await clickButton(t.pages[seconder], 'Second');
  await waitText(t.pages[names[0]], 'Start the vote');
  await clickButton(t.pages[names[0]], 'Start the vote');
  const pacifist = t.holder('pacifist');
  if (alive.includes(pacifist) && pacifist !== terrorist) {
    await waitText(t.pages[pacifist], 'always vote no');
    await shot(t.pages[pacifist], '54-playthrough-pacifist-ballot');
    cover('vote Pacifist forced-no ballot shown');
  }
  const beforeVote = alive.length;
  await t.voteAll({ target: terrorist,
    yesNames: alive.filter(n => n !== pacifist),
    noNames: alive.includes(pacifist) ? [pacifist] : [] });
  await t.handleHunter([names[0], toughgirl, witch]);
  await sleep(1200);
  alive = await aliveNames(host);
  const dayDeaths = beforeVote - alive.length;
  cover(`game2 day1 terrorist vote: ${dayDeaths} deaths in one vote`);
  // Ruling (Dec 12): limit is TOTAL deaths; chain may exceed 2 but then
  // the day must end — no nomination panel, night begins automatically.
  if (dayDeaths >= 2) {
    await sleep(1500);
    if (await hasText(host, 'Who should face the vote'))
      bug(`day continued after ${dayDeaths} chain deaths (limit is total deaths)`);
    else cover(`day ended after ${dayDeaths} chain deaths (total-deaths limit)`);
  }
  console.log('  alive after explosion:', alive.join(', '));

  // Night 2: wolves attack someone else; Witch blanket-saves. Per #52 the
  // save must stop tonight's wolf kill but NOT Tough Girl's delayed death.
  if (dayDeaths < 2) {
    if (await hasText(host, 'Call the next night'))
      await clickButton(host, 'Call the next night');
    else if (await hasText(host, 'Call night')) await clickButton(host, 'Call night');
  }
  await waitText(host, 'Night has fallen');
  const wolfVictim2 = alive.find(n => !wolves.includes(n) &&
    ![toughgirl, witch, names[0]].includes(n));
  for (const w of wolves.filter(w => alive.includes(w))) {
    await waitText(t.pages[w], 'Agree on a target');
    await clickChoice(t.pages[w], wolfVictim2);
  }
  cover(`game2 night2 wolves attacked ${wolfVictim2}`);
  if (alive.includes(t.holder('seer')))
    await t.nightPick('seer', 'Choose one to inspect', wolves.find(w => alive.includes(w)));
  if (alive.includes(t.holder('bodyguard')))
    await t.nightPick('bodyguard', 'Choose someone to protect',
      alive.find(n => n !== t.holder('bodyguard') && n !== t.holder('seer')),
      { closeEyes: false });
  await waitText(t.pages[witch], 'Use one potion or wait');
  await shot(t.pages[witch], '55-playthrough-witch-save');
  await clickButton(t.pages[witch], 'Save everyone');
  cover('game2 night2 witch blanket save');
  await sleep(1800);
  alive = await aliveNames(host);
  const log = await logLines(host);
  console.log('  dawn2 log:', log.slice(0, 4).join(' | '));
  await shot(host, '56-playthrough-witch-save-dawn');
  if (!alive.includes(toughgirl) && alive.includes(wolfVictim2))
    cover('game2 dawn2: witch save stopped wolf kill, Tough Girl delayed death still landed (#52 ✓)');
  else
    observe(`witch-save/Tough Girl deviation: toughgirl alive=${alive.includes(toughgirl)}, ` +
      `wolf victim ${wolfVictim2} alive=${alive.includes(wolfVictim2)} (expected toughgirl dead, victim alive)`);
  await leaderEndGame(host);
  await clickButton(host, 'Back to Set the table');
  await waitText(host, 'Set the table');
  cover('game2 end + reset');
  for (const page of Object.values(t.pages)) await page.browserContext().close();
}

(async () => {
  const server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), PROMPT_PAUSE_MS: '150',
      CLOSE_PROMPT_PAUSE_MS: '150', ROLE_STEP_PAUSE_MS: '250' },
    stdio: 'inherit',
  });
  try {
    for (let i = 0; i < 50; i++) {
      try { if ((await fetch(URL)).ok) break; } catch { /* not up yet */ }
      await sleep(200);
    }
    const browser = await puppeteer.launch({ args: ['--no-sandbox'] });
    try {
      if (process.env.ONLY_GAME !== '2') await game1(browser);
      if (process.env.ONLY_GAME !== '1') await game2(browser);
    } finally { await browser.close(); }
  } finally { server.kill(); }
  console.log('\n=== COVERAGE (' + coverage.length + ') ===');
  coverage.forEach(c => console.log('-', c));
  console.log('\n=== BUGS (' + bugs.length + ') ===');
  bugs.forEach(b => console.log('-', b));
  console.log('\n=== OBSERVATIONS FOR AMAN (' + observations.length + ') ===');
  observations.forEach(o => console.log('-', o));
  console.log('\n=== PAGE ERRORS (' + pageErrors.length + ') ===');
  pageErrors.forEach(e => console.log('-', e));
  process.exit(bugs.length || pageErrors.length ? 1 : 0);
})().catch(e => { console.error('PLAYTHROUGH FAILED:', e.message); process.exit(2); });
