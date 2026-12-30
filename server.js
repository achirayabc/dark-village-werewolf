
function assignRoles(room) {
  const players = room.players.filter(p => !p.isHost);
  const count = players.length;

  if (count < MIN_PLAYERS || count > room.maxPlayers) {
    console.error('Invalid player count:', count);
    return false;
  }

  // กำหนดจำนวนหมาป่า
  const wolfCount = Math.max(1, Math.floor((count - 1) / 3));

  // กำหนดบทบาทพื้นฐาน
  const roles = [
    ...Array(wolfCount).fill('Werewolf'),
    'Seer'
  ];

  // เพิ่มบทบาทตามจำนวนผู้เล่น
  if (count >= 4) {
    roles.push('Mute');
  }

  if (count >= 6) {
    roles.push('Guardian');
  }

  // เติมชาวบ้านให้ครบจำนวน
  while (roles.length < count) {
    roles.push('Villager');
  }

  // ตรวจสอบว่าบทบาทครบทุกคน
  if (roles.length !== count) {
    console.error('Role count mismatch:', {
      players: count,
      roles: roles.length
    });
    return false;
  }

  // สุ่มบทบาท
  for (let i = roles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [roles[i], roles[j]] = [roles[j], roles[i]];
  }

  // แจกบทบาทให้ผู้เล่นทุกคน
  players.forEach((player, index) => {
    player.alive = true;
    player.ready = true;
    player.role = roles[index];
  });

  // Host ไม่ได้รับบทบาท
  room.players
    .filter(p => p.isHost)
    .forEach(host => {
      host.role = null;
      host.ready = false;
    });

  console.log(`แจกบทบาทสำเร็จ: ${count} คน`, roles);

  return true;
}
