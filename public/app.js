
const socket = io();

let room = null;
let me = null;
let isHost = false;
let myRole = null;

const $ = id => document.getElementById(id);

const roleInfo = {
  Werewolf: [
    'WEREWOLF',
    'คุณอยู่ฝ่ายหมาป่า ร่วมมือกับหมาป่าคนอื่นเพื่อกำจัดชาวบ้าน'
  ],
  Seer: [
    'SEER',
    'คุณสามารถตรวจสอบฝ่ายของผู้เล่นได้ ให้ Host เป็นผู้ดำเนินการตรวจสอบ'
  ],
  Guardian: [
    'GUARDIAN',
    'คุณคือผู้พิทักษ์ ให้ Host เป็นผู้ดำเนินการปกป้องผู้เล่นในแต่ละคืน'
  ],
  Mute: [
    'THE MUTE',
    'คุณห้ามพูดหรือพิมพ์ข้อความในช่วงอภิปราย แต่ยังสามารถโหวตได้'
  ],
  Villager: [
    'VILLAGER',
    'คุณคือชาวบ้าน ใช้การสังเกตและอภิปรายเพื่อค้นหาหมาป่า'
  ]
};

function err(t) {
  $('error').textContent = t || '';
}

function enter(code, host) {
  room = code;
  isHost = host;

  $('home').classList.add('hidden');
  $('game').classList.remove('hidden');
  $('code').textContent = code;

  if (host) {
    $('qrWrap').classList.remove('hidden');

    socket.emit('room:qr', {}, r => {
      if (r.ok) $('qr').src = r.dataUrl;
    });

    $('hostControls').classList.remove('hidden');
  } else {
    $('playerControls').classList.remove('hidden');
  }
}

// สร้างห้อง
$('create').onclick = () => {
  err('');

  socket.emit('room:create', {
    name: $('name').value || 'Host',
    maxPlayers: Number($('maxPlayers').value)
  }, r => {
    if (r.ok) {
      enter(r.code, true);
    } else {
      err(r.error);
    }
  });
};

// เข้าร่วมห้อง
$('join').onclick = () => {
  err('');

  socket.emit('room:join', {
    code: $('roomCode').value,
    name: $('name').value
  }, r => {
    if (r.ok) {
      enter($('roomCode').value.toUpperCase(), false);
    } else {
      err(r.error);
    }
  });
};

// เริ่มเกม
$('start').onclick = () => {
  socket.emit('host:start');
};

// เปลี่ยนช่วงเกม
document.querySelectorAll('[data-phase]').forEach(button => {
  button.onclick = () => {
    socket.emit('host:phase', {
      phase: button.dataset.phase
    });
  };
});

// จัดการผลโหวต
$('resolve').onclick = () => {
  socket.emit('host:resolve-vote');
};

// ออกจากห้อง
$('leave').onclick = () => {
  location.reload();
};

// รับบทบาทส่วนตัว
socket.on('player:private', p => {
  me = p;
  myRole = p.role;

  if (p.role) {
    $('roleBox').classList.remove('hidden');
    $('roleName').textContent = roleInfo[p.role][0];
    $('roleDesc').textContent = roleInfo[p.role][1];
  } else {
    $('roleBox').classList.add('hidden');
  }
});

// รับข้อมูลห้อง
socket.on('room:update', r => {
  room = r;

  $('code').textContent = r.code;
  $('phase').textContent = r.phase.toUpperCase();

  const playerCount = r.players.filter(p => !p.isHost).length;

  $('count').textContent = playerCount;
  $('maxCount').textContent = r.maxPlayers;

  // แสดงรายชื่อผู้เล่น
  $('players').innerHTML = r.players.map((p, i) => `
    <li>
      <span>
        ${i + 1}. ${escapeHtml(p.name)}
        ${p.isHost ? '· HOST' : ''}
      </span>
      <small>${p.alive ? '● ยังอยู่' : '✕ ถูกกำจัด'}</small>
    </li>
  `).join('');

  // เริ่มเกมได้ตั้งแต่ 3 คน
  $('start').disabled = !(
    playerCount >= 3 &&
    playerCount <= r.maxPlayers &&
    r.phase === 'lobby'
  );

  $('start').textContent =
    r.phase === 'lobby'
      ? `สุ่มบทบาทและเริ่มเกม (${playerCount}/3 คนขั้นต่ำ)`
      : 'สุ่มบทบาทแล้ว';

  // แสดงปุ่มจัดการผลโหวต
  $('voteControls').classList.toggle(
    'hidden',
    r.phase !== 'vote'
  );

  // แสดงรายการกำจัดผู้เล่น
  $('eliminateControls').classList.toggle(
    'hidden',
    !['night', 'vote'].includes(r.phase) || !isHost
  );

  $('eliminateList').innerHTML = r.players
    .filter(p => p.alive && !p.isHost)
    .map(p => `
      <button data-kill="${p.id}">
        กำจัด ${escapeHtml(p.name)}
      </button>
    `).join('');

  document.querySelectorAll('[data-kill]').forEach(button => {
    button.onclick = () => {
      if (confirm('ยืนยันกำจัดผู้เล่นคนนี้?')) {
        socket.emit('host:eliminate', {
          playerId: button.dataset.kill
        });
      }
    };
  });

  // ระบบโหวต
  $('playerControls').classList.toggle(
    'hidden',
    isHost || r.phase !== 'vote' || !me?.alive
  );

  $('voteHint').textContent =
    myRole === 'Mute'
      ? 'คุณเป็นคนใบ้: ห้ามพูดหรือพิมพ์ แต่ยังโหวตได้'
      : 'เลือกผู้เล่นที่สงสัย';

  $('voteList').innerHTML = r.players
    .filter(p => p.alive && p.id !== socket.id)
    .map(p => `
      <button data-vote="${p.id}">
        โหวต ${escapeHtml(p.name)}
      </button>
    `).join('');

  document.querySelectorAll('[data-vote]').forEach(button => {
    button.onclick = () => {
      socket.emit('vote:cast', {
        targetId: button.dataset.vote
      });

      $('voteStatus').textContent = 'ส่งคะแนนแล้ว';
    };
  });

  // แสดงผลเกม
  $('result').classList.toggle(
    'hidden',
    r.phase !== 'result'
  );

  if (r.phase === 'result') {
    $('result').innerHTML = `
      <p class="eyebrow">THE GAME IS OVER</p>

      <h2>
        ${r.result === 'Werewolves'
          ? '🐺 ฝ่ายหมาป่าชนะ'
          : '🌕 ฝ่ายชาวบ้านชนะ'}
      </h2>

      <p>เปิดเผยบทบาทผู้เล่น</p>

      ${r.players.map(p => `
        <p>
          ${escapeHtml(p.name)} —
          ${roleInfo[p.role]?.[0] || 'ยังไม่มีบทบาท'}
        </p>
      `).join('')}
    `;
  }
});

// สถานะการโหวต
socket.on('vote:status', s => {
  $('voteStatus').textContent =
    `ส่งคะแนนแล้ว ${s.count}/${s.total} คน`;
});

// ป้องกัน HTML injection
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));
}

// รับรหัสห้องจาก QR Code
const params = new URLSearchParams(location.search);

if (params.get('room')) {
  $('roomCode').value = params.get('room');
}
