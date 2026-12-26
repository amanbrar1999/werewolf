# Narrator voice clips

Fixed narrator lines play pre-generated mp3 clips. Four narrator voices
are offered beside the narrator toggle (player header and TV screen):
Southern (the default; an older Black Southern designed voice,
style-inspired, not an impersonation of any real person), an
Indian-accent option (a deep, resonant Indian English male voice,
tts voice `avocado_v2:vd2_r8_rep1k_0681_v068_28k_g5k`, "Cautious
Harbor"), a Chinese-accent option (deep, calm Chinese English male,
tts voice `avocado_v2:vd_c8_zh_cn_615dc010f130`, "Imposing Redwood",
picked Dec 26, 2026 over stronger designed-accent candidates) and a
Jamaican-accent option (warm mid-range Jamaican male, tts voice
`avocado_v2:vd3_vd2_jovial_drum`, "Steady Cliff", picked Dec 26, 2026). The choice is per-device (`localStorage` key
`ww_narrator_voice`) and only the selected voice's pack is fetched.
Dynamic sentences with player names splice a Kokoro-generated name
(on-device TTS, `client/src/lib/kokoroNarrator.js`) between narrator
fragment clips (`client/src/lib/kokoroTemplates.js`) — only the name
is Kokoro (Southern: am_onyx, pitch-matched ~83Hz to the narrator's
~85-95Hz — am_fenrir at ~165Hz was nearly an octave off and
sounded terrible sentence-finally; Indian: bm_lewis ~107Hz vs
~95Hz, the closest available; Chinese ~122Hz and Jamaican ~140Hz
median F0 also use bm_lewis, at 1.08 / 1.12 playback rate toward
their pitch). Name clips are generated in
three prosody variants by sentence position (plain initial,
comma medial, period final), the rest is the narrator voice. Device dictation
is fallback only when the model is not ready or a sentence matches no
template.
Death stories are the exception: they are spoken in pronoun form
("They were walking to Nepal...") as full clips in every voice, so a
story never reverts to device dictation; the announcement before it
names the victim and the public log keeps the name form
(`spokenDeathStory` in `server/deathStories.js`).

- Clips: packed base64 in `client/public/narrator-clips.json`
  (Southern, ~4.6MB), `narrator-clips-indian.json` (~4.3MB),
  `narrator-clips-chinese.json` (~4.8MB) and
  `narrator-clips-jamaican.json` (~5.3MB), with identical clip keys
  (191 clips; copied to `public/` by the Vite build; commit all). Packed because the GitHub connector
  cannot push binary files.
- Manifest: `client/src/lib/narratorClips.js` maps exact line text to
  file. Covers every power wake/sleep line in pun and vanilla name
  modes, wolves/Masons/Pied Piper steps, night-falls, Hunter prompt,
  dawn segments, win announcements, every death story's spoken pronoun form, and the night-step reminder lines
  spoken every 30s while a step is still open (`reminder` in
  `server/powers.js` + `STEP_REMINDERS`; `REMINDER_MS` overrides),
  and the "Awaiting votes." prefix of the vote-stall reminder (the
  outstanding-ballot count sentence is device TTS, like daytime kill
  announcements with player names).
- Playback never governs game timing: the server's randomized step
  pauses advance the night, and the same clip plays for living or dead
  role holders.

Pronunciation: pun names are generated from phonetic spellings so
wake/close/reminder lines match — Vyshnanator is spoken from
"Vyshna-nator" (Southern) / "Vishna-naytor" (Indian, Chinese,
Jamaican), Seedhir wake from "Seed-heer" (all voices) (the manifest keys keep the real line text; only
the TTS input differs). Regenerate all lines for a name together,
never one in isolation, or the pronunciation drifts between them.

## Regenerating / adding a line

```sh
/opt/hatch/bin/tts speak --voice default --speed 110 \
  --output /tmp/raw.mp3 --text-stdin   # line text on stdin
ffmpeg -i /tmp/raw.mp3 -ac 1 -ar 22050 -b:a 48k /tmp/<slug>.mp3
python3 - <<'PY'
import base64, json
pack = json.load(open('client/public/narrator-clips.json'))
pack['<slug>.mp3'] = base64.b64encode(open('/tmp/<slug>.mp3','rb').read()).decode()
json.dump(pack, open('client/public/narrator-clips.json','w'))
PY
```

Then add the line → file entry to `narratorClips.js`, generate the
same line for the other packs (Indian `--voice
avocado_v2:vd2_r8_rep1k_0681_v068_28k_g5k`, Chinese `--voice
avocado_v2:vd_c8_zh_cn_615dc010f130`, Jamaican `--voice
avocado_v2:vd3_vd2_jovial_drum`; all `--speed 110`, same ffmpeg
settings, pack into `narrator-clips-<voice>.json` under the same
filename), run `npm run build`, and commit `client/` + `public/`. The
e2e client suite asserts every power wake/sleep line (both name modes)
has a clip in the pack, and that all voice packs carry exactly the
manifest's clip keys.
