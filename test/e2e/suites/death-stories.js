'use strict';
// Death stories: one server-picked flavor story per death, in the
// public log and queued on the narrator after the death announcement.
const assert = require('node:assert/strict');
const { test } = require('../runner');
const { Game, seat, villagers, tick } = require('../harness');
const { DEATH_STORIES, pickDeathStory } = require('../../../server/deathStories');

const filled = name => new Set(DEATH_STORIES.map(t => t.replace('{name}', name)));
const publicLog = g => g.stateOf('P1').log.map(l => l.text).join('\n');
const storySays = (g, name) => g.saysOf('P1').filter(s => filled(name).has(s));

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
    assert.ok(filled('Binil').has(story), `not a filled template: ${story}`);
    assert.ok(story.includes('Binil'));
    assert.notEqual(story, previous, 'same story twice consecutively');
    previous = story;
  }
  // Sequential picks (several deaths at one dawn) are all distinct
  // from their predecessor, whatever the rolls.
  const room2 = {};
  let roll = 0;
  const seen = [];
  for (let i = 0; i < 50; i++) {
    const story = pickDeathStory(room2, 'P9', n => (roll = (roll + 7) % n));
    if (seen.length) assert.notEqual(story, seen[seen.length - 1]);
    seen.push(story);
  }
  assert.ok(Number.isInteger(room2.lastDeathStoryIndex), 'server tracks last story index');
});

test('death-stories', 'dawn: story queued after the dawn announcement, in the public log, same for everyone', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P4' });
  assert.deepEqual(g.deadNames(), ['P4']);
  const says = g.saysOf('P1');
  const dawnAt = says.findIndex(s => s.startsWith('Everyone, open your eyes.'));
  const stories = storySays(g, 'P4');
  assert.equal(stories.length, 1, `expected one story, says: ${JSON.stringify(says)}`);
  assert.ok(dawnAt >= 0 && says.indexOf(stories[0]) > dawnAt,
    'story must queue after the dawn announcement');
  assert.ok(publicLog(g).includes(stories[0]), 'public log includes the story');
  assert.match(publicLog(g), /P4 was killed in the night\./);
  // Server-side pick: every device hears the identical story.
  for (const name of ['P2', 'P5'])
    assert.ok(g.saysOf(name).includes(stories[0]), `${name} heard a different story`);
  g.assertNoViolations();
});

test('death-stories', 'multiple deaths at one dawn: one distinct story each', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'witch'), ...villagers(6)]);
  await g.runNight({ wolfTarget: 'P5', witch: ['kill', 'P6'] });
  assert.deepEqual(g.deadNames().sort(), ['P5', 'P6']);
  const stories = [...storySays(g, 'P5'), ...storySays(g, 'P6')];
  assert.equal(stories.length, 2, `expected two stories, says: ${JSON.stringify(g.saysOf('P1'))}`);
  const templates = stories.map((s, i) => s.replace(i === 0 ? 'P5' : 'P6', '{name}'));
  assert.notEqual(templates[0], templates[1], 'same-dawn stories must differ');
  for (const story of stories)
    assert.ok(publicLog(g).includes(story), `log missing story: ${story}`);
  g.assertNoViolations();
});

test('death-stories', 'vote elimination: announcement then story, story inside the ballot log entry', async () => {
  const g = Game.create([seat('werewolf'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  await g.voteOut('P4');
  assert.deepEqual(g.deadNames(), ['P4']);
  const says = g.saysOf('P1');
  const announcedAt = says.indexOf('P4 was voted out.');
  const stories = storySays(g, 'P4');
  assert.equal(stories.length, 1, `expected one story, says: ${JSON.stringify(says)}`);
  assert.ok(announcedAt >= 0 && says.indexOf(stories[0]) === announcedAt + 1,
    'story queues immediately after the vote announcement');
  const voteEntry = g.stateOf('P1').log.find(entry => entry.vote);
  assert.ok(voteEntry.text.includes(stories[0]), 'ballot log entry includes the story');
  assert.ok(voteEntry.text.indexOf(stories[0]) < voteEntry.text.indexOf(' Yes: '),
    'story sits before the Yes/No lists so the client headline shows it');
  g.assertNoViolations();
});

test('death-stories', 'day death: death message then story on the narrator, story in the log', async () => {
  const g = Game.create([seat('werewolf'), seat('villager', 'cutthroat'), ...villagers(6)],
    { phase: 'day', nightNumber: 1 });
  g.act('P2', 'cutthroat', { targetName: 'P3' });
  await g.waitFor(x => !x.player('P3').alive, 'cutthroat kill');
  await tick(5);
  const says = g.saysOf('P1');
  const messageAt = says.indexOf('P3 was killed by the Cutthroat.');
  const stories = storySays(g, 'P3');
  assert.equal(stories.length, 1, `expected one story, says: ${JSON.stringify(says)}`);
  assert.ok(messageAt >= 0 && says.indexOf(stories[0]) === messageAt + 1,
    'story queues immediately after the day-death message');
  assert.ok(publicLog(g).includes(`P3 was killed by the Cutthroat. ${stories[0]}`),
    'public log pairs the death message with its story');
  g.assertNoViolations();
});
