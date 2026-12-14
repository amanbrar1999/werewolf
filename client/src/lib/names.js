import { roleInfo } from './cards.js';

// Friend-group pun names and their vanilla equivalents, toggled in setup.
export const VANILLA_NAMES = {
  seedhir: 'Double Seer',
  distractor: 'Distractor',
  vyshnanator: 'Copycat', terrorist: 'Bomb',
  binibro: 'Roulette', binillionaire: 'Billionaire', shyamster: 'Tanner-Knower',
  vytlingwolf: "Wolf in Sheep's Clothing",
  knight: 'Knight with the Rusty Sword', villageidiot: 'Village Idiot',
  medium: 'Medium',
  guardianangel: 'Guardian Angel',
  prince: 'Prince',
  alphawolf: 'Alpha Wolf',
};
export const PUN_TEXT = [
  [/Seedhir/g, 'Double Seer'],
  [/Vyshnanator/g, 'Copycat'],
  [/Terrorist/g, 'Bomb'], [/Vishvegas/g, 'Roulette'], [/Binillionaire/g, 'Billionaire'],
  [/Shyamster/g, 'Tanner-Knower'], [/Vampire/g, 'Vampire'],
  [/Vytlingwolf/g, "Wolf in Sheep's Clothing"],
  [/Shovdog Millionaire/g, 'Knight with the Rusty Sword'], [/King Vraj/g, 'Village Idiot'],
  [/Prince Naman/g, 'Prince'],
];

export function roleNameFor(vanilla, id) {
  return (vanilla && VANILLA_NAMES[id]) || roleInfo[id]?.name || id;
}
export function applyVanillaText(text) {
  return PUN_TEXT.reduce((out, [pattern, replacement]) =>
    out.replace(pattern, replacement), String(text));
}
export function vanillaTextFor(vanilla, text) {
  if (!vanilla || !text) return text;
  return applyVanillaText(text);
}
