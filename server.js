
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

const makeCode = () =>
  crypto.randomBytes(3).toString('hex').toUpperCase();

// ข้อมูลห้องที่ส่งให้สมาชิกทุกคน
const publicRoom = room => ({
  code: room.code,
  phase: room.phase,
  players: room.players.map(p => ({
    id: p.id,
    name: p.name,
    alive: p.alive,
    isHost: p.isHost,
    ready: p.ready,
    ...(room.phase === 'result'
      ? { role: p.role || null }
      : {})
  })),
  minPlayers: MIN_PLAYERS,
  maxPlayers: room.maxPlayers,
  result: room.result
});

// ส่งข้อมูลห้องและบทบาทส่วนตัว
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

// สุ่มบทบาท
function assignRoles(room) {
  const players = room.players.filter(p => !p.isHost);
  const count = players.length;

  if (count < MIN_PLAYERS || count > room.maxPlayers) {
    console.error('Invalid player count:', count);
    return false;
  }

  const wolfCount = Math.max(1, Math.floor((count - 1) / 3));

  const roles = [
    ...Array(wolfCount).fill('Werewolf'),
    'Seer'
  ];

  if (count >= 4) {
    roles.push('Mute');
  }

  if (count >= 6) {
    roles.push('Guardian');
  }

  while (roles.length < count) {
    roles.push('Villager');
  }

  if (roles.length !== count) {
    console.error('Role count mismatch');
    return false;
  }

  // Fisher-Yates Shuffle
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }

  players.forEach((player, index) => {
    player.alive = true;
    player.ready = true;
    player.role = roles[index];
  });

  room.players
    .filter(p => p.isHost)
    .forEach(host => {
      host.role = null;
      host.ready = false;
      host.alive = true;
    });

  console.log(`แจกบทบาทสำเร็จ: ${count} คน`, roles);

  return true;
}

// ตรวจสอบผู้ชนะ
function winner(room) {
  const alive = room.players.filter(
    p => p.alive && !p.isHost
  );

  const wolves = alive.filter(
    p => p.role === 'Werewolf'
  ).length;

  const others = alive.length - wolves;

  if (wolves === 0) return 'Villagers';
  if (wolves >= others) return 'Werewolves';

  return null;
}

// ตรวจสอบ Host
function hostOnly(socket, room) {
  return room && room.players.some(
    p => p.id === socket.id && p.isHost
  );
}

// ค้นหาห้องจาก Socket ID
function findRoom(socket) {
  return [...rooms.values()].find(
    r => r.players.some(p => p.id === socket.id)
  );
}

