'use strict';
// Death stories: one server-picked flavor story per NIGHT death,
// whatever the cause (Aman, Dec 13 playtest — a story-less silver
// bullet kill leaked that the wolves didn't do it), in the public
// log and queued on the narrator after the dawn announcement.
// Vote/daytime deaths: plain announcement, no story anywhere.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers, tick } = require('../harness');
const { DEATH_STORIES, pickDeathStory, spokenDeathStory } = require('../../../server/deathStories');

const filled = name => new Set(DEATH_STORIES.map(t => t.replace('{name}', name)));
const spokenForms = new Set(DEATH_STORIES.map(spokenDeathStory));
const publicLog = g => g.stateOf('P1').log.map(l => l.text).join('\n');
// The narrator speaks the pronoun form (full voice clip, never TTS);
// the name form lives in the public log.
const storySays = g => g.saysOf('P1').filter(s => spokenForms.has(s));
const logStory = (g, name) => [...filled(name)].find(t => publicLog(g).includes(t));

test('death-stories', 'pool: 30+ templates, each names the dead, none hints at cause or role', async () => {
  assert.ok(DEATH_STORIES.length >= 30, `only ${DEATH_STORIES.length} stories`);
  assert.equal(new Set(DEATH_STORIES).size, DEATH_STORIES.length, 'duplicate templates');
  for (const template of DEATH_STORIES) {
    assert.equal(template.split('{name}').length, 2, `template must name the dead once: ${template}`);
    assert.doesNotMatch(template,
      /werewolf|wolf|witch|hunter|seer|mason|tanner|minion|piper|vote|voted|poison|explosion|silenc|charmed|drained|bribed/i,
      `story leaks cause/role: ${template}`);
  }
});

test('death-stories', 'selection: never the same story twice in a row, name filled in', async () => {
  // A rigged rand that always rolls the lowest slot would repeat
  // forever without the no-repeat rule.
  const room = {};
  let previous = null;
  for (let i = 0; i < 200; i++) {
    const story = pickDeathStory(room, 'Binil', () => 0);
    assert.ok(filled('Binil').has(story.text), `not a filled template: ${story.text}`);
    assert.ok(story.text.includes('Binil'));
    assert.ok(spokenForms.has(story.spoken), `spoken form not a clip line: ${story.spoken}`);
    assert.ok(!story.spoken.includes('Binil') && !story.spoken.includes('{name}'),
      'spoken form must be name-free so it always plays a voice clip');
    assert.notEqual(story.text, previous, 'same story twice consecutively');
    previous = story.text;
  }
  // Sequential picks (several deaths at one dawn) are all distinct
  // from their predecessor, whatever the rolls.
  const room2 = {};
  let roll = 0;
  const seen = [];
  for (let i = 0; i < 50; i++) {
    const story = pickDeathStory(room2, 'P9', n => (roll = (roll + 7) % n));
    if (seen.length) assert.notEqual(story.text, seen[seen.length - 1]);
    seen.push(story.text);
  }
  assert.ok(Number.isInteger(room2.lastDeathStoryIndex), 'server tracks last story index');
});

test('death-stories', 'dawn: story queued after the dawn announcement, in the public log, same for everyone', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P4' });
  assert.deepEqual(g.deadNames(), ['P4']);
  const says = g.saysOf('P1');
  const dawnAt = says.findIndex(s => s.startsWith('Everyone, open your eyes.'));
  const stories = storySays(g);
  assert.equal(stories.length, 1, `expected one story, says: ${JSON.stringify(says)}`);
  assert.ok(dawnAt >= 0 && says.indexOf(stories[0]) > dawnAt,
    'story must queue after the dawn announcement');
  assert.ok(logStory(g, 'P4'), 'public log includes the name-form story');
  assert.match(publicLog(g), /P4 was killed in the night\./);
  // Server-side pick: every device hears the identical story.
  for (const name of ['P2', 'P5'])
    assert.ok(g.saysOf(name).includes(stories[0]), `${name} heard a different story`);
  g.assertNoViolations();
});

test('death-stories', 'multiple deaths at one dawn: every night victim gets a distinct story', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'witch'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P5', witch: ['kill', 'P6'] });
  assert.deepEqual(g.deadNames().sort(), ['P5', 'P6']);
  const stories = storySays(g);
  assert.equal(stories.length, 2,
    `expected a story per night death (wolf + Witch), says: ${JSON.stringify(g.saysOf('P1'))}`);
  assert.notEqual(stories[0], stories[1], 'same-dawn stories must be distinct');
  assert.ok(logStory(g, 'P5'), 'log missing the werewolf victim story');
  assert.ok(logStory(g, 'P6'), 'log missing the Witch victim story');
  g.assertNoViolations();
});

