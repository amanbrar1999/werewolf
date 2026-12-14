'use strict';
// Death stories: one server-picked flavor story per WEREWOLF kill
// only (Aman, Dec 13), in the public log and queued on the narrator
// after the dawn announcement. Vote/day/other deaths: plain
// announcement, no story anywhere.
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

test('death-stories', 'multiple deaths at one dawn: story only for the werewolf victim', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'witch'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P5', witch: ['kill', 'P6'] });
  assert.deepEqual(g.deadNames().sort(), ['P5', 'P6']);
  const stories = storySays(g);
  assert.equal(stories.length, 1,
    `expected one story (werewolf kill only), says: ${JSON.stringify(g.saysOf('P1'))}`);
  assert.ok(logStory(g, 'P5'), 'log missing the werewolf victim story');
  assert.ok(!logStory(g, 'P6'), 'Witch victim must not get a story in the log');
  g.assertNoViolations();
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
