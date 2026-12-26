import { roleInfo } from './cards.js';

// Single-role (unified role card) presentation helpers. Internally a
// role is still allegiance + optional power (server/roles.js); these
// helpers fold the pair into the one card the player sees: the power
// names the role, the allegiance gives its side color and win
// condition. Plain roles (no power) are named by their allegiance.

export const isSingle = S => S?.settings?.cardMode === 'single';

// Captions that differ in single-role mode (no extra power cards).
export function captionFor(id) {
  if (id === 'mason')
    return 'A villager. Masons recognize each other on the first night. You cannot claim to be a Mason — saying "Mason" out loud during the day is fatal.';
  if (id === 'piedpiper')
    return 'Each night, charm two players; they learn of it at dawn. If every living player besides you is charmed, you win alone.';
  return roleInfo[id]?.caption || '';
}

// Side of a power role in the lobby builder, mirroring server/roles.js:
// villager-only (and Diseased, never a werewolf) are villager roles,
// werewolf-only are werewolf roles, the rest follow the leader toggle.
export function builderSide(id, roleSides) {
  const info = roleInfo[id];
  if (info?.wolfOnly) return 'werewolf';
  if (info?.villagerOnly || info?.neverWolf) return 'villager';
  return roleSides?.[id] === 'werewolf' ? 'werewolf' : 'villager';
}
export const sideToggleable = id => {
  const info = roleInfo[id];
  return !!info && info.type === 'POWER' && !info.wolfOnly &&
    !info.villagerOnly && !info.neverWolf;
};

// Card color class for a unified role: side colors match the allegiance
// cards (red werewolf, blue villager, beige tanner, purple minion).
export function sideKind(allegiance) {
  return {
    werewolf: 'werewolf', villager: 'villager', mason: 'masons',
    tanner: 'tanner', minion: 'minion', piedpiper: 'piedpiper',
  }[allegiance] || 'villager';
}

export const sideLabel = allegiance => ({
  werewolf: 'Werewolf side', villager: 'Villager side', mason: 'Villager side',
  tanner: 'Tanner', minion: 'Werewolf side', piedpiper: 'Pied Piper',
}[allegiance] || '');

// Win condition line printed on the unified card, under the role's own
// description. Role-specific solo wins (Angel, White Wolf, Guardian
// Angel's extra win) already live in their captions.
export function winCondition(allegiance) {
  return {
    werewolf: 'You are a Werewolf. Win by matching or outnumbering everyone else.',
    villager: 'You are on the village side. Win by eliminating every werewolf.',
    mason: 'You are on the village side. Win by eliminating every werewolf.',
    tanner: 'Win only if the village votes you out.',
    minion: 'You know the werewolves; they don’t know you. Win with the werewolves.',
    piedpiper: 'Win alone when every other living player is charmed.',
  }[allegiance] || '';
}

// One-line role label for lists/summaries: "Seer", "Seer (Werewolf)",
// "Werewolf", "Mason". The side suffix only appears where it is not
// implied by the role name itself (any-side powers on the wolf side,
// and converted/cursed holders whose allegiance flipped).
export function singleRoleLabel(g, allegiance, power) {
  if (!power) return g.roleName(allegiance);
  const name = g.roleName(power);
  if (allegiance === 'werewolf' && !roleInfo[power]?.wolfOnly)
    return `${name} (Werewolf)`;
  if (allegiance === 'tanner') return `${name} (Tanner)`;
  if (allegiance === 'minion') return `${name} (Minion)`;
  if (allegiance === 'mason') return `${name} (Mason)`;
  return name;
}
