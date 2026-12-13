// deaths, and dawn news.
export function diffToasts(prev, next, toast) {
  if (!prev || prev.code !== next.code) return;
  const name = id => next.players.find(p => p.id === id)?.name || 'Someone';
  const readings = next.me.readings || [];
  if (readings.length > (prev.me.readings || []).length)
    toast('🔮', readings[readings.length - 1].text);
  if (next.me.charmed && !prev.me.charmed)
    toast('🎵', 'You have been charmed by the Pied Piper.');
  if (next.me.silenced && !prev.me.silenced)
    toast('⊘', 'You are silenced today — no speaking or voting.');
  if (next.ravenMark === next.me.id && prev.ravenMark !== next.me.id)
    toast('🐦‍⬛', 'The Raven marked you. Votes against you count double today.');
  if (next.me.lover && !prev.me.lover)
    toast('💘', `You and ${name(next.me.lover)} are lovers.`);
  if ((next.me.masons || []).length && !(prev.me.masons || []).length)
    toast('◈', `Your fellow Mason is ${next.me.masons.map(name).join(', ')}.`);
  if (next.nomination?.target === next.me.id && prev.nomination?.target !== next.me.id)
    toast('⚠', `${name(next.nomination.by)} nominated you.`);
  if (prev.me.alive && !next.me.alive)
    toast('💀', 'You died. You can now see all information in the spectator tab.');
  const newLog = (next.log || []).filter(line => !(prev.log || []).includes(line));
  for (const line of newLog.slice(0, 3)) {
    if (/killed|died|voted out|silenced|Raven marked|Bear growl|Prince/.test(line))
      toast('✦', line);
  }
}
