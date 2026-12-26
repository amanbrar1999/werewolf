import { useState } from 'react';
import { CardFace, Notice } from './primitives.jsx';
import { isSingle, sideKind, sideLabel, winCondition, captionFor } from '../lib/roles.js';

export function OwnHand({ g }) {
  const { S } = g;
  // Privacy cover: hide cards + private notices from nearby eyes.
  // Hidden by default on every load/refresh (supersedes the old
  // sessionStorage-persisted toggle): the player taps the eye to reveal,
  // and any reload — or remount, e.g. returning from the Leader tab —
  // covers the hand again.
  const [hidden, setHidden] = useState(true);
  const toggleHidden = () => setHidden(h => !h);
  const nameOf = id => S.players.find(p => p.id === id)?.name;
  const masonNames = (S.me.masons || []).map(id => nameOf(id) || 'Mason');
  const charmedNotice = S.me.charmed && S.me.allegiance !== 'piedpiper';
  const loverName = S.me.lover ? nameOf(S.me.lover) || 'your lover' : '';
  const wolfNames = (S.me.wolves || []).map(id => nameOf(id) || 'Werewolf');
  const packNames = S.me.allegiance === 'werewolf'
    ? S.players.filter(p => p.wolf && p.id !== S.me.id).map(p => p.name) : [];
  const readings = S.me.readings || [];
  return (
    <section className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Your hand</p><h2 className="panel-title">Keep these close.</h2>
          <p>Your cards start hidden on every load. Tap “Show my card” when it is safe to look; other players can only see their own.</p></div>
        <span className="count-pill">{S.me.alive ? 'In play' : 'Eliminated'}</span>
      </div>
      <button className="button full hand-toggle" aria-pressed={hidden}
        onClick={toggleHidden}>
        {hidden ? '👁 Show my card' : '🙈 Hide my card'}</button>
      {hidden ? (
        <div className="hand-cover">
          <p>🙈</p>
          <p>Your card is hidden.</p>
          <p className="footnote">Tap “👁 Show my card” above when it is safe to look. It hides again on every refresh.</p>
        </div>
      ) : <>
      {isSingle(S) ? (
        // Unified role card: the power names the role, the allegiance
        // gives the side color and win condition. A sleeping wolf's
        // masked allegiance renders the plain Villager card; an Alpha
        // conversion (power gone, allegiance flipped) renders the
        // Werewolf card; a turned Cursed keeps the Cursed name on the
        // werewolf side; a Vyshnanator copy shows the copied role with
        // the copy noted in the caption and the banner below.
        <div className="hand hand-single">
          <div><p className="hand-label">Your role card</p>
            <CardFace g={g} id={S.me.power || S.me.allegiance}
              kind={sideKind(S.me.allegiance)}
              typeLabel={`ROLE · ${sideLabel(S.me.allegiance).toUpperCase()}`}
              caption={`${S.me.vyshnanated && S.me.vyshnanated !== 'none' && S.me.power !== 'vyshnanator'
                ? `Copied power (${g.roleName('vyshnanator')}). ` : ''}${
                captionFor(S.me.power || S.me.allegiance)} ${winCondition(S.me.allegiance)}`}
              shake={S.phase === 'reveal'} /></div>
        </div>
      ) : (
      <div className="hand">
        <div><p className="hand-label">Allegiance card</p>
          <CardFace g={g} id={S.me.allegiance} shake={S.phase === 'reveal'} /></div>
        {S.me.power ? (
          <div><p className="hand-label">Power card</p>
            <CardFace g={g} id={S.me.power} shake={S.phase === 'reveal'} /></div>
        ) : null}
      </div>
      )}
      {S.me.power === 'vyshnanator' && S.me.vyshnanated && S.me.vyshnanated !== 'none' ? (
        <Notice icon="🪞" style={{ marginTop: 12 }}>
          You copied the <strong>{g.roleName(S.me.vyshnanated)}</strong> power.
          It is dormant tonight and wakes on the second night — from then on
          you act with it when {g.roleName('vyshnanator')} is called.</Notice>
      ) : null}
      {masonNames.length ? (
        <Notice icon="◈" style={{ marginTop: 12 }}>
          Your fellow Mason{masonNames.length === 1 ? ' is' : 's are'} {masonNames.join(', ')}.</Notice>
      ) : null}
      {S.me.power === 'guardianangel' ? (
        <Notice icon="🪽" style={{ marginTop: 12 }}>
          {S.me.guardianWardId
            ? <>Your ward is <strong>{nameOf(S.me.guardianWardId) || 'someone'}</strong>.{' '}
                {S.me.guardianHealUsed
                  ? 'Your heal has been spent saving them once.'
                  : 'Your one automatic heal will negate their first death, whatever the cause.'}{' '}
                If they are alive at the end, you additionally win — even if you die.</>
            : 'You have no ward to guard in this game.'}
        </Notice>
      ) : null}
      {S.me.power === 'shyamster' ? (
        <Notice icon="🎭" style={{ marginTop: 12 }}>
          {S.me.tannerId
            ? <>The Tanner is <strong>{nameOf(S.me.tannerId) || 'someone'}</strong>. Steer the village
                away from hanging them — but never explicitly reveal who they are, or the Tanner wins immediately.</>
            : 'There is no Tanner in this game.'}
        </Notice>
      ) : null}
      {charmedNotice ? (
        <Notice icon="🎵" style={{ marginTop: 12 }}>
          {S.me.charmCount > 1
            ? <>You have been charmed <strong>again</strong> by the Pied Piper — charmed {S.me.charmCount} times
                {S.me.lastCharmNight ? `, most recently on Night ${S.me.lastCharmNight}` : ''}.
                If everyone living is charmed, the Piper wins.</>
            : 'You have been charmed by the Pied Piper. If everyone living is charmed, the Piper wins.'}</Notice>
      ) : null}
      {S.me.silverBulletCount > 0 ? (
        <Notice icon="✦" style={{ marginTop: 12 }}>
          You hold {S.me.silverBulletCount === 1 ? 'a silver bullet' : `${S.me.silverBulletCount} silver bullets`}.
          From tonight on, when the silver bullet holder is called last, you may shoot one player or hold.
          If you die holding it, it is lost.</Notice>
      ) : null}
      {loverName ? (
        <Notice icon="💘" style={{ marginTop: 12 }}>
          You and <strong>{loverName}</strong> are lovers. If one of you dies, the other dies too.
          Survive together to the end to win together.</Notice>
      ) : null}
      {wolfNames.length ? (
        <Notice icon="🐺" style={{ marginTop: 12 }}>
          The werewolf{wolfNames.length === 1 ? ' is' : 'ves are'} {wolfNames.join(', ')}.
          They don’t know you’re the Minion — help them win.</Notice>
      ) : null}
      {S.me.allegiance === 'werewolf' ? (
        <Notice icon="🐺" style={{ marginTop: 12 }}>
          {packNames.length ? `Your pack: ${packNames.join(', ')}.` : 'You are the only awake werewolf.'}
          {Number(S.settings.sleepingWolves || 0) > 0
            ? ' Sleeping wolves wake one per night — you will not see them (and might even target one) until they wake.'
            : ''}</Notice>
      ) : null}
      {S.me.power === 'medium' && (S.me.mediumMessages || []).length ? (
        <div className="reading-list" aria-label="Signals from the dead">
          <p className="hand-label" style={{ margin: 0 }}>Signals from the dead</p>
          {S.me.mediumMessages.map((message, i) => (
            <div className="reading-row" key={i}>
              <strong>Night {Number(message.night)} · {message.fromName}</strong>
              {message.gesture}{message.targetName ? ` toward ${message.targetName}` : ''}</div>
          ))}
        </div>
      ) : null}
      {readings.length ? (
        <div className="reading-list" aria-label="Your private role readings">
          <p className="hand-label" style={{ margin: 0 }}>Your private readings</p>
          {readings.map((reading, i) => (
            <div className="reading-row" key={i}>
              <strong>{g.roleName(reading.power)} · Night {Number(reading.night)}</strong>
              {g.vanillaText(reading.text)}</div>
          ))}
        </div>
      ) : null}
    </>}
    </section>
  );
}
