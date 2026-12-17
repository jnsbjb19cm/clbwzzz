const activeSockets = new Set();

export function trackSocketConnection(socket) {
  if (socket) activeSockets.add(socket);
}

export function untrackSocketConnection(socket) {
  if (socket) activeSockets.delete(socket);
}

export function disconnectAllSocketConnections() {
  for (const socket of [...activeSockets]) {
    try { socket.disconnect(); } catch { /* ignore */ }
  }
  activeSockets.clear();
}
