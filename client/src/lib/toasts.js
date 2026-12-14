// deaths, and dawn news.
export function diffToasts(prev, next, toast) {
  if (!prev || prev.code !== next.code) return;
  const name = id => next.players.find(p => p.id === id)?.name || 'Someone';
  const readings = next.me.readings || [];
  if (readings.length > (prev.me.readings || []).length)
    toast('🔮', readings[readings.length - 1].text);
  const charmCount = next.me.charmCount || (next.me.charmed ? 1 : 0);
  const prevCharmCount = prev.me.charmCount || (prev.me.charmed ? 1 : 0);
  if (charmCount > prevCharmCount)
    toast('🎵', prevCharmCount
      ? `You have been charmed AGAIN by the Pied Piper (charmed ${charmCount} times).`
      : 'You have been charmed by the Pied Piper.');
  if ((next.me.silverBulletCount || 0) > (prev.me.silverBulletCount || 0))
    toast('✦', 'You received a silver bullet. Tonight, when the holder is called last, you may shoot one player, or hold it.');
  if (next.me.silenced && !prev.me.silenced)
    toast('⊘', 'You are silenced today — no speaking, voting, or daytime powers.');
  if (next.ravenMark === next.me.id && prev.ravenMark !== next.me.id)
    toast('🐦‍⬛', 'The Raven marked you. Votes against you count double today.');
  if ((next.me.mediumSignalSeq || 0) > (prev.me.mediumSignalSeq || 0)) {
    const messages = next.me.mediumMessages || [];
    const latest = messages[messages.length - 1];
    if (latest) toast('👻', `${latest.fromName} signaled ${latest.gesture}${latest.targetName ? ` toward ${latest.targetName}` : ''}.`);
  }
  if (next.me.guardianWardId && !prev.me.guardianWardId)
    toast('🪽', `Your ward is ${name(next.me.guardianWardId)}. Your heal negates their first death; keep them alive to additionally win.`);
  if ((next.me.guardianSavedCount || 0) > (prev.me.guardianSavedCount || 0))
    toast('🪽', 'A guardian angel saved you from death.');
  if (next.me.guardianHealUsed && !prev.me.guardianHealUsed)
    toast('🪽', 'Your Guardian Angel heal was spent saving your ward.');
  if (next.me.lover && !prev.me.lover)
    toast('💘', `You and ${name(next.me.lover)} are lovers.`);
  if ((next.me.masons || []).length && !(prev.me.masons || []).length)
    toast('◈', `Your fellow Mason is ${next.me.masons.map(name).join(', ')}.`);
  for (const x of next.nominations || [])
    if (x.target === next.me.id &&
        !(prev.nominations || []).some(y => y.by === x.by && y.target === x.target))
      toast('⚠', `${name(x.by)} nominated you.`);
  if (next.nomination?.target === next.me.id && prev.nomination?.target !== next.me.id)
    toast('⚖', 'Your nomination was seconded — defend yourself. The leader opens the vote.');
  if (prev.me.alive && !next.me.alive)
    toast('💀', 'You died. You can now see all information in the spectator tab.');
  // Multiset diff: a repeated identical line (second dawn, same news)
  // still toasts. A line that is an edited version of a previous line
  // (same text with a chunk inserted — e.g. the death story spliced
  // into the vote-result entry after it first appeared) is the same
  // notification, not a new one: it already toasted in its first form.
  const isInsertionEdit = (before, after) => {
    if (after.length <= before.length) return false;
    let prefix = 0;
    while (prefix < before.length && before[prefix] === after[prefix]) prefix++;
    let suffix = 0;
    while (suffix < before.length - prefix &&
        before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
    return prefix + suffix >= before.length;
  };
  const prevLines = (prev.log || []).map(e => e.text ?? e);
  const prevCounts = {};
  for (const line of prevLines) prevCounts[line] = (prevCounts[line] || 0) + 1;
  const editedFrom = [];
  const newLog = (next.log || []).map(e => e.text ?? e).filter(line => {
    if (prevCounts[line]) { prevCounts[line]--; return false; }
    const from = prevLines.findIndex((before, i) =>
      !editedFrom.includes(i) && isInsertionEdit(before, line));
    if (from >= 0) { editedFrom.push(from); return false; }
    return true;
  });
  for (const line of newLog.slice(0, 3)) {
    if (/killed|died|voted out|silenced|Raven marked|Bear growl|Prince|guardian angel saved/.test(line))
      toast('✦', line);
  }
}
