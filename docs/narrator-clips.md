# Narrator voice clips

Fixed narrator lines play pre-generated mp3 clips in an older Black
Southern designed voice (style-inspired, not an impersonation of any
real person). Dynamic sentences with player names fall back to device
text-to-speech, sentence by sentence (`client/src/lib/narrator.js`).

- Clips: packed base64 in `client/public/narrator-clips.json`
  (~1.4MB; copied to `public/` by the Vite build; commit both).
  Packed because the GitHub connector cannot push binary files.
- Manifest: `client/src/lib/narratorClips.js` maps exact line text to
  file. Covers every power wake/sleep line in pun and vanilla name
  modes, wolves/Masons/Pied Piper steps, night-falls, Hunter prompt,
  dawn segments, win announcements, and the night-step reminder lines
  spoken every 30s while a step is still open (`reminder` in
  `server/powers.js` + `STEP_REMINDERS`; `REMINDER_MS` overrides),
  and the "Awaiting votes." prefix of the vote-stall reminder (the
  outstanding-ballot count sentence is device TTS, like daytime kill
  announcements with player names).
- Playback never governs game timing: the server's randomized step
  pauses advance the night, and the same clip plays for living or dead
  role holders.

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

Then add the line → file entry to `narratorClips.js`, run
`npm run build`, and commit `client/` + `public/`. The e2e client
suite asserts every power wake/sleep line (both name modes) has a clip
in the pack.