test('death-stories', 'silver bullet night kill gets a story (reported leak)', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'silversmith'),
    ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P7', targets: { silversmith: 'P3' },
    silverBullet: 'hold' });
  await g.runNight({ wolfTarget: 'P6', silverBullet: 'P5' });
  assert.deepEqual(g.deadNames().sort(), ['P5', 'P6', 'P7']);
  const stories = storySays(g);
  assert.equal(stories.length, 3,
    `expected a story per night death incl. silver bullet, says: ${JSON.stringify(g.saysOf('P1'))}`);
  for (let i = 1; i < stories.length; i++)
    assert.notEqual(stories[i], stories[i - 1], 'back-to-back repeat');
  assert.ok(logStory(g, 'P5'), 'log missing the silver bullet victim story');
  assert.ok(logStory(g, 'P6'), 'log missing the werewolf victim story');
  assert.ok(!/silver bullet/i.test(publicLog(g)), 'shot must stay anonymous');
  g.assertNoViolations();
});

test('death-stories', 'night chains: Hunter, Terrorist, and broken-heart deaths all get stories', async () => {
  // Hunter killed by the wolves shoots P5: both night deaths storied.
  const g = Game.create([seat('werewolf'), seat('villager', 'hunter'),
    ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P2', hunterTarget: 'P5' });
  assert.deepEqual(g.deadNames().sort(), ['P2', 'P5']);
  assert.equal(storySays(g).length, 2,
    `Hunter chain at night must be storied, says: ${JSON.stringify(g.saysOf('P1'))}`);
  assert.ok(logStory(g, 'P2') && logStory(g, 'P5'),
    'log missing a Hunter-chain story');
  g.assertNoViolations();

  // Terrorist killed by the wolves explodes on both neighbors.
  const g2 = Game.create([seat('werewolf'), seat('villager'),
    seat('villager', 'terrorist'), ...villagers(5)]);
  await g2.runNight({ wolfTarget: 'P3' });
  assert.deepEqual(g2.deadNames().sort(), ['P2', 'P3', 'P4']);
  const stories2 = storySays(g2);
  assert.equal(stories2.length, 3,
    `explosion deaths at night must be storied, says: ${JSON.stringify(g2.saysOf('P1'))}`);
  assert.equal(new Set(stories2).size, 3, 'same-dawn stories must be distinct');
  for (const name of ['P2', 'P3', 'P4'])
    assert.ok(logStory(g2, name), `log missing ${name}'s story`);
  g2.assertNoViolations();

  // Broken heart: wolf kills one lover, the other dies too.
  const g3 = Game.create([seat('werewolf'), seat('villager', 'cupid'),
    ...villagers(6)]);
  await g3.runNight({ wolfTarget: 'P4', targets: { cupid: ['P3', 'P4'] } });
  assert.deepEqual(g3.deadNames().sort(), ['P3', 'P4']);
  assert.equal(storySays(g3).length, 2,
    `broken-heart death at night must be storied, says: ${JSON.stringify(g3.saysOf('P1'))}`);
  assert.ok(logStory(g3, 'P3') && logStory(g3, 'P4'),
    'log missing a broken-heart story');
  g3.assertNoViolations();
});

test('death-stories', 'vote elimination: announcement, no story in narration or ballot log', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  await g.voteOut('P4');
  assert.deepEqual(g.deadNames(), ['P4']);
  const says = g.saysOf('P1');
  assert.ok(says.includes('P4 was voted out.'), `vote announcement missing: ${JSON.stringify(says)}`);
  assert.equal(storySays(g).length, 0,
    `vote death must not get a story, says: ${JSON.stringify(says)}`);
  const voteEntry = g.stateOf('P1').log.find(entry => entry.vote);
  assert.ok(voteEntry && !logStory(g, 'P4'), 'ballot log entry must not carry a story');
  g.assertNoViolations();
});

test('death-stories', 'daytime chain: voted-out Hunter shoots, neither death gets a story', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'hunter'),
    ...villagers(6)], { phase: 'day', nightNumber: 1 });
  await g.voteOut('P2'); // Hunter's shot defaults to P1 in the harness
  assert.deepEqual(g.deadNames().sort(), ['P1', 'P2']);
  assert.equal(storySays(g).length, 0,
    `daytime chain must not get stories, says: ${JSON.stringify(g.saysOf('P1'))}`);
  assert.ok(!logStory(g, 'P1') && !logStory(g, 'P2'),
    'log must not pair stories with daytime chain deaths');
  g.assertNoViolations();
});

test('death-stories', 'day death: plain announcement, no story in narration or log', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'cutthroat'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await g.waitFor(x => !x.player('P3').alive, 'cutthroat kill');
  await tick(5);
  const says = g.saysOf('P1');
  assert.ok(says.includes('P3 was killed by the Cutthroat.'),
    `day-death announcement missing: ${JSON.stringify(says)}`);
  assert.equal(storySays(g).length, 0,
    `Cutthroat death must not get a story, says: ${JSON.stringify(says)}`);
  assert.ok(publicLog(g).includes('P3 was killed by the Cutthroat.'));
  assert.ok(!logStory(g, 'P3'), 'log must not pair a story with a Cutthroat death');
  g.assertNoViolations();
});
