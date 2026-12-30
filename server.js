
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

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

const makeCode = () => crypto.randomBytes(3).toString('hex').toUpperCase();

const publicRoom = room => ({
  code: room.code,
  phase: room.phase,
  players: room.players.map(p => ({
    id: p.id,
    name: p.name,
    alive: p.alive,
    isHost: p.isHost,
    ready: p.ready,
    ...(room.phase === 'result' ? { role: p.role || null } : {})
  })),
  minPlayers: MIN_PLAYERS,
  maxPlayers: room.maxPlayers,
  result: room.result
});

function sendRoom(room) {
  io.to(room.code).emit('room:update', publicRoom(room));

  for (const p of room.players) {
    io.to(p.id).emit('player:private', {
      role: p.role || null,
      alive: p.alive,
      isHost: p.isHost
    });
  }
}

// ระบบสุ่มบทบาท รองรับ 3-20 คน
function assignRoles(room) {
  const count = room.players.filter(p => !p.isHost).length;

  if (count < MIN_PLAYERS || count > MAX_PLAYERS) {
    return false;
  }

  const wolves = Math.max(1, Math.floor((count - 1) / 3));

  const roles = [
    ...Array(wolves).fill('Werewolf'),
    'Seer',
    'Mute'
  ];

  if (count >= 6) {
    roles.push('Guardian');
  }

  // หากบทบาทเกินจำนวนคน ให้เอา Mute ออกก่อน
  while (roles.length > count) {
    const index = roles.indexOf('Mute');

    if (index !== -1) {
      roles.splice(index, 1);
    } else {
      roles.pop();
    }
  }

  while (roles.length < count) {
    roles.push('Villager');
  }

  // Fisher-Yates Shuffle
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }

  let i = 0;

  room.players.forEach(p => {
    p.alive = true;
    p.ready = true;
    p.role = p.isHost ? null : roles[i++];
  });

  return true;
}

function winner(room) {
  const alive = room.players.filter(p => p.alive && !p.isHost);

  const wolves = alive.filter(p => p.role === 'Werewolf').length;
  const others = alive.length - wolves;

  if (!wolves) return 'Villagers';
  if (wolves >= others) return 'Werewolves';

  return null;
}

function hostOnly(socket, room) {
  return room && room.players.some(
    p => p.id === socket.id && p.isHost
  );
}

