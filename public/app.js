const socket = io();

let room = null;
let me = null;
let isHost = false;
let myRole = null;
let myVote = null;
let currentPhase = null;
let hasEntered = false;

const $ = id => document.getElementById(id);
const TOKEN_KEY = 'darkVillageToken';

const roleInfo = {
  Werewolf: ['WEREWOLF', 'เธเธธเธ“เธญเธขเธนเนเธเนเธฒเธขเธซเธกเธฒเธเนเธฒ เธฃเนเธงเธกเธกเธทเธญเธเธฑเธเธซเธกเธฒเธเนเธฒเธเธเธญเธทเนเธเน€เธเธทเนเธญเธเธณเธเธฑเธ”เธเธฒเธงเธเนเธฒเธ'],
  Seer: ['SEER', 'เธเธธเธ“เธชเธฒเธกเธฒเธฃเธ–เธ•เธฃเธงเธเธชเธญเธเธเนเธฒเธขเธเธญเธเธเธนเนเน€เธฅเนเธเนเธ”เน เนเธซเน Host เน€เธเนเธเธเธนเนเธ”เธณเน€เธเธดเธเธเธฒเธฃเธ•เธฃเธงเธเธชเธญเธ'],
  Guardian: ['GUARDIAN', 'เธเธธเธ“เธเธทเธญเธเธนเนเธเธดเธ—เธฑเธเธฉเน เนเธซเน Host เน€เธเนเธเธเธนเนเธ”เธณเน€เธเธดเธเธเธฒเธฃเธเธเธเนเธญเธเธเธนเนเน€เธฅเนเธเนเธเนเธ•เนเธฅเธฐเธเธทเธ'],
  Mute: ['THE MUTE', 'เธเธธเธ“เธซเนเธฒเธกเธเธนเธ”เธซเธฃเธทเธญเธเธดเธกเธเนเธเนเธญเธเธงเธฒเธกเนเธเธเนเธงเธเธญเธ เธดเธเธฃเธฒเธข เนเธ•เนเธขเธฑเธเธชเธฒเธกเธฒเธฃเธ–เนเธซเธงเธ•เนเธ”เน'],
  Villager: ['VILLAGER', 'เธเธธเธ“เธเธทเธญเธเธฒเธงเธเนเธฒเธ เนเธเนเธเธฒเธฃเธชเธฑเธเน€เธเธ•เนเธฅเธฐเธญเธ เธดเธเธฃเธฒเธขเน€เธเธทเนเธญเธเนเธเธซเธฒเธซเธกเธฒเธเนเธฒ']
};

function err(message) {
  if ($('error')) $('error').textContent = message || '';
}

function enter(code, host) {
  room = code;
  isHost = !!host;
  hasEntered = true;
  $('home')?.classList.add('hidden');
  $('game')?.classList.remove('hidden');
  if ($('code')) $('code').textContent = code;
  if (isHost) {
    $('qrWrap')?.classList.remove('hidden');
    $('hostControls')?.classList.remove('hidden');
    $('playerControls')?.classList.add('hidden');
    socket.emit('room:qr', {}, response => {
      if (response?.ok && $('qr')) $('qr').src = response.dataUrl;
    });
  } else {
    $('playerControls')?.classList.remove('hidden');
    $('hostControls')?.classList.add('hidden');
  }
}

$('create')?.addEventListener('click', () => {
  err('');
  socket.emit('room:create', {
    name: $('name')?.value || 'Host',
    maxPlayers: Number($('maxPlayers')?.value)
  }, response => {
    if (!response?.ok) return err(response?.error || 'เธชเธฃเนเธฒเธเธซเนเธญเธเนเธกเนเธชเธณเน€เธฃเนเธ');
    localStorage.setItem(TOKEN_KEY, response.token);
    enter(response.code, true);
  });
});

