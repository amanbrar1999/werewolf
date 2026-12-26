'use strict';
// Client contract tests (no browser): every server power/allegiance has a
// card, caption, illustration, and correct vanilla naming; toast diffing.
// Browser-click truth remains test/ui-playthrough.js.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test } = require('../runner');
const { POWERS } = require('../harness');

const ALLEGIANCES = ['werewolf', 'villager', 'tanner', 'minion', 'piedpiper', 'mason'];
const lib = name => import(pathToFileURL(
  path.join(__dirname, '../../../client/src/lib', name)).href);

test('client', 'every power and allegiance has card name, caption, illustration', async () => {
  const { roleInfo, cardIllustration } = await lib('cards.js');
  for (const id of [...Object.keys(POWERS), ...ALLEGIANCES]) {
    assert.ok(roleInfo[id]?.name, `${id} missing card name`);
    assert.ok(roleInfo[id]?.caption?.length > 10, `${id} missing caption`);
    assert.match(cardIllustration(id), /<svg/, `${id} missing illustration`);
  }
  // Server display name and client card name agree (pun mode).
  for (const [id, power] of Object.entries(POWERS))
    assert.equal(roleInfo[id].name, power.name, `${id} name mismatch server/client`);
});

test('client', 'vanilla names replace every pun name in text', async () => {
  const { VANILLA_NAMES, roleNameFor, applyVanillaText } = await lib('names.js');
  const { roleInfo } = await lib('cards.js');
  for (const [id, vanilla] of Object.entries(VANILLA_NAMES)) {
    assert.equal(roleNameFor(true, id), vanilla);
    assert.equal(roleNameFor(false, id), roleInfo[id].name);
    const converted = applyVanillaText(`${roleInfo[id].name} did a thing.`);
    assert.ok(!converted.includes(roleInfo[id].name) || roleInfo[id].name === vanilla,
      `pun name ${roleInfo[id].name} survives vanilla conversion`);
  }
  assert.equal(applyVanillaText('The Vishvegas spun; King Vraj voted yes.'),
    'The Roulette spun; Village Idiot voted yes.');
  assert.equal(applyVanillaText('Shovdog Millionaire died.'), 'Knight with the Rusty Sword died.');
  // Prince Naman is the pun name; vanilla mode is plain Prince.
  assert.equal(roleNameFor(false, 'prince'), 'Prince Naman');
  assert.equal(roleNameFor(true, 'prince'), 'Prince');
  assert.equal(applyVanillaText('P2 is Prince Naman and survives the vote!'),
    'P2 is Prince and survives the vote!');
  assert.equal(applyVanillaText(roleInfo.prince.caption).includes('Naman'), false);
  // Prince that was Promised keeps the same name in both modes, and
  // vanilla conversion never touches it.
  assert.equal(roleNameFor(true, 'promisedprince'), 'Prince that was Promised');
  assert.equal(roleNameFor(false, 'promisedprince'), 'Prince that was Promised');
  assert.equal(applyVanillaText('P2 is the Prince that was Promised and survives!'),
    'P2 is the Prince that was Promised and survives!');
});

test('client', 'captions contain no unconverted pun names in vanilla mode', async () => {
  const { roleInfo } = await lib('cards.js');
  const { applyVanillaText, VANILLA_NAMES } = await lib('names.js');
  const punNames = Object.keys(VANILLA_NAMES).map(id => roleInfo[id].name)
    .filter(name => !Object.values(VANILLA_NAMES).includes(name));
  for (const [id, info] of Object.entries(roleInfo)) {
    const converted = applyVanillaText(info.caption);
    for (const pun of punNames)
      assert.ok(!converted.includes(pun), `${id} caption leaks "${pun}" in vanilla mode`);
  }
});

test('client', 'toast diffing fires for readings/charmed/silenced/marked/lover/death', async () => {
  const { diffToasts } = await lib('toasts.js');
  const base = { code: 'ABCD', players: [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Bo' }],
    me: { id: 'a', alive: true, readings: [] }, log: [] };
  const cases = [
    [{ ...base, me: { ...base.me, readings: [{ text: 'Bo is a werewolf.' }] } }, /werewolf/],
    [{ ...base, me: { ...base.me, charmed: true } }, /charmed/],
    [{ ...base, me: { ...base.me, silenced: true } }, /silenced/],
    [{ ...base, ravenMark: 'a' }, /Raven marked you/],
    [{ ...base, me: { ...base.me, lover: 'b' } }, /lovers/],
    [{ ...base, me: { ...base.me, silverBulletCount: 1 } }, /silver bullet/],
    [{ ...base, me: { ...base.me, alive: false } }, /You died/],
    [{ ...base, nominations: [{ target: 'a', by: 'b' }] }, /nominated you/],
    [{ ...base, nomination: { target: 'a', by: 'b', started: false } }, /defend yourself/],
    [{ ...base, me: { ...base.me, mediumSignalSeq: 1,
        mediumMessages: [{ night: 1, fromName: 'Bo', gesture: '🐺', targetName: 'Ana' }] } },
      /Bo signaled 🐺 toward Ana/],
    [{ ...base, me: { ...base.me, guardianWardId: 'b' } }, /Your ward is Bo/],
    [{ ...base, me: { ...base.me, guardianSavedCount: 1 } }, /guardian angel saved you/],
  ];
  for (const [next, pattern] of cases) {
    const toasts = [];
    diffToasts(structuredClone(base), next, (icon, text) => toasts.push(text));
    assert.ok(toasts.some(t => pattern.test(t)), `no toast matching ${pattern}: ${toasts}`);
  }
  // Re-charm: count rising past 1 toasts explicitly as charmed AGAIN.
  const recharmToasts = [];
  diffToasts({ ...base, me: { ...base.me, charmed: true, charmCount: 1, lastCharmNight: 1 } },
    { ...base, me: { ...base.me, charmed: true, charmCount: 2, lastCharmNight: 2 } },
    (icon, text) => recharmToasts.push(text));
  assert.ok(recharmToasts.some(t => /charmed AGAIN/.test(t) && /2 times/.test(t)),
    `no explicit re-charm toast: ${recharmToasts}`);
  // Vote-out duplicate: the ballot log entry first appears plain, then
  // the death story is spliced into the same entry. That edit is the
  // same notification — exactly one toast across both updates.
  const voteLine = 'Bo was voted out (4 of 7 weighted votes). Yes: Ana. No: nobody.';
  const voteLineWithStory = 'Bo was voted out (4 of 7 weighted votes). ' +
    'A cold wind moved through the village the moment Bo fell. Yes: Ana. No: nobody.';
  const voteToasts = [];
  diffToasts(structuredClone(base),
    { ...base, log: [{ text: voteLine }] }, (i, t) => voteToasts.push(t));
  diffToasts({ ...base, log: [{ text: voteLine }] },
    { ...base, log: [{ text: voteLineWithStory }] }, (i, t) => voteToasts.push(t));
  assert.deepEqual(voteToasts, [voteLine],
    `vote-out must toast exactly once, got ${JSON.stringify(voteToasts)}`);
  // No toasts across games / first state.
  const toasts = [];
  diffToasts(null, base, (i, t) => toasts.push(t));
  diffToasts(base, { ...base, code: 'WXYZ' }, (i, t) => toasts.push(t));
  assert.deepEqual(toasts, []);
});

test('client', 'silenced daytime power controls render disabled with notice', async () => {
  const fs = require('node:fs');
  const read = rel => fs.readFileSync(path.join(__dirname, '../../../', rel), 'utf8');
  const panels = read('client/src/components/PowerPanels.jsx');
  // Vishvegas spin + Cutthroat choices disabled while silenced, explained.
  assert.match(panels, /disabled=\{me\.silenced\} onClick=\{g\.binibroTap\}/);
  assert.match(panels, /disabled=\{me\.silenced\}/);
  assert.match(panels, /silence blocks daytime powers, so you cannot spin/);
  assert.match(panels, /silence blocks daytime powers, so you cannot strike/);
  const vote = read('client/src/components/actions/VotePanel.jsx');
  assert.match(vote, /disabled=\{me\.silenced\}/);
  assert.match(vote, /silence blocks daytime powers, so you cannot bribe/);
});

test('client', 'cutthroat panel targets nearest living neighbours (dead seats skipped)', async () => {
  const fs = require('node:fs');
  const panels = fs.readFileSync(
    path.join(__dirname, '../../../client/src/components/PowerPanels.jsx'), 'utf8');
  assert.match(panels, /\[\.\.\.S\.players\]\.filter\(p => p\.alive\)\.sort/);
  assert.match(panels, /dead seats are skipped/);
  const { roleInfo } = await lib('cards.js');
  assert.match(roleInfo.cutthroat.caption, /nearest living neighbour/);
});

test('client', 'mason description says you cannot claim Mason', async () => {
  const { roleInfo } = await lib('cards.js');
  assert.match(roleInfo.mason.caption, /cannot claim to be a Mason/);
  const fs = require('node:fs');
  const shell = fs.readFileSync(
    path.join(__dirname, '../../../client/src/components/Shell.jsx'), 'utf8');
  assert.match(shell, /You cannot claim to be a Mason/);
});

test('client', 'card hidden by default on every load, eye toggle reveals', async () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(
    path.join(__dirname, '../../../client/src/components/OwnHand.jsx'), 'utf8');
  // Default state is hidden; the choice is not persisted anywhere, so a
  // refresh (or remount) always starts covered again.
  assert.match(src, /useState\(true\)/);
  assert.doesNotMatch(src, /ww_hide_card/);
  assert.match(src, /Show my card/);
  assert.match(src, /Your card is hidden/);
});