io.on('connection', socket => {

  // สร้างห้อง
  socket.on('room:create', ({ name, maxPlayers }, cb = () => {}) => {
    maxPlayers = Math.max(
      MIN_PLAYERS,
      Math.min(MAX_PLAYERS, Number(maxPlayers) || 7)
    );

    let code;

    do {
      code = makeCode();
    } while (rooms.has(code));

    const room = {
      code,
      maxPlayers,
      phase: 'lobby',
      players: [{
        id: socket.id,
        name: String(name || 'Host').trim().slice(0, 20),
        isHost: true,
        alive: true,
        ready: false,
        role: null,
        connected: true
      }],
      result: null,
      votes: {},
      nightAction: {}
    };

    rooms.set(code, room);
    socket.join(code);

    cb({ ok: true, code });
    sendRoom(room);
  });

  // เข้าร่วมห้อง
  socket.on('room:join', ({ code, name }, cb = () => {}) => {
    const room = rooms.get(String(code || '').toUpperCase());

    if (!room) {
      return cb({ ok: false, error: 'ไม่พบห้องนี้' });
    }

    if (room.phase !== 'lobby') {
      return cb({ ok: false, error: 'เกมเริ่มไปแล้ว' });
    }

    const playerCount = room.players.filter(p => !p.isHost).length;

    if (playerCount >= room.maxPlayers) {
      return cb({
        ok: false,
        error: `ห้องนี้รับผู้เล่นได้สูงสุด ${room.maxPlayers} คน`
      });
    }

    const clean = String(name || 'Player').trim().slice(0, 20) || 'Player';

    if (room.players.some(
      p => p.name.toLowerCase() === clean.toLowerCase()
    )) {
      return cb({ ok: false, error: 'ชื่อนี้ถูกใช้แล้ว' });
    }

    room.players.push({
      id: socket.id,
      name: clean,
      isHost: false,
      alive: true,
      ready: false,
      role: null,
      connected: true
    });

    socket.join(room.code);

    cb({ ok: true });
    sendRoom(room);
  });

  // Host เริ่มเกม
  socket.on('host:start', () => {
    const room = [...rooms.values()].find(
      r => r.players.some(p => p.id === socket.id)
    );

    if (!hostOnly(socket, room)) return;
    if (room.phase !== 'lobby') return;

    const count = room.players.filter(p => !p.isHost).length;

    if (count < MIN_PLAYERS || count > room.maxPlayers) return;

    if (!assignRoles(room)) return;

    room.phase = 'roles';
    room.result = null;
    room.votes = {};
    room.nightAction = {};

    sendRoom(room);
  });

  // Host เปลี่ยนช่วงเกม
  socket.on('host:phase', ({ phase }) => {
    const room = [...rooms.values()].find(
      r => r.players.some(p => p.id === socket.id)
    );

    if (!hostOnly(socket, room)) return;

    if (!['night', 'discussion', 'vote', 'result'].includes(phase)) {
      return;
    }

    if (room.phase === 'lobby') return;

    if (room.phase === 'result') return;

    room.phase = phase;
    room.votes = {};
    room.nightAction = {};

    if (phase === 'result') {
      room.result = winner(room) || 'Host ended the game';
    }

    sendRoom(room);
  });

  // Host กำจัดผู้เล่น
  socket.on('host:eliminate', ({ playerId }) => {
    const room = [...rooms.values()].find(
      r => r.players.some(p => p.id === socket.id)
    );

    if (!hostOnly(socket, room)) return;
    if (!['night', 'vote'].includes(room.phase)) return;

    const target = room.players.find(
      p => p.id === playerId && p.alive && !p.isHost
    );

    if (!target) return;

    target.alive = false;

    const w = winner(room);

    if (w) {
      room.phase = 'result';
      room.result = w;
    }

    sendRoom(room);
  });

  // ผู้เล่นโหวต
  socket.on('vote:cast', ({ targetId }) => {
    const room = [...rooms.values()].find(
      r => r.players.some(p => p.id === socket.id)
    );

    const voter = room?.players.find(p => p.id === socket.id);

    if (!room || room.phase !== 'vote') return;
    if (!voter?.alive || voter.isHost) return;

    if (!room.players.some(
      p => p.id === targetId && p.alive && !p.isHost
    )) return;

    room.votes[socket.id] = targetId;

    io.to(room.code).emit('vote:status', {
      count: Object.keys(room.votes).length,
      total: room.players.filter(p => p.alive && !p.isHost).length
    });
  });

  // Host สรุปผลโหวต
  socket.on('host:resolve-vote', () => {
    const room = [...rooms.values()].find(
      r => r.players.some(p => p.id === socket.id)
    );

    if (!hostOnly(socket, room)) return;
    if (room.phase !== 'vote') return;

    const tally = {};

    Object.values(room.votes).forEach(id => {
      tally[id] = (tally[id] || 0) + 1;
    });

    const sorted = Object.entries(tally)
      .sort((a, b) => b[1] - a[1]);

    if (
      sorted.length &&
      (!sorted[1] || sorted[0][1] > sorted[1][1])
    ) {
      const target = room.players.find(
        p => p.id === sorted[0][0] && p.alive && !p.isHost
      );

      if (target) target.alive = false;
    }

    const w = winner(room);

    if (w) {
      room.phase = 'result';
      room.result = w;
    } else {
      room.phase = 'discussion';
    }

    sendRoom(room);
  });

  // สร้าง QR Code
  socket.on('room:qr', async (_data, cb = () => {}) => {
    const room = [...rooms.values()].find(
      r => r.players.some(p => p.id === socket.id)
    );

    if (!hostOnly(socket, room)) return;

    const baseUrl = process.env.PUBLIC_URL || 'http://localhost:3000';
    const url = `${baseUrl}?room=${room.code}`;

    try {
      cb({
        ok: true,
        dataUrl: await QRCode.toDataURL(url, {
          width: 320,
          margin: 2,
          color: {
            dark: '#17151d',
            light: '#ffffff'
          }
        }),
        url
      });
    } catch (e) {
      cb({ ok: false, error: e.message });
    }
  });

  // ผู้เล่นออกจากเกม
  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      const p = room.players.find(x => x.id === socket.id);

      if (p) {
        p.connected = false;
        sendRoom(room);

        if (room.players.every(x => x.connected === false)) {
          rooms.delete(code);
        }
      }
    }
  });

});

const port = process.env.PORT || 3000;

server.listen(port, () => {
  console.log(`Dark Village running on http://localhost:${port}`);
});
