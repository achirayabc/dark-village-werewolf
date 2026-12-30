const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const rooms = new Map();

const MIN_PLAYERS = 3;
const MAX_PLAYERS = 20;

app.use(express.static('public'));
app.get('/api/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

const makeCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();
const makeToken = () => crypto.randomBytes(24).toString('hex');

function publicRoom(room) {
  return {
    code: room.code,
    phase: room.phase,
    players: room.players.map(p => ({
      id: p.id,
      name: p.name,
      alive: p.alive,
      isHost: p.isHost,
      ready: p.ready,
      connected: p.connected,
      ...(room.phase === 'result' ? { role: p.role || null } : {})
    })),
    minPlayers: MIN_PLAYERS,
    maxPlayers: room.maxPlayers,
    result: room.result
  };
}

function sendRoom(room) {
  io.to(room.code).emit('room:update', publicRoom(room));
  for (const p of room.players) {
    if (p.connected) {
      io.to(p.id).emit('player:private', {
        role: p.role || null,
        alive: p.alive,
        isHost: p.isHost
      });
    }
  }
}

function assignRoles(room) {
  const players = room.players.filter(p => !p.isHost);
  const count = players.length;
  if (count < MIN_PLAYERS || count > room.maxPlayers) return false;

  const wolfCount = Math.max(1, Math.floor((count - 1) / 3));
  const roles = [...Array(wolfCount).fill('Werewolf'), 'Seer'];
  if (count >= 4) roles.push('Mute');
  if (count >= 6) roles.push('Guardian');
  while (roles.length < count) roles.push('Villager');
  if (roles.length !== count) return false;

  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }

  players.forEach((player, index) => {
    player.alive = true;
    player.ready = true;
    player.role = roles[index];
  });
  room.players.filter(p => p.isHost).forEach(host => {
    host.role = null;
    host.ready = false;
    host.alive = true;
  });
  console.log(`เนเธเธเธเธ—เธเธฒเธ—เธชเธณเน€เธฃเนเธ: ${count} เธเธ`);
  return true;
}

function winner(room) {
  const alive = room.players.filter(p => p.alive && !p.isHost);
  const wolves = alive.filter(p => p.role === 'Werewolf').length;
  const others = alive.length - wolves;
  if (wolves === 0) return 'Villagers';
  if (wolves >= others) return 'Werewolves';
  return null;
}

function findPlayer(socket) {
  for (const room of rooms.values()) {
    const player = room.players.find(p => p.id === socket.id);
    if (player) return { room, player };
  }
  return {};
}

function hostOnly(socket, room) {
  return !!room && room.players.some(p => p.id === socket.id && p.isHost);
}

function voteStatus(room) {
  const total = room.players.filter(p => p.alive && !p.isHost).length;
  const count = Object.keys(room.votes).filter(id => {
    const player = room.players.find(p => p.id === id);
    return player && player.alive && !player.isHost;
  }).length;
  io.to(room.code).emit('vote:status', { count, total });
}