test('client', 'persistent statuses banner outside the hidden hand', async () => {
  const fs = require('node:fs');
  const game = fs.readFileSync(
    path.join(__dirname, '../../../client/src/components/Game.jsx'), 'utf8');
  const banners = fs.readFileSync(
    path.join(__dirname, '../../../client/src/components/StatusBanners.jsx'), 'utf8');
  // Rendered in Game (not OwnHand), before the hand, so the card
  // privacy cover never hides them (Aman, Dec 13).
  assert.match(game, /<StatusBanners g=\{g\} \/><OwnHand/);
  for (const field of ['me.charmed', 'me.silverBulletCount', 'me.lover',
      'me.silenced', 'ravenMarks', 'me.guardianWardId', 'me.vyshnanated',
      'me.masons', 'me.drained'])
    assert.ok(banners.includes(field), `status banner missing ${field}`);
});

test('client', 'narrator clips cover every wake/sleep line in both name modes', async () => {
  const fs = require('node:fs');
  const { NARRATOR_CLIPS } = await lib('narratorClips.js');
  const { narratorSegments } = await lib('narrator.js');
  const { applyVanillaText } = await lib('names.js');
  const pack = JSON.parse(fs.readFileSync(
    path.join(__dirname, '../../../client/public/narrator-clips.json'), 'utf8'));
  for (const [id, power] of Object.entries(POWERS)) {
    if (!power.wake) continue;
    for (const line of [power.wake, power.sleep,
        applyVanillaText(power.wake), applyVanillaText(power.sleep)]) {
      const file = NARRATOR_CLIPS[line];
      assert.ok(file, `${id}: no narrator clip for "${line}"`);
      const bytes = Buffer.from(pack[file] || '', 'base64');
      assert.ok(bytes.length > 1000 && (bytes[0] === 0xff || bytes.toString('latin1',0,3) === 'ID3'),
        `${id}: clip ${file} missing/trivial in pack`);
    }
  }
  // Every night-step reminder line (active powers + wolves/Masons/Piper)
  // has a clip in both name modes, so reminders never fall back to TTS.
  const { STEP_REMINDERS } = require('../../../server/powers');
  const reminderLines = [...Object.values(STEP_REMINDERS)];
  for (const [id, power] of Object.entries(POWERS)) {
    if (power.passive || !power.wake) continue;
    assert.ok(power.reminder, `${id}: active power has no reminder line`);
    reminderLines.push(power.reminder);
  }
  for (const line of reminderLines) {
    for (const variant of [line, applyVanillaText(line)]) {
      const file = NARRATOR_CLIPS[variant];
      assert.ok(file, `no narrator clip for reminder "${variant}"`);
      const bytes = Buffer.from(pack[file] || '', 'base64');
      assert.ok(bytes.length > 1000 && (bytes[0] === 0xff || bytes.toString('latin1',0,3) === 'ID3'),
        `reminder clip ${file} missing/trivial in pack`);
    }
    assert.ok(narratorSegments(line)[0].clip, `reminder "${line}" does not resolve to a clip`);
  }
  // The Vyshnanator wake line is identical every night (copy vs stolen
  // ability must be indistinguishable) in both name modes.
  assert.equal(POWERS.vyshnanator.wake,
    'Vyshnanator, choose someone to copy or use your ability.');
  assert.equal(applyVanillaText(POWERS.vyshnanator.wake),
    'Copycat, choose someone to copy or use your ability.');
  assert.ok(narratorSegments(POWERS.vyshnanator.wake)[0].clip);
  assert.ok(narratorSegments(applyVanillaText(POWERS.vyshnanator.wake))[0].clip);
  // Fixed announcements resolve to clips; dynamic name sentences fall
  // back to TTS while fixed dawn segments still use clips.
  for (const line of ['Silver bullet holder, open your eyes.',
      'Silver bullet holder, close your eyes.']) {
    const file = NARRATOR_CLIPS[line];
    assert.ok(file && Buffer.from(pack[file] || '', 'base64').length > 1000,
      `no narrator clip for "${line}"`);
  }
  assert.ok(narratorSegments('Night falls. Everyone, close your eyes.')[0].clip);
  // Vote-stall reminder: prefix and count sentence are both clips.
  const voteReminder = narratorSegments('Awaiting votes. 3 ballots still to cast.');
  assert.deepEqual(voteReminder.map(s => !!s.clip), [true, true]);
  assert.ok(Buffer.from(pack[NARRATOR_CLIPS['Awaiting votes.']] || '', 'base64').length > 1000);
  // Death stories: every spoken pronoun form is a full clip (never
  // device TTS), so the story matches the chosen narrator voice.
  const { DEATH_STORIES, spokenDeathStory } =
    require('../../../server/deathStories');
  for (const template of DEATH_STORIES) {
    const line = spokenDeathStory(template);
    const segments = narratorSegments(line);
    assert.equal(segments.length, 1, `story splits into segments: ${line}`);
    assert.ok(segments[0].clip, `no narrator clip for death story "${line}"`);
  }
  const dawn = narratorSegments(
    'Everyone, open your eyes. Ana was killed in the night. The Bear growls. Villagers win');
  assert.deepEqual(dawn.map(s => !!s.clip), [true, false, true, true]);
});

