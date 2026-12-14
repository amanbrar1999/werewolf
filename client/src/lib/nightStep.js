// Who is acting at a night step, client-side. The Vyshnanator copy
// holder performs the stolen power at the Vyshnanator step; at the
// original holder's own step they are NOT the actor, even though
// me.power now equals the copied power. Without this check the copy
// holder was shown the original holder's panel (e.g. a Seer copy saw
// the real Seer's "Close your eyes" panel, whose button did nothing
// because the server rightly rejects the copy holder at that step).
// The Medium copy is the exception: dead players signal during the
// Medium step and the copy legitimately receives them then.
// The Vyshnanator step itself is never a waiting step for the copy
// holder — they are the actor there. This matters most on the copy
// night: the stolen power is dormant, so me.power is still
// 'vyshnanator' and step === me.power, which used to match here and
// replace the "Copy complete / Close your eyes" panel with the
// button-less sleeping panel, hanging the night forever (Aman
// playtest, Dec 13: copied Cutthroat night one, game hung).
export function isCopyHolderWaiting(me, step) {
  return Boolean(me?.vyshnanated && me.vyshnanated !== 'none' &&
    step === me.power && step !== 'medium' && step !== 'vyshnanator');
}