io.on('connection', socket => {
  socket.on('room:create', ({ name, maxPlayers }, cb = () => {}) => {
    maxPlayers = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Number(maxPlayers) || 7));
    let code;
    do { code = makeCode(); } while (rooms.has(code));
    const token = makeToken();
    const room = {
      code, maxPlayers, phase: 'lobby',
      players: [{
        id: socket.id,
        resumeToken: token,
        name: String(name || 'Host').trim().slice(0, 20) || 'Host',
        isHost: true, alive: true, ready: false, role: null, connected: true
      }],
      result: null, votes: {}, nightAction: {}
    };
    rooms.set(code, room);
    socket.join(code);
    cb({ ok: true, code, token });
    sendRoom(room);
  });

  socket.on('room:join', ({ code, name }, cb = () => {}) => {
    const room = rooms.get(String(code || '').trim().toUpperCase());
    if (!room) return cb({ ok: false, error: 'เนเธกเนเธเธเธซเนเธญเธเธเธตเน' });
    if (room.phase !== 'lobby') return cb({ ok: false, error: 'เน€เธเธกเน€เธฃเธดเนเธกเนเธเนเธฅเนเธง' });
    const playerCount = room.players.filter(p => !p.isHost).length;
    if (playerCount >= room.maxPlayers) return cb({ ok: false, error: `เธซเนเธญเธเธเธตเนเธฃเธฑเธเธเธนเนเน€เธฅเนเธเนเธ”เนเธชเธนเธเธชเธธเธ” ${room.maxPlayers} เธเธ` });
    const clean = String(name || 'Player').trim().slice(0, 20) || 'Player';
    if (room.players.some(p => p.name.toLowerCase() === clean.toLowerCase())) {
      return cb({ ok: false, error: 'เธเธทเนเธญเธเธตเนเธ–เธนเธเนเธเนเนเธฅเนเธง' });
    }
    const token = makeToken();
    room.players.push({
      id: socket.id, resumeToken: token, name: clean, isHost: false,
      alive: true, ready: false, role: null, connected: true
    });
    socket.join(room.code);
    cb({ ok: true, token, code: room.code });
    sendRoom(room);
  });

  // เนเธเน token เน€เธ”เธดเธกเธเธฅเธฑเธเน€เธเนเธฒเธซเนเธญเธเธซเธฅเธฑเธเธฃเธตเน€เธเธฃเธเธซเธฃเธทเธญ reconnect
  socket.on('room:resume', ({ token }, cb = () => {}) => {
    if (!token) return cb({ ok: false, error: 'เนเธกเนเธเธเธฃเธซเธฑเธชเธเธนเนเน€เธฅเนเธ' });
    let foundRoom;
    let player;
    for (const room of rooms.values()) {
      const found = room.players.find(p => p.resumeToken === token);
      if (found) { foundRoom = room; player = found; break; }
    }
    if (!foundRoom || !player) return cb({ ok: false, error: 'เนเธกเนเธเธเธซเนเธญเธเน€เธ”เธดเธก เธเธฃเธธเธ“เธฒเน€เธเนเธฒเธซเนเธญเธเนเธซเธกเน' });

    const oldId = player.id;
    if (oldId !== socket.id) {
      delete foundRoom.votes[oldId];
      for (const [voterId, targetId] of Object.entries(foundRoom.votes)) {
        if (targetId === oldId) foundRoom.votes[voterId] = socket.id;
      }
    }
    player.id = socket.id;
    player.connected = true;
    socket.join(foundRoom.code);
    cb({ ok: true, code: foundRoom.code, isHost: player.isHost, token });
    sendRoom(foundRoom);
    if (foundRoom.phase === 'vote') voteStatus(foundRoom);
    console.log(`${player.name} reconnected to ${foundRoom.code}`);
  });

  socket.on('host:start', () => {
    const { room } = findPlayer(socket);
    if (!hostOnly(socket, room) || room.phase !== 'lobby') return;
    const count = room.players.filter(p => !p.isHost).length;
    if (count < MIN_PLAYERS || count > room.maxPlayers || !assignRoles(room)) return;
    room.phase = 'roles';
    room.result = null;
    room.votes = {};
    room.nightAction = {};
    sendRoom(room);
  });

  socket.on('host:restart', (_data, cb = () => {}) => {
    const { room } = findPlayer(socket);
    if (!hostOnly(socket, room)) return cb({ ok: false, error: 'เน€เธเธเธฒเธฐ Host เน€เธ—เนเธฒเธเธฑเนเธ' });
    if (room.phase !== 'result') return cb({ ok: false, error: 'เธชเธฒเธกเธฒเธฃเธ–เน€เธฃเธดเนเธกเน€เธเธกเนเธซเธกเนเนเธ”เนเธซเธฅเธฑเธเธเธเน€เธเธกเน€เธ—เนเธฒเธเธฑเนเธ' });
    room.players.forEach(player => {
      player.alive = true;
      player.ready = false;
      player.role = null;
    });
    room.phase = 'lobby';
    room.result = null;
    room.votes = {};
    room.nightAction = {};
    sendRoom(room);
    cb({ ok: true });
    console.log(`Room ${room.code} restarted`);
  });

  socket.on('host:phase', ({ phase }) => {
    const { room } = findPlayer(socket);
    if (!hostOnly(socket, room)) return;
    if (!['night', 'discussion', 'vote', 'result'].includes(phase)) return;
    if (room.phase === 'lobby' || room.phase === 'result') return;
    room.phase = phase;
    room.votes = {};
    room.nightAction = {};
    if (phase === 'result') room.result = winner(room) || 'Host ended the game';
    sendRoom(room);
    if (phase === 'vote') voteStatus(room);
  });

  socket.on('host:eliminate', ({ playerId }) => {
    const { room } = findPlayer(socket);
    if (!hostOnly(socket, room) || !['night', 'vote'].includes(room.phase)) return;
    const target = room.players.find(p => p.id === playerId && p.alive && !p.isHost);
    if (!target) return;
    target.alive = false;
    delete room.votes[target.id];
    for (const [voterId, votedFor] of Object.entries(room.votes)) {
      if (votedFor === target.id) delete room.votes[voterId];
    }
    const w = winner(room);
    if (w) { room.phase = 'result'; room.result = w; }
    sendRoom(room);
    if (room.phase === 'vote') voteStatus(room);
  });

  // targetId เน€เธเนเธ null เธซเธกเธฒเธขเธ–เธถเธเนเธกเนเนเธซเธงเธ•
  socket.on('vote:cast', ({ targetId }, cb = () => {}) => {
    const { room, player: voter } = findPlayer(socket);
    if (!room || room.phase !== 'vote') return cb({ ok: false, error: 'เธเธ“เธฐเธเธตเนเธขเธฑเธเนเธกเนเน€เธเธดเธ”เนเธซเธงเธ•' });
    if (!voter || !voter.alive || voter.isHost) return cb({ ok: false, error: 'เธเธธเธ“เนเธกเนเธกเธตเธชเธดเธ—เธเธดเนเนเธซเธงเธ•' });
    if (targetId !== null) {
      const target = room.players.find(p => p.id === targetId && p.alive && !p.isHost);
      if (!target) return cb({ ok: false, error: 'เนเธกเนเธเธเธเธนเนเน€เธฅเนเธเธ—เธตเนเน€เธฅเธทเธญเธ' });
      if (target.id === voter.id) return cb({ ok: false, error: 'เนเธกเนเธชเธฒเธกเธฒเธฃเธ–เนเธซเธงเธ•เธ•เธฑเธงเน€เธญเธเนเธ”เน' });
    }
    room.votes[socket.id] = targetId;
    voteStatus(room);
    cb({ ok: true });
  });

  socket.on('host:resolve-vote', (_data, cb = () => {}) => {
    const { room } = findPlayer(socket);
    if (!hostOnly(socket, room)) return cb({ ok: false, error: 'เน€เธเธเธฒเธฐ Host เน€เธ—เนเธฒเธเธฑเนเธ' });
    if (room.phase !== 'vote') return cb({ ok: false, error: 'เธเธ“เธฐเธเธตเนเนเธกเนเนเธ”เนเธญเธขเธนเนเนเธเธเนเธงเธเนเธซเธงเธ•' });
    const tally = {};
    Object.entries(room.votes).forEach(([voterId, targetId]) => {
      if (targetId === null) return; // เนเธกเนเธเธฑเธเธเธฐเนเธเธเนเธกเนเนเธซเธงเธ•
      const voter = room.players.find(p => p.id === voterId && p.alive && !p.isHost);
      const target = room.players.find(p => p.id === targetId && p.alive && !p.isHost);
      if (voter && target) tally[targetId] = (tally[targetId] || 0) + 1;
    });
    const sorted = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    let eliminated = null;
    if (sorted.length > 0 && (!sorted[1] || sorted[0][1] > sorted[1][1])) {
      const target = room.players.find(p => p.id === sorted[0][0] && p.alive && !p.isHost);
      if (target) { target.alive = false; eliminated = target.name; }
    }
    room.votes = {};
    const w = winner(room);
    if (w) { room.phase = 'result'; room.result = w; }
    else room.phase = 'discussion';
    sendRoom(room);
    io.to(room.code).emit('vote:resolved', {
      eliminated,
      tie: !eliminated && sorted.length > 0,
      noVotes: sorted.length === 0
    });
    cb({ ok: true, eliminated, winner: w });
    console.log(eliminated ? `Vote eliminated: ${eliminated}` : 'Vote resolved: nobody eliminated');
  });

  socket.on('room:qr', async (_data, cb = () => {}) => {
    const { room } = findPlayer(socket);
    if (!hostOnly(socket, room)) return cb({ ok: false, error: 'เน€เธเธเธฒเธฐ Host เน€เธ—เนเธฒเธเธฑเนเธ' });
    const baseUrl = (process.env.PUBLIC_URL || 'http://localhost:3000').replace(/\/$/, '');
    const url = `${baseUrl}?room=${room.code}`;
    try {
      cb({ ok: true, dataUrl: await QRCode.toDataURL(url, {
        width: 320, margin: 2,
        color: { dark: '#17151d', light: '#ffffff' }
      }), url });
    } catch (error) {
      cb({ ok: false, error: error.message });
    }
  });

  socket.on('disconnect', () => {
    const { room, player } = findPlayer(socket);
    if (!room || !player) return;
    player.connected = false;
    // เน€เธเนเธเธซเนเธญเธเนเธฅเธฐ player เนเธงเน เน€เธเธทเนเธญเนเธซเนเธเธฅเธฑเธเน€เธเนเธฒเธกเธฒเธ”เนเธงเธข resumeToken เนเธ”เน
    delete room.votes[socket.id];
    sendRoom(room);
    if (room.phase === 'vote') voteStatus(room);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Dark Village running on http://localhost:${port}`));