test('client', 'narrator voices: pack key parity, Southern default, per-device persistence', async () => {
  const fs = require('node:fs');
  const narrator = await lib('narrator.js');
  const { NARRATOR_CLIPS } = await lib('narratorClips.js');
  assert.deepEqual(narrator.NARRATOR_VOICES.map(v => v.id),
    ['southern', 'indian', 'chinese', 'jamaican']);
  assert.deepEqual(narrator.NARRATOR_VOICES.map(v => v.label),
    ['Southern', 'Indian', 'Chinese', 'Jamaican']);
  assert.equal(narrator.DEFAULT_NARRATOR_VOICE, 'southern');
  // All packs carry exactly the manifest's clip keys — every fixed
  // line exists in every voice, and no clip is a copy of another
  // voice's recording.
  const packs = {};
  for (const voice of narrator.NARRATOR_VOICES) {
    packs[voice.id] = JSON.parse(fs.readFileSync(path.join(
      __dirname, '../../../client/public', voice.pack.replace(/^\//, '')), 'utf8'));
    assert.deepEqual(Object.keys(packs[voice.id]).sort(),
      [...new Set(Object.values(NARRATOR_CLIPS))].sort(),
      `${voice.id} pack keys differ from the clip manifest`);
    for (const [file, b64] of Object.entries(packs[voice.id])) {
      const bytes = Buffer.from(b64, 'base64');
      assert.ok(bytes.length > 1000 && (bytes[0] === 0xff || bytes.toString('latin1', 0, 3) === 'ID3'),
        `${voice.id} clip ${file} missing/trivial in pack`);
    }
  }
  const voiceIds = narrator.NARRATOR_VOICES.map(v => v.id);
  for (const file of Object.keys(packs.southern))
    for (let i = 0; i < voiceIds.length; i++)
      for (let j = i + 1; j < voiceIds.length; j++)
        assert.notEqual(packs[voiceIds[i]][file], packs[voiceIds[j]][file],
          `${file} is identical in ${voiceIds[i]} and ${voiceIds[j]} packs`);
  // Default + persistence: unset or junk storage means Southern; a
  // stored choice round-trips through ww_narrator_voice.
  const fake = () => {
    const map = new Map();
    return { map, getItem: k => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
  };
  const storage = fake();
  assert.equal(narrator.loadNarratorVoice(storage), 'southern');
  for (const id of ['indian', 'chinese', 'jamaican']) {
    assert.equal(narrator.storeNarratorVoice(id, storage), id);
    assert.equal(storage.map.get('ww_narrator_voice'), id);
    assert.equal(narrator.loadNarratorVoice(storage), id);
  }
  assert.equal(narrator.storeNarratorVoice('bogus', storage), 'southern');
  assert.equal(narrator.loadNarratorVoice(storage), 'southern');
  assert.equal(narrator.loadNarratorVoice(null), 'southern');
  // Lazy loading: packs are fetched per selected voice only, and the
  // picker sits beside the narrator toggle on player and TV screens.
  const src = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/narrator.js'), 'utf8');
  assert.match(src, /packPromises/);
  assert.match(src, /loadPack\(normalizeNarratorVoice\(voice\)\)/);
  // Sound settings (narrator toggle, voice picker, SFX toggle) live
  // behind one Sound tab on player and TV screens, out of the topbar.
  for (const file of ['client/src/components/Shell.jsx', 'client/src/components/Tv.jsx']) {
    const ui = fs.readFileSync(path.join(__dirname, '../../..', file), 'utf8');
    assert.match(ui, /<SoundSettings g=\{g\} \/>/, `${file} lacks the sound tab`);
    assert.doesNotMatch(ui, /toggleNarrator|toggleSound|NarratorVoicePicker/,
      `${file} still shows sound controls in the main UI`);
  }
  const soundTab = fs.readFileSync(path.join(
    __dirname, '../../../client/src/components/SoundSettings.jsx'), 'utf8');
  assert.match(soundTab, /toggleNarrator/);
  assert.match(soundTab, /<NarratorVoicePicker g=\{g\} \/>/);
  assert.match(soundTab, /toggleSound/);
  // The picker is segmented toggle buttons, not a dropdown whose
  // affordance was invisible on mobile (Aman, 2026-12-13).
  const picker = fs.readFileSync(path.join(
    __dirname, '../../../client/src/components/NarratorVoicePicker.jsx'), 'utf8');
  assert.match(picker, /segmented-option/);
  assert.match(picker, /aria-pressed/);
  assert.doesNotMatch(picker, /<select/);
  const app = fs.readFileSync(
    path.join(__dirname, '../../../client/src/App.jsx'), 'utf8');
  // TV narrator defaults ON (explicit off remembered); TV keeps the
  // normal green theme by day (bright cream theme removed, Aman
  // Dec 13); night/dawn SFX are the approved bass glides.
  assert.match(app, /tvNarratorPref !== '0'/);
  assert.match(app, /classList\.toggle\('is-tv'/);
  const css = fs.readFileSync(
    path.join(__dirname, '../../../client/src/styles.css'), 'utf8');
  assert.doesNotMatch(css, /is-tv-day/);
  assert.doesNotMatch(app, /is-tv-day/);
  // Non-leader setup mirrors the leader deck builder read-only, with a
  // clear setup-phase/waiting banner (Aman, Dec 13); TV narrator line
  // is couch-readable, not default body text.
  const lobby = fs.readFileSync(
    path.join(__dirname, '../../../client/src/components/Lobby.jsx'), 'utf8');
  assert.match(lobby, /The deck being built/);
  assert.match(lobby, /setup-waiting/);
  assert.match(lobby, /disabled=\{readOnly\}/);
  assert.doesNotMatch(lobby, /Cards are on the table/);
  assert.match(css, /\.tv-narrator-line \{[^}]*clamp\(30px, 3\.9vw, 56px\)/);
  const audio = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/audio.js'), 'utf8');
  // SFX are the approved renders themselves (synthesis port and then
  // mp3 both degraded quality, Aman Dec 13): lossless FLAC from the
  // WAV masters is primary, approved mp3 the decode fallback. Every
  // mapped sound ships both files in client/public/sfx.
  assert.match(audio, /night: '\/sfx\/night'/); // Nightfall E5
  assert.match(audio, /dawn: '\/sfx\/dawn'/); // Dawn H5
  assert.match(audio, /fetchDecode\('flac'\)/);
  assert.match(audio, /fetchDecode\('mp3'\)/);
  assert.match(audio, /decodeAudioData/);
  assert.doesNotMatch(audio, /createDynamicsCompressor/);
  for (const m of audio.matchAll(/'\/sfx\/([a-z-]+)'/g))
    for (const ext of ['flac', 'mp3'])
      assert.ok(fs.existsSync(path.join(
        __dirname, '../../../client/public/sfx', `${m[1]}.${ext}`)),
        `${m[1]}.${ext}`);
  assert.match(app, /loadNarratorVoice\(\)/);
  assert.match(app, /storeNarratorVoice\(voice\)/);
});

test('client', 'wake lock held in game phases, released lobby/over, reacquires on visible', async () => {
  const { wakeLockWantedForPhase, createWakeLockController } = await lib('wakeLock.js');
  // Phase mapping: live game holds the lock; lobby/over/no-state release.
  for (const phase of ['reveal', 'night', 'day', 'vote'])
    assert.equal(wakeLockWantedForPhase(phase), true, phase);
  for (const phase of ['lobby', 'over', undefined, null])
    assert.equal(wakeLockWantedForPhase(phase), false, String(phase));

  const flush = () => new Promise(r => setImmediate(r));
  class FakeSentinel extends EventTarget {
    constructor() { super(); this.released = false; }
    async release() {
      if (this.released) return;
      this.released = true;
      this.dispatchEvent(new Event('release'));
    }
  }
  const makeEnv = request => {
    const doc = new EventTarget();
    doc.visibilityState = 'visible';
    const changes = [];
    const controller = createWakeLockController({
      navigator: { wakeLock: { request } }, document: doc,
      onChange: active => changes.push(active),
    });
    return { doc, changes, controller };
  };

  // Requested when the game starts, released back in the lobby / over.
  const sentinels = [];
  const kinds = [];
  const { doc, changes, controller } = makeEnv(async kind => {
    kinds.push(kind);
    const s = new FakeSentinel(); sentinels.push(s); return s;
  });
  controller.setWanted(wakeLockWantedForPhase('lobby'));
  await flush();
  assert.equal(sentinels.length, 0, 'no lock in the lobby');
  controller.setWanted(wakeLockWantedForPhase('night'));
  await flush();
  assert.deepEqual(kinds, ['screen']);
  assert.equal(controller.active, true);
  // Phase churn within the game never double-requests.
  controller.setWanted(wakeLockWantedForPhase('day'));
  controller.setWanted(wakeLockWantedForPhase('vote'));
  await flush();
  assert.equal(sentinels.length, 1);
  // System auto-release (tab hidden), then visible again: re-acquire.
  doc.visibilityState = 'hidden';
  await sentinels[0].release();
  assert.equal(controller.active, false);
  doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(sentinels.length, 1, 'no re-acquire while hidden');
  doc.visibilityState = 'visible';
  doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(sentinels.length, 2, 're-acquired on visibilitychange -> visible');
  assert.equal(controller.active, true);
  // Game over releases; a later visible does not re-acquire.
  controller.setWanted(wakeLockWantedForPhase('over'));
  await flush();
  assert.equal(sentinels[1].released, true);
  assert.equal(controller.active, false);
  doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(sentinels.length, 2, 'no lock after game over');
  assert.deepEqual(changes, [true, false, true, false]);
  controller.dispose();

  // Dispose (unmount) releases and stops listening.
  const env2 = makeEnv(async () => { const s = new FakeSentinel(); sentinels.push(s); return s; });
  env2.controller.setWanted(true);
  await flush();
  env2.controller.dispose();
  await flush();
  assert.equal(sentinels.at(-1).released, true);
  env2.doc.dispatchEvent(new Event('visibilitychange'));
  await flush();
  assert.equal(env2.controller.active, false);

  // Unsupported and rejected are silent no-ops, never throws.
  const unsupported = createWakeLockController({
    navigator: {}, document: new EventTarget(), onChange: () => {},
  });
  unsupported.setWanted(true);
  await flush();
  assert.equal(unsupported.active, false);
  unsupported.dispose();
  const rejecting = makeEnv(async () => { throw new Error('NotAllowedError'); });
  rejecting.controller.setWanted(true);
  await flush();
  assert.equal(rejecting.controller.active, false);
  rejecting.controller.dispose();

  // Request resolving after the phase moved on releases immediately.
  let resolveRequest;
  const racing = makeEnv(() => new Promise(r => { resolveRequest = r; }));
  racing.controller.setWanted(true);
  racing.controller.setWanted(false);
  const late = new FakeSentinel();
  resolveRequest(late);
  await flush();
  assert.equal(late.released, true, 'late sentinel released, not held');
  assert.equal(racing.controller.active, false);
  racing.controller.dispose();
});

test('client', 'App wires wake lock by phase, Shell shows subtle awake chip', async () => {
  const fs = require('node:fs');
  const read = rel => fs.readFileSync(path.join(__dirname, '../../../', rel), 'utf8');
  const app = read('client/src/App.jsx');
  assert.match(app, /useWakeLock\(wakeLockWantedForPhase\(S\?\.phase\)\)/);
  assert.match(app, /wakeLockActive/);
  const shell = read('client/src/components/Shell.jsx');
  assert.match(shell, /g\.wakeLockActive \? \(/);
  assert.match(shell, /wake-chip/);
  assert.match(read('client/src/styles.css'), /\.wake-chip \{/);
});

test('client', 'night theme applies in night phase only, reverts otherwise', async () => {
  const { themeForPhase, applyPhaseTheme } = await lib('theme.js');
  const fakeRoot = () => {
    const classes = new Set();
    return { dataset: {}, classes,
      classList: { toggle: (cls, on) => on ? classes.add(cls) : classes.delete(cls) } };
  };
  // Night is the only dark phase; dawn/day/vote/lobby/reveal/end/home revert.
  assert.equal(themeForPhase('night'), 'night');
  for (const phase of ['lobby', 'reveal', 'day', 'vote', 'over', null, undefined])
    assert.equal(themeForPhase(phase), 'day', `${phase} must not be night-dark`);
  const root = fakeRoot();
  assert.equal(applyPhaseTheme('night', root), 'night');
  assert.equal(root.dataset.phaseTheme, 'night');
  assert.ok(root.classes.has('is-night'));
  assert.equal(applyPhaseTheme('day', root), 'day');
  assert.equal(root.dataset.phaseTheme, 'day');
  assert.ok(!root.classes.has('is-night'), 'is-night must clear at dawn');
  applyPhaseTheme('night', root);
  applyPhaseTheme('over', root);
  assert.ok(!root.classes.has('is-night'), 'is-night must clear at game end');

  // CSS contract: root class drives variables + ~1s fade, reduced-motion
  // collapses it, and the night backdrop is genuinely darker than day.
  const fs = require('node:fs');
  const css = fs.readFileSync(
    path.join(__dirname, '../../../client/src/styles.css'), 'utf8');
  assert.match(css, /html\.is-night \{/);
  assert.match(css, /html\.is-night body::after \{ opacity: 1; \}/);
  assert.match(css, /body::after \{[^}]*transition: opacity 1s ease;/s);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  const lum = hex => [1, 3, 5].reduce((sum, i) =>
    sum + parseInt(hex.slice(i, i + 2), 16), 0);
  const dayBg = css.match(/:root \{[^}]*--night: (#[0-9a-f]{6});/s)[1];
  const nightBg = css.match(/html\.is-night \{[^}]*--night: (#[0-9a-f]{6});/s)[1];
  assert.ok(lum(nightBg) < lum(dayBg), `night bg ${nightBg} not darker than day ${dayBg}`);
  // App wires the theme from the live phase (covers player + spectator,
  // and any future TV view under the same root).
  // The picker is segmented toggle buttons, not a dropdown whose
  // affordance was invisible on mobile (Aman, 2026-12-13).
  const picker = fs.readFileSync(path.join(
    __dirname, '../../../client/src/components/NarratorVoicePicker.jsx'), 'utf8');
  assert.match(picker, /segmented-option/);
  assert.match(picker, /aria-pressed/);
  assert.doesNotMatch(picker, /<select/);
  const app = fs.readFileSync(
    path.join(__dirname, '../../../client/src/App.jsx'), 'utf8');
  assert.match(app, /applyPhaseTheme\(displayS\?\.phase, document\.documentElement\)/);
});

test('client', 'win screen faction colors map every winner, over phase only', async () => {
  const { winnerFaction, applyWinTheme, WIN_FACTIONS } = await lib('theme.js');
  assert.equal(winnerFaction('Werewolves win'), 'werewolves');
  assert.equal(winnerFaction('Villagers win'), 'villagers');
  assert.equal(winnerFaction('Binil the Tanner wins'), 'tanner');
  assert.equal(winnerFaction('Tanner wins'), 'tanner');
  assert.equal(winnerFaction('Pied Piper wins'), 'piedpiper');
  assert.equal(winnerFaction('Lovers win'), 'lovers');
  assert.equal(winnerFaction('Sara the Angel wins'), 'angel');
  assert.equal(winnerFaction('White Wolf wins'), 'whitewolf');
  assert.equal(winnerFaction('Draw — everyone died'), 'draw');
  assert.equal(winnerFaction('Game ended by the party leader'), null);
  assert.equal(winnerFaction(null), null);
  const classes = new Set();
  const root = { dataset: {}, classes,
    classList: { toggle: (cls, on) => on ? classes.add(cls) : classes.delete(cls) } };
  assert.equal(applyWinTheme('over', 'Werewolves win', root), 'werewolves');
  assert.ok(classes.has('win-werewolves'));
  assert.equal(applyWinTheme('over', 'Villagers win', root), 'villagers');
  assert.ok(classes.has('win-villagers') && !classes.has('win-werewolves'),
    'previous faction class must clear');
  assert.equal(applyWinTheme('lobby', 'Villagers win', root), null);
  assert.ok(![...classes].some(c => c.startsWith('win-')),
    'win theme must clear on restart');
  const fs = require('node:fs');
  const css = fs.readFileSync(
    path.join(__dirname, '../../../client/src/styles.css'), 'utf8');
  for (const f of WIN_FACTIONS)
    assert.match(css, new RegExp(`html\\.win-${f} \\{`), `no CSS for win-${f}`);
  const app = fs.readFileSync(
    path.join(__dirname, '../../../client/src/App.jsx'), 'utf8');
  assert.match(app, /applyWinTheme\(endHold \? displayS\?\.phase : S\?\.phase/);
});

test('client', 'game-over interstitial: tanner/reduced-motion skip, timing, narrator line clip', async () => {
  const { shouldRunInterstitial, GAME_OVER_LINE, SLAM_MS, REVEAL_MS } =
    await lib('winSequence.js');
  const { WIN_FACTIONS } = await lib('theme.js');
  for (const f of WIN_FACTIONS)
    assert.equal(shouldRunInterstitial(f, false), f !== 'tanner',
      `${f} interstitial gating`);
  for (const f of WIN_FACTIONS)
    assert.equal(shouldRunInterstitial(f, true), false,
      `${f} must skip interstitial under reduced motion`);
  assert.equal(shouldRunInterstitial(null, false), false,
    'leader-ended game gets no interstitial');
  // Approved timeline: slam on "the game is over", suspense pause,
  // reveal + theme at 5.05s (Aman, Dec 20).
  assert.equal(SLAM_MS, 2280);
  assert.equal(REVEAL_MS, 5050);
  assert.equal(GAME_OVER_LINE,
    'Everyone, please direct your attention to the screen, the game is over');
  const { NARRATOR_CLIPS } = await lib('narratorClips.js');
  assert.ok(NARRATOR_CLIPS[GAME_OVER_LINE],
    'game-over line must have a narrator clip in both packs');
  const { narratorSegments } = await lib('narrator.js');
  const segments = narratorSegments(GAME_OVER_LINE);
  assert.equal(segments.length, 1, 'game-over line must not split');
  assert.ok(segments[0].clip, 'game-over line segment needs its clip');
  // Bed asset ships like the other SFX (FLAC + mp3 fallback).
  const fs = require('node:fs');
  for (const ext of ['flac', 'mp3']) {
    const file = path.join(__dirname,
      `../../../client/public/sfx/gameover.${ext}`);
    assert.ok(fs.statSync(file).size > 50000, `gameover.${ext} missing/trivial`);
  }
  // App wires the sequence; win theme held until reveal.
  const app = fs.readFileSync(
    path.join(__dirname, '../../../client/src/App.jsx'), 'utf8');
  assert.match(app, /shouldRunInterstitial\(faction, reducedRef\.current\)/);
  assert.match(app, /speakNarrator\(GAME_OVER_LINE\)/);
  const audio = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/audio.js'), 'utf8');
  assert.match(audio, /gameover: '\/sfx\/gameover'/);
  assert.match(audio, /winThemeHeld/);
});

test('client', 'end screen: last-action narration gate + scene scaling', async () => {
  // Aman, Dec 20: whatever ended the game is narrated first, THEN
  // the game-over sequence. Dawn news is compound with the winner
  // appended — strip only the winner sentence, keep the news.
  const { stripWinnerSuffix, isStandaloneWinnerLine } =
    await lib('winSequence.js');
  assert.equal(
    stripWinnerSuffix('Everyone, open your eyes. Aman was killed in the night. Werewolves win'),
    'Everyone, open your eyes. Aman was killed in the night.');
  assert.equal(
    stripWinnerSuffix('Everyone, open your eyes. No one died in the night. Aman the Angel wins'),
    'Everyone, open your eyes. No one died in the night.');
  assert.equal(stripWinnerSuffix('Aman was voted out.'),
    'Aman was voted out.');
  assert.equal(stripWinnerSuffix('Werewolves win.'), 'Werewolves win.');
  assert.ok(isStandaloneWinnerLine('Werewolves win.'));
  assert.ok(isStandaloneWinnerLine('Aman the Tanner wins'));
  assert.ok(!isStandaloneWinnerLine('Aman was voted out.'));
  // Gate: a trailing announcement that queues just after the 'over'
  // state (same tick) must still finish before the sequence starts.
  const q = await lib('audioQueue.js');
  q.resetAudioQueue();
  let settled = false;
  const gate = q.waitForSpeechSettled(40).then(() => { settled = true; });
  await new Promise(r => setTimeout(r, 15));
  const seq = q.nextAudioSeq();
  q.noteSpeechQueued(seq); // "X was voted out" lands late
  await new Promise(r => setTimeout(r, 80));
  assert.equal(settled, false,
    'gate opened before trailing last-action narration finished');
  q.noteSpeechDone(seq);
  await gate;
  assert.equal(settled, true);
  q.resetAudioQueue();
  // Pre-spiel hold (Aman, Dec 20): screen only goes black once the
  // narrator starts the ending spiel. While the last action is
  // narrated the normal day/vote-result screen holds — no dark
  // overlay, no win theme, no winner spoiler.
  const seqLib = await lib('winSequence.js');
  assert.ok(seqLib.isPreSpielStage('waiting'));
  assert.ok(seqLib.isPreSpielStage('pre-reveal'));
  assert.ok(!seqLib.isPreSpielStage('playing'));
  assert.ok(!seqLib.overlayVisible('waiting'),
    'dark overlay must not render during last-action narration');
  assert.ok(!seqLib.overlayVisible('pre-reveal'));
  assert.ok(seqLib.overlayVisible('playing'));
  assert.ok(seqLib.overlayVisible('revealing'));
  const over = { phase: 'over', winner: 'Werewolves win',
    gameSummary: { cards: [] }, spectate: { secret: true },
    announcement: 'Marcus was voted out. Werewolves win',
    narratorPrompt: 'Werewolves win', nomination: { target: 'x' },
    nominations: [{ target: 'x' }], lastVote: { target: 'Marcus' },
    players: [{ name: 'Marcus', alive: false }] };
  for (const prev of ['vote', 'day', 'night']) {
    const held = seqLib.heldEndState(over, prev);
    assert.equal(held.phase, 'day', `${prev} ending holds on day view`);
    assert.equal(held.winner, null, 'winner spoiled during hold');
    assert.equal(held.gameSummary, null, 'summary spoiled during hold');
    assert.equal(held.spectate, null, 'full info spoiled during hold');
    assert.equal(held.announcement, 'Marcus was voted out.');
    assert.equal(held.narratorPrompt, null,
      'standalone winner line spoiled on TV during hold');
    assert.equal(held.lastVote.target, 'Marcus',
      'vote result must stay visible during hold');
    assert.equal(held.players[0].alive, false);
  }
  assert.equal(seqLib.heldEndState(over, 'lobby').phase, 'lobby');
  assert.equal(seqLib.heldEndState({ phase: 'day' }, 'vote').phase, 'day');
  // Wiring: App renders the held state; the overlay mounts from
  // App (not EndGame/Tv, which stay unmounted until the reveal).
  const fs2 = require('node:fs');
  const appSrc = fs2.readFileSync(
    path.join(__dirname, '../../../client/src/App.jsx'), 'utf8');
  assert.match(appSrc, /heldEndState\(S, winSeq\.prevPhase\)/);
  assert.match(appSrc, /\['playing', 'revealing'\]\.includes\(winSeq\.stage\)/);
  for (const comp of ['EndGame.jsx', 'Tv.jsx']) {
    const src = fs2.readFileSync(path.join(__dirname,
      `../../../client/src/components/${comp}`), 'utf8');
    assert.ok(!src.includes('GameOverOverlay'),
      `${comp} must not mount the overlay (winner screen unmounted until reveal)`);
  }
  // Scene scaling: compressed widths must not balloon the moon.
  const { sceneTransform, designSpace } = await lib('winScenes.js');
  for (const [w, h] of [[360, 740], [390, 844], [430, 932],
      [500, 800], [600, 800], [700, 900], [1280, 800]]) {
    const t = sceneTransform(false, w, h);
    assert.ok(t.scale <= (h / 932) * 1.25 + 1e-9,
      `${w}x${h} scale ${t.scale} balloons past height fit`);
    assert.ok(t.scale <= w / 430 + 1e-9,
      `${w}x${h} scale ${t.scale} overflows width`);
    // Moon diameter (148 design px) stays phone-proportioned.
    assert.ok(148 * t.scale <= 200,
      `${w}x${h} moon ${148 * t.scale}px too big`);
  }
  // Exact design aspect fills exactly; TV likewise.
  assert.equal(sceneTransform(false, 430, 932).scale, 1);
  assert.equal(sceneTransform(true, 1920, 1080).scale, 1.5);
  const tv = sceneTransform(true, 1000, 800);
  assert.ok(tv.scale <= 1000 / designSpace(true).FULL + 1e-9);
});

test('client', 'end screen: server-coordinated spiel start syncs all screens', async () => {
  // Aman, Dec 20: leader screen behaved, other screens went black
  // early — narrator-off devices have an empty local speech queue,
  // so their gate passed instantly. The server now schedules the
  // spiel start; every client holds until that moment.
  const { msUntilSpiel, reconnectStage, REVEAL_MS } =
    await lib('winSequence.js');
  const now = 1_000_000;
  assert.equal(msUntilSpiel(null, now), 0, 'no schedule = start now');
  assert.equal(msUntilSpiel({ spielAt: now + 2000, serverNow: now }, now),
    2000);
  // Clock offset: server clock 5s ahead of this device.
  assert.equal(
    msUntilSpiel({ spielAt: now + 7000, serverNow: now + 5000 }, now),
    2000, 'server clock offset must be corrected');
  assert.equal(msUntilSpiel({ spielAt: now - 100, serverNow: now }, now), 0,
    'past spiel time starts immediately');
  // Stale held state: serverNow captured at receipt, countdown must
  // still advance as local time passes (regression: frozen gate).
  const held = { spielAt: now + 2000, serverNow: now };
  assert.equal(msUntilSpiel(held, now + 1500, now), 500);
  assert.equal(msUntilSpiel(held, now + 2500, now), 0);
  // Reconnect lands at the room's stage.
  const future = { spielAt: now + 3000, serverNow: now };
  assert.equal(reconnectStage(future, true, now).stage, 'waiting');
  assert.equal(reconnectStage(future, false, now).stage, 'pre-reveal',
    'tanner/reduced reconnect waits for coordinated reveal');
  const mid = { spielAt: now - 2000, serverNow: now };
  assert.deepEqual(reconnectStage(mid, true, now),
    { stage: 'playing', elapsedMs: 2000 });
  assert.equal(reconnectStage(mid, false, now).stage, 'revealed');
  const done = { spielAt: now - REVEAL_MS - 1, serverNow: now };
  assert.equal(reconnectStage(done, true, now).stage, 'revealed');
  // Wiring: both sequence paths gate on the coordinated moment,
  // not just the local speech queue.
  const fs = require('node:fs');
  const app = fs.readFileSync(
    path.join(__dirname, '../../../client/src/App.jsx'), 'utf8');
  assert.match(app, /waitForSpielMoment\(gen\)/);
  assert.ok((app.match(/waitForSpielMoment\(gen\)/g) || []).length >= 2,
    'interstitial and direct reveal must both wait for spiel moment');
  assert.match(app, /reconnectStage\(state\.endSequence, interstitial\)/);
});

test('client', 'end screen: no win-content flash before interstitial', async () => {
  // Aman, Dec 25: "we see the win screen underneath flash briefly
  // before 'the game is over' shows up which leaks the result".
  // Root cause: at waiting->playing the end screen mounted in full
  // under an overlay whose canvas only painted in an effect + rAF.
  // The held spoiler-free state now spans 'playing' too, so winner
  // content mounts only at the reveal moment.
  const seqLib = await lib('winSequence.js');
  for (const stage of ['waiting', 'pre-reveal', 'playing'])
    assert.ok(seqLib.isEndHoldStage(stage), `${stage} must hold`);
  for (const stage of ['revealing', 'revealed', null, undefined])
    assert.ok(!seqLib.isEndHoldStage(stage), `${stage} must not hold`);
  for (const stage of ['waiting', 'pre-reveal', 'playing'])
    assert.ok(!seqLib.winContentVisible(stage),
      `winner content must be unmounted during ${stage}`);
  for (const stage of ['revealing', 'revealed', null])
    assert.ok(seqLib.winContentVisible(stage),
      `winner content visible at ${stage}`);
  // Held state carries no winner trace in log/cards/publicSummary.
  const over = { phase: 'over', winner: 'Werewolves win',
    gameSummary: { cards: [] }, publicSummary: { winner: 'Werewolves win' },
    announcement: 'Priya was killed in the night. Werewolves win',
    log: ['Night 1: Priya was killed in the night.', 'Werewolves win.',
      { text: 'Marcus was voted out.' }],
    players: [{ name: 'Marcus', alive: true, cards: ['werewolf', null] }] };
  const held = seqLib.heldEndState(over, 'night');
  assert.equal(held.publicSummary, null, 'TV publicSummary spoiled during hold');
  assert.deepEqual(held.log.map(e => typeof e === 'string' ? e : e.text),
    ['Night 1: Priya was killed in the night.', 'Marcus was voted out.'],
    'winner log line spoiled during hold');
  assert.ok(!('cards' in held.players[0]), 'player cards spoiled during hold');
  // Wiring: hold spans playing; overlay opaque + paints pre-paint.
  const fs = require('node:fs');
  const read = rel => fs.readFileSync(path.join(__dirname, rel), 'utf8');
  const app = read('../../../client/src/App.jsx');
  assert.match(app, /isEndHoldStage\(winSeq\?\.stage\)/);
  const css = read('../../../client/src/styles.css');
  assert.match(css,
    /\.gameover-overlay\[data-stage='playing'\] \{ background: #050508; \}/,
    'overlay must be opaque from the first painted frame');
  const anim = read('../../../client/src/components/WinAnimation.jsx');
  assert.match(anim, /useLayoutEffect/, 'canvas must paint before first paint');
});

test('client', 'win scene lines never cross bare outcome text', async () => {
  // Aman, Dec 25: "for the werewolf win screen the lines in the
  // animation kinda cover the text" (claw slash across the TV
  // headline; rays/rain/notes in other scenes). Outcome text now
  // sits on a near-opaque backdrop (phone hero + TV hero) and
  // win-theme panels are near-opaque, so scene lines stay behind
  // text surfaces in every faction scene.
  const fs = require('node:fs');
  const read = rel => fs.readFileSync(path.join(__dirname, rel), 'utf8');
  const css = read('../../../client/src/styles.css');
  assert.match(css, /\.hero-over \.hero-copy, \.tv-hero-over \{/);
  assert.match(read('../../../client/src/components/EndGame.jsx'), /hero hero-over/);
  assert.match(read('../../../client/src/components/Tv.jsx'), /tv-hero-over/);
  const winCss = css.slice(css.indexOf('html.win-werewolves {'));
  const alphas = [...winCss.matchAll(/--panel: rgba\([^)]*, \.(\d+)\)/g)];
  assert.equal(alphas.length, 8, 'every faction win theme sets a panel');
  for (const m of alphas)
    assert.ok(Number(m[1]) >= 95,
      `win panel alpha .${m[1]} lets scene lines through text`);
});

test('client', 'TV view fits fullscreen viewport at 100% zoom, slim top bar', async () => {
  // Aman, Dec 25: "The TV view also doesn't seem well optimized
  // for a full screen chrome window" / "I need to zoom out to see
  // everything and I think that causes the win screens to look
  // off" / "The top bar definitely takes up too much space".
  // Measured before: 1920x1080 overflow lobby +90px, night +206,
  // day +394, vote +575. TV-sized viewports now fit exactly.
  const fs = require('node:fs');
  const css = fs.readFileSync(
    path.join(__dirname, '../../../client/src/styles.css'), 'utf8');
  const fit = css.slice(css.indexOf('Fullscreen TV fit'));
  assert.match(fit, /@media \(min-width: 900px\) and \(min-height: 560px\)/,
    'fit layout must be gated to TV-sized viewports (phone untouched)');
  assert.match(fit, /\.tv \{[^}]*height: 100dvh;[^}]*overflow: hidden;/s,
    'TV view must fit the viewport with no page scroll');
  assert.match(fit, /\.tv \.brand-subtitle \{ display: none; \}/,
    'top bar slimmed: subtitle dropped');
  assert.match(fit, /\.tv-hero h1 \{ font-size: clamp\(34px, 5\.6vh,/,
    'hero type scales with viewport height');
  assert.match(fit, /\.tv-narrator-line \{[^}]*font-size: clamp\(18px, 3vh,/s,
    'narrator line scales with viewport height');
  assert.match(fit, /\.tv \.log-list \{[^}]*justify-content: flex-end;[^}]*overflow: hidden;/s,
    'log clips older entries instead of scrolling the page');
});

test('client', 'seedhir vanilla name is Double Seer everywhere', async () => {
  const { VANILLA_NAMES, roleNameFor, applyVanillaText } = await lib('names.js');
  const { roleInfo } = await lib('cards.js');
  assert.equal(VANILLA_NAMES.seedhir, 'Double Seer');
  assert.equal(roleNameFor(false, 'seedhir'), 'Seedhir');
  assert.equal(roleNameFor(true, 'seedhir'), 'Double Seer');
  assert.equal(applyVanillaText(POWERS.seedhir.wake),
    'Double Seer, open your eyes and choose two players to check.');
  assert.equal(applyVanillaText(POWERS.seedhir.sleep),
    'Double Seer, close your eyes.');
  assert.ok(!applyVanillaText(roleInfo.seedhir.caption).includes('Seedhir'));
  const fs = require('node:fs');
  const panel = fs.readFileSync(path.join(__dirname,
    '../../../client/src/components/actions/NightActions.jsx'), 'utf8');
  assert.match(panel, /roleName\('seedhir'\)/, 'night panel not vanilla-aware');
});

test('client', 'audio sequencing: arrival order, no overlap, no double transition', async () => {
  const q = await lib('audioQueue.js');
  const flush = () => new Promise(r => setTimeout(r, 30));
  // Regression (Aman, Dec 13): vote-out announcement, then nightfall
  // transition, then "Night falls" must play in that exact order —
  // later speech must not jump ahead of the transition, and the
  // transition must not land over the announcement.
  const order = [];
  const voteSeq = q.nextAudioSeq();
  q.noteSpeechQueued(voteSeq);
  const nightSeq = q.nextAudioSeq();
  const gate = q.reserveSfx(nightSeq);
  const fallsSeq = q.nextAudioSeq();
  q.noteSpeechQueued(fallsSeq);
  const night = q.waitForSpeechBefore(nightSeq).then(() => {
    order.push('night-sfx');
    gate.start(0.12);
  });
  const falls = q.waitForSfxBefore(fallsSeq).then(() => order.push('night-falls'));
  await flush();
  assert.deepEqual(order, [], 'transition started over vote announcement');
  order.push('vote-announcement');
  q.noteSpeechDone(voteSeq);
  await flush();
  assert.deepEqual(order, ['vote-announcement', 'night-sfx'],
    '"Night falls" jumped ahead of the transition');
  await Promise.all([night, falls]);
  assert.deepEqual(order, ['vote-announcement', 'night-sfx', 'night-falls']);
  q.noteSpeechDone(fallsSeq);
  // Speech queued before an SFX never waits for it (no deadlock when
  // an announcement has several segments).
  const segSeq = q.nextAudioSeq();
  q.noteSpeechQueued(segSeq);
  const gate2 = q.reserveSfx(q.nextAudioSeq());
  await q.waitForSfxBefore(segSeq);
  gate2.start(0);
  q.noteSpeechDone(segSeq);
  // Duplicate transitions dedupe within their duration window.
  assert.equal(q.acceptSound('night', 5000, 100000), true);
  assert.equal(q.acceptSound('night', 5000, 100100), false, 'double nightfall');
  assert.equal(q.acceptSound('night', 5000, 106000), true, 'next night plays');
  assert.equal(q.acceptSound('dawn', 4800, 100100), true, 'dawn unaffected');
  // Reset clears both sides (narrator cancel path).
  const stuckSeq = q.nextAudioSeq();
  q.noteSpeechQueued(stuckSeq);
  const gate3 = q.reserveSfx(q.nextAudioSeq());
  q.resetAudioQueue();
  await q.waitForSpeechBefore(stuckSeq + 1);
  await q.waitForSfxBefore(stuckSeq + 2);
  gate3.start(0);
  // Wiring: reservation + dedupe happen synchronously on arrival,
  // before any fetch/decode; narrator segments carry sequence numbers.
  const fs = require('node:fs');
  const narrator = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/narrator.js'), 'utf8');
  assert.match(narrator, /await waitForSfxBefore\(segment\.seq\)/);
  assert.match(narrator, /noteSpeechQueued\(seq\)/);
  assert.match(narrator, /noteSpeechDone\(segment\.seq\)/);
  const audio = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/audio.js'), 'utf8');
  assert.match(audio, /BLOCKING_SFX/);
  assert.match(audio, /acceptSound\(name, windowMs\)/);
  const playFn = audio.slice(audio.indexOf('export async function playSound'));
  assert.ok(playFn.indexOf('reserveSfx(seq)') < playFn.indexOf('loadBuffer(name)'),
    'SFX slot reserved before loading');
  assert.match(audio, /await waitForSpeechBefore\(seq\)/);
});

test('client', 'every SFX sequences against narrator speech (audit)', async () => {
  const q = await lib('audioQueue.js');
  const fs = require('node:fs');
  const audio = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/audio.js'), 'utf8');
  // No small-effect exemption: the sequenced set is every sound.
  assert.match(audio, /const BLOCKING_SFX = new Set\(Object\.keys\(SOUND_DURATIONS\)\)/);
  const durations = audio.slice(audio.indexOf('SOUND_DURATIONS'),
    audio.indexOf('};', audio.indexOf('SOUND_DURATIONS')));
  const names = [...durations.matchAll(/'?([\w-]+)'?: [\d.]+/g)].map(m => m[1]);
  assert.ok(names.length >= 19, `sound list parsed: ${names}`);
  const flush = () => new Promise(r => setTimeout(r, 20));
  for (const name of names) {
    // Announcement first, then SFX: SFX waits for the announcement.
    const speechSeq = q.nextAudioSeq();
    q.noteSpeechQueued(speechSeq);
    const sfxSeq = q.nextAudioSeq();
    const gate = q.reserveSfx(sfxSeq);
    let sfxStarted = false;
    const sfx = q.waitForSpeechBefore(sfxSeq).then(() => { sfxStarted = true; });
    await flush();
    assert.equal(sfxStarted, false, `${name} started over prior dictation`);
    q.noteSpeechDone(speechSeq);
    await sfx;
    assert.equal(sfxStarted, true, `${name} never started`);
    gate.start(0);
    // SFX first, then announcement: announcement waits for the SFX.
    const sfxSeq2 = q.nextAudioSeq();
    const gate2 = q.reserveSfx(sfxSeq2);
    gate2.start(0.05);
    const speechSeq2 = q.nextAudioSeq();
    q.noteSpeechQueued(speechSeq2);
    let speechStarted = false;
    const speech = q.waitForSfxBefore(speechSeq2)
      .then(() => { speechStarted = true; });
    await flush();
    assert.equal(speechStarted, false, `dictation started over ${name}`);
    await speech;
    assert.equal(speechStarted, true);
    q.noteSpeechDone(speechSeq2);
  }
});

test('client', 'bear growl sequences after dawn transition, before dawn news', async () => {
  // Aman, Dec 25: "bear growl overlaps with the morning transition
  // noise". Server emits dawn + bear in the same tick; both waited
  // for prior speech but layered over each other. Order is now
  // dawn transition -> growl -> narrator dawn news.
  const q = await lib('audioQueue.js');
  const flush = () => new Promise(r => setTimeout(r, 25));
  const order = [];
  const dawnSeq = q.nextAudioSeq();
  const dawnGate = q.reserveSfx(dawnSeq);
  const bearSeq = q.nextAudioSeq();
  const bearGate = q.reserveSfx(bearSeq);
  const newsSeq = q.nextAudioSeq();
  q.noteSpeechQueued(newsSeq);
  const bear = (async () => {
    await q.waitForSpeechBefore(bearSeq);
    await q.waitForSfxBefore(bearSeq);
    order.push('bear');
    bearGate.start(0.08);
  })();
  const news = q.waitForSfxBefore(newsSeq).then(() => order.push('dawn-news'));
  order.push('dawn');
  dawnGate.start(0.1);
  await flush();
  assert.deepEqual(order, ['dawn'], 'growl started over dawn transition');
  await Promise.all([bear, news]);
  assert.deepEqual(order, ['dawn', 'bear', 'dawn-news']);
  q.noteSpeechDone(newsSeq);
  // Wiring: only bear waits on prior SFX; other effects still layer.
  const fs = require('node:fs');
  const audio = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/audio.js'), 'utf8');
  assert.match(audio, /if \(name === 'bear'\) await waitForSfxBefore\(seq\);/);
});

test('client', 'kokoro name narrator: splice templates, fragments, voices, fallback', async () => {
  const { parseNameSentence, NARRATOR_FRAGMENTS } = await lib('kokoroTemplates.js');
  const { NARRATOR_CLIPS } = await lib('narratorClips.js');
  const kokoro = await lib('kokoroNarrator.js');
  // Every fragment has a narrator clip (both packs asserted elsewhere).
  for (const fragment of NARRATOR_FRAGMENTS)
    assert.ok(NARRATOR_CLIPS[fragment], `no fragment clip for "${fragment}"`);
  // Ballot counts are narrator clips now, not dictation/Kokoro.
  const { narratorSegments } = await lib('narrator.js');
  assert.ok(narratorSegments('Awaiting votes. 3 ballots still to cast.')[1].clip);
  // Splice parsing: only the name comes from Kokoro.
  assert.deepEqual(parseNameSentence('Binil was voted out.'),
    [{ name: 'Binil', position: 'initial' }, { fragment: 'was voted out.' }]);
  assert.deepEqual(parseNameSentence('A guardian angel saved Vishvam.'),
    [{ fragment: 'A guardian angel saved' },
     { name: 'Vishvam', position: 'final' }]);
  assert.deepEqual(parseNameSentence('Binil and Vishvam were killed in the night.'),
    [{ name: 'Binil', position: 'initial' }, { fragment: 'and' },
     { name: 'Vishvam', position: 'medial' },
     { fragment: 'were killed in the night.' }]);
  assert.deepEqual(parseNameSentence("Binil was caught in Vishvam's explosion."),
    [{ name: 'Binil', position: 'initial' }, { fragment: 'was caught in' },
     { name: 'Vishvam', position: 'medial' },
     { fragment: "'s explosion." }]);
  assert.equal(parseNameSentence('Something else entirely.'), null);
  // Voice: bm_lewis for both narrators. Pitch-matched am_onyx
  // garbled names into different words (Vraj/Vum, Aman Dec 13);
  // lewis transcribes clean. Southern plays at 0.94 toward the
  // Southern narrator's pitch.
  assert.equal(kokoro.KOKORO_VOICES.southern.voice, 'bm_lewis');
  assert.equal(kokoro.KOKORO_VOICES.southern.playbackRate, 0.94);
  assert.equal(kokoro.KOKORO_VOICES.indian.voice, 'bm_lewis');
  // Chinese (~122Hz) / Jamaican (~140Hz) narrators: lewis sped up
  // toward their pitch, same intelligibility-first voice.
  assert.equal(kokoro.KOKORO_VOICES.chinese.voice, 'bm_lewis');
  assert.equal(kokoro.KOKORO_VOICES.chinese.playbackRate, 1.08);
  assert.equal(kokoro.KOKORO_VOICES.jamaican.voice, 'bm_lewis');
  assert.equal(kokoro.KOKORO_VOICES.jamaican.playbackRate, 1.12);
  // Carrier generation, never bare names: known Indic names go
  // direct-IPA (phonemizer mangles them), others respelled.
  const vraj = kokoro.kokoroCarrier('Vraj');
  assert.equal(vraj.isIpa, true);
  assert.match(vraj.text, /^vɹˈɑdʒ /);
  assert.equal(kokoro.kokoroCarrier('Vum').isIpa, true);
  assert.equal(kokoro.kokoroCarrier('Michael').text,
    'Michael was voted out.');
  assert.equal(kokoro.respellName('Priya'), 'Priyaa');
  // Extraction: name segment cut from a synthetic carrier (loud
  // name, dip, loud tail) lands in the dip, not inside either word.
  const { extractNameSegment, encodeWavPcm16 } =
    await lib('kokoroNames.js');
  const sr = 24000, samples = new Float32Array(sr * 2);
  samples.fill(0.2, sr * 0.3, sr * 0.8);   // name
  samples.fill(0.001, sr * 0.8, sr * 0.9); // boundary dip
  samples.fill(0.2, sr * 0.9, sr * 1.7);   // tail
  const seg = extractNameSegment(samples, sr, 3, 10);
  assert.ok(seg.length / sr > 0.4 && seg.length / sr < 0.65,
    `extracted ${seg.length / sr}s`);
  assert.equal(new DataView(encodeWavPcm16(seg, sr)).getUint32(24, true), sr);
  // Not ready (no worker in Node): clip resolves null -> dictation.
  assert.equal(await kokoro.kokoroClip('Binil', 'southern', 10), null);
  // Wiring: dynamic segments splice before dictation; pregen is
  // narrator-device only.
  const fs = require('node:fs');
  const narrator = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/narrator.js'), 'utf8');
  assert.match(narrator, /playNameSplice\(segment, gen\)/);
  assert.match(narrator, /kokoroClip\(part\.name, segment\.voice\)/);
  const app = fs.readFileSync(
    path.join(__dirname, '../../../client/src/App.jsx'), 'utf8');
  assert.match(app, /pregenKokoro\(/);
  assert.match(app, /if \(!narratorOn \|\| !rosterKey\) return;/);
  // Live/offline parity (Aman Dec 13: Vraj live != samples, Aman
  // heard as "Aggeh"): worker pinned to WASM q8 (WebGPU numerics
  // differ from the verified offline pipeline), versioned name
  // cache, stale-tab reload guard, Aman IPA that transcribes exact.
  assert.equal(kokoro.NAME_IPA.aman, 'ˈɑmɑn');
  assert.ok(kokoro.KOKORO_CACHE_VERSION >= 2);
  const worker = fs.readFileSync(
    path.join(__dirname, '../../../client/src/lib/kokoroWorker.js'), 'utf8');
  assert.match(worker, /device: 'wasm'/);
  assert.doesNotMatch(worker, /webgpu/);
  assert.match(app, /ww_reloaded_for/);
});

test('client', 'round table has no narrator marker (narrator can be anyone/TV)', async () => {
  const fs = require('node:fs');
  const src = fs.readFileSync(path.join(__dirname,
    '../../../client/src/components/RoundTable.jsx'), 'utf8');
  assert.ok(!src.includes('narrator-marker'), 'narrator marker still rendered');
  assert.ok(!/narrator at the top/i.test(src), 'footnote still places narrator');
  // Seats evenly spaced from 12 o'clock, no half-step narrator offset.
  assert.match(src, /\(i \/ Math\.max\(n, 1\)\)/);
});
