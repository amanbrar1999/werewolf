const { randomInt } = require('crypto');

// Death stories: one goofy or dramatic one-liner per death, picked
// server-side so every narrator device and the public log agree on the
// same story. Templates are generic flavor only — they never mention a
// cause, role, or allegiance, so a story can never leak hidden
// information (the actual cause stays in the death message / secret
// play-by-play exactly as before). {name} is the dead player's name.
//
// Spoken form: the narrator must never revert to device TTS for the
// story (Aman, 2026-12-13 — the voice has to match the chosen
// narrator setting), and a name makes the line dynamic, so the story
// is spoken in pronoun form ("They were walking to Nepal...") as a
// pre-generated clip in both narrator voices. The death announcement
// right before it names the victim, and the public log keeps the
// name version, so attribution is never lost. Every template's
// spoken form has a clip in narratorClips.js (e2e-asserted).
const DEATH_STORIES = [
  // Goofy / absurd.
  '{name} was walking to Nepal when Mount Everest fell on them, and that was that.',
  '{name} challenged a goose to a staring contest and lost everything.',
  '{name} tried to high-five a falling piano and missed.',
  '{name} was last seen arguing with a revolving door, and the door won.',
  '{name} ate the last slice of pizza in front of the whole village. Bold. Fatal.',
  '{name} slipped on a banana peel that had been waiting there since 1987.',
  '{name} attempted to parallel park a horse and it did not go well.',
  '{name} was defeated by a flight of stairs they had climbed a thousand times.',
  '{name} looked both ways, then walked into the one thing that was not a road.',
  '{name} tried to catch a cannonball for a bet and collected neither.',
  '{name} was buried under an avalanche of laundry they swore they would fold tomorrow.',
  '{name} arm-wrestled a statue, and the statue is still undefeated.',
  '{name} mistook a cactus for a coat rack in the dark.',
  '{name} was carried off by a gust of wind and a very confident kite.',
  '{name} insisted the soup needed more hot sauce, and the soup insisted back.',
  '{name} fell asleep counting sheep and the sheep unionized.',
  '{name} tried to outrun their own shadow at high noon.',
  '{name} was flattened by a giant wheel of cheese rolling downhill, as foretold.',
  '{name} opened an umbrella indoors, outdoors, and in a wind tunnel.',
  '{name} was last heard saying, "Hold my drink and watch this."',
  '{name} lost a duel with a garden gnome over a matter of honor.',
  '{name} tried to teach a cat to swim and the cat taught them humility.',
  '{name} was struck by lightning twice, then by a falling sign that read "Beware of lightning."',
  '{name} walked into a library, shouted "Quiet!" and the books took it personally.',
  '{name} was done in by a sneeze at the worst possible moment on a ladder.',
  '{name} bet the farm on a snail race and the snail had other plans.',
  '{name} tried to hug a porcupine because it looked like it needed one.',
  '{name} was last seen riding a shopping cart toward destiny.',
  // Serious / dramatic.
  '{name} faced the dark without flinching, and the village will remember.',
  '{name} fell where they stood, and a hush settled over the square.',
  'The bell tolled once for {name}, and nobody spoke for a long while.',
  '{name} took one last look at the dawn, and then the light went out.',
  'They found {name} at first light, peaceful, as if only sleeping.',
  '{name} is gone, and the empty chair at the table says the rest.',
  'A cold wind moved through the village the moment {name} fell.',
  '{name} died as they lived: right in the middle of the story.',
];

// Pick a story for `name`, never repeating the previous story in the
// same game (room.lastDeathStoryIndex). Sequential picks — e.g. several
// deaths at one dawn — therefore always get distinct stories. `rand`
// is injectable for tests; production uses crypto randomness.
// Pronoun form of a template, for narration. Grammar fixes for the
// templates where {name} is not a plain subject; everything else
// takes "They" (past-tense verbs read the same).
function spokenDeathStory(template) {
  return template
    .replace('{name} was', 'They were')
    .replace('{name} is gone', 'They are gone')
    .replace('for {name}', 'for them')
    .replace('They found {name}', 'Found')
    .replace('moment {name} fell', 'moment they fell')
    .replace('{name}', 'They');
}

// Returns { text, spoken }: text names the dead (public log), spoken
// is the pronoun clip line the narrator plays.
function pickDeathStory(room, name, rand = randomInt) {
  const last = room.lastDeathStoryIndex;
  let index;
  if (DEATH_STORIES.length > 1 && Number.isInteger(last) &&
      last >= 0 && last < DEATH_STORIES.length) {
    index = rand(DEATH_STORIES.length - 1);
    if (index >= last) index += 1;
  } else {
    index = rand(DEATH_STORIES.length);
  }
  room.lastDeathStoryIndex = index;
  return {
    text: DEATH_STORIES[index].replace('{name}', name),
    spoken: spokenDeathStory(DEATH_STORIES[index]),
  };
}

module.exports = { DEATH_STORIES, pickDeathStory, spokenDeathStory };
