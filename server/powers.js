const { recordSecret } = require('./log');
const { living, readsWerewolf } = require('./util');

// Add new powers here. nightOrder decides when they wake.
const POWERS = {
  seer: {
    name: 'Seer', nightOrder: 20,
    wake: 'Seer, open your eyes and choose someone to check.',
    sleep: 'Seer, close your eyes.',
    reminder: 'Seer, make your choice.',
    act(room, actor, target) {
      if (target === actor) return false;
      actor.seen = `${target.name} is ${readsWerewolf(target) ? '' : 'not '}a werewolf.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Seer ${actor.name} checked ${target.name}: ${actor.seen}`);
      if (target.allegiance === 'werewolf' && target.power === 'kamikazewolf') {
        // message:false — dawn gets ONE explicit key-moment line naming
        // the interaction instead of two generic night-kill lines.
        room.nightDeaths.push(
          { id: target.id, cause: 'Kamikaze Wolf', message: false },
          { id: actor.id, cause: 'Kamikaze Wolf', message: false },
        );
        room.kamikazeTrigger = { seerId: actor.id, kamikazeId: target.id };
        recordSecret(room, `Night ${room.nightNumber}: Key moment: Seer ${actor.name} checked ${target.name}, the Kamikaze Wolf — the trigger marks both of them to die.`, { key: true });
      }
      return true; // night continues once the Seer taps Done
    },
  },
  vyshnanator: {
    // Called every night: night one they copy, then at this same step
    // (and every later night) they perform the stolen power's action.
    // The narrator never names the stolen power. The original holder
    // still acts at their own step — both get to act.
    name: 'Vyshnanator', nightOrder: 6,
    // Same line every night — copy night and stolen-ability nights alike —
    // so the table cannot tell whether they are copying or using the power.
    wake: 'Vyshnanator, choose someone to copy or use your ability.',
    sleep: 'Vyshnanator, close your eyes.',
    reminder: 'Vyshnanator, make your choice.',
    act(room, actor, target) {
      if (!target || target === actor || room.nightNumber !== 1) return false;
      let copied = target.power;
      // Copies respect allegiance restrictions: a restricted power will
      // not take hold on the wrong allegiance (copier gets nothing).
      if (copied) {
        const def = POWERS[copied];
        const eligible = def.allegiance
          ? actor.allegiance === def.allegiance ||
            (def.allegiance === 'villager' && actor.allegiance === 'mason')
          : def.notWerewolf ? actor.allegiance !== 'werewolf' : true;
        if (!eligible) copied = null;
      }
      actor.vyshnanated = copied || 'none';
      actor.isVyshnanator = true;
      if (copied) actor.power = copied;
      actor.seen = copied
        ? `You copied ${target.name} and gained their power. Check your hand.`
        : `${target.name}'s power would not take hold on you. You copied nothing.`;
      actor.readings.push({ power: 'vyshnanator', night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Key moment: Vyshnanator ${actor.name} copied ${target.name}${copied ? ` and gained ${copied}` : ', who had no power'}.`, { key: true });
      return true;
    },
  },
  terrorist: {
    name: 'Terrorist', nightOrder: 90, passive: true,
    wake: 'Terrorist, open your eyes.', sleep: 'Terrorist, close your eyes.',
  },
  binibro: {
    name: 'Vishvegas', nightOrder: 91, passive: true,
    wake: 'Vishvegas, open your eyes.', sleep: 'Vishvegas, close your eyes.',
  },
  vishvampire: {
    name: 'Vampire', nightOrder: 7,
    wake: 'Vampire, open your eyes and choose someone to drain.',
    sleep: 'Vampire, close your eyes.',
    reminder: 'Vampire, make your choice.',
    act(room, actor, target) {
      if (!target || target === actor) return false;
      room.drainedIds = [...new Set([...(room.drainedIds || []), target.id])];
      room.drainedId = room.drainedIds[0];
      const powerName = target.power ? POWERS[target.power]?.name || target.power : null;
      actor.seen = powerName
        ? `You drained ${target.name}. Their power is ${powerName} — it will not work tonight.`
        : `You drained ${target.name}. They have no power card.`;
      actor.readings.push({ power: 'vishvampire', night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Vampire ${actor.name} drained ${target.name}${powerName ? ` (${powerName}, blocked tonight)` : ' (no power)'}.`);
      return true;
    },
  },
  vytlingwolf: {
    name: 'Vytlingwolf', nightOrder: 92, passive: true, allegiance: 'werewolf',
    wake: 'Vytlingwolf, open your eyes.', sleep: 'Vytlingwolf, close your eyes.',
  },
  binillionaire: {
    name: 'Binillionaire', nightOrder: 93, passive: true,
    wake: 'Binillionaire, open your eyes.', sleep: 'Binillionaire, close your eyes.',
  },
  shyamster: {
    name: 'Shyamster', nightOrder: 94, passive: true, allegiance: 'villager',
    wake: 'Shyamster, open your eyes.', sleep: 'Shyamster, close your eyes.',
  },
  cupid: {
    name: 'Cupid', nightOrder: 5, firstNightOnly: true,
    wake: 'Cupid, open your eyes and choose two lovers.',
    sleep: 'Cupid, close your eyes.',
    reminder: 'Cupid, make your choice.',
    act(room, actor, first, second) {
      if (!first || !second || first === second) return false;
      room.lovers = [first.id, second.id];
      recordSecret(room, `Night ${room.nightNumber}: Key moment: Cupid ${actor.name} made ${first.name} and ${second.name} lovers.`, { key: true });
      return true;
    },
  },
  whitewolf: {
    name: 'White Wolf', nightOrder: 8, allegiance: 'werewolf',
    wake: 'White Wolf, open your eyes.',
    sleep: 'White Wolf, close your eyes.',
    reminder: 'White Wolf, make your choice.',
    act(room, actor, target) {
      if (room.nightNumber % 2 !== 0 || !target || target === actor ||
        target.allegiance !== 'werewolf') return false;
      room.nightDeaths.push({ id: target.id, cause: 'White Wolf' });
      recordSecret(room, `Night ${room.nightNumber}: Key moment: White Wolf ${actor.name} killed fellow werewolf ${target.name}.`, { key: true });
      return true;
    },
  },
  soothsayer: {
    name: 'Soothsayer', nightOrder: 15, firstNightOnly: true,
    wake: 'Soothsayer, open your eyes and choose two players.',
    sleep: 'Soothsayer, close your eyes.',
    reminder: 'Soothsayer, make your choice.',
    act(room, actor, first, second) {
      if (!first || !second || first === actor || second === actor || first === second) return false;
      // Binary, like every other detector: werewolf (or Lycan) vs not.
      const group = player => readsWerewolf(player) ? 'werewolf' : 'villager';
      actor.seen = `${first.name} and ${second.name} ${group(first) === group(second) ? 'share' : 'do not share'} an allegiance.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Soothsayer ${actor.name} checked ${first.name} and ${second.name}: ${actor.seen}`);
      return true;
    },
  },
  nightsoothsayer: {
    name: 'Night Soothsayer', nightOrder: 16,
    wake: 'Night Soothsayer, open your eyes and choose two players.',
    sleep: 'Night Soothsayer, close your eyes.',
    reminder: 'Night Soothsayer, make your choice.',
    act(room, actor, first, second) {
      if (actor.shyamsterUsed) return false;
      if (!first || !second || first === actor || second === actor || first === second) return false;
      actor.shyamsterUsed = true;
      const group = player => readsWerewolf(player) ? 'werewolf' : 'villager';
      actor.seen = `${first.name} and ${second.name} ${group(first) === group(second) ? 'share' : 'do not share'} an allegiance.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Night Soothsayer ${actor.name} checked ${first.name} and ${second.name}: ${actor.seen}`);
      return true;
    },
  },
  fox: {
    name: 'Fox', nightOrder: 22,
    wake: 'Fox, open your eyes and choose someone to sniff out.',
    sleep: 'Fox, close your eyes.',
    reminder: 'Fox, make your choice.',
    act(room, actor, target) {
      if (!target || target === actor || actor.foxLost) return false;
      const circle = living(room).sort((a, b) => a.seat - b.seat);
      const index = circle.indexOf(target);
      const trio = [circle[(index - 1 + circle.length) % circle.length], target,
        circle[(index + 1) % circle.length]];
      const found = trio.some(readsWerewolf);
      actor.seen = found
        ? `A werewolf is ${target.name} or sitting beside them.`
        : `No werewolf is ${target.name} or sitting beside them. Your nose goes quiet — the power is spent.`;
      if (!found) actor.foxLost = true;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Fox ${actor.name} sniffed ${target.name}: ${actor.seen}`);
      return true;
    },
  },
  bodyguard: {
    name: 'Bodyguard', nightOrder: 25,
    wake: 'Bodyguard, open your eyes and choose someone to protect.',
    sleep: 'Bodyguard, close your eyes.',
    reminder: 'Bodyguard, make your choice.',
    act(room, actor, target) {
      if (!target || target.id === actor.lastProtectedId) return false;
      room.protectedIds = [...new Set([...(room.protectedIds || []), target.id])];
      room.protectedId = target.id;
      actor.lastProtectedId = target.id;
      room.lastProtectedId = target.id;
      recordSecret(room, `Night ${room.nightNumber}: Bodyguard ${actor.name} protected ${target.name} from the werewolves.`);
      return true;
    },
  },
  witch: {
    name: 'Witch', nightOrder: 30,
    wake: 'Witch, open your eyes. You may kill one player, save the village, or keep your potion.',
    sleep: 'Witch, close your eyes.',
    reminder: 'Witch, make your choice.',
  },
  silencer: {
    name: 'Silencer', nightOrder: 40,
    wake: 'Silencer, open your eyes and choose someone to silence.',
    sleep: 'Silencer, close your eyes.',
    reminder: 'Silencer, make your choice.',
    act(room, actor, target) {
      if (!target || target.id === actor.lastSilencedId) return false;
      room.silences = [...(room.silences || []).filter(s => s.by !== actor.id),
        { by: actor.id, id: target.id }];
      room.silencedId = room.silences[0].id;
      actor.lastSilencedId = target.id;
      room.lastSilencedId = target.id;
      recordSecret(room, `Night ${room.nightNumber}: Silencer ${actor.name} silenced ${target.name} for the day.`);
      return true;
    },
  },
  hunter: {
    name: 'Hunter', passive: true,
  },
  cutthroat: {
    name: 'Cutthroat', passive: true,
  },
  toughgirl: {
    name: 'Tough Girl', passive: true,
  },
  kamikazewolf: {
    name: 'Kamikaze Wolf', passive: true, allegiance: 'werewolf',
  },
  bear: {
    name: 'Bear', nightOrder: 100, passive: true,
  },
  knight: {
    name: 'Shovdog Millionaire', passive: true,
  },
  villageidiot: {
    name: 'King Vraj', passive: true,
  },
  pacifist: {
    name: 'Pacifist', passive: true,
  },
  lycan: {
    name: 'Lycan', passive: true, allegiance: 'villager',
  },
  prince: {
    name: 'Prince', passive: true,
  },
  diseased: {
    name: 'Diseased', passive: true, notWerewolf: true,
  },
  angel: {
    name: 'Angel', passive: true,
  },
  raven: {
    name: 'Raven', nightOrder: 35,
    wake: 'Raven, open your eyes and choose someone to mark.',
    sleep: 'Raven, close your eyes.',
    reminder: 'Raven, make your choice.',
    act(room, actor, target) {
      if (!target || target === actor) return false;
      room.ravenMarks = [...new Set([...(room.ravenMarks || []), target.id])];
      room.ravenMark = target.id;
      recordSecret(room, `Night ${room.nightNumber}: Raven ${actor.name} marked ${target.name}.`);
      return true;
    },
  },
  cursed: {
    name: 'Cursed', passive: true, allegiance: 'villager',
  },
  villagedrunk: {
    // Passive, villager-only (Masons eligible, like the other villager-only
    // powers). No night call. During the day the Drunk may only gesture and
    // make noises; if the party leader reports that they talked
    // (handlers.js 'drunkTalked'), they die the following night.
    name: 'Village Drunk', passive: true, allegiance: 'villager',
  },
};

// Reminder lines for night steps that are not powers. The engine speaks
// these (via the usual 'say' broadcast) every REMINDER_MS while the step
// is still open; see engine.js startNightReminder. Masons is an automatic
// step that resolves within the sampled pause, so its reminder normally
// never fires — it exists so the line/clip are ready if that ever changes.
const STEP_REMINDERS = {
  wolves: 'Werewolves, choose a victim.',
  wolvesReady: 'Werewolves, tap ready when you know your pack.',
  masons: 'Masons, recognize each other.',
  piedpiper: 'Pied Piper, choose two players to charm.',
};

module.exports = { POWERS, STEP_REMINDERS };