$('join')?.addEventListener('click', () => {
  err('');
  socket.emit('room:join', {
    code: $('roomCode')?.value,
    name: $('name')?.value
  }, response => {
    if (!response?.ok) return err(response?.error || 'เน€เธเนเธฒเธซเนเธญเธเนเธกเนเธชเธณเน€เธฃเนเธ');
    localStorage.setItem(TOKEN_KEY, response.token);
    enter(response.code, false);
  });
});

$('start')?.addEventListener('click', () => socket.emit('host:start'));

document.querySelectorAll('[data-phase]').forEach(button => {
  button.addEventListener('click', () => socket.emit('host:phase', { phase: button.dataset.phase }));
});

$('resolve')?.addEventListener('click', () => {
  socket.emit('host:resolve-vote', {}, response => {
    if (!response?.ok) err(response?.error || 'เธชเธฃเธธเธเธเธฅเนเธซเธงเธ•เนเธกเนเธชเธณเน€เธฃเนเธ');
  });
});

$('leave')?.addEventListener('click', () => {
  localStorage.removeItem(TOKEN_KEY);
  location.reload();
});

socket.on('connect', () => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (!token) return;
  socket.emit('room:resume', { token }, response => {
    if (response?.ok) {
      enter(response.code, response.isHost);
    } else {
      localStorage.removeItem(TOKEN_KEY);
      err(response?.error || 'เนเธกเนเธชเธฒเธกเธฒเธฃเธ–เธเธฅเธฑเธเน€เธเนเธฒเธซเนเธญเธเน€เธ”เธดเธกเนเธ”เน เธเธฃเธธเธ“เธฒเน€เธเนเธฒเธซเนเธญเธเนเธซเธกเน');
    }
  });
});

socket.on('player:private', player => {
  me = player;
  myRole = player.role;
  if (player.isHost) isHost = true;
  if (player.role && $('roleBox')) {
    $('roleBox').classList.remove('hidden');
    $('roleName').textContent = roleInfo[player.role]?.[0] || player.role;
    $('roleDesc').textContent = roleInfo[player.role]?.[1] || '';
  } else {
    $('roleBox')?.classList.add('hidden');
  }
});

