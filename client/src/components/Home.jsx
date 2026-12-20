import { useEffect, useRef, useState } from 'react';
import { Shell } from './Shell.jsx';
import { socket } from '../lib/socket.js';
import { ensureAudio } from '../lib/audio.js';

export function Home({ g }) {
  const [createName, setCreateName] = useState(() => sessionStorage.getItem('ww_name') || '');
  const [joinName, setJoinName] = useState(() => sessionStorage.getItem('ww_name') || '');
  const [code, setCode] = useState('');
  const [watchCode, setWatchCode] = useState(() => g.spectateCode || '');
  const [openLobbies, setOpenLobbies] = useState([]);
  const createRef = useRef(null);
  const joinRef = useRef(null);
  const codeRef = useRef(null);
  const watchRef = useRef(null);

  function join(create) {
    const name = (create ? createName : joinName).trim();
    const lobbyCode = create ? '' : code.trim().toUpperCase();
    if (!name) { (create ? createRef : joinRef).current?.focus(); return; }
    if (!create && !lobbyCode) { codeRef.current?.focus(); return; }
    sessionStorage.setItem('ww_name', name);
    ensureAudio();
    if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    socket.emit('join', { name, code: lobbyCode }, response => {
      if (response.error) { alert(response.error); return; }
      sessionStorage.setItem('ww', JSON.stringify(response));
    });
  }
  const enter = create => e => { if (e.key === 'Enter') join(create); };

  // Open lobbies (friends-group convenience): setup-phase tables anyone
  // with the site link can join without the code. Polled while the home
  // screen is up; entries vanish when the game starts or the lobby
  // closes. Code create/join below work exactly as before.
  useEffect(() => {
    let stopped = false;
    const poll = () => socket.emit('listLobbies', list => {
      if (!stopped && Array.isArray(list)) setOpenLobbies(list);
    });
    poll();
    const timer = setInterval(poll, 4000);
    return () => { stopped = true; clearInterval(timer); };
  }, []);

  function joinListed(lobby) {
    const name = (joinName || createName).trim();
    if (!name) { setCode(lobby.code); joinRef.current?.focus(); return; }
    sessionStorage.setItem('ww_name', name);
    ensureAudio();
    if ('speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    socket.emit('join', { name, code: lobby.code }, response => {
      if (response.error) { alert(response.error); return; }
      sessionStorage.setItem('ww', JSON.stringify(response));
    });
  }

  // Public TV view: no name, no seat, no cards — just the lobby code.
  function watch() {
    const lobbyCode = watchCode.trim().toUpperCase();
    if (!lobbyCode) { watchRef.current?.focus(); return; }
    ensureAudio();
    socket.emit('spectate', { code: lobbyCode }, response => {
      if (response.error) alert(response.error);
    });
  }

  return (
    <Shell g={g}>
      <section className="hero"><div className="hero-copy">
        <p className="eyebrow">No narrator needed</p>
        <h1>The village is listening.</h1>
        <p className="lede">Gather around the table. The cards are dealt on your phones, the leader’s device guides the night, and every choice belongs to the village.</p>
      </div></section>
      {g.removedNotice ? (
        <section className="panel removed-notice" role="status">
          <p className="lede">You were removed from that lobby by the party leader.
            You can rejoin below if it was a mistake.</p>
        </section>
      ) : null}
      {openLobbies.length ? (
        <section className="panel open-lobbies">
          <p className="eyebrow">Open lobbies</p><h2>Tables gathering now</h2>
          <p className="lede">Join a table that's still setting up — no code needed.</p>
          <div className="open-lobby-list">
            {openLobbies.map(lobby => (
              <div className="open-lobby-row" key={lobby.code}>
                <span className="player-copy">
                  <span className="player-name">{lobby.host}’s table</span>
                  <span className="player-meta">{lobby.players} {lobby.players === 1 ? 'player' : 'players'} joined</span>
                </span>
                <button className="button primary small" onClick={() => joinListed(lobby)}>
                  Join <span aria-hidden="true">→</span></button>
              </div>
            ))}
          </div>
        </section>
      ) : null}
      <div className="join-grid">
        <section className="panel lobby-card">
          <p className="eyebrow">Start a table</p><h2>Gather the village</h2>
          <p className="lede">Create a lobby and share its four-letter code with everyone at the table.</p>
          <div className="field"><label htmlFor="player-name-create">Your name</label>
            <input className="input" id="player-name-create" maxLength="20" autoComplete="nickname"
              placeholder="What should we call you?" value={createName} ref={createRef}
              onChange={e => setCreateName(e.target.value)} onKeyDown={enter(true)} /></div>
          <button className="button primary full" onClick={() => join(true)}>
            Create a lobby <span aria-hidden="true">↗</span></button>
        </section>
        <section className="panel">
          <p className="eyebrow">Join a table</p><h2>Take your seat</h2>
          <p className="lede">Enter the code shown on the party leader’s screen.</p>
          <div className="field"><label htmlFor="player-name-join">Your name</label>
            <input className="input" id="player-name-join" maxLength="20" autoComplete="nickname"
              placeholder="What should we call you?" value={joinName} ref={joinRef}
              onChange={e => setJoinName(e.target.value)} onKeyDown={enter(false)} /></div>
          <div className="field"><label htmlFor="lobby-code">Lobby code</label>
            <input className="input" id="lobby-code" maxLength="4" autoComplete="off"
              placeholder="e.g. MOON" style={{ textTransform: 'uppercase', letterSpacing: '.18em' }}
              value={code} ref={codeRef}
              onChange={e => setCode(e.target.value)} onKeyDown={enter(false)} /></div>
          <button className="button full" onClick={() => join(false)}>
            Join the lobby <span aria-hidden="true">→</span></button>
          <p className="footnote">Disconnected? Join again with the same name and lobby code to reclaim your seat, even mid-game.</p>
        </section>
      </div>
      <section className="panel watch-card">
        <p className="eyebrow">Watch on TV</p><h2>Put the village on the big screen</h2>
        <p className="lede">Open this on a TV or AirPlay it to one. The spectator screen
          shows only what the whole room knows — phase, seats, nominations, votes and the
          public log. No seat, no cards, and it can join in any phase.
          Tip: bookmark <code>?spectate=CODE</code> on the TV.</p>
        {g.watchError ? <p className="footnote watch-error">{g.watchError}</p> : null}
        <div className="watch-row">
          <div className="field"><label htmlFor="watch-code">Lobby code</label>
            <input className="input" id="watch-code" maxLength="4" autoComplete="off"
              placeholder="e.g. MOON" style={{ textTransform: 'uppercase', letterSpacing: '.18em' }}
              value={watchCode} ref={watchRef}
              onChange={e => setWatchCode(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') watch(); }} /></div>
          <button className="button primary" onClick={watch}>
            📺 Watch on TV <span aria-hidden="true">→</span></button>
        </div>
      </section>
      <p className="footnote">For the best experience, each player should use a separate browser tab or phone.</p>
    </Shell>
  );
}
