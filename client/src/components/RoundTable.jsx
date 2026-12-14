import { useRef, useState } from 'react';
import { act } from '../lib/socket.js';

// Round-table seating (Naman + Aman, Dec 13): players around a circle
// in seat order, narrator marker fixed at 12 o'clock. The leader drags
// a player around the circle (touch or mouse) or taps a player then a
// destination seat; both resolve to the existing moveSeat swaps, sent
// one seat at a time toward the target slot. Non-leaders see the same
// table read-only. The seat list below keeps arrow controls as an
// accessible fallback.
export function RoundTable({ g }) {
  const { S } = g;
  const readOnly = !S.me.host;
  const seats = [...S.players].sort((a, b) => a.seat - b.seat);
  const n = seats.length;
  const tableRef = useRef(null);
  const [drag, setDrag] = useState(null); // {id, x, y, slot}
  const [selected, setSelected] = useState(null);

  const slotPos = i => {
    // Half-step offset: no seat sits at 12 o'clock — the narrator does.
    const angle = ((i + 0.5) / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2;
    return { left: `${50 + 42 * Math.cos(angle)}%`, top: `${50 + 42 * Math.sin(angle)}%` };
  };
  const slotAt = (clientX, clientY) => {
    const rect = tableRef.current.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    let angle = Math.atan2(dy, dx) + Math.PI / 2;
    if (angle < 0) angle += Math.PI * 2;
    return Math.floor(angle / (Math.PI * 2) * n) % n;
  };
  const moveTo = (player, slot) => {
    const from = seats.findIndex(p => p.id === player.id);
    const steps = slot - from;
    if (!steps) return;
    for (let i = 0; i < Math.abs(steps); i++)
      act('moveSeat', { target: player.id, value: Math.sign(steps) });
  };

  const onPointerDown = (e, player) => {
    if (readOnly) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: player.id, x: e.clientX, y: e.clientY,
      slot: seats.findIndex(p => p.id === player.id), moved: false });
  };
  const onPointerMove = e => {
    if (!drag) return;
    setDrag({ ...drag, x: e.clientX, y: e.clientY,
      slot: slotAt(e.clientX, e.clientY), moved: true });
  };
  const onPointerUp = (e, player) => {
    if (!drag) return;
    const wasDrag = drag.moved &&
      drag.slot !== seats.findIndex(p => p.id === player.id);
    setDrag(null);
    if (wasDrag) { moveTo(player, drag.slot); setSelected(null); return; }
    // Tap: select, or move the selected player to this seat.
    if (selected && selected !== player.id) {
      const mover = seats.find(p => p.id === selected);
      moveTo(mover, seats.findIndex(p => p.id === player.id));
      setSelected(null);
    } else setSelected(selected === player.id ? null : player.id);
  };

  const leader = S.players[0];
  return (
    <div>
      <div className="round-table" ref={tableRef} role="group"
        aria-label={readOnly ? 'Seat order around the table'
          : 'Drag players around the table to set the seat order'}>
        <div className="round-table-top" aria-hidden="true" />
        <div className="narrator-marker" title="Narrator">
          <span aria-hidden="true">🎙</span> Narrator
          {leader ? <small>{leader.name}</small> : null}
        </div>
        {seats.map((player, i) => {
          const isDrag = drag?.id === player.id;
          const rect = tableRef.current?.getBoundingClientRect();
          const style = isDrag && rect ? {
            left: `${((drag.x - rect.left) / rect.width) * 100}%`,
            top: `${((drag.y - rect.top) / rect.height) * 100}%`,
          } : slotPos(i);
          return (
            <button type="button" key={player.id}
              className={`table-seat${isDrag ? ' dragging' : ''}` +
                `${selected === player.id ? ' selected' : ''}` +
                `${drag && drag.slot === i && drag.id !== player.id ? ' drop-target' : ''}` +
                `${player.id === S.me.id ? ' is-me' : ''}`}
              style={style} disabled={readOnly}
              aria-label={`Seat ${i + 1}: ${player.name}` +
                `${player.id === leader?.id ? ', party leader' : ''}` +
                (readOnly ? '' : '. Drag to move, or tap then tap a destination seat.')}
              onPointerDown={e => onPointerDown(e, player)}
              onPointerMove={onPointerMove}
              onPointerUp={e => onPointerUp(e, player)}>
              <span className="table-seat-num">{i + 1}</span>
              <span className="table-seat-name">{player.name}</span>
              {player.id === leader?.id
                ? <span className="table-seat-leader" aria-hidden="true">★</span> : null}
            </button>
          );
        })}
      </div>
      <p className="footnote">
        {readOnly
          ? 'Seats follow the circle around the table, narrator at the top.'
          : selected
            ? 'Tap a destination seat to move them there, or tap them again to cancel.'
            : 'Drag a player around the table to match your circle — or tap a player, then tap where they sit. Arrows in the list below work too.'}
      </p>
    </div>
  );
}
