import { useState } from 'react';
import { act } from '../../lib/socket.js';
import { isCopyHolderWaiting } from '../../lib/nightStep.js';
import { ActionChoice, Choice, Notice, Panel, SeenPanel, TwoChoice } from '../primitives.jsx';

// Every night step panel: pack, each active power, Pied Piper.
export function NightActions({ g, alive, others, findName }) {
  const { S } = g;
  const { me } = S;
  // At the Vyshnanator step, the Vyshnanator performs the stolen power's
  // action (from night two — the copy is dormant on the copy night, so
  // me.power is still 'vyshnanator' then and the Copy-complete panel
  // below shows); the original holder acts later at their own step.
  const step = S.step === 'vyshnanator' && me.vyshnanated && me.power !== 'vyshnanator' && !me.drained
    ? me.power : S.step;
  const powerPick = id => act('power', { target: id });
    // Copy holder at the original holder's step: not the actor (they
    // already acted at the Vyshnanator step) — sleeping panel, never
    // the original holder's panel/ack. Medium copy excepted (signals).
    if (isCopyHolderWaiting(me, S.step)) {
      return (
        <Panel eyebrow="Night · listen for your cue" title="The village is sleeping.">
          <Notice icon="☾">{S.nightNumber > 1 ? 'You already used your copied power tonight.' : 'Your copied power wakes on the second night.'}
            Leave your phone face-up and listen for the next cue.</Notice>
        </Panel>
      );
    }
    if (step === 'masons' && me.allegiance === 'mason') {
      const partnerNames = (me.masons || []).map(findName);
      return (
        <Panel eyebrow="Masons awake · first night" title="You know each other now.">
          <div className="end-banner">
            <p style={{ margin: 0, color: 'var(--cream)' }}>
              Your fellow Mason is <strong>{partnerNames[0] || 'the other Mason'}</strong>.
              Remember this for the rest of the game.</p>
          </div>
          <p className="footnote">The leader will close this night step shortly.</p>
        </Panel>
      );
    }
    if (step === 'wolves' && me.allegiance === 'werewolf' &&
        S.nightNumber === 1 && S.settings.firstNightKill === false) {
      const pack = S.players.filter(p => p.wolf && p.id !== me.id).map(p => p.name).join(', ') || 'just you';
      return (
        <Panel eyebrow="Werewolves awake · first night" title="Recognize your pack."
          lede={`There is no kill on the first night. Your pack: ${pack}. Tap ready when you know them — the night continues once every awake werewolf is ready.`}>
          <div className="actions">
            {me.wolfReady
              ? <Notice icon="✓">Ready. Waiting for the rest of the pack.</Notice>
              : <button className="button primary full" onClick={() => act('wolfReady')}>
                  I know my pack — ready</button>}
          </div>
          <WolfChat g={g} />
        </Panel>
      );
    }
    if (step === 'wolves' && me.allegiance === 'werewolf') {
      const targets = alive.filter(p => p.id !== me.id);
      const pickers = S.players.filter(p => p.wolf && p.pick);
      const selected = pickers.length ? S.players.find(p => p.id === pickers[0].pick)?.id : null;
      return (
        <Panel eyebrow="Werewolves awake" title="Agree on a target."
          lede={`Every awake werewolf must choose the same victim. Your picks are visible to the pack only.${Number(S.settings.sleepingWolves || 0) > 0 ? ' Sleeping wolves are not shown and do not pick until they wake.' : ''}`}>
          {pickers.length ? (
            <Notice icon="✦" style={{ marginBottom: 15 }}>
              {pickers.map(p => `${p.name} chose ${findName(p.pick)}`).join(' · ')}</Notice>
          ) : null}
          <div className="choice-grid">
            {targets.map(player => (
              <Choice key={player.id} player={player}
                glyph={player.id === selected ? '✓' : '✦'}
                selected={player.id === selected} mark=""
                note={`${pickers.filter(p => p.pick === player.id).length} pack picks`}
                onClick={() => act('pick', { target: player.id })} />
            ))}
          </div>
          {me.power === 'alphawolf' ? (
            me.alphaUsed
              ? <Notice icon="🐺" style={{ marginTop: 15 }}>Alpha Wolf: your conversion is spent.</Notice>
              : (
                <div className="actions" style={{ marginTop: 15 }}>
                  <button className={`button full${me.alphaArmed ? ' danger' : ''}`}
                    aria-pressed={Boolean(me.alphaArmed)}
                    onClick={() => act('alphaConvert', { value: !me.alphaArmed })}>
                    {me.alphaArmed
                      ? '🐺 Conversion armed — tonight’s victim turns instead of dying (tap to disarm)'
                      : '🐺 Alpha Wolf: convert tonight’s victim instead of killing (once per game)'}
                  </button>
                  <p className="footnote">Only you see this toggle. Protection (Bodyguard / Witch save) stops the conversion and still spends it; if you are drained tonight it fails and the kill lands.</p>
                </div>
              )
          ) : null}
          <WolfChat g={g} />
        </Panel>
      );
    }
    if (S.step === 'vyshnanator' && me.vyshnanated &&
        (me.power === 'vyshnanator' || !['distractor','vishvampire','seer','whitewolf','fox','raven','cupid','soothsayer','nightsoothsayer','witch','bodyguard','silencer','silversmith','medium','seedhir'].includes(me.power))) {
      // Copied a passive power (or nothing): nothing to do at this step.
      return <SeenPanel g={g} eyebrow={g.roleName('vyshnanator')} title="Copy complete." seen={me.seen} />;
    }
    if (step === 'vyshnanator' && me.power === 'vyshnanator' && S.nightNumber > 1) {
      return <SeenPanel g={g} eyebrow={g.roleName('vyshnanator')} title="Nothing to copy." seen={me.seen} />;
    }
    if (step === 'vyshnanator' && me.power === 'vyshnanator') {
      return (
        <Panel eyebrow={`${g.roleName('vyshnanator')} · first night`} title="Choose someone to copy."
          lede="You gain a copy of their power card for the rest of the game — but it only wakes on the second night, so you will not act with it tonight. If they have none, you get nothing.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    // Drained check must precede every power panel below — including
    // Distractor/Vampire, whose panels used to render first. A copied
    // Vampire acts at the Vyshnanator step (order 6) before the
    // original Vampire's step (order 7), so the original can arrive
    // at their own step already drained: they must get this panel
    // (with its Close-your-eyes path), not a choice grid whose taps
    // the server rejects, which stalled the night (Dec 26, 2026).
    if (me.drained && (step === me.power || step === 'vyshnanator') && !me.powerActed) {
      return (
        <Panel eyebrow="Drained" title="Your power fails tonight."
          lede="Something fed on you in the dark. Rest until dawn.">
          <div className="actions">
            <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
          </div>
        </Panel>
      );
    }
    if (step === 'distractor' && me.power === 'distractor') {
      const legal = others.filter(p => p.id !== me.lastDistracted);
      return (
        <Panel eyebrow="Distractor awake · first each night" title="Choose someone to distract."
          lede="If they use a targeted night action tonight, it affects you instead — and they won't be told. Never the same person two nights in a row. The wolf pack kill, the White Wolf hunt, and Cupid's lovers cannot be distracted.">
          <div className="choice-grid">
            {others.map(player => player.id === me.lastDistracted
              ? <Choice key={player.id} player={player} glyph="🎭" disabled mark=""
                  note="distracted last night" />
              : <ActionChoice key={player.id} player={player} onPick={powerPick} />)}
          </div>
          {!legal.length ? (
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>
                No one new to distract — close your eyes</button>
            </div>
          ) : null}
        </Panel>
      );
    }
    if (step === 'vishvampire' && me.power === 'vishvampire') {
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow="Vampire" title="Drained." seen={me.seen} />;
      return (
        <Panel eyebrow="Vampire awake" title="Choose someone to drain."
          lede="Their power will not work tonight. You won't learn what it was.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'silversmith' && me.power === 'silversmith') {
      const copiedSmith = S.step === 'vyshnanator';
      if (me.powerActed || me.silversmithGiven)
        return <SeenPanel g={g} eyebrow={copiedSmith ? 'Silversmith · second night' : 'Silversmith · first night'} title="The bullet is given." seen={me.seen} />;
      return (
        <Panel eyebrow={copiedSmith ? 'Silversmith · second night' : 'Silversmith · first night'} title="Choose who receives the silver bullet."
          lede="Another player — not yourself. They will learn of it at dawn and may shoot one player from tomorrow night on, called last after the Pied Piper, or hold the bullet. If they die holding it, it is lost.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'silverbullet' && me.silverBulletCount > 0) {
      if (me.drained) {
        return (
          <Panel eyebrow="Silver bullet · drained" title="Your hand will not obey tonight."
            lede="Something fed on you in the dark. The bullet stays unspent.">
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
            </div>
          </Panel>
        );
      }
      return (
        <Panel eyebrow="Silver bullet holder awake" title="Shoot, or hold?"
          lede="One shot, ever. The village will only learn that someone was killed in the night — not who fired. Or hold the bullet for a later night.">
          <div className="choice-grid">
            {others.map(p => (
              <Choice key={p.id} player={p} glyph="✦"
                onClick={() => act('silverbullet', { target: p.id })} />
            ))}
          </div>
          <div className="actions">
            <button className="button full" onClick={() => act('done')}>Hold the bullet tonight</button>
          </div>
        </Panel>
      );
    }
    if (step === 'seer' && me.power === 'seer') {
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow="Seer’s vision" title="The answer is yours." seen={me.seen} />;
      return (
        <Panel eyebrow="Seer awake" title="Choose one to inspect."
          lede="The card will tell you only whether this player is a werewolf.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'seedhir' && me.power === 'seedhir') {
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow={`${g.roleName('seedhir')}’s vision`}
          title="Two readings — one is wrong." seen={me.seen} />;
      if (others.length < 2) {
        return (
          <Panel eyebrow={`${g.roleName('seedhir')} awake`} title="Too few players remain."
            lede="You need two other living players to check, and the village is nearly empty. No reading tonight.">
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
            </div>
          </Panel>
        );
      }
      return <TwoChoice g={g} eyebrow={`${g.roleName('seedhir')} awake`}
        title="Choose two people to check."
        lede="You’ll be told whether each is a werewolf — but exactly one of the two readings is incorrect, and you won’t know which."
        pool={others} glyph="👁" secondTitle="Choose the second person."
        firstLabel="First choice:" changeLabel="Change first choice" />;
    }
    // Odd nights the White Wolf is not called at all (guaranteed
    // no-act; silent sampled pause server-side) — no panel. A copy
    // holder at the Vyshnanator step still gets the panel + ack.
    if (step === 'whitewolf' && me.power === 'whitewolf' &&
        !(S.step === 'whitewolf' && S.nightNumber % 2 === 1)) {
      if (S.nightNumber % 2 === 1 || me.powerActed) {
        return (
          <Panel eyebrow="White Wolf"
            title={me.powerActed ? 'The pack is thinner tonight.' : 'Not tonight.'}
            lede={me.powerActed
              ? 'Your chosen werewolf will not see dawn.'
              : 'You may hunt your own pack every second night.'}>
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
            </div>
          </Panel>
        );
      }
      const pack = alive.filter(p => p.wolf && p.id !== me.id);
      return (
        <Panel eyebrow="White Wolf awake" title="Hunt your own pack?"
          lede="Choose a werewolf to kill tonight, or spare them. Win alone as the last player standing.">
          <div className="choice-grid">
            {pack.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
          <div className="actions">
            <button className="button full" onClick={() => act('done')}>Spare them tonight</button>
          </div>
        </Panel>
      );
    }
    if (step === 'fox' && me.power === 'fox') {
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow="Fox’s nose" title="The scent is yours." seen={me.seen} />;
      if (me.foxLost) {
        return (
          <Panel eyebrow="Fox asleep" title="Your nose has gone quiet."
            lede="The power is spent. Rest until dawn.">
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
            </div>
          </Panel>
        );
      }
      return (
        <Panel eyebrow="Fox awake" title="Choose one to sniff out."
          lede="You’ll learn whether this player or either living neighbor is a werewolf. If none of them is, your power is spent.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'raven' && me.power === 'raven') {
      return (
        <Panel eyebrow="Raven awake" title="Choose one to mark."
          lede="Votes against them count double tomorrow, and the village will know they were marked.">
          <div className="choice-grid">
            {others.map(p => <ActionChoice key={p.id} player={p} onPick={powerPick} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'medium' && me.power === 'medium') {
      const tonight = (me.mediumMessages || []).filter(m => m.night === S.nightNumber);
      const copied = S.step === 'vyshnanator';
      return (
        <Panel eyebrow="Medium awake" title="Listen to the dead."
          lede={copied
            ? 'You copied the Medium. Tonight, during the Medium step, the dead may signal you — watch your hand for their gestures. You cannot reply.'
            : 'Each dead player may signal one gesture and point at a living player. Signals appear here live, with their names. You cannot reply.'}>
          {tonight.length ? (
            <div className="reading-list" aria-label="Tonight's signals from the dead">
              {tonight.map((message, i) => (
                <div className="reading-row" key={i}>
                  <strong>{message.fromName}</strong>
                  {message.gesture}{message.targetName ? ` toward ${message.targetName}` : ''}</div>
              ))}
            </div>
          ) : <Notice icon="👻">{copied ? 'No signals yet tonight.' : 'No signals yet — the dead are deciding.'}</Notice>}
          <div className="actions">
            {me.vyshnanated && !copied
              ? <p className="footnote">The step closes on its own.</p>
              : <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>}
          </div>
        </Panel>
      );
    }
    if (step === 'piedpiper' && me.allegiance === 'piedpiper') {
      return <TwoChoice g={g} eyebrow="Pied Piper awake" title="Choose two to charm."
        lede="Charmed players learn at dawn, not tonight — re-charming someone tells them at dawn they were charmed again. Charm every living player to win alone."
        pool={others} glyph="🎵" firstLabel="First:" changeLabel="Change first" />;
    }
    if (step === 'cupid' && me.power === 'cupid') {
      return <TwoChoice g={g} eyebrow={S.step === 'vyshnanator' ? 'Cupid · second night' : 'Cupid · first night'} title="Choose two lovers."
        lede={`${S.step === 'vyshnanator' ? 'Your copied Cupid power wakes tonight; your lovers replace any pair chosen on the first night. ' : ''}They learn who each other are at dawn. If one lover dies, the other dies too. If they are the last two standing, they win together — whatever their allegiances. You may choose yourself.`}
        pool={alive} glyph="💘" secondTitle="Choose the second lover." firstLabel="First lover:" changeLabel="Change first lover"
        noteFor={p => (p.id === me.id ? 'yourself' : '')} />;
    }
    if (step === 'nightsoothsayer' && me.power === 'nightsoothsayer' &&
        me.shyamsterUsed && !me.powerActed) {
      return (
        <Panel eyebrow="Mentalist · power spent" title="Your one reading is done."
          lede="Rest until dawn.">
          <div className="actions">
            <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
          </div>
        </Panel>
      );
    }
    if ((step === 'soothsayer' && me.power === 'soothsayer') ||
        (step === 'nightsoothsayer' && me.power === 'nightsoothsayer')) {
      const eyebrow = me.power === 'nightsoothsayer'
        ? 'Mentalist · once, any night'
        : S.step === 'vyshnanator' ? 'Soothsayer · second night' : 'Soothsayer · first night';
      if (me.powerActed)
        return <SeenPanel g={g} eyebrow={eyebrow} title="Your reading is clear." seen={me.seen} />;
      return <TwoChoice g={g} eyebrow={eyebrow} title="Choose two people."
        lede={`You’ll learn if they share a side: werewolf or not werewolf. Tanner, Minion, and Pied Piper count as not werewolf.${me.power === 'nightsoothsayer' ? ' You can only do this once — or wait for a later night.' : ''}`}
        pool={others} glyph="✦" secondTitle="Choose the second person." firstLabel="First choice:" changeLabel="Change first choice"
        extra={me.power === 'nightsoothsayer' ? (
          <div className="actions">
            <button className="button full" onClick={() => act('done')}>Wait for a later night</button>
          </div>
        ) : null} />;
    }
    if (step === 'witch' && me.power === 'witch') {
      if (me.witchUsed) {
        return (
          <Panel eyebrow="Witch · potion spent" title="Close your eyes.">
            <div className="actions">
              <button className="button primary full" onClick={() => act('done')}>Close your eyes</button>
            </div>
          </Panel>
        );
      }
      return (
        <Panel eyebrow="Witch · once per game" title="Use one potion or wait."
          lede="Kill one player, save everyone who would die tonight, or keep your potion for another night.">
          <h3>Kill a player</h3>
          <div className="choice-grid">
            {others.map(player => (
              <Choice key={player.id} player={player}
                onClick={() => act('witch', { value: 'kill', target: player.id })} />
            ))}
          </div>
          <div className="actions">
            <button className="button danger" onClick={() => act('witch', { value: 'save' })}>
              Save everyone from tonight’s deaths</button>
            <button className="button" onClick={() => act('done')}>Keep my potion</button>
          </div>
        </Panel>
      );
    }
    if (step === 'bodyguard' && me.power === 'bodyguard') {
      return (
        <Panel eyebrow="Bodyguard · nightly" title="Choose someone to protect."
          lede="If the werewolves pick them tonight, they survive the night. You may protect yourself, but not the same person two nights in a row.">
          <div className="choice-grid">
            {alive.map(player => player.id === me.lastProtected
              ? <Choice key={player.id} player={player} glyph="🛡" disabled mark=""
                  note="protected last night" />
              : <ActionChoice key={player.id} player={player} onPick={powerPick}
                  note={player.id === me.id ? 'yourself' : ''} />)}
          </div>
        </Panel>
      );
    }
    if (step === 'silencer' && me.power === 'silencer') {
      return (
        <Panel eyebrow="Silencer · nightly" title="Choose someone to silence."
          lede="They cannot speak, nominate, second, or vote during the coming day. You may silence yourself, but not the same person two nights in a row — or silence no one.">
          <div className="choice-grid">
            {alive.map(player => player.id === me.lastSilenced
              ? <Choice key={player.id} player={player} glyph="⊘" disabled mark=""
                  note="silenced last night" />
              : <ActionChoice key={player.id} player={player} onPick={powerPick}
                  note={player.id === me.id ? 'yourself' : ''} />)}
          </div>
          <div className="actions">
            <button className="button full" onClick={() => act('done')}>Silence no one tonight</button>
          </div>
        </Panel>
      );
    }
    return (
      <Panel eyebrow="Night · listen for your cue" title="The village is sleeping.">
        <Notice icon="☾">Leave your phone face-up and listen to the party leader’s prompts.
          The night will move on its own.</Notice>
      </Panel>
    );
}

const MEDIUM_GESTURES = ['👉', '👍', '👎', '🐺', '⚠️', '❤️', '🤷'];

// Shown to dead players only, and only while the Medium step is open.
export function MediumDeadPanel({ g, alive }) {
  const { S } = g;
  const submitted = S.me.mediumSubmission;
  const [gesture, setGesture] = useState(submitted?.gesture || null);
  const [targetId, setTargetId] = useState(submitted?.targetId || null);
  return (
    <Panel eyebrow="Medium · the dead may speak" title="Signal the Medium."
      lede="Pick one gesture, and optionally point at a living player. The Medium sees your name with your signal. You may revise it until the step ends.">
      <div className="choice-grid" role="group" aria-label="Choose a gesture">
        {MEDIUM_GESTURES.map(option => (
          <button key={option} type="button"
            className={`choice${gesture === option ? ' selected' : ''}`}
            aria-pressed={gesture === option}
            onClick={() => setGesture(option)}>
            <span className="choice-name" style={{ fontSize: 26 }}>{option}</span>
          </button>
        ))}
      </div>
      <h3>Point at a living player (optional)</h3>
      <div className="choice-grid">
        {alive.map(player => (
          <Choice key={player.id} player={player} glyph="👉"
            selected={targetId === player.id}
            mark={targetId === player.id ? '✓' : ''}
            onClick={() => setTargetId(targetId === player.id ? null : player.id)} />
        ))}
      </div>
      {submitted ? (
        <Notice icon="👻" style={{ marginTop: 12 }}>
          Signal sent: {submitted.gesture}
          {submitted.targetName ? ` toward ${submitted.targetName}` : ''}.
          Send again to revise it.</Notice>
      ) : null}
      <div className="actions">
        <button className="button primary full" disabled={!gesture}
          onClick={() => act('mediumSignal', { value: gesture, target: targetId || undefined })}>
          {submitted ? 'Update my signal' : 'Send my signal'}</button>
      </div>
    </Panel>
  );
}

const WOLF_EMOJIS = ['🐺','👉','👍','👎','⚠️','❤️','🤷','👀','🤫','💀','🌕','🔥'];

// Pack-only emoji chat, shown only while the werewolf step is open.
// The server enforces emoji-only; the picker covers the common cases
// and the input allows any emoji from the phone keyboard.
export function WolfChat({ g }) {
  const messages = g.S.me.wolfChat || [];
  const [draft, setDraft] = useState('');
  const send = text => {
    const value = (text ?? draft).trim();
    if (!value) return;
    act('wolfChat', { value });
    setDraft('');
  };
  return (
    <div className="wolf-chat">
      <h3>Pack chat · emoji only</h3>
      {messages.length ? (
        <div className="wolf-chat-list" aria-label="Pack chat messages">
          {messages.map((m, i) => (
            <div className="wolf-chat-row" key={i}>
              <strong>{m.fromName}</strong><span>{m.text}</span>
            </div>
          ))}
        </div>
      ) : <p className="footnote">Only living werewolves see this. Coordinate in emoji.</p>}
      <div className="wolf-chat-picker" role="group" aria-label="Quick emoji">
        {WOLF_EMOJIS.map(e => (
          <button key={e} type="button" className="wolf-chat-emoji"
            aria-label={`Send ${e}`} onClick={() => send(e)}>{e}</button>
        ))}
      </div>
      <div className="wolf-chat-send">
        <input className="input" value={draft} maxLength={32}
          placeholder="Emoji only…" aria-label="Emoji message"
          onChange={e => setDraft(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') send(); }} />
        <button type="button" className="button primary" disabled={!draft.trim()}
          onClick={() => send()}>Send</button>
      </div>
    </div>
  );
}
