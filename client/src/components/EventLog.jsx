export function EventLog({ g }) {
  const { S } = g;
  return (
    <section className="panel">
      <div className="panel-head"><div>
        <p className="eyebrow">From the village</p><h3 className="panel-title">Night &amp; day</h3></div></div>
      {S.log.length ? (
        <div className="log-list">
          {S.log.map((line, i) => (
            <div className="log-item" key={i}>
              <span className="log-mark">
                {line.startsWith('The Bear growled') || line.startsWith('No Bear growl') ? '🐻' : '✦'}</span>
              <span>{g.vanillaText(line)}</span>
            </div>
          ))}
        </div>
      ) : <div className="empty-state">No events yet.</div>}
    </section>
  );
}

export function PlayByPlay({ g }) {
  const events = g.S.gameSummary?.events || [];
  return (
    <section className="panel">
      <div className="panel-head">
        <div><p className="eyebrow">Everything that happened</p>
          <h3 className="panel-title">Full play-by-play</h3>
          <p>Private actions and votes are revealed now, in the order they happened.</p></div>
        <span className="count-pill">{events.length} events</span>
      </div>
      {events.length ? (
        <div className="play-by-play">
          {events.map((event, index) => (
            <div className={`play-event${event.kind === 'Secret revealed' ? ' secret' : ''}`} key={index}>
              <span className="play-number">{String(index + 1).padStart(2, '0')}</span>
              <span className="play-copy"><span className="play-kind">{event.kind}</span>
                {g.vanillaText(event.text)}</span>
            </div>
          ))}
        </div>
      ) : <div className="empty-state">No play-by-play events were recorded.</div>}
    </section>
  );
}