socket.on('room:update', updatedRoom => {
  room = updatedRoom;
  if (currentPhase !== updatedRoom.phase) {
    currentPhase = updatedRoom.phase;
    myVote = null;
    if ($('voteStatus')) $('voteStatus').textContent = '';
  }

  if ($('code')) $('code').textContent = updatedRoom.code;
  if ($('phase')) $('phase').textContent = updatedRoom.phase.toUpperCase();
  const players = updatedRoom.players || [];
  const playerCount = players.filter(player => !player.isHost).length;
  if ($('count')) $('count').textContent = playerCount;
  if ($('maxCount')) $('maxCount').textContent = updatedRoom.maxPlayers;

  if ($('players')) {
    $('players').innerHTML = players.map((player, index) => `
      <li>
        <span>${index + 1}. ${escapeHtml(player.name)} ${player.isHost ? 'ยท HOST' : ''}</span>
        <small>${player.connected === false ? 'โ— เธซเธฅเธธเธ”เธเธฒเธฃเน€เธเธทเนเธญเธกเธ•เนเธญ' : player.alive ? 'โ— เธขเธฑเธเธญเธขเธนเน' : 'โ• เธ–เธนเธเธเธณเธเธฑเธ”'}</small>
      </li>
    `).join('');
  }

  if ($('start')) {
    $('start').disabled = !(playerCount >= 3 && playerCount <= updatedRoom.maxPlayers && updatedRoom.phase === 'lobby');
    $('start').textContent = updatedRoom.phase === 'lobby'
      ? `เธชเธธเนเธกเธเธ—เธเธฒเธ—เนเธฅเธฐเน€เธฃเธดเนเธกเน€เธเธก (${playerCount}/3 เธเธเธเธฑเนเธเธ•เนเธณ)`
      : 'เธชเธธเนเธกเธเธ—เธเธฒเธ—เนเธฅเนเธง';
  }

  $('voteControls')?.classList.toggle('hidden', updatedRoom.phase !== 'vote');
  $('eliminateControls')?.classList.toggle('hidden', !['night', 'vote'].includes(updatedRoom.phase) || !isHost);

  if ($('eliminateList')) {
    $('eliminateList').innerHTML = players.filter(p => p.alive && !p.isHost)
      .map(p => `<button type="button" data-kill="${escapeAttr(p.id)}">เธเธณเธเธฑเธ” ${escapeHtml(p.name)}</button>`).join('');
    document.querySelectorAll('[data-kill]').forEach(button => {
      button.addEventListener('click', () => {
        if (confirm('เธขเธทเธเธขเธฑเธเธเธณเธเธฑเธ”เธเธนเนเน€เธฅเนเธเธเธเธเธตเน?')) {
          socket.emit('host:eliminate', { playerId: button.dataset.kill });
        }
      });
    });
  }

  $('playerControls')?.classList.toggle('hidden', isHost || updatedRoom.phase !== 'vote' || !me?.alive);
  if ($('voteHint')) {
    $('voteHint').textContent = myRole === 'Mute'
      ? 'เธเธธเธ“เน€เธเนเธเธเธเนเธเน: เธซเนเธฒเธกเธเธนเธ”เธซเธฃเธทเธญเธเธดเธกเธเน เนเธ•เนเธขเธฑเธเนเธซเธงเธ•เนเธ”เน'
      : 'เน€เธฅเธทเธญเธเธเธนเนเน€เธฅเนเธเธ—เธตเนเธชเธเธชเธฑเธข เธซเธฃเธทเธญเน€เธฅเธทเธญเธเนเธกเนเนเธซเธงเธ•';
  }

  // เนเธชเธ”เธเน€เธเธฃเธทเนเธญเธเธซเธกเธฒเธข โ“ เธเนเธฒเธเธเธทเนเธญเธเธเธ—เธตเนเน€เธฃเธฒเน€เธฅเธทเธญเธเนเธซเธงเธ•
  if ($('voteList')) {
    const candidates = players.filter(p => p.alive && !p.isHost && p.id !== socket.id);
    $('voteList').innerHTML = candidates.map(player => {
      const selected = myVote === player.id;
      return `<button type="button" data-vote="${escapeAttr(player.id)}" data-player-name="${escapeAttr(player.name)}" class="${selected ? 'selected' : ''}" aria-pressed="${selected}">
        ${selected ? 'โ“ ' : ''}${escapeHtml(player.name)}
      </button>`;
    }).join('') + `
      <button type="button" data-abstain="true" class="${myVote === 'ABSTAIN' ? 'selected' : ''}" aria-pressed="${myVote === 'ABSTAIN'}">
        ${myVote === 'ABSTAIN' ? 'โ“ ' : ''}เนเธกเนเนเธซเธงเธ•
      </button>`;

    document.querySelectorAll('[data-vote]').forEach(button => {
      button.addEventListener('click', () => {
        socket.emit('vote:cast', { targetId: button.dataset.vote }, response => {
          if (!response?.ok) return err(response?.error || 'เธชเนเธเธเธฐเนเธเธเนเธกเนเธชเธณเน€เธฃเนเธ');
          myVote = button.dataset.vote;
          renderVoteSelection();
          if ($('voteStatus')) $('voteStatus').textContent = 'เธชเนเธเธเธฐเนเธเธเนเธฅเนเธง';
        });
      });
    });
    document.querySelector('[data-abstain]')?.addEventListener('click', () => {
      socket.emit('vote:cast', { targetId: null }, response => {
        if (!response?.ok) return err(response?.error || 'เธชเนเธเธเธฐเนเธเธเนเธกเนเธชเธณเน€เธฃเนเธ');
        myVote = 'ABSTAIN';
        renderVoteSelection();
        if ($('voteStatus')) $('voteStatus').textContent = 'เน€เธฅเธทเธญเธเนเธกเนเนเธซเธงเธ•เนเธฅเนเธง';
      });
    });
  }

  if ($('result')) {
    $('result').classList.toggle('hidden', updatedRoom.phase !== 'result');
    if (updatedRoom.phase === 'result') {
      const winnerText = updatedRoom.result === 'Werewolves'
        ? '๐บ เธเนเธฒเธขเธซเธกเธฒเธเนเธฒเธเธเธฐ'
        : updatedRoom.result === 'Villagers'
          ? '๐• เธเนเธฒเธขเธเธฒเธงเธเนเธฒเธเธเธเธฐ'
          : '๐‘ Host เธเธเน€เธเธก';
      $('result').innerHTML = `
        <p class="eyebrow">THE GAME IS OVER</p>
        <h2>${winnerText}</h2>
        <p>เน€เธเธดเธ”เน€เธเธขเธเธ—เธเธฒเธ—เธเธนเนเน€เธฅเนเธ</p>
        ${players.map(p => `<p>${escapeHtml(p.name)} โ€” ${roleInfo[p.role]?.[0] || (p.isHost ? 'HOST' : 'เธขเธฑเธเนเธกเนเธกเธตเธเธ—เธเธฒเธ—')}</p>`).join('')}
        ${isHost ? '<button id="restartGame" type="button">โป เน€เธฃเธดเนเธกเน€เธเธกเนเธซเธกเน</button>' : '<p>เธฃเธญ Host เน€เธฃเธดเนเธกเน€เธเธกเธฃเธญเธเนเธซเธกเน...</p>'}
      `;
      $('restartGame')?.addEventListener('click', () => {
        const button = $('restartGame');
        button.disabled = true;
        socket.emit('host:restart', {}, response => {
          if (!response?.ok) {
            button.disabled = false;
            err(response?.error || 'เน€เธฃเธดเนเธกเน€เธเธกเนเธซเธกเนเนเธกเนเธชเธณเน€เธฃเนเธ');
          }
        });
      });
    }
  }
});

