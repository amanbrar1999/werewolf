const { randomInt } = require('crypto');
const { recordSecret } = require('./log');
const { living, readsWerewolf, dealSide } = require('./util');

// Add new powers here. nightOrder decides when they wake.
//
// Distractor redirect: handlers resolve a distracted actor's chosen
// target(s) to the Distractor before act() runs and pass
// ctx = { display: [chosenTarget, chosenTarget2], redirected }.
// act() logic always uses the EFFECTIVE target; anything the actor is
// shown (seen/readings) names the CHOSEN target, so the actor is never
// told their action was redirected. Repeat restrictions
// (Bodyguard/Silencer/Distractor) also track the chosen target.
const shown = (ctx, target, index = 0) => ctx?.display?.[index]?.name || target.name;
const chosenId = (ctx, target, index = 0) => ctx?.display?.[index]?.id || target.id;

const POWERS = {
  distractor: {
    // Villager-only. Called FIRST each night — before the werewolves,
    // Cupid, and the Vyshnanator (engine runs this step ahead of the
    // pack; nightOrder 1 is also the lowest in the registry). The
    // distracted player's targeted night action that night affects the
    // Distractor instead (see handlers.js for the generic redirect and
    // its exceptions: pack kill, White Wolf hunt, Cupid's lovers).
    name: 'Distractor', nightOrder: 1, allegiance: 'villager',
    wake: 'Distractor, open your eyes and choose someone to distract.',
    sleep: 'Distractor, close your eyes.',
    reminder: 'Distractor, make your choice.',
    act(room, actor, target, second, ctx) {
      if (!target || target === actor) return false;
      if (chosenId(ctx, target) === actor.lastDistractedId) return false;
      room.distractions = [...(room.distractions || []).filter(d => d.by !== actor.id),
        { by: actor.id, id: target.id }];
      actor.lastDistractedId = chosenId(ctx, target);
      actor.seen = `You distracted ${shown(ctx, target)}. If they use a targeted night action tonight, it will affect you instead.`;
      recordSecret(room, `Night ${room.nightNumber}: Distractor ${actor.name} distracted ${target.name}.`);
      return true;
    },
  },
  seer: {
    name: 'Seer', nightOrder: 20,
    wake: 'Seer, open your eyes and choose someone to check.',
    sleep: 'Seer, close your eyes.',
    reminder: 'Seer, make your choice.',
    act(room, actor, target, second, ctx) {
      if (target === actor) return false;
      actor.seen = `${shown(ctx, target)} is ${readsWerewolf(target, room) ? '' : 'not '}a werewolf.`;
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
  seedhir: {
    // A Seer who checks two players each night and is told both
    // readings — but exactly one of the two is guaranteed incorrect,
    // and the Seedhir does not know which. Same rules as the Seer
    // otherwise: any allegiance may hold it, targets are two distinct
    // living players other than the Seedhir, repeats across nights are
    // allowed, and readings are binary via readsWerewolf (Lycan reads
    // werewolf, Vytlingwolf/Minion/Tanner/Piper/Mason read not — unless
    // the Vytlingwolf was drained that night, when they read werewolf).
    // Checking a Kamikaze Wolf does NOT trigger it — that card names
    // the Seer only.
    name: 'Seedhir', nightOrder: 21,
    wake: 'Seedhir, open your eyes and choose two players to check.',
    sleep: 'Seedhir, close your eyes.',
    reminder: 'Seedhir, make your choice.',
    act(room, actor, first, second, ctx) {
      // A distracted Seedhir's two picks both land on the Distractor:
      // both readings are about the Distractor (exactly one incorrect),
      // shown under the chosen names so the redirect stays secret.
      if (!first || !second || first === actor || second === actor ||
          (first === second && !ctx?.redirected)) return false;
      const targets = [first, second];
      const inverted = randomInt(2);
      const shown = targets.map((target, i) =>
        readsWerewolf(target, room) !== (i === inverted));
      actor.seen = targets.map((target, i) =>
        `${ctx?.display?.[i]?.name || target.name} is ${shown[i] ? '' : 'not '}a werewolf.`).join(' ') +
        ' Exactly one of these readings is incorrect.';
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Seedhir ${actor.name} checked ${first.name} and ${second.name}: ${actor.seen} (the ${targets[inverted].name} reading was the incorrect one.)`);
      return true; // night continues once the Seedhir taps Done
    },
  },
  vyshnanator: {
    // Called every night: night one they copy, and from night two they
    // perform the stolen power's action at this step (Aman, Dec 13 —
    // the copy does NOT act on the copy night). The copied power is
    // dormant until night two begins: actor.power stays 'vyshnanator'
    // through night one and day one (so passive/daytime copies are
    // inactive too), and the engine swaps in the stolen power at the
    // start of night two. The narrator never names the stolen power.
    // The original holder still acts at their own step — both get to
    // act, from night two.
    name: 'Vyshnanator', nightOrder: 6,
    // Same line every night — copy night and stolen-ability nights alike —
    // so the table cannot tell whether they are copying or using the power.
    wake: 'Vyshnanator, choose someone to copy or use your ability.',
    sleep: 'Vyshnanator, close your eyes.',
    reminder: 'Vyshnanator, make your choice.',
    act(room, actor, target, second, ctx) {
      if (!target || target === actor || room.nightNumber !== 1 ||
          actor.vyshnanated) return false;
      let copied = target.power;
      // Copies respect allegiance restrictions: a restricted power will
      // not take hold on the wrong allegiance (copier gets nothing).
      if (copied) {
        const def = POWERS[copied];
        // An asleep wolf copies as a villager: gaining a wolf-only
        // power would tell them what they are before they wake.
        const side = dealSide(actor);
        const eligible = def.allegiance
          ? side === def.allegiance ||
            (def.allegiance === 'villager' && side === 'mason')
          : def.notWerewolf ? side !== 'werewolf' : true;
        if (!eligible) copied = null;
      }
      actor.vyshnanated = copied || 'none';
      actor.isVyshnanator = true;
      // Dormant until night two: do not swap actor.power yet (the
      // engine activates the copy when night two begins; a copied
      // Guardian Angel gets their ward then, via assignGuardianWards).
      actor.seen = copied
        ? `You copied ${shown(ctx, target)} and gained the ${POWERS[copied].name} power. It wakes on the second night — you cannot use it tonight.`
        : `${shown(ctx, target)}'s power would not take hold on you. You copied nothing.`;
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
    act(room, actor, target, second, ctx) {
      if (!target || target === actor) return false;
      room.drainedIds = [...new Set([...(room.drainedIds || []), target.id])];
      room.drainedId = room.drainedIds[0];
      // The Vampire learns nothing about what they drained — not the
      // power's name, not even whether there was one (Aman, Dec 13).
      // Identical feedback for every target; the secret play-by-play
      // still records the truth for the end-game reveal.
      const powerName = target.power ? POWERS[target.power]?.name || target.power : null;
      actor.seen = `You drained ${shown(ctx, target)}. Their power will not work tonight.`;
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
      // First night only; a Vyshnanator copy (dormant night one) gets
      // its one shot on night two, overwriting the original lovers.
      if (room.nightNumber !== (actor.isVyshnanator ? 2 : 1)) return false;
      if (!first || !second || first === second) return false;
      // Lovers learn at dawn, not at the Cupid step (Aman, Dec 13):
      // remember when the pair was set (and the pair it replaced, for
      // a copied Cupid) so view.js can hide it until dawn.
      room.prevLovers = room.lovers;
      room.lovers = [first.id, second.id];
      room.loversSetNight = room.nightNumber;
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
    act(room, actor, first, second, ctx) {
      // First night only; a Vyshnanator copy reads on night two instead.
      if (room.nightNumber !== (actor.isVyshnanator ? 2 : 1)) return false;
      // A distracted Soothsayer's two picks both land on the Distractor:
      // the reading compares the Distractor with themselves (always
      // "share"), while the text still names the two chosen players.
      if (!first || !second || first === actor || second === actor ||
          (first === second && !ctx?.redirected)) return false;
      // Binary, like every other detector: werewolf (or Lycan) vs not.
      const group = player => readsWerewolf(player, room) ? 'werewolf' : 'villager';
      actor.seen = `${shown(ctx, first)} and ${shown(ctx, second, 1)} ${group(first) === group(second) ? 'share' : 'do not share'} an allegiance.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Soothsayer ${actor.name} checked ${first.name} and ${second.name}: ${actor.seen}`);
      return true;
    },
  },
  // Internal id stays nightsoothsayer (renamed display: Mentalist, both name modes).
  nightsoothsayer: {
    name: 'Mentalist', nightOrder: 16,
    wake: 'Mentalist, open your eyes and choose two players.',
    sleep: 'Mentalist, close your eyes.',
    reminder: 'Mentalist, make your choice.',
    act(room, actor, first, second, ctx) {
      if (actor.shyamsterUsed) return false;
      if (!first || !second || first === actor || second === actor ||
          (first === second && !ctx?.redirected)) return false;
      actor.shyamsterUsed = true;
      const group = player => readsWerewolf(player, room) ? 'werewolf' : 'villager';
      actor.seen = `${shown(ctx, first)} and ${shown(ctx, second, 1)} ${group(first) === group(second) ? 'share' : 'do not share'} an allegiance.`;
      actor.readings.push({ power: actor.power, night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Mentalist ${actor.name} checked ${first.name} and ${second.name}: ${actor.seen}`);
      return true;
    },
  },
  fox: {
    name: 'Fox', nightOrder: 22,
    wake: 'Fox, open your eyes and choose someone to sniff out.',
    sleep: 'Fox, close your eyes.',
    reminder: 'Fox, make your choice.',
    act(room, actor, target, second, ctx) {
      if (!target || target === actor || actor.foxLost) return false;
      const circle = living(room).sort((a, b) => a.seat - b.seat);
      const index = circle.indexOf(target);
      const trio = [circle[(index - 1 + circle.length) % circle.length], target,
        circle[(index + 1) % circle.length]];
      const found = trio.some(player => readsWerewolf(player, room));
      actor.seen = found
        ? `A werewolf is ${shown(ctx, target)} or sitting beside them.`
        : `No werewolf is ${shown(ctx, target)} or sitting beside them. Your nose goes quiet — the power is spent.`;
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
    act(room, actor, target, second, ctx) {
      if (!target || chosenId(ctx, target) === actor.lastProtectedId) return false;
      room.protectedIds = [...new Set([...(room.protectedIds || []), target.id])];
      room.protectedId = target.id;
      actor.lastProtectedId = chosenId(ctx, target);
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
    act(room, actor, target, second, ctx) {
      if (!target || chosenId(ctx, target) === actor.lastSilencedId) return false;
      room.silences = [...(room.silences || []).filter(s => s.by !== actor.id),
        { by: actor.id, id: target.id }];
      room.silencedId = room.silences[0].id;
      actor.lastSilencedId = chosenId(ctx, target);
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
  alphawolf: {
    // Werewolf-only. No separate night call — the Alpha wakes with the
    // pack and, once per game, privately arms a conversion during the
    // pack step (handlers.js 'alphaConvert'; only the Alpha sees the
    // toggle, the pack just picks a victim as usual). At dawn the
    // victim becomes a werewolf instead of dying: allegiance flips,
    // their old power is gone, they learn at dawn (banner) and wake
    // with the pack from the next night. Bodyguard protection or the
    // Witch's blanket save stops the conversion (power still spent);
    // a Vampire drain on the Alpha that night blocks it and the pack
    // kill lands normally; sick wolves (Diseased) never reach the
    // victim, so the power is kept. See engine.js dawn resolution.
    name: 'Alpha Wolf', passive: true, allegiance: 'werewolf',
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
    // Pun name Prince Naman; vanilla name Prince. Passive, never called
    // at night — wake/sleep lines exist for narrator-clip completeness
    // like other passives (see docs/narrator-clips.md).
    name: 'Prince Naman', nightOrder: 96, passive: true,
    wake: 'Prince Naman, open your eyes.',
    sleep: 'Prince Naman, close your eyes.',
  },
  promisedprince: {
    // Like Prince Naman (vanilla: Prince), but surviving the first vote publicly reveals
    // BOTH the power and the holder's allegiance. Identical to the
    // Prince Naman (nothing public) until that survival. Any allegiance.
    name: 'Prince that was Promised', nightOrder: 95, passive: true,
    wake: 'Prince that was Promised, open your eyes.',
    sleep: 'Prince that was Promised, close your eyes.',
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
  medium: {
    // No act(): the Medium does not choose a target. During this step
    // each dead player may signal a gesture (and optionally point at a
    // living player); the Medium only receives. See handlers.js
    // 'mediumSignal'. The step is called every night the Medium is in
    // setup, alive or dead, with the usual randomized pause.
    name: 'Medium', nightOrder: 45, allegiance: 'villager',
    wake: 'Medium, open your eyes and listen to the dead.',
    sleep: 'Medium, close your eyes.',
    reminder: 'Medium, make your choice.',
  },
  guardianangel: {
    // Passive: the ward is assigned at the deal (or when copied) and the
    // heal triggers automatically on the ward's first death. Wake/sleep
    // lines exist for narrator-clip completeness like other passives;
    // passive powers are never called at night.
    name: 'Guardian Angel', nightOrder: 95, passive: true, allegiance: 'villager',
    wake: 'Guardian Angel, open your eyes and learn who you are guarding.',
    sleep: 'Guardian Angel, close your eyes.',
  },
  silversmith: {
    // Villager-only. Night one only (night two for a Vyshnanator copy,
    // whose stolen power is dormant on the copy night): give one other
    // player a silver bullet. The holder is NOT told that night and
    // cannot shoot until the next night (Aman, Dec 13): the grant is
    // revealed at dawn (view.js gates on givenNight). The bullet step
    // runs last every night (after the Pied Piper): night one silently
    // (guaranteed no-act — no narrator call, sampled pause only), from
    // night two called whether or not a bullet is live or usable.
    name: 'Silversmith', nightOrder: 12, firstNightOnly: true, allegiance: 'villager',
    wake: 'Silversmith, open your eyes and choose someone to receive the silver bullet.',
    sleep: 'Silversmith, close your eyes.',
    reminder: 'Silversmith, make your choice.',
    act(room, actor, target, second, ctx) {
      // First night only; a Vyshnanator copy gives its bullet on night two.
      if (!target || target === actor ||
          room.nightNumber !== (actor.isVyshnanator ? 2 : 1) ||
          actor.silversmithGiven) return false;
      actor.silversmithGiven = true;
      room.silverBullets = [...(room.silverBullets || []),
        { holderId: target.id, byId: actor.id, spent: false,
          givenNight: room.nightNumber }];
      actor.seen = `You gave the silver bullet to ${shown(ctx, target)}. They will learn of it at dawn and may shoot one player from the next night on, or hold it.`;
      actor.readings.push({ power: 'silversmith', night: room.nightNumber, text: actor.seen });
      recordSecret(room, `Night ${room.nightNumber}: Key moment: Silversmith ${actor.name} gave the silver bullet to ${target.name}.`, { key: true });
      return true;
    },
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
  silverbullet: 'Silver bullet holder, make your choice.',
};

// Assign a Guardian Angel a random other villager-side ward (Villager or
// Mason allegiance at assignment time). The Guardian privately knows the
// ward; nobody else learns the pairing until the game ends (or they die
// and spectate). Returns the ward, or null if no eligible ward exists.
function assignGuardianWard(room, guardian) {
  if (guardian.guardianWardId) {
    return room.players.find(p => p.id === guardian.guardianWardId) || null;
  }
  const pool = room.players.filter(p => p !== guardian &&
    ['villager', 'mason'].includes(p.allegiance));
  if (!pool.length) return null;
  const ward = pool[randomInt(pool.length)];
  guardian.guardianWardId = ward.id;
  guardian.guardianHealUsed = false;
  recordSecret(room,
    `Key moment: Guardian Angel ${guardian.name} was assigned to guard ${ward.name}.`,
    { key: true });
  return ward;
}

function assignGuardianWards(room) {
  for (const guardian of room.players.filter(p => p.power === 'guardianangel'))
    assignGuardianWard(room, guardian);
}

// Gestures a dead player may signal to the Medium.
const MEDIUM_GESTURES = ['👉', '👍', '👎', '🐺', '⚠️', '❤️', '🤷'];

module.exports = { POWERS, STEP_REMINDERS, MEDIUM_GESTURES, assignGuardianWard, assignGuardianWards };