io.on('connection', socket => {

  // =====================================
  // สร้างห้อง
  // =====================================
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

  // =====================================
  // เข้าร่วมห้อง
  // =====================================
  socket.on('room:join', ({ code, name }, cb = () => {}) => {
    const room = rooms.get(
      String(code || '').toUpperCase()
    );

    if (!room) {
      return cb({
        ok: false,
        error: 'ไม่พบห้องนี้'
      });
    }

    if (room.phase !== 'lobby') {
      return cb({
        ok: false,
        error: 'เกมเริ่มไปแล้ว'
      });
    }

    const playerCount = room.players.filter(
      p => !p.isHost
    ).length;

    if (playerCount >= room.maxPlayers) {
      return cb({
        ok: false,
        error: `ห้องนี้รับผู้เล่นได้สูงสุด ${room.maxPlayers} คน`
      });
    }

    const clean = String(name || 'Player')
      .trim()
      .slice(0, 20) || 'Player';

    if (room.players.some(
      p => p.name.toLowerCase() === clean.toLowerCase()
    )) {
      return cb({
        ok: false,
        error: 'ชื่อนี้ถูกใช้แล้ว'
      });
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

  // =====================================
  // Host เริ่มเกม
  // =====================================
  socket.on('host:start', () => {
    const room = findRoom(socket);

    if (!hostOnly(socket, room)) return;
    if (room.phase !== 'lobby') return;

    const count = room.players.filter(
      p => !p.isHost
    ).length;

    if (
      count < MIN_PLAYERS ||
      count > room.maxPlayers
    ) return;

    if (!assignRoles(room)) return;

    room.phase = 'roles';
    room.result = null;
    room.votes = {};
    room.nightAction = {};

    sendRoom(room);
  });

  // =====================================
  // Host เริ่มเกมใหม่
  // สมาชิกอยู่ห้องเดิม
  // =====================================
  socket.on('host:restart', (_data, cb = () => {}) => {
    const room = findRoom(socket);

    if (!hostOnly(socket, room)) {
      return cb({
        ok: false,
        error: 'เฉพาะ Host เท่านั้น'
      });
    }

    if (room.phase !== 'result') {
      return cb({
        ok: false,
        error: 'สามารถเริ่มเกมใหม่ได้หลังจบเกมเท่านั้น'
      });
    }

    // คืนสถานะผู้เล่นทุกคน
    room.players.forEach(player => {
      player.alive = true;
      player.ready = false;
      player.role = null;
    });

    // ล้างข้อมูลเกม
    room.phase = 'lobby';
    room.result = null;
    room.votes = {};
    room.nightAction = {};

    sendRoom(room);

    cb({ ok: true });

    console.log(`Room ${room.code} restarted`);
  });

  // =====================================
  // Host เปลี่ยนช่วงเกม
  // =====================================
  socket.on('host:phase', ({ phase }) => {
    const room = findRoom(socket);

    if (!hostOnly(socket, room)) return;

    if (![
      'night',
      'discussion',
      'vote',
      'result'
    ].includes(phase)) return;

    if (room.phase === 'lobby') return;
    if (room.phase === 'result') return;

    room.phase = phase;
    room.votes = {};
    room.nightAction = {};

    if (phase === 'result') {
      room.result = winner(room) || 'Host ended the game';
    }

    sendRoom(room);

    // แจ้งสถานะโหวตใหม่
    if (phase === 'vote') {
      io.to(room.code).emit('vote:status', {
        count: 0,
        total: room.players.filter(
          p => p.alive && !p.isHost
        ).length
      });
    }
  });

  // =====================================
  // Host กำจัดผู้เล่น
  // =====================================
  socket.on('host:eliminate', ({ playerId }) => {
    const room = findRoom(socket);

    if (!hostOnly(socket, room)) return;

    if (!['night', 'vote'].includes(room.phase)) {
      return;
    }

    const target = room.players.find(
      p => p.id === playerId && p.alive && !p.isHost
    );

    if (!target) return;

    target.alive = false;

    // ลบคะแนนโหวตของผู้เล่นที่ตาย
    delete room.votes[target.id];

    // ลบคะแนนที่โหวตให้ผู้เล่นที่ตาย
    for (const voterId of Object.keys(room.votes)) {
      if (room.votes[voterId] === target.id) {
        delete room.votes[voterId];
      }
    }

    const w = winner(room);

    if (w) {
      room.phase = 'result';
      room.result = w;
    }

    sendRoom(room);
  });

  // =====================================
  // ผู้เล่นโหวต
  // =====================================
  socket.on('vote:cast', ({ targetId }, cb = () => {}) => {
    const room = findRoom(socket);

    const voter = room?.players.find(
      p => p.id === socket.id
    );

    if (!room || room.phase !== 'vote') {
      return cb({
        ok: false,
        error: 'ขณะนี้ยังไม่เปิดโหวต'
      });
    }

    if (!voter || !voter.alive || voter.isHost) {
      return cb({
        ok: false,
        error: 'คุณไม่มีสิทธิ์โหวต'
      });
    }

    const target = room.players.find(
      p => p.id === targetId && p.alive && !p.isHost
    );

    if (!target) {
      return cb({
        ok: false,
        error: 'ไม่พบผู้เล่นที่เลือก'
      });
    }

    if (target.id === voter.id) {
      return cb({
        ok: false,
        error: 'ไม่สามารถโหวตตัวเองได้'
      });
    }

    // คนละหนึ่งเสียง
    // หากโหวตใหม่จะเปลี่ยนคะแนนเดิม
    room.votes[socket.id] = targetId;

    const total = room.players.filter(
      p => p.alive && !p.isHost
    ).length;

    const count = Object.keys(room.votes).filter(id => {
      const player = room.players.find(p => p.id === id);
      return player && player.alive && !player.isHost;
    }).length;

    io.to(room.code).emit('vote:status', {
      count,
      total
    });

    cb({ ok: true });
  });

  // =====================================
  // Host สรุปผลโหวต
  // =====================================
  socket.on('host:resolve-vote', (_data, cb = () => {}) => {
    const room = findRoom(socket);

    if (!hostOnly(socket, room)) {
      return cb({
        ok: false,
        error: 'เฉพาะ Host เท่านั้น'
      });
    }

    if (room.phase !== 'vote') {
      return cb({
        ok: false,
        error: 'ขณะนี้ไม่ได้อยู่ในช่วงโหวต'
      });
    }

    const tally = {};

    // นับเฉพาะคะแนนจากผู้เล่นที่ยังมีชีวิต
    Object.entries(room.votes).forEach(([voterId, targetId]) => {
      const voter = room.players.find(
        p => p.id === voterId && p.alive && !p.isHost
      );

      const target = room.players.find(
        p => p.id === targetId && p.alive && !p.isHost
      );

      if (voter && target) {
        tally[targetId] = (tally[targetId] || 0) + 1;
      }
    });

    const sorted = Object.entries(tally)
      .sort((a, b) => b[1] - a[1]);

    let eliminated = null;

    // คะแนนสูงสุดต้องไม่เสมอ
    if (
      sorted.length > 0 &&
      (!sorted[1] || sorted[0][1] > sorted[1][1])
    ) {
      const target = room.players.find(
        p => p.id === sorted[0][0] && p.alive && !p.isHost
      );

      if (target) {
        target.alive = false;
        eliminated = target.name;
      }
    }

    // ล้างคะแนนหลังสรุป
    room.votes = {};

    // ตรวจสอบผู้ชนะ
    const w = winner(room);

    if (w) {
      room.phase = 'result';
      room.result = w;
    } else {
      room.phase = 'discussion';
    }

    sendRoom(room);

    io.to(room.code).emit('vote:resolved', {
      eliminated,
      tie: !eliminated && sorted.length > 0,
      noVotes: sorted.length === 0
    });

    cb({
      ok: true,
      eliminated,
      winner: w
    });

    console.log(
      eliminated
        ? `Vote eliminated: ${eliminated}`
        : 'Vote resolved: nobody eliminated'
    );
  });

  // =====================================
  // สร้าง QR Code
  // =====================================
  socket.on('room:qr', async (_data, cb = () => {}) => {
    const room = findRoom(socket);

    if (!hostOnly(socket, room)) return;

    const baseUrl = (
      process.env.PUBLIC_URL ||
      'http://localhost:3000'
    ).replace(/\/$/, '');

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
      cb({
        ok: false,
        error: e.message
      });
    }
  });

  // =====================================
  // ผู้เล่นออกจากเกม
  // =====================================
  socket.on('disconnect', () => {
    for (const [code, room] of rooms) {
      const player = room.players.find(
        p => p.id === socket.id
      );

      if (player) {
        player.connected = false;

        // ลบคะแนนของผู้เล่นที่หลุด
        delete room.votes[socket.id];

        sendRoom(room);

        if (
          room.players.every(p => p.connected === false)
        ) {
          rooms.delete(code);
        }
      }
    }
  });

});

// =====================================
// เริ่ม Server
// =====================================
const port = process.env.PORT || 3000;

server.listen(port, () => {
  console.log(
    `Dark Village running on http://localhost:${port}`
  );
});