function renderVoteSelection() {
  if (!room || room.phase !== 'vote' || !$('voteList')) return;
  $('voteList').querySelectorAll('[data-vote]').forEach(button => {
    const selected = myVote === button.dataset.vote;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
    const name = button.dataset.playerName || button.textContent.replace(/^โ“\s*/, '');
    button.textContent = `${selected ? 'โ“ ' : ''}${name}`;
  });
  const abstain = $('voteList').querySelector('[data-abstain]');
  if (abstain) {
    const selected = myVote === 'ABSTAIN';
    abstain.classList.toggle('selected', selected);
    abstain.setAttribute('aria-pressed', String(selected));
    abstain.textContent = `${selected ? 'โ“ ' : ''}เนเธกเนเนเธซเธงเธ•`;
  }
}

socket.on('vote:status', status => {
  if ($('voteStatus')) $('voteStatus').textContent = `เธชเนเธเธเธฐเนเธเธเนเธฅเนเธง ${status.count}/${status.total} เธเธ`;
});

socket.on('vote:resolved', result => {
  if (!$('voteStatus')) return;
  $('voteStatus').textContent = result.eliminated
    ? `เธเธฅเนเธซเธงเธ•: ${result.eliminated} เธ–เธนเธเธเธณเธเธฑเธ”`
    : result.tie ? 'เธเธฅเนเธซเธงเธ•เน€เธชเธกเธญ เนเธกเนเธกเธตเธเธนเนเธ–เธนเธเธเธณเธเธฑเธ”'
      : 'เนเธกเนเธกเธตเธเธฐเนเธเธเนเธซเธงเธ• เนเธกเนเธกเธตเธเธนเนเธ–เธนเธเธเธณเธเธฑเธ”';
});

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
}
function escapeAttr(value) { return escapeHtml(value); }

const params = new URLSearchParams(location.search);
if (params.get('room') && $('roomCode')) $('roomCode').value = params.get('room');