import { io } from 'socket.io-client';

// One socket for the whole app; the server pushes per-player state.
export const socket = io();

export function act(type, extra = {}) {
  socket.emit('act', { type, ...extra }, response => {
    if (response) alert(typeof response === 'string' ? response : response.error || 'Something went wrong.');
  });
}
