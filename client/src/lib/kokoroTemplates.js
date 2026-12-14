// Dynamic narrator sentences that contain a player name, split into
// narrator-clip fragments around the name slot (Aman, Dec 13: mash
// Kokoro with the narrator — ONLY the name comes from Kokoro, the rest
// of the sentence is the pre-recorded Southern/Indian narrator).
// Fragment clips live in the narrator packs (manifest keys in
// narratorClips.js); one Kokoro clip per player name is pre-generated
// in the lobby and reused across every template.
//
// Sentence text must match the server's announcement wording exactly
// (server/engine.js, server/handlers.js), after vanilla-name
// conversion, or the parse below misses and playback falls back to
// device dictation.

export const NAME = null; // name-slot marker in a parts array

// Parts arrays in match order (specific/multi-name first). Fragment
// strings are narratorClips.js manifest keys.
export const NAME_TEMPLATES = [
  [NAME, 'and', NAME, 'were killed in the night.'],
  [NAME, 'was caught in', NAME, "'s explosion."],
  [NAME, 'was voted out.'],
  [NAME, 'was killed in the night.'],
  [NAME, 'survived the vote.'],
  [NAME, 'is silenced and cannot speak or vote today.'],
  ['The Raven marked', NAME],
  ['A guardian angel saved', NAME],
  [NAME, 'is the Prince that was Promised and survives the vote!'],
  [NAME, 'is Prince Naman and survives the vote!'],
  [NAME, 'is Prince and survives the vote!'],
  [NAME, 'was killed by the Cutthroat.'],
  [NAME, 'was taken by the Hunter.'],
  [NAME, 'died of a broken heart.'],
  [NAME, 'the Tanner wins.'],
  [NAME, 'the Angel wins.'],
  [NAME, "was taken by the Vishvegas's wheel."],
  [NAME, "was taken by the Roulette's wheel."],
  [NAME, 'died for saying "Mason".'],
  [NAME, 'was the Village Drunk and died for talking.'],
  [NAME, "died from the Shovdog Millionaire's rusty sword."],
  [NAME, "died from the Knight with the Rusty Sword's rusty sword."],
];

// Every narrator fragment clip the templates need.
export const NARRATOR_FRAGMENTS = [...new Set(
  NAME_TEMPLATES.flat().filter(Boolean))];

const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Parse a dynamic sentence into playback parts:
// [{ fragment: 'was voted out.' } | { name: 'Binil' }, …]
// Returns null when no template matches (caller falls back).
export function parseNameSentence(text) {
  const sentence = String(text).replace(/\s+/g, ' ').trim();
  for (const template of NAME_TEMPLATES) {
    const pattern = '^' + template.map((part, i) => {
      const piece = part === NAME ? '(.+?)' : escapeRe(part);
      // Possessive fragment attaches directly: "Binil's explosion."
      return i === 0 || (part && part.startsWith("'")) ? piece : ' ' + piece;
    }).join('') + (template.at(-1) === NAME ? '\\.?$' : '$');
    const match = sentence.match(new RegExp(pattern));
    if (!match) continue;
    let nameIndex = 1;
    const parts = template.map((part, i) => part === NAME
      ? { name: match[nameIndex++].trim(),
          position: i === 0 ? 'initial'
            : i === template.length - 1 ? 'final' : 'medial' }
      : { fragment: part });
    if (parts.some(p => p.name !== undefined && !p.name)) continue;
    return parts;
  }
  return null;
}
