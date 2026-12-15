// Persistent status effects, shown prominently OUTSIDE the hidden hand
// (Aman, Dec 13): charmed, silver bullet, lovers, silenced, Raven
// marked, guardian ward, copied power, fellow Mason, drained. These
// must be impossible to forget, so they do not hide behind the card
// privacy cover. Role-knowledge (pack, Minion's wolves, Shyamster's
// Tanner) stays in the hand — it is card information, not a status
// effect on the player. Everything here comes from the player's own
// private view fields (dawn-gated server-side where applicable), so
// showing it leaks nothing to anyone else.
export function StatusBanners({ g }) {
  const { S } = g;
  const me = S.me;
  if (!me.alive || S.phase === 'reveal' || S.phase === 'lobby') return null;
  const nameOf = id => S.players.find(p => p.id === id)?.name;
  const banners = [];
  if (me.wokeNight)
    banners.push({ key: 'woke', icon: '🐺', tone: 'drained',
      title: `You woke up on Night ${me.wokeNight} — you are a werewolf`,
      detail: 'You started the game asleep, believing you were a villager. You wake with the pack each night now and win with the werewolves.' });
  if (me.convertedNight)
    banners.push({ key: 'converted', icon: '🐺', tone: 'drained',
      title: 'You were turned by the Alpha Wolf',
      detail: 'You are a werewolf now — your old power is gone. You wake with the pack each night and win with the werewolves.' });
  if (me.alphaResult)
    banners.push({ key: 'alpha-result', icon: '🐺', tone: 'drained',
      title: {
        converted: `You turned ${me.alphaResult.targetName}`,
        protected: `Conversion blocked — ${me.alphaResult.targetName} was protected`,
        drained: 'Conversion failed — you were drained',
        died: `${me.alphaResult.targetName} died before the conversion could take`,
        sick: 'The pack was too sick to reach the victim',
      }[me.alphaResult.outcome] || 'Alpha Wolf conversion',
      detail: me.alphaResult.outcome === 'sick'
        ? 'Your conversion is not spent — you may arm it another night.'
        : me.alphaResult.outcome === 'converted'
          ? 'They are a werewolf now and wake with the pack from tonight.'
          : 'Your one conversion is spent.' });
  if (me.charmed && me.allegiance !== 'piedpiper')
    banners.push({ key: 'charmed', icon: '🎵', tone: 'piper',
      title: me.charmCount > 1 ? `Charmed ×${me.charmCount}` : 'Charmed',
      detail: 'The Pied Piper has charmed you. If every living player is charmed, the Piper wins alone.' });
  if (me.silverBulletCount > 0)
    banners.push({ key: 'bullet', icon: '✦', tone: 'silver',
      title: me.silverBulletCount === 1 ? 'You hold a silver bullet' : `You hold ${me.silverBulletCount} silver bullets`,
      detail: 'When the holder is called last each night, you may shoot one player or hold. Lost if you die holding it.' });
  if (me.lover)
    banners.push({ key: 'lover', icon: '💘', tone: 'lover',
      title: `Lovers with ${nameOf(me.lover) || 'your lover'}`,
      detail: 'If one of you dies, the other dies too. Last two standing wins together.' });
  if (me.silenced)
    banners.push({ key: 'silenced', icon: '⊘', tone: 'silenced',
      title: 'Silenced today',
      detail: 'No speaking, nominating, seconding, voting, or daytime powers.' });
  if (S.phase !== 'night' && (S.ravenMarks?.includes(me.id) || S.ravenMark === me.id))
    banners.push({ key: 'raven', icon: '🐦‍⬛', tone: 'raven',
      title: 'Raven marked',
      detail: 'Yes votes against you count double today.' });
  if (me.power === 'guardianangel' && me.guardianWardId)
    banners.push({ key: 'ward', icon: '🪽', tone: 'guardian',
      title: `Guarding ${nameOf(me.guardianWardId) || 'your ward'}`,
      detail: me.guardianHealUsed
        ? 'Your heal is spent. If they are alive at the end, you additionally win.'
        : 'Your heal negates their first death. Keep them alive to additionally win.' });
  if (me.vyshnanated && me.vyshnanated !== 'none')
    banners.push({ key: 'copied', icon: '🪞', tone: 'copied',
      title: `Copied: ${g.roleName(me.vyshnanated)}`,
      detail: me.power === 'vyshnanator'
        ? 'Dormant tonight — wakes on the second night.'
        : `You act with it when ${g.roleName('vyshnanator')} is called.` });
  if ((me.masons || []).length)
    banners.push({ key: 'mason', icon: '◈', tone: 'mason',
      title: `Fellow Mason: ${me.masons.map(id => nameOf(id) || 'Mason').join(', ')}`,
      detail: 'Never say the word “Mason” out loud.' });
  // Drained is only bannered at the player's own step — earlier would
  // reveal the Vampire step's timing/result before they try to act.
  if (me.drained && S.phase === 'night' && (S.step === me.power || S.step === 'vyshnanator' || S.step === 'silverbullet'))
    banners.push({ key: 'drained', icon: '🦇', tone: 'drained',
      title: 'Drained tonight',
      detail: 'Your power does not work tonight.' });
  if (!banners.length) return null;
  return (
    <div className="status-banners" aria-label="Your status effects">
      {banners.map(b => (
        <div className={`status-banner tone-${b.tone}`} key={b.key} role="status">
          <span className="status-icon" aria-hidden="true">{b.icon}</span>
          <span className="status-text"><strong>{b.title}</strong>
            <span className="status-detail">{b.detail}</span></span>
        </div>
      ))}
    </div>
  );
}
