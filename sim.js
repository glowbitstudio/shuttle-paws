/* Pawminton — shared match simulation (browser + Node). Pure logic, no rendering. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SPSim = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const DT = 1 / 120;
// PACE speeds the shuttle up without changing the shape of its flight: speeds x PACE, gravity x PACE^2,
// wind x PACE (drag is per unit speed^2 so it scales on its own). Every shot arrives PACE times sooner.
const PACE = 1.2;
const G = 9.8 * PACE * PACE;
const DRAG = 0.125;
const NET_H = 1.55;
const HALF_L = 6.7;
const HALF_W = 2.59;
const DBL_W = 3.05;
const SHORT_LINE = 1.98;
const LONG_SERVE = 0.76;
const SERVE_CLOCK = 25;

// ------------------------------------------------------------------ data
// stats 1..5 : spd speed, jmp jump, pow smash power, rch reach, ctl control, sta stamina.
// Every character's six stats add up to 18: stats give a playstyle, never a stronger character.
const CHARS = [
  { id: 'cat',     name: 'Mướp',     kind: 'Mèo',        face: '🐱', ear: 'cat',   body: 0xa69486, belly: 0xf4ece0, earIn: 0xf0a59b, tail: 'long',  stats: { spd: 3, jmp: 3, pow: 3, rch: 3, ctl: 3, sta: 3 }, desc: 'Cân bằng mọi mặt, dễ chơi.' },
  { id: 'bunny',   name: 'Bông',     kind: 'Thỏ',        face: '🐰', ear: 'bunny', body: 0xe9d3b4, belly: 0xffffff, earIn: 0xf2b8c0, tail: 'puff',  stats: { spd: 5, jmp: 4, pow: 2, rch: 2, ctl: 2, sta: 3 }, desc: 'Chạy nhanh như gió, đập hơi nhẹ.' },
  { id: 'bear',    name: 'Ủn',       kind: 'Gấu',        face: '🐻', ear: 'round', body: 0x6f6a78, belly: 0xf0dcb4, earIn: 0xf0dcb4, tail: 'puff',  stats: { spd: 2, jmp: 2, pow: 5, rch: 4, ctl: 2, sta: 3 }, desc: 'Chậm mà chắc, đập như sấm.' },
  { id: 'panda',   name: 'Tròn',     kind: 'Gấu trúc',   face: '🐼', ear: 'round', body: 0xfafafa, belly: 0xffffff, earIn: 0x2b2b2b, earCol: 0x2b2b2b, patches: true, tail: 'puff', stats: { spd: 2, jmp: 2, pow: 2, rch: 5, ctl: 3, sta: 4 }, desc: 'Tầm với dài, phòng thủ lì.' },
  { id: 'fox',     name: 'Lửa',      kind: 'Cáo',        face: '🦊', ear: 'cat',   body: 0x9a4f30, belly: 0xfff3e4, earIn: 0xfff3e4, tail: 'fox',   stats: { spd: 4, jmp: 3, pow: 3, rch: 2, ctl: 3, sta: 3 }, desc: 'Lắt léo, thích bỏ nhỏ.' },
  { id: 'frog',    name: 'Ộp',       kind: 'Ếch',        face: '🐸', ear: 'frog',  body: 0x3fbf9f, belly: 0xf3f6c4, earIn: 0xffffff, tail: 'none',  stats: { spd: 3, jmp: 5, pow: 4, rch: 2, ctl: 2, sta: 2 }, desc: 'Bật nhảy cực cao, mê đập cầu.' },
  { id: 'penguin', name: 'Lạch Bạch',kind: 'Cánh cụt',   face: '🐧', ear: 'beak',  body: 0x2b3350, belly: 0xffffff, earIn: 0xffa94d, tail: 'none',  stats: { spd: 2, jmp: 2, pow: 3, rch: 4, ctl: 4, sta: 3 }, desc: 'Bình tĩnh, cầm vợt rất chuẩn.' },
  { id: 'duck',    name: 'Quạc',     kind: 'Vịt',        face: '🦆', ear: 'beak',  body: 0xf1e3c2, belly: 0xfbf3df, earIn: 0xff9f43, tail: 'puff',  stats: { spd: 3, jmp: 3, pow: 2, rch: 3, ctl: 4, sta: 3 }, desc: 'Khéo tay, ít khi đánh hỏng.' },
  { id: 'hamster', name: 'Hạt Dẻ',   kind: 'Chuột hamster', face: '🐹', ear: 'round', body: 0xcbbfae, belly: 0xfbf6ee, earIn: 0xe8b4a8, tail: 'none', stats: { spd: 5, jmp: 2, pow: 1, rch: 2, ctl: 3, sta: 5 }, desc: 'Chân ngắn nhưng chạy không biết mệt.', unlock: 'win1' },
  { id: 'dog',     name: 'Đốm',      kind: 'Cún',        face: '🐶', ear: 'floppy',body: 0xfaf2e6, belly: 0xffffff, earIn: 0xa5673c, earCol: 0xa5673c, tail: 'long', stats: { spd: 4, jmp: 2, pow: 3, rch: 3, ctl: 2, sta: 4 }, desc: 'Đuổi theo mọi quả cầu.', unlock: 'matches5' },
  { id: 'sheep',   name: 'Mây',      kind: 'Cừu',        face: '🐑', ear: 'sheep', body: 0xfdfbf7, belly: 0xb3a59b, earIn: 0x97877c, tail: 'puff',  stats: { spd: 3, jmp: 2, pow: 2, rch: 4, ctl: 4, sta: 3 }, desc: 'Mềm như mây, thủ chắc như đá.', unlock: 'perfect10' },
  { id: 'koala',   name: 'Ngủ Gật',  kind: 'Koala',      face: '🐨', ear: 'koala', body: 0xa4b0be, belly: 0xe7ecf1, earIn: 0xf1f2f6, tail: 'none',  stats: { spd: 2, jmp: 3, pow: 3, rch: 3, ctl: 5, sta: 2 }, desc: 'Chậm chạp nhưng không bao giờ run tay.', unlock: 'rally25' },
  { id: 'tiger',   name: 'Vằn',      kind: 'Hổ con',     face: '🐯', ear: 'round', body: 0xf7b733, belly: 0xfff4e6, earIn: 0x2b2b2b, stripes: true, tail: 'long', stats: { spd: 3, jmp: 4, pow: 5, rch: 2, ctl: 1, sta: 3 }, desc: 'Một cú đập là đối thủ chảy nước mắt.', unlock: 'smash10' },
  { id: 'otter',   name: 'Lướt',     kind: 'Rái cá',     face: '🦦', ear: 'round', body: 0x7a5a4c, belly: 0xe6d6c8, earIn: 0x6d4c41, tail: 'long',  stats: { spd: 4, jmp: 2, pow: 2, rch: 4, ctl: 3, sta: 3 }, desc: 'Cứu cầu bằng những cú lao người.', unlock: 'dive5' },
  { id: 'unicorn', name: 'Cầu Vồng', kind: 'Kỳ lân',     face: '🦄', ear: 'unicorn', body: 0xe9defa, belly: 0xffffff, earIn: 0xffa8d8, tail: 'puff', stats: { spd: 4, jmp: 5, pow: 2, rch: 2, ctl: 3, sta: 2 }, desc: 'Lướt trên sân như đang bay.', unlock: 'hardwin' },
  { id: 'dragon',  name: 'Bé Rồng',  kind: 'Rồng con',   face: '🐲', ear: 'dragon',body: 0x3f86b8, belly: 0xfde9c9, earIn: 0xff8a6b, tail: 'long',  stats: { spd: 2, jmp: 3, pow: 5, rch: 3, ctl: 2, sta: 3 }, desc: 'Nhân vật huyền thoại. Đập như phun lửa, hơi chậm chân.', unlock: 'master' },
];
// Gear adds stat bonuses according to rarity.
// mods are in character-stat points (the same 1..5 scale as CHARS.stats). Net value per item: common +0.25, rare +0.5, epic +0.75.
const GEAR_SLOTS = [['racket', 'Vợt'], ['shoes', 'Giày'], ['shirt', 'Áo'], ['shorts', 'Quần'], ['wrist', 'Băng tay'], ['head', 'Đội đầu'], ['face', 'Kính'], ['neck', 'Cổ'], ['back', 'Lưng']];
const GEAR_RARITY = ['Thường', 'Hiếm', 'Sử thi', 'Huyền thoại'];   // net value of an item: +0.25 / +0.5 / +0.75 / +1
const GEAR = [
  { id: 'r_light', slot: 'racket', rar: 0, price: 2100,  col: 0x4fb8e8, name: 'Vợt nhẹ',            mods: { ctl: 0.75 }, desc: 'Vung nhanh, đặt cầu chuẩn hơn.' },
  { id: 'r_heavy', slot: 'racket', rar: 1, price: 7500,  col: 0xd9483b, name: 'Vợt nặng đầu',       mods: { pow: 1 }, desc: 'Đập mạnh hẳn.' },
  { id: 'r_pro',   slot: 'racket', rar: 2, price: 24000, col: 0xf2c230, name: 'Vợt carbon',         mods: { pow: 0.75, ctl: 0.5 }, desc: 'Mạnh và chuẩn.' },
  { id: 's_run',   slot: 'shoes',  rar: 0, price: 2100,  col: 0x53c27a, name: 'Giày chạy',          mods: { spd: 0.75 }, desc: 'Đế mỏng: chạy nhanh hơn.' },
  { id: 's_spring',slot: 'shoes',  rar: 1, price: 7500,  col: 0x8a5cf0, name: 'Giày đệm lò xo',     mods: { jmp: 1 }, desc: 'Bật cao.' },
  { id: 's_pro',   slot: 'shoes',  rar: 2, price: 24000, col: 0xf2c230, name: 'Giày thi đấu',       mods: { spd: 1, jmp: 0.25 }, desc: 'Nhanh và nảy.' },
  { id: 't_cool',  slot: 'shirt',  rar: 0, price: 2100,  col: 0x7fd6e8, name: 'Áo lưới thoáng',     mods: { sta: 0.75 }, desc: 'Mát, đỡ mệt.' },
  { id: 't_comp',  slot: 'shirt',  rar: 1, price: 7500,  col: 0x2b2f45, name: 'Áo bó cơ',           mods: { sta: 1 }, desc: 'Giữ sức rất tốt.' },
  { id: 't_pro',   slot: 'shirt',  rar: 2, price: 24000, col: 0xf2c230, name: 'Áo thi đấu',         mods: { sta: 1, spd: 0.25 }, desc: 'Bền sức và nhẹ.' },
  { id: 'p_light', slot: 'shorts', rar: 0, price: 2100,  col: 0xe86a9a, name: 'Quần ngắn nhẹ',      mods: { jmp: 0.75 }, desc: 'Dễ bật nhảy.' },
  { id: 'p_flex',  slot: 'shorts', rar: 1, price: 7500,  col: 0x3f6fd9, name: 'Quần co giãn',       mods: { spd: 0.5, jmp: 0.5 }, desc: 'Di chuyển thoải mái.' },
  { id: 'p_pro',   slot: 'shorts', rar: 2, price: 24000, col: 0xf2c230, name: 'Quần thi đấu',       mods: { jmp: 1, spd: 0.25 }, desc: 'Bật rất cao.' },
  { id: 'w_band',  slot: 'wrist',  rar: 0, price: 2100,  col: 0xffffff, name: 'Băng thấm mồ hôi',   mods: { ctl: 0.75 }, desc: 'Tay khô, cầm chắc.' },
  { id: 'w_weight',slot: 'wrist',  rar: 1, price: 7500,  col: 0x3a3a46, name: 'Băng tạ',            mods: { pow: 1 }, desc: 'Nặng tay: đập mạnh.' },
  { id: 'w_pro',   slot: 'wrist',  rar: 2, price: 24000, col: 0xf2c230, name: 'Bao tay thi đấu',    mods: { ctl: 1, rch: 0.25 }, desc: 'Cổ tay vững và với xa hơn.' },
  { id: 'h_band',  slot: 'head',   rar: 0, price: 2100,  col: 0xe8503a, name: 'Khăn buộc đầu',      mods: { sta: 0.75 }, desc: 'Mồ hôi không vào mắt, đỡ mệt.' },
  { id: 'h_focus', slot: 'head',   rar: 1, price: 7500,  col: 0x2f8f6a, name: 'Mũ lưỡi trai',       mods: { ctl: 1 }, desc: 'Đánh chuẩn hơn.' },
  { id: 'h_pro',   slot: 'head',   rar: 2, price: 24000, col: 0xf2c230, name: 'Vương miện vô địch', mods: { rch: 0.75, ctl: 0.5 }, desc: 'Đọc cầu sớm, với xa.' },
  { id: 'e_sport', slot: 'face',   rar: 0, price: 2100,  col: 0x4fb8e8, name: 'Kính thể thao',      mods: { ctl: 0.75 }, desc: 'Nhìn cầu rõ, đánh chuẩn hơn.' },
  { id: 'e_shade', slot: 'face',   rar: 1, price: 7500,  col: 0x23262f, name: 'Kính râm',           mods: { spd: 0.5, pow: 0.5 }, desc: 'Ngầu nên chạy hăng, đập hăng.' },
  { id: 'e_pro',   slot: 'face',   rar: 2, price: 24000, col: 0xf2c230, name: 'Kính phi công',      mods: { rch: 1, ctl: 0.25 }, desc: 'Thấy cầu từ xa, với sớm.' },
  { id: 'n_towel', slot: 'neck',   rar: 0, price: 2100,  col: 0xffffff, name: 'Khăn lau mồ hôi',    mods: { sta: 0.75 }, desc: 'Lau khô nhanh, đỡ mệt.' },
  { id: 'n_chain', slot: 'neck',   rar: 1, price: 7500,  col: 0x4fd6e0, name: 'Dây chuyền may mắn', mods: { ctl: 0.5, rch: 0.5 }, desc: 'Bình tĩnh và với xa hơn.' },
  { id: 'n_medal', slot: 'neck',   rar: 2, price: 24000, col: 0xf2c230, name: 'Huy chương vàng',    mods: { pow: 1, rch: 0.25 }, desc: 'Khí thế nhà vô địch.' },
  { id: 'n_bell',  slot: 'neck',   rar: 0, price: 2100,  col: 0xe8503a, name: 'Vòng cổ chuông',     mods: { spd: 0.75 }, desc: 'Chuông reo rộn ràng, chạy hăng.' },
  { id: 'n_bow',   slot: 'neck',   rar: 1, price: 7500,  col: 0x8a5cf0, name: 'Nơ cổ',              mods: { ctl: 0.5, jmp: 0.5 }, desc: 'Lịch lãm: khéo và nhẹ chân.' },
  { id: 'n_pearl', slot: 'neck',   rar: 2, price: 24000, col: 0xfff6ee, name: 'Vòng ngọc trai',     mods: { sta: 0.75, ctl: 0.5 }, desc: 'Thư thái, bền sức và khéo.' },
  { id: 'b_pack',  slot: 'back',   rar: 0, price: 2100,  col: 0x2fa8a0, name: 'Balo nước',          mods: { sta: 0.75 }, desc: 'Luôn có nước uống.' },
  { id: 'b_bag',   slot: 'back',   rar: 1, price: 7500,  col: 0xd9483b, name: 'Túi vợt dự phòng',   mods: { pow: 1 }, desc: 'Vợt căng dây mới, đập mạnh.' },
  { id: 'b_wings', slot: 'back',   rar: 2, price: 24000, col: 0xfff3c4, name: 'Đôi cánh nhỏ',       mods: { jmp: 1, spd: 0.25 }, desc: 'Bật cao như bay.' },
  { id: 'bc_head', slot: 'head', set: 'beach', rar: 0, price: 2100, col: 0xf2d28a, name: 'Mũ rơm', mods: { sta: 0.75 }, desc: 'Che nắng, đỡ mệt.' },
  { id: 'bc_shirt', slot: 'shirt', set: 'beach', rar: 0, price: 2100, col: 0x2ec4b6, name: 'Áo hoa đi biển', mods: { spd: 0.75 }, desc: 'Mát và nhẹ, chạy nhanh.' },
  { id: 'bc_pants', slot: 'shorts', set: 'beach', rar: 0, price: 2100, col: 0xff8a3d, name: 'Quần bơi', mods: { jmp: 0.75 }, desc: 'Thoải mái bật nhảy.' },
  { id: 'bc_shoes', slot: 'shoes', set: 'beach', rar: 0, price: 2100, col: 0xffd23f, name: 'Dép quai hậu', mods: { ctl: 0.75 }, desc: 'Bám sân, đứng vững.' },
  { id: 'bc_back', slot: 'back', set: 'beach', rar: 0, price: 2100, col: 0xff5e7a, name: 'Phao bơi', mods: { sta: 0.75 }, desc: 'Vui là khỏe.' },
  { id: 'nj_head', slot: 'head', set: 'ninja', rar: 1, price: 7500, col: 0x2b2f45, name: 'Khăn trùm ninja', mods: { spd: 1 }, desc: 'Nhẹ đầu, lướt nhanh.' },
  { id: 'nj_shirt', slot: 'shirt', set: 'ninja', rar: 1, price: 7500, col: 0x2b2f45, name: 'Áo ninja', mods: { ctl: 0.5, spd: 0.5 }, desc: 'Gọn gàng, nhanh và khéo.' },
  { id: 'nj_pants', slot: 'shorts', set: 'ninja', rar: 1, price: 7500, col: 0x23263a, name: 'Quần ninja', mods: { spd: 0.5, jmp: 0.5 }, desc: 'Bó gọn, nhanh và bật tốt.' },
  { id: 'nj_shoes', slot: 'shoes', set: 'ninja', rar: 1, price: 7500, col: 0x2b2f45, name: 'Giày ninja', mods: { spd: 1 }, desc: 'Êm như mèo, chạy rất nhanh.' },
  { id: 'nj_back', slot: 'back', set: 'ninja', rar: 1, price: 7500, col: 0x8a2f2f, name: 'Kiếm gỗ', mods: { pow: 1 }, desc: 'Khí thế kiếm sĩ, đập mạnh.' },
  { id: 'pr_head', slot: 'head', set: 'pirate', rar: 1, price: 7500, col: 0x2a2430, name: 'Mũ thuyền trưởng', mods: { pow: 1 }, desc: 'Oai phong, đập mạnh.' },
  { id: 'pr_shirt', slot: 'shirt', set: 'pirate', rar: 1, price: 7500, col: 0xfff6e8, name: 'Áo sọc thủy thủ', mods: { sta: 1 }, desc: 'Dẻo dai như dân đi biển.' },
  { id: 'pr_pants', slot: 'shorts', set: 'pirate', rar: 1, price: 7500, col: 0x7a5230, name: 'Quần ống rộng', mods: { pow: 0.5, sta: 0.5 }, desc: 'Trụ vững, bền sức.' },
  { id: 'pr_shoes', slot: 'shoes', set: 'pirate', rar: 1, price: 7500, col: 0x5a3d22, name: 'Bốt da', mods: { pow: 1 }, desc: 'Trụ chắc, đập mạnh.' },
  { id: 'pr_back', slot: 'back', set: 'pirate', rar: 1, price: 7500, col: 0x8a5a2b, name: 'Rương kho báu', mods: { rch: 1 }, desc: 'Tham nên với rất xa.' },
  { id: 'as_head', slot: 'head', set: 'astro', rar: 2, price: 24000, col: 0xf4f6fa, name: 'Mũ phi hành gia', mods: { jmp: 1, rch: 0.25 }, desc: 'Bật như không trọng lực.' },
  { id: 'as_shirt', slot: 'shirt', set: 'astro', rar: 2, price: 24000, col: 0xf4f6fa, name: 'Áo du hành', mods: { sta: 1, jmp: 0.25 }, desc: 'Có bình dưỡng khí, rất bền sức.' },
  { id: 'as_pants', slot: 'shorts', set: 'astro', rar: 2, price: 24000, col: 0xf4f6fa, name: 'Quần du hành', mods: { jmp: 1, sta: 0.25 }, desc: 'Bật cao.' },
  { id: 'as_shoes', slot: 'shoes', set: 'astro', rar: 2, price: 24000, col: 0xdfe5ee, name: 'Giày mặt trăng', mods: { jmp: 1, ctl: 0.25 }, desc: 'Đế nảy như trên mặt trăng.' },
  { id: 'as_back', slot: 'back', set: 'astro', rar: 2, price: 24000, col: 0x4f8fe8, name: 'Ba lô phản lực', mods: { spd: 1, jmp: 0.25 }, desc: 'Phóng vèo vèo.' },
  { id: 'ry_head', slot: 'head', set: 'royal', rar: 2, price: 24000, col: 0xf2c230, name: 'Vương miện hoàng gia', mods: { ctl: 1, rch: 0.25 }, desc: 'Điềm tĩnh, chính xác.' },
  { id: 'ry_shirt', slot: 'shirt', set: 'royal', rar: 2, price: 24000, col: 0x6a3fd0, name: 'Áo hoàng tộc', mods: { ctl: 1, sta: 0.25 }, desc: 'Thanh lịch, đánh rất khéo.' },
  { id: 'ry_pants', slot: 'shorts', set: 'royal', rar: 2, price: 24000, col: 0xfff6ee, name: 'Quần hoàng tộc', mods: { sta: 1, jmp: 0.25 }, desc: 'Ung dung cả trận không mỏi.' },
  { id: 'ry_shoes', slot: 'shoes', set: 'royal', rar: 2, price: 24000, col: 0xf2c230, name: 'Giày nạm vàng', mods: { spd: 1, ctl: 0.25 }, desc: 'Bước đi nhẹ mà nhanh.' },
  { id: 'ry_back', slot: 'back', set: 'royal', rar: 2, price: 24000, col: 0xc22a3a, name: 'Áo choàng đỏ', mods: { rch: 1, sta: 0.25 }, desc: 'Tung áo choàng, với thật xa.' },
  { id: 'hr_head', slot: 'head', set: 'hero', rar: 2, price: 24000, col: 0xe0303a, name: 'Mũ siêu nhân', mods: { pow: 1, jmp: 0.25 }, desc: 'Sức mạnh chính nghĩa.' },
  { id: 'hr_shirt', slot: 'shirt', set: 'hero', rar: 2, price: 24000, col: 0xe0303a, name: 'Áo siêu nhân', mods: { pow: 1, sta: 0.25 }, desc: 'Đập như sấm.' },
  { id: 'hr_pants', slot: 'shorts', set: 'hero', rar: 2, price: 24000, col: 0x2f5fd9, name: 'Quần siêu nhân', mods: { jmp: 1, pow: 0.25 }, desc: 'Bật lên như bay.' },
  { id: 'hr_shoes', slot: 'shoes', set: 'hero', rar: 2, price: 24000, col: 0xffd23f, name: 'Bốt siêu nhân', mods: { jmp: 1, spd: 0.25 }, desc: 'Nảy cao, nhanh hơn một chút.' },
  { id: 'hr_back', slot: 'back', set: 'hero', rar: 2, price: 24000, col: 0x2f5fd9, name: 'Áo choàng xanh', mods: { pow: 1, spd: 0.25 }, desc: 'Bay vào đập cầu.' },
  { id: 'wn_head', slot: 'head', set: 'winter', rar: 0, price: 2100, col: 0xd9483b, name: 'Mũ len', mods: { ctl: 0.75 }, desc: 'Ấm đầu, tỉnh táo.' },
  { id: 'wn_shirt', slot: 'shirt', set: 'winter', rar: 0, price: 2100, col: 0x2f8f6a, name: 'Áo len', mods: { sta: 0.75 }, desc: 'Ấm người, bền sức.' },
  { id: 'wn_pants', slot: 'shorts', set: 'winter', rar: 0, price: 2100, col: 0x4a5578, name: 'Quần nỉ', mods: { ctl: 0.75 }, desc: 'Ôm chân, bước chuẩn.' },
  { id: 'wn_shoes', slot: 'shoes', set: 'winter', rar: 0, price: 2100, col: 0xffffff, name: 'Giày tuyết', mods: { jmp: 0.75 }, desc: 'Đế dày nảy tốt.' },
  { id: 'wn_back', slot: 'back', set: 'winter', rar: 0, price: 2100, col: 0x4fb8e8, name: 'Ván trượt tuyết', mods: { spd: 0.75 }, desc: 'Máu tốc độ.' },
  { id: 'cb_head', slot: 'head', set: 'cowboy', rar: 1, price: 7500, col: 0x9a6a3a, name: 'Mũ cao bồi', mods: { rch: 1 }, desc: 'Mắt tinh, với xa.' },
  { id: 'cb_shirt', slot: 'shirt', set: 'cowboy', rar: 1, price: 7500, col: 0xc94f3a, name: 'Áo ghi-lê', mods: { sta: 0.5, pow: 0.5 }, desc: 'Dẻo dai và khỏe.' },
  { id: 'cb_pants', slot: 'shorts', set: 'cowboy', rar: 1, price: 7500, col: 0x3f6fd9, name: 'Quần bò', mods: { sta: 1 }, desc: 'Bền bỉ.' },
  { id: 'cb_shoes', slot: 'shoes', set: 'cowboy', rar: 1, price: 7500, col: 0x7a5230, name: 'Bốt cao bồi', mods: { pow: 1 }, desc: 'Trụ chắc, đập mạnh.' },
  { id: 'cb_back', slot: 'back', set: 'cowboy', rar: 1, price: 7500, col: 0xd9b36a, name: 'Cuộn dây thừng', mods: { rch: 1 }, desc: 'Quăng dây quen tay nên với xa.' },
  { id: 'ch_head', slot: 'head', set: 'chef', rar: 1, price: 7500, col: 0xffffff, name: 'Mũ đầu bếp', mods: { ctl: 1 }, desc: 'Tỉ mỉ từng li.' },
  { id: 'ch_shirt', slot: 'shirt', set: 'chef', rar: 1, price: 7500, col: 0xffffff, name: 'Áo bếp', mods: { ctl: 0.5, sta: 0.5 }, desc: 'Khéo tay và quen đứng lâu.' },
  { id: 'ch_pants', slot: 'shorts', set: 'chef', rar: 1, price: 7500, col: 0x3a3a46, name: 'Quần ca rô', mods: { sta: 1 }, desc: 'Đứng bếp cả ngày không mỏi.' },
  { id: 'ch_shoes', slot: 'shoes', set: 'chef', rar: 1, price: 7500, col: 0x2b2f45, name: 'Giày bếp', mods: { ctl: 1 }, desc: 'Chống trượt, đứng vững.' },
  { id: 'ch_back', slot: 'back', set: 'chef', rar: 1, price: 7500, col: 0x3a3a46, name: 'Chảo rán', mods: { pow: 1 }, desc: 'Vung chảo quen tay nên đập mạnh.' },
  { id: 'wz_head', slot: 'head', set: 'wizard', rar: 2, price: 24000, col: 0x4b2a9a, name: 'Mũ phù thủy', mods: { rch: 1, ctl: 0.25 }, desc: 'Đoán trước đường cầu.' },
  { id: 'wz_shirt', slot: 'shirt', set: 'wizard', rar: 2, price: 24000, col: 0x4b2a9a, name: 'Áo sao đêm', mods: { ctl: 1, rch: 0.25 }, desc: 'Điều cầu như có phép.' },
  { id: 'wz_pants', slot: 'shorts', set: 'wizard', rar: 2, price: 24000, col: 0x2f2466, name: 'Quần pháp sư', mods: { sta: 1, ctl: 0.25 }, desc: 'Thong thả, bền sức.' },
  { id: 'wz_shoes', slot: 'shoes', set: 'wizard', rar: 2, price: 24000, col: 0x7a4fd6, name: 'Giày mũi cong', mods: { rch: 1, jmp: 0.25 }, desc: 'Bước dài kỳ lạ.' },
  { id: 'wz_back', slot: 'back', set: 'wizard', rar: 2, price: 24000, col: 0x6a3fd0, name: 'Áo choàng tím', mods: { ctl: 1, sta: 0.25 }, desc: 'Bình tĩnh tuyệt đối.' },
  { id: 'dv_head', slot: 'head', set: 'diver', rar: 0, price: 2100, col: 0x23b5c9, name: 'Kính lặn ống thở', mods: { sta: 0.75 }, desc: 'Thở đều, bền sức.' },
  { id: 'dv_shirt', slot: 'shirt', set: 'diver', rar: 0, price: 2100, col: 0x1f4f6a, name: 'Áo lặn', mods: { spd: 0.75 }, desc: 'Trơn như cá, lướt nhanh.' },
  { id: 'dv_pants', slot: 'shorts', set: 'diver', rar: 0, price: 2100, col: 0x1f4f6a, name: 'Quần lặn', mods: { sta: 0.75 }, desc: 'Giữ ấm cơ, đỡ mỏi.' },
  { id: 'dv_shoes', slot: 'shoes', set: 'diver', rar: 0, price: 2100, col: 0xffd23f, name: 'Giày lội nước', mods: { spd: 0.75 }, desc: 'Lướt như cá trên sàn ướt.' },
  { id: 'dv_back', slot: 'back', set: 'diver', rar: 0, price: 2100, col: 0xffc531, name: 'Bình dưỡng khí', mods: { sta: 0.75 }, desc: 'Không bao giờ hụt hơi.' },
  { id: 'rk_head', slot: 'head', set: 'rock', rar: 1, price: 7500, col: 0xff3d9a, name: 'Tóc mào gà', mods: { pow: 1 }, desc: 'Máu lửa, đập mạnh.' },
  { id: 'rk_shirt', slot: 'shirt', set: 'rock', rar: 1, price: 7500, col: 0x23232b, name: 'Áo da đinh tán', mods: { pow: 0.5, spd: 0.5 }, desc: 'Ngầu và khỏe.' },
  { id: 'rk_pants', slot: 'shorts', set: 'rock', rar: 1, price: 7500, col: 0x2b2f45, name: 'Quần bó rách gối', mods: { spd: 1 }, desc: 'Chạy như trên sân khấu.' },
  { id: 'rk_shoes', slot: 'shoes', set: 'rock', rar: 1, price: 7500, col: 0x23232b, name: 'Bốt đế dày', mods: { pow: 1 }, desc: 'Dậm chân là rung sân.' },
  { id: 'rk_back', slot: 'back', set: 'rock', rar: 1, price: 7500, col: 0xd9483b, name: 'Đàn ghi-ta điện', mods: { pow: 1 }, desc: 'Vung vợt như vung đàn.' },
  { id: 'dt_head', slot: 'head', set: 'detective', rar: 1, price: 7500, col: 0xc9a66b, name: 'Mũ thám tử', mods: { ctl: 1 }, desc: 'Quan sát tinh tường, đặt cầu chuẩn.' },
  { id: 'dt_shirt', slot: 'shirt', set: 'detective', rar: 1, price: 7500, col: 0xc9a66b, name: 'Áo măng tô', mods: { rch: 0.5, ctl: 0.5 }, desc: 'Điềm đạm, với xa.' },
  { id: 'dt_pants', slot: 'shorts', set: 'detective', rar: 1, price: 7500, col: 0x5a4a3a, name: 'Quần tây', mods: { ctl: 1 }, desc: 'Bước chuẩn từng li.' },
  { id: 'dt_shoes', slot: 'shoes', set: 'detective', rar: 1, price: 7500, col: 0x3a2a1a, name: 'Giày da êm', mods: { spd: 1 }, desc: 'Đi không tiếng động, nhanh.' },
  { id: 'dt_back', slot: 'back', set: 'detective', rar: 1, price: 7500, col: 0xf2c230, name: 'Kính lúp', mods: { rch: 1 }, desc: 'Soi ra đường cầu từ xa.' },
  { id: 'rb_head', slot: 'head', set: 'robot', rar: 2, price: 24000, col: 0x9aa5b8, name: 'Mũ rô-bốt', mods: { ctl: 1, sta: 0.25 }, desc: 'Tính toán chính xác.' },
  { id: 'rb_shirt', slot: 'shirt', set: 'robot', rar: 2, price: 24000, col: 0x8a93a6, name: 'Giáp rô-bốt', mods: { sta: 1, pow: 0.25 }, desc: 'Pin trâu, không biết mệt.' },
  { id: 'rb_pants', slot: 'shorts', set: 'robot', rar: 2, price: 24000, col: 0x6a7386, name: 'Chân máy', mods: { pow: 1, sta: 0.25 }, desc: 'Trụ vững như cột thép.' },
  { id: 'rb_shoes', slot: 'shoes', set: 'robot', rar: 2, price: 24000, col: 0x5a6478, name: 'Giày lò xo máy', mods: { jmp: 1, pow: 0.25 }, desc: 'Bật bằng pít-tông.' },
  { id: 'rb_back', slot: 'back', set: 'robot', rar: 2, price: 24000, col: 0x4a5568, name: 'Khối pin', mods: { sta: 1, spd: 0.25 }, desc: 'Sạc đầy năng lượng.' },
  { id: 'an_head', slot: 'head', set: 'angel', rar: 3, price: 18000, col: 0xffe18a, name: 'Vòng hào quang', mods: { ctl: 1, rch: 0.5 }, desc: 'Tâm tĩnh như nước, thấy trước mọi đường cầu.' },
  { id: 'an_shirt', slot: 'shirt', set: 'angel', rar: 3, price: 18000, col: 0xfffaf0, name: 'Áo thiên sứ', mods: { sta: 1, ctl: 0.5 }, desc: 'Nhẹ như mây, không biết mệt.' },
  { id: 'an_pants', slot: 'shorts', set: 'angel', rar: 3, price: 18000, col: 0xfffaf0, name: 'Quần mây', mods: { jmp: 1, sta: 0.5 }, desc: 'Bật lên như bay.' },
  { id: 'an_shoes', slot: 'shoes', set: 'angel', rar: 3, price: 18000, col: 0xffe18a, name: 'Giày ánh sáng', mods: { spd: 1, jmp: 0.5 }, desc: 'Lướt như tia sáng.' },
  { id: 'an_back', slot: 'back', set: 'angel', rar: 3, price: 18000, col: 0xffffff, name: 'Đôi cánh thiên thần', mods: { jmp: 1, rch: 0.5 }, desc: 'Bay lên đón cầu.' },
  { id: 'sm_head', slot: 'head', set: 'samurai', rar: 3, price: 18000, col: 0x8a1f2a, name: 'Mũ trụ samurai', mods: { pow: 1, ctl: 0.5 }, desc: 'Một nhát quyết định.' },
  { id: 'sm_shirt', slot: 'shirt', set: 'samurai', rar: 3, price: 18000, col: 0xa3242f, name: 'Giáp samurai', mods: { pow: 1, sta: 0.5 }, desc: 'Vững như thành.' },
  { id: 'sm_pants', slot: 'shorts', set: 'samurai', rar: 3, price: 18000, col: 0x2a2440, name: 'Quần hakama', mods: { ctl: 1, pow: 0.5 }, desc: 'Bước chân kiếm sĩ, chuẩn và chắc.' },
  { id: 'sm_shoes', slot: 'shoes', set: 'samurai', rar: 3, price: 18000, col: 0xd9b36a, name: 'Dép rơm', mods: { spd: 1, ctl: 0.5 }, desc: 'Áp sát cực nhanh.' },
  { id: 'sm_back', slot: 'back', set: 'samurai', rar: 3, price: 18000, col: 0xc22a3a, name: 'Cờ hiệu', mods: { pow: 1, rch: 0.5 }, desc: 'Khí thế ra trận.' },
  { id: 'be_head', slot: 'head', set: 'bee', rar: 0, price: 2100, col: 0x23232b, name: 'Râu ong', mods: { rch: 0.75 }, desc: 'Đánh hơi đường cầu từ xa.' },
  { id: 'be_shirt', slot: 'shirt', set: 'bee', rar: 0, price: 2100, col: 0xffd23f, name: 'Áo sọc ong', mods: { sta: 0.75 }, desc: 'Chăm chỉ không biết mệt.' },
  { id: 'be_pants', slot: 'shorts', set: 'bee', rar: 0, price: 2100, col: 0x23232b, name: 'Quần ong', mods: { jmp: 0.75 }, desc: 'Bật như cất cánh.' },
  { id: 'be_shoes', slot: 'shoes', set: 'bee', rar: 0, price: 2100, col: 0xffd23f, name: 'Giày mật', mods: { jmp: 0.75 }, desc: 'Dính mật nên bật nảy tưng tưng.' },
  { id: 'be_back', slot: 'back', set: 'bee', rar: 0, price: 2100, col: 0xbfeaff, name: 'Cánh ong', mods: { jmp: 0.75 }, desc: 'Vỗ cánh bật cao.' },
  { id: 'po_head', slot: 'head', set: 'police', rar: 1, price: 7500, col: 0x1f3f8a, name: 'Mũ cảnh sát', mods: { ctl: 1 }, desc: 'Nghiêm túc, chuẩn xác.' },
  { id: 'po_shirt', slot: 'shirt', set: 'police', rar: 1, price: 7500, col: 0x2f5fd9, name: 'Áo cảnh phục', mods: { sta: 0.5, ctl: 0.5 }, desc: 'Kỷ luật và bền bỉ.' },
  { id: 'po_pants', slot: 'shorts', set: 'police', rar: 1, price: 7500, col: 0x1f2f5a, name: 'Quần cảnh phục', mods: { sta: 1 }, desc: 'Tuần tra cả ngày không mỏi.' },
  { id: 'po_shoes', slot: 'shoes', set: 'police', rar: 1, price: 7500, col: 0x23232b, name: 'Giày tuần tra', mods: { spd: 1 }, desc: 'Đuổi kịp mọi đường cầu.' },
  { id: 'po_back', slot: 'back', set: 'police', rar: 1, price: 7500, col: 0x23232b, name: 'Dùi cui', mods: { pow: 1 }, desc: 'Ra đòn dứt khoát.' },
  { id: 'pk_head', slot: 'head', set: 'pumpkin', rar: 1, price: 7500, col: 0xff8a1f, name: 'Mũ bí ngô', mods: { rch: 1 }, desc: 'Dọa đối thủ, với xa.' },
  { id: 'pk_shirt', slot: 'shirt', set: 'pumpkin', rar: 1, price: 7500, col: 0x23232b, name: 'Áo bộ xương', mods: { spd: 0.5, jmp: 0.5 }, desc: 'Nhẹ tênh, nhanh và bật tốt.' },
  { id: 'pk_pants', slot: 'shorts', set: 'pumpkin', rar: 1, price: 7500, col: 0x23232b, name: 'Quần bộ xương', mods: { spd: 1 }, desc: 'Chạy lạch cạch rất nhanh.' },
  { id: 'pk_shoes', slot: 'shoes', set: 'pumpkin', rar: 1, price: 7500, col: 0xff8a1f, name: 'Giày bí ngô', mods: { jmp: 1 }, desc: 'Nảy như quả bí lăn.' },
  { id: 'pk_back', slot: 'back', set: 'pumpkin', rar: 1, price: 7500, col: 0x9a6a3a, name: 'Chổi phù thủy', mods: { rch: 1 }, desc: 'Quét được cầu ở xa.' },
  { id: 'dn_head', slot: 'head', set: 'dino', rar: 2, price: 24000, col: 0x4caf50, name: 'Mũ khủng long', mods: { pow: 1, rch: 0.25 }, desc: 'Gầm lên rồi đập.' },
  { id: 'dn_shirt', slot: 'shirt', set: 'dino', rar: 2, price: 24000, col: 0x4caf50, name: 'Áo khủng long', mods: { sta: 1, pow: 0.25 }, desc: 'Da dày, lì đòn.' },
  { id: 'dn_pants', slot: 'shorts', set: 'dino', rar: 2, price: 24000, col: 0x3d8f41, name: 'Quần khủng long', mods: { pow: 1, sta: 0.25 }, desc: 'Chân trụ khổng lồ.' },
  { id: 'dn_shoes', slot: 'shoes', set: 'dino', rar: 2, price: 24000, col: 0x3d8f41, name: 'Chân khủng long', mods: { pow: 1, jmp: 0.25 }, desc: 'Dậm một cái rung sân.' },
  { id: 'dn_back', slot: 'back', set: 'dino', rar: 2, price: 24000, col: 0x4caf50, name: 'Đuôi khủng long', mods: { rch: 1, pow: 0.25 }, desc: 'Giữ thăng bằng khi với xa.' },
  { id: 'fa_head', slot: 'head', set: 'fairy', rar: 2, price: 24000, col: 0xff9fd6, name: 'Vòng hoa', mods: { ctl: 1, sta: 0.25 }, desc: 'Dịu dàng, khéo léo.' },
  { id: 'fa_shirt', slot: 'shirt', set: 'fairy', rar: 2, price: 24000, col: 0xff9fd6, name: 'Áo tiên hoa', mods: { jmp: 1, ctl: 0.25 }, desc: 'Nhẹ như cánh hoa.' },
  { id: 'fa_pants', slot: 'shorts', set: 'fairy', rar: 2, price: 24000, col: 0xc59bff, name: 'Váy cánh hoa', mods: { jmp: 1, spd: 0.25 }, desc: 'Xoay và bật nhẹ nhàng.' },
  { id: 'fa_shoes', slot: 'shoes', set: 'fairy', rar: 2, price: 24000, col: 0xfff0a8, name: 'Giày phấn hoa', mods: { spd: 1, jmp: 0.25 }, desc: 'Lướt trên đầu ngón chân.' },
  { id: 'fa_back', slot: 'back', set: 'fairy', rar: 2, price: 24000, col: 0x7fe3ff, name: 'Cánh bướm', mods: { jmp: 1, rch: 0.25 }, desc: 'Bay lên đón cầu.' },
  { id: 'dm_head', slot: 'head', set: 'demon', rar: 3, price: 18000, col: 0x8a1020, name: 'Sừng ác quỷ', mods: { pow: 1, spd: 0.5 }, desc: 'Hung hãn tột độ, đập như trời giáng.' },
  { id: 'dm_shirt', slot: 'shirt', set: 'demon', rar: 3, price: 18000, col: 0x5a0c18, name: 'Áo lửa địa ngục', mods: { pow: 1, sta: 0.5 }, desc: 'Sức nóng không tắt.' },
  { id: 'dm_pants', slot: 'shorts', set: 'demon', rar: 3, price: 18000, col: 0x2a0a10, name: 'Quần bóng đêm', mods: { sta: 1, pow: 0.5 }, desc: 'Lì lợm, không biết mệt.' },
  { id: 'dm_shoes', slot: 'shoes', set: 'demon', rar: 3, price: 18000, col: 0x8a1020, name: 'Móng quỷ', mods: { jmp: 1, spd: 0.5 }, desc: 'Bám sân rồi bật vọt lên.' },
  { id: 'dm_back', slot: 'back', set: 'demon', rar: 3, price: 18000, col: 0x5a1030, name: 'Cánh dơi', mods: { jmp: 1, pow: 0.5 }, desc: 'Vọt lên rồi bổ xuống.' },
  { id: 'bc_racket', slot: 'racket', set: 'beach', rar: 0, price: 2100, col: 0xff8a3d, name: 'Vợt bãi biển', mods: { ctl: 0.75 }, desc: 'Nhẹ như đánh chơi trên cát.' },
  { id: 'wn_racket', slot: 'racket', set: 'winter', rar: 0, price: 2100, col: 0xd9483b, name: 'Vợt kẹo gậy', mods: { ctl: 0.75 }, desc: 'Ngọt tay, đặt cầu chuẩn.' },
  { id: 'dv_racket', slot: 'racket', set: 'diver', rar: 0, price: 2100, col: 0x23b5c9, name: 'Vợt san hô', mods: { rch: 0.75 }, desc: 'Dài tay như bơi sải.' },
  { id: 'be_racket', slot: 'racket', set: 'bee', rar: 0, price: 2100, col: 0xffd23f, name: 'Vợt tổ ong', mods: { ctl: 0.75 }, desc: 'Chích đúng chỗ hiểm.' },
  { id: 'nj_racket', slot: 'racket', set: 'ninja', rar: 1, price: 7500, col: 0x2b2f45, name: 'Vợt bóng đêm', mods: { ctl: 1 }, desc: 'Ra đòn không tiếng động, cực chuẩn.' },
  { id: 'pr_racket', slot: 'racket', set: 'pirate', rar: 1, price: 7500, col: 0x7a5230, name: 'Vợt thuyền trưởng', mods: { pow: 1 }, desc: 'Nặng như mái chèo, đập mạnh.' },
  { id: 'cb_racket', slot: 'racket', set: 'cowboy', rar: 1, price: 7500, col: 0x9a6a3a, name: 'Vợt cao bồi', mods: { rch: 1 }, desc: 'Quăng như thòng lọng, với xa.' },
  { id: 'ch_racket', slot: 'racket', set: 'chef', rar: 1, price: 7500, col: 0x3a3a46, name: 'Vợt chảo gang', mods: { pow: 1 }, desc: 'Vung như lật chảo, rất lực.' },
  { id: 'rk_racket', slot: 'racket', set: 'rock', rar: 1, price: 7500, col: 0x23232b, name: 'Vợt đinh tán', mods: { pow: 1 }, desc: 'Quẩy tới bến.' },
  { id: 'dt_racket', slot: 'racket', set: 'detective', rar: 1, price: 7500, col: 0xc9a66b, name: 'Vợt suy luận', mods: { ctl: 1 }, desc: 'Tính trước từng đường cầu.' },
  { id: 'po_racket', slot: 'racket', set: 'police', rar: 1, price: 7500, col: 0x2f5fd9, name: 'Vợt công lý', mods: { ctl: 1 }, desc: 'Chuẩn mực từng cú đánh.' },
  { id: 'pk_racket', slot: 'racket', set: 'pumpkin', rar: 1, price: 7500, col: 0xff8a1f, name: 'Vợt bí ngô', mods: { rch: 1 }, desc: 'Dài và ma quái.' },
  { id: 'as_racket', slot: 'racket', set: 'astro', rar: 2, price: 24000, col: 0xf4f6fa, name: 'Vợt phản lực', mods: { pow: 1, jmp: 0.25 }, desc: 'Có động cơ đẩy sau mỗi cú đập.' },
  { id: 'ry_racket', slot: 'racket', set: 'royal', rar: 2, price: 24000, col: 0xf2c230, name: 'Quyền trượng hoàng gia', mods: { ctl: 1, rch: 0.25 }, desc: 'Uy nghi, chính xác.' },
  { id: 'hr_racket', slot: 'racket', set: 'hero', rar: 2, price: 24000, col: 0xe0303a, name: 'Vợt sấm sét', mods: { pow: 1, spd: 0.25 }, desc: 'Giáng xuống như sét.' },
  { id: 'wz_racket', slot: 'racket', set: 'wizard', rar: 2, price: 24000, col: 0x6a3fd0, name: 'Gậy phép', mods: { ctl: 1, rch: 0.25 }, desc: 'Điều cầu bằng phép thuật.' },
  { id: 'rb_racket', slot: 'racket', set: 'robot', rar: 2, price: 24000, col: 0x8a93a6, name: 'Vợt cơ khí', mods: { pow: 1, sta: 0.25 }, desc: 'Pít-tông trợ lực mỗi cú đánh.' },
  { id: 'dn_racket', slot: 'racket', set: 'dino', rar: 2, price: 24000, col: 0x4caf50, name: 'Vợt răng nanh', mods: { pow: 1, rch: 0.25 }, desc: 'Ngoạm lấy cầu mà quật.' },
  { id: 'fa_racket', slot: 'racket', set: 'fairy', rar: 2, price: 24000, col: 0xff9fd6, name: 'Vợt cánh hoa', mods: { ctl: 1, jmp: 0.25 }, desc: 'Nhẹ như cánh hoa, rất khéo.' },
  { id: 'an_racket', slot: 'racket', set: 'angel', rar: 3, price: 18000, col: 0xfffaf0, name: 'Vợt thiên sứ', mods: { ctl: 1, rch: 0.5 }, desc: 'Mỗi cú đánh đều được dẫn lối.' },
  { id: 'sm_racket', slot: 'racket', set: 'samurai', rar: 3, price: 18000, col: 0xa3242f, name: 'Vợt katana', mods: { pow: 1, ctl: 0.5 }, desc: 'Một nhát dứt điểm, sắc và chuẩn.' },
  { id: 'dm_racket', slot: 'racket', set: 'demon', rar: 3, price: 18000, col: 0x8a1020, name: 'Vợt địa ngục', mods: { pow: 1, rch: 0.5 }, desc: 'Rực lửa mỗi cú đập.' },
  { id: 'fb_shirt', slot: 'shirt', set: 'football', rar: 0, price: 2100, col: 0x2f8f6a, name: 'Áo đấu sọc', mods: { sta: 0.75 }, desc: 'Chạy cả trận không mỏi.' },
  { id: 'fb_pants', slot: 'shorts', set: 'football', rar: 0, price: 2100, col: 0xffffff, name: 'Quần đá bóng', mods: { jmp: 0.75 }, desc: 'Bật đánh đầu rất cao.' },
  { id: 'fb_shoes', slot: 'shoes', set: 'football', rar: 0, price: 2100, col: 0x23232b, name: 'Giày đinh', mods: { spd: 0.75 }, desc: 'Bám sân, bứt tốc.' },
  { id: 'st_face', slot: 'face', set: 'student', rar: 0, price: 2100, col: 0x23232b, name: 'Kính cận', mods: { ctl: 0.75 }, desc: 'Nhìn rõ từng sợi lông cầu.' },
  { id: 'st_shirt', slot: 'shirt', set: 'student', rar: 0, price: 2100, col: 0xffffff, name: 'Áo đồng phục', mods: { sta: 0.75 }, desc: 'Gọn gàng, bền bỉ.' },
  { id: 'st_neck', slot: 'neck', set: 'student', rar: 0, price: 2100, col: 0xe0303a, name: 'Khăn quàng đỏ', mods: { spd: 0.75 }, desc: 'Tan học là chạy ùa ra sân.' },
  { id: 'st_back', slot: 'back', set: 'student', rar: 0, price: 2100, col: 0x3f6fd9, name: 'Cặp sách', mods: { sta: 0.75 }, desc: 'Đeo quen nên lưng khỏe.' },
  { id: 'th_face', slot: 'face', set: 'thief', rar: 1, price: 7500, col: 0x23232b, name: 'Mặt nạ đạo chích', mods: { jmp: 1 }, desc: 'Nhảy qua tường như chơi.' },
  { id: 'th_shirt', slot: 'shirt', set: 'thief', rar: 1, price: 7500, col: 0xf4f6fa, name: 'Áo sọc kẻ trộm', mods: { spd: 0.5, jmp: 0.5 }, desc: 'Nhẹ nhàng leo trèo.' },
  { id: 'th_back', slot: 'back', set: 'thief', rar: 1, price: 7500, col: 0xc9a66b, name: 'Bao chiến lợi phẩm', mods: { rch: 1 }, desc: 'Tay dài quen với đồ.' },
  { id: 'dc_head', slot: 'head', set: 'doctor', rar: 1, price: 7500, col: 0xc9d2e0, name: 'Gương khám bệnh', mods: { ctl: 1 }, desc: 'Soi kỹ từng đường cầu.' },
  { id: 'dc_shirt', slot: 'shirt', set: 'doctor', rar: 1, price: 7500, col: 0xffffff, name: 'Áo blouse', mods: { sta: 0.5, spd: 0.5 }, desc: 'Trực đêm quen rồi, bền và nhanh nhẹn.' },
  { id: 'dc_neck', slot: 'neck', set: 'doctor', rar: 1, price: 7500, col: 0x3a4254, name: 'Ống nghe', mods: { ctl: 0.5, rch: 0.5 }, desc: 'Nghe được nhịp cầu.' },
  { id: 'dc_wrist', slot: 'wrist', set: 'doctor', rar: 1, price: 7500, col: 0xffffff, name: 'Đồng hồ bác sĩ', mods: { ctl: 1 }, desc: 'Đúng từng giây.' },
  { id: 'bx_head', slot: 'head', set: 'boxer', rar: 1, price: 7500, col: 0xd9483b, name: 'Mũ bảo hộ quyền anh', mods: { sta: 1 }, desc: 'Chịu đòn tốt.' },
  { id: 'bx_wrist', slot: 'wrist', set: 'boxer', rar: 1, price: 7500, col: 0xd9483b, name: 'Găng đấm bốc', mods: { pow: 1 }, desc: 'Mỗi cú đập như một cú đấm.' },
  { id: 'bx_pants', slot: 'shorts', set: 'boxer', rar: 1, price: 7500, col: 0xd9483b, name: 'Quần đấm bốc', mods: { pow: 0.5, spd: 0.5 }, desc: 'Di chuyển lắt léo, trụ khỏe.' },
  { id: 'hu_head', slot: 'head', set: 'hunter', rar: 1, price: 7500, col: 0x3d7a3a, name: 'Mũ thợ săn', mods: { rch: 1 }, desc: 'Mắt tinh như cú, với xa.' },
  { id: 'hu_back', slot: 'back', set: 'hunter', rar: 1, price: 7500, col: 0x7a5230, name: 'Ống tên', mods: { rch: 0.5, ctl: 0.5 }, desc: 'Ngắm là trúng.' },
  { id: 'hu_wrist', slot: 'wrist', set: 'hunter', rar: 1, price: 7500, col: 0x7a5230, name: 'Bao tay da', mods: { ctl: 1 }, desc: 'Tay vững như kéo cung.' },
  { id: 'kn_head', slot: 'head', set: 'knight', rar: 2, price: 24000, col: 0x8f9bb0, name: 'Mũ giáp hiệp sĩ', mods: { sta: 1, pow: 0.25 }, desc: 'Không gì làm nao núng.' },
  { id: 'kn_shirt', slot: 'shirt', set: 'knight', rar: 2, price: 24000, col: 0xb8c2d4, name: 'Giáp bạc', mods: { sta: 1, ctl: 0.25 }, desc: 'Vững như thành.' },
  { id: 'kn_shoes', slot: 'shoes', set: 'knight', rar: 2, price: 24000, col: 0x9aa5b8, name: 'Giày sắt', mods: { pow: 1, sta: 0.25 }, desc: 'Trụ cực chắc.' },
  { id: 'kn_back', slot: 'back', set: 'knight', rar: 2, price: 24000, col: 0x3f6fd9, name: 'Khiên tròn', mods: { sta: 1, rch: 0.25 }, desc: 'Che chắn phía sau.' },
  { id: 'kn_racket', slot: 'racket', set: 'knight', rar: 2, price: 24000, col: 0xc9d2e0, name: 'Vợt kiếm bạc', mods: { pow: 1, ctl: 0.25 }, desc: 'Chém cầu như chém gió.' },
  { id: 'tt_head', slot: 'head', set: 'tet', rar: 2, price: 24000, col: 0xc22a3a, name: 'Khăn đóng đỏ', mods: { ctl: 1, sta: 0.25 }, desc: 'Trang trọng, điềm tĩnh.' },
  { id: 'tt_shirt', slot: 'shirt', set: 'tet', rar: 2, price: 24000, col: 0xc22a3a, name: 'Áo dài gấm', mods: { ctl: 1, rch: 0.25 }, desc: 'Thướt tha mà chuẩn xác.' },
  { id: 'tt_neck', slot: 'neck', set: 'tet', rar: 2, price: 24000, col: 0xc22a3a, name: 'Bao lì xì', mods: { sta: 1, ctl: 0.25 }, desc: 'Có lộc nên khỏe cả năm.' },
  { id: 'tt_back', slot: 'back', set: 'tet', rar: 2, price: 24000, col: 0xff9fb8, name: 'Cành đào', mods: { jmp: 1, ctl: 0.25 }, desc: 'Xuân về, lòng nhẹ bẫng.' },
  { id: 'id_face', slot: 'face', set: 'idol', rar: 2, price: 24000, col: 0xff3d9a, name: 'Kính ngôi sao', mods: { spd: 1, jmp: 0.25 }, desc: 'Tỏa sáng trên sân.' },
  { id: 'id_neck', slot: 'neck', set: 'idol', rar: 2, price: 24000, col: 0xff3d9a, name: 'Nơ sân khấu', mods: { jmp: 1, ctl: 0.25 }, desc: 'Nhảy như trên sân khấu.' },
  { id: 'ic_head', slot: 'head', set: 'ice', rar: 3, price: 18000, col: 0x7fe3ff, name: 'Vương miện băng', mods: { ctl: 1, spd: 0.5 }, desc: 'Lạnh lùng, chính xác, trượt nhanh trên băng.' },
  { id: 'ic_shirt', slot: 'shirt', set: 'ice', rar: 3, price: 18000, col: 0xcfeeff, name: 'Áo băng tuyết', mods: { sta: 1, spd: 0.5 }, desc: 'Không bao giờ đổ mồ hôi, lướt nhẹ.' },
  { id: 'ic_neck', slot: 'neck', set: 'ice', rar: 3, price: 18000, col: 0xbfeaff, name: 'Mặt dây bông tuyết', mods: { rch: 1, ctl: 0.5 }, desc: 'Đóng băng đường cầu từ xa.' },
  { id: 'ic_back', slot: 'back', set: 'ice', rar: 3, price: 18000, col: 0x9fe0ff, name: 'Cánh pha lê băng', mods: { jmp: 1, sta: 0.5 }, desc: 'Lướt trên gió lạnh.' },
  { id: 'ic_racket', slot: 'racket', set: 'ice', rar: 3, price: 18000, col: 0x7fe3ff, name: 'Vợt băng', mods: { pow: 1, ctl: 0.5 }, desc: 'Sắc như băng nhọn, đập là dứt điểm.' },
];
// outfit sets: wearing 3 pieces of one set adds +0.25 to the set's stat, all 5 pieces +0.5 (inside the same +-2 cap)
const GEAR_SETS = [{ id: 'beach', name: 'Mùa hè', stat: 'sta' }, { id: 'ninja', name: 'Ninja', stat: 'spd' }, { id: 'pirate', name: 'Hải tặc', stat: 'pow' },
  { id: 'astro', name: 'Phi hành gia', stat: 'jmp' }, { id: 'royal', name: 'Hoàng gia', stat: 'ctl' }, { id: 'hero', name: 'Siêu nhân', stat: 'pow' },
  { id: 'winter', name: 'Mùa đông', stat: 'ctl' }, { id: 'cowboy', name: 'Cao bồi', stat: 'rch' }, { id: 'chef', name: 'Đầu bếp', stat: 'ctl' }, { id: 'wizard', name: 'Pháp sư', stat: 'rch' },
  { id: 'diver', name: 'Thợ lặn', stat: 'sta' }, { id: 'rock', name: 'Rock', stat: 'pow' }, { id: 'detective', name: 'Thám tử', stat: 'ctl' }, { id: 'robot', name: 'Rô-bốt', stat: 'sta' },
  { id: 'angel', name: 'Thiên thần', stat: 'jmp' }, { id: 'samurai', name: 'Samurai', stat: 'pow' },
  { id: 'bee', name: 'Ong chăm chỉ', stat: 'spd' }, { id: 'police', name: 'Cảnh sát', stat: 'ctl' }, { id: 'pumpkin', name: 'Bí ngô', stat: 'rch' }, { id: 'dino', name: 'Khủng long', stat: 'pow' },
  { id: 'fairy', name: 'Tiên bướm', stat: 'jmp' }, { id: 'demon', name: 'Ác quỷ', stat: 'pow' },
  { id: 'football', name: 'Cầu thủ', stat: 'spd' }, { id: 'student', name: 'Học sinh', stat: 'ctl' }, { id: 'thief', name: 'Đạo chích', stat: 'spd' }, { id: 'doctor', name: 'Bác sĩ', stat: 'ctl' },
  { id: 'boxer', name: 'Võ sĩ', stat: 'pow' }, { id: 'hunter', name: 'Thợ săn', stat: 'rch' }, { id: 'knight', name: 'Hiệp sĩ', stat: 'sta' }, { id: 'tet', name: 'Tết', stat: 'ctl' },
  { id: 'idol', name: 'Thần tượng', stat: 'jmp' }, { id: 'ice', name: 'Băng giá', stat: 'ctl' }];
// ---- boss mode (apply-boss-sim.py): every boss has THREE versions of its six-piece set, one per tier - tier I drops the Hiếm (rare)
// version, tier II the Sử thi (epic) one, tier III the Huyền thoại (legendary) one. Same theme and the same shapes (`shape` = the key a
// 3D builder will use: 36 shapes for 108 items), another rarity, stat budget (1.00 / 1.25 / 1.50 per item like every item of that rarity),
// palette and name (pieces: the rare name, + ' cổ' for the epic and + ' thần' for the legendary version; the sets have names of their own). `boss` = the boss that drops the item, `tier` = the only tier that drops it; such items are never in chests, the
// daily shop, the wish list or for sale (economy.js checks g.boss). Legendary versions carry a colour type by their main stat
// (red pow, blue ctl, gold jmp, green spd, purple rch, black sta). They have 6 pieces (the new legendary sets are planned with 7).
// piece: [slot, colour, name, main stat, side stat, split (rare version = half / half instead of 1 in the main stat), text]
const BOSS_TYPE_COL = { red: 0xd0342c, blue: 0x2f6fe0, gold: 0xf2c230, green: 0x2fae5a, purple: 0x8a4fd0, black: 0x2a2a33 };
const BOSS_VERSIONS = [{ tier: 1, rar: 1, price: 7500 }, { tier: 2, rar: 2, price: 24000 }, { tier: 3, rar: 3, price: 18000 }];
const BOSS_SET_DEFS = [
  { boss: 'giant', pre: 'bg', stat: 'rch', type: 'purple', epic: 0x2f7f6f, names: ['Khổng Lồ Rêu', 'Khổng Lồ Cổ Thụ', 'Khổng Lồ Ngàn Năm'], suf: ['', ' cổ', ' thần'], pieces: [
    ['racket', 0x7d8a6a, 'Vợt cột đá', 'rch', 'pow', 0, 'Dài như cột đình, với tới tận vạch biên.'],
    ['head', 0x8a6a3a, 'Tổ chim trên đầu', 'rch', 'ctl', 1, 'Chim làm tổ luôn trên đầu, nhìn hộ đường cầu.'],
    ['shirt', 0x5f8f4a, 'Áo rêu phủ', 'rch', 'sta', 1, 'Rêu mọc kín vai, mát và lì đòn.'],
    ['shorts', 0x6a4f33, 'Quần vỏ cây', 'rch', 'pow', 1, 'Sần sùi như vỏ cổ thụ, trụ rất vững.'],
    ['shoes', 0x8d9399, 'Giày tảng đá', 'pow', 'sta', 0, 'Mỗi bước rung cả sân, đập nặng tay.'],
    ['back', 0x3f9a5a, 'Cây non trên lưng', 'rch', 'ctl', 0, 'Cõng cả cái cây con, nó vươn theo tay với.']] },
  { boss: 'spring', pre: 'bs', stat: 'jmp', type: 'gold', epic: 0xc9772f, names: ['Chân Cót', 'Chân Cót Đồng', 'Chân Cót Vàng'], suf: ['', ' cổ', ' thần'], pieces: [
    ['racket', 0xc9ced6, 'Vợt lò xo', 'jmp', 'pow', 1, 'Cán vợt nhún nhảy, bật lên là đập.'],
    ['head', 0xe0b23a, 'Mũ chuông báo thức', 'jmp', 'ctl', 0, 'Reng một cái là giật mình bật lên.'],
    ['shirt', 0xb5523a, 'Áo dây cót', 'jmp', 'sta', 1, 'Lên dây cót đầy rồi mới ra sân.'],
    ['shorts', 0x8f98a6, 'Quần ống lò xo', 'jmp', 'spd', 0, 'Hai ống quần là hai cái lò xo to.'],
    ['shoes', 0xd9483b, 'Giày hộp bật nắp', 'jmp', 'pow', 0, 'Mở nắp là bắn vọt lên trời.'],
    ['back', 0xe0b23a, 'Chìa vặn cót', 'jmp', 'spd', 1, 'Ai vặn giúp vài vòng là nhảy mãi không thôi.']] },
  { boss: 'blur', pre: 'bb', stat: 'spd', type: 'green', epic: 0x8a5cf0, names: ['Bóng Nhoè', 'Bóng Chớp', 'Bóng Ánh Sáng'], suf: ['', ' cổ', ' thần'], pieces: [
    ['racket', 0x9fb7ff, 'Vợt vệt mờ', 'spd', 'ctl', 1, 'Vung xong rồi mới thấy cái bóng vợt.'],
    ['head', 0x6f7cff, 'Mũ nhiễu sóng', 'spd', 'ctl', 0, 'Đầu lúc nào cũng nhoè như màn hình mất sóng.'],
    ['shirt', 0x4a55c9, 'Áo ba cái bóng', 'spd', 'sta', 1, 'Mặc một áo mà đối thủ thấy ba người.'],
    ['shorts', 0x7fd6e8, 'Quần gió lùa', 'spd', 'jmp', 0, 'Gió luồn qua ống quần, chân không kịp mỏi.'],
    ['shoes', 0xcfe3ff, 'Giày không chạm đất', 'spd', 'sta', 0, 'Lướt cách mặt sân đúng một sợi tóc.'],
    ['back', 0x8a5cf0, 'Đuôi dư ảnh', 'spd', 'rch', 1, 'Cái bóng chạy sau lưng, với hộ một tay.']] },
  { boss: 'cannon', pre: 'bc', stat: 'pow', type: 'red', epic: 0x55606e, names: ['Pháo Lệch', 'Pháo Thép', 'Pháo Thần Công'], suf: ['', ' cổ', ' thần'], pieces: [
    ['racket', 0x3a3f4a, 'Vợt nòng pháo', 'pow', 'rch', 0, 'Nạp cầu vào nòng rồi bắn.'],
    ['head', 0x4a4038, 'Mũ ống khói', 'pow', 'sta', 1, 'Khói bốc nghi ngút sau mỗi cú đập.'],
    ['shirt', 0x8a2f2f, 'Áo thuốc súng', 'pow', 'sta', 0, 'Dính tàn lửa là nổ, đừng đứng gần.'],
    ['shorts', 0xc9a66b, 'Quần bao cát', 'pow', 'sta', 1, 'Nặng trịch, bắn xong giật lùi cũng không ngã.'],
    ['shoes', 0x6a4f33, 'Giày bánh xe pháo', 'pow', 'spd', 1, 'Lăn tới chỗ bắn cho nhanh.'],
    ['back', 0x2b2f45, 'Thùng đạn rò', 'pow', 'jmp', 0, 'Rơi vãi dọc đường, chỗ còn lại vẫn đủ nổ.']] },
  { boss: 'wall', pre: 'bw', stat: 'ctl', type: 'blue', epic: 0x7a8794, names: ['Tường Trăm Mắt', 'Tường Đá Tảng', 'Tường Thành Cổ'], suf: ['', ' cổ', ' thần'], pieces: [
    ['racket', 0xb5523a, 'Vợt viên gạch', 'ctl', 'rch', 0, 'Cầu chạm vào là dội lại đúng chỗ cũ.'],
    ['head', 0xc96a4a, 'Mũ gạch mở mắt', 'ctl', 'rch', 1, 'Viên gạch nào cũng có một con mắt.'],
    ['shirt', 0xd8d2c4, 'Áo vữa trát', 'ctl', 'sta', 1, 'Trát kín người, đứng lì cả buổi.'],
    ['shorts', 0x8f98a6, 'Quần giàn giáo', 'rch', 'ctl', 0, 'Dựng thêm tầng nào với xa thêm tầng ấy.'],
    ['shoes', 0x9a9a9a, 'Giày xi măng', 'ctl', 'sta', 0, 'Đổ khuôn tại chỗ, không trượt nửa bước.'],
    ['back', 0x4a5578, 'Cổng sắt cõng lưng', 'ctl', 'rch', 1, 'Đóng sầm một cái là hết đường cầu.']] },
  { boss: 'glass', pre: 'bx', stat: 'spd', type: 'green', epic: 0xff9fd6, names: ['Thuỷ Tinh Nứt', 'Thuỷ Tinh Ngũ Sắc', 'Kim Cương Nứt'], suf: ['', ' cổ', ' thần'], pieces: [
    ['racket', 0xbfeaff, 'Vợt kính vỡ', 'spd', 'pow', 1, 'Sắc lẹm, đánh mạnh là rơi mảnh.'],
    ['head', 0xfff3c4, 'Mũ bóng đèn', 'spd', 'ctl', 1, 'Sáng nhất là lúc sắp cháy.'],
    ['shirt', 0xff9fd6, 'Áo kính màu', 'spd', 'pow', 0, 'Lấp lánh bảy sắc, nhẹ mà giòn.'],
    ['shorts', 0xe8c98a, 'Quần cát chảy', 'spd', 'ctl', 0, 'Cát trong ống quần chảy hết là hết sức.'],
    ['shoes', 0x9fe0ff, 'Giày pha lê nứt', 'spd', 'jmp', 0, 'Chạy như bay cho tới khi nghe tiếng rắc.'],
    ['back', 0xd9b36a, 'Đồng hồ cát', 'pow', 'ctl', 1, 'Đếm ngược ngay trên lưng.']] },
];
const bossMix = (a, b, k) => { let out = 0; for (const sh of [16, 8, 0]) out |= Math.round(((a >> sh) & 255) * (1 - k) + ((b >> sh) & 255) * k) << sh; return out; };
const BOSS_GEAR = [], BOSS_GEAR_SETS = [];
for (const D of BOSS_SET_DEFS) for (const V of BOSS_VERSIONS) {
  const sid = 'boss_' + D.boss + V.tier, tint = V.tier === 3 ? BOSS_TYPE_COL[D.type] : D.epic;
  BOSS_GEAR_SETS.push(Object.assign({ id: sid, name: D.names[V.tier - 1], stat: D.stat, boss: D.boss, tier: V.tier, rar: V.rar }, V.tier === 3 ? { type: D.type } : {}));
  for (const [slot, col, name, main, side, split, desc] of D.pieces) {
    const part = slot === 'shorts' ? 'pants' : slot;
    BOSS_GEAR.push({ id: D.pre + V.tier + '_' + part, slot, set: sid, boss: D.boss, tier: V.tier, shape: D.pre + '_' + part, rar: V.rar, price: V.price,
      col: V.tier === 1 ? col : bossMix(col, tint, V.tier === 2 ? 0.4 : 0.55), name: name + D.suf[V.tier - 1],
      mods: V.tier === 1 ? (split ? { [main]: 0.5, [side]: 0.5 } : { [main]: 1 }) : { [main]: 1, [side]: V.tier === 2 ? 0.25 : 0.5 }, desc });
  }
}
GEAR.push(...BOSS_GEAR);
GEAR_SETS.push(...BOSS_GEAR_SETS);
// bonus tiers by the size of the set: [pieces worn, bonus]
const SET_TIERS = { 2: [[2, 0.25]], 3: [[2, 0.25], [3, 0.5]], 4: [[2, 0.25], [4, 0.5]], 5: [[3, 0.25], [5, 0.5]], 6: [[3, 0.25], [5, 0.5], [6, 0.75]] };
const setSize = (id) => GEAR.filter((g) => g.set === id).length, setTiers = (id) => SET_TIERS[setSize(id)] || [];
const SET_PERKS = {
  footwork: { name: 'Bật dậy', text: 'Lần lao cứu cầu đầu mỗi pha rút ngắn 35% thời gian đứng dậy.', stat: 'jmp' },
  smash: { name: 'Uy lực', text: 'Cú đập đầu mỗi pha tăng 8% hệ số lực đập.', stat: 'sta' },
  aerial: { name: 'Trên không', text: 'Cú đánh đầu tiên khi đang bật cao trên 0,2 m được cộng 0,12 điểm canh cầu.', stat: 'pow' },
  precision: { name: 'Bắt nhịp', text: 'Cú trả giao cầu được cộng 0,12 điểm canh cầu.', stat: 'spd' },
  rally: { name: 'Bền nhịp', text: 'Hồi 6% thể lực khi bạn đánh từ nhịp thứ 6 trở đi, một lần mỗi pha.', stat: 'rch' },
  recovery: { name: 'Hồi sức', text: 'Sau mỗi điểm thua, hồi thêm 5% thể lực.', stat: 'spd' },
};
const perkOf = st => ({ doctor:'recovery', chef:'rally', robot:'precision', knight:'recovery' })[st.id] ||
  ({ spd:'footwork', pow:'smash', jmp:'aerial', ctl:'precision', rch:'aerial', sta:'rally' })[st.stat];
function setBonus(ids) {
  const set = gearSet(ids), n = {}; for (const k in set) if (set[k].set) n[set[k].set] = (n[set[k].set] || 0) + 1;
  return GEAR_SETS.filter((s) => n[s.id]).map((s) => ({ id: s.id, name: s.name, stat: s.stat, n: n[s.id], size: setSize(s.id), bonus: setTiers(s.id).reduce((b, t) => (n[s.id] >= t[0] ? t[1] : b), 0) }));
}
const STAT_KEYS = ['spd', 'jmp', 'pow', 'rch', 'ctl', 'sta'];
// a worn item may carry its upgrade level as a suffix: 'r_pro+2'
const GEAR_MAX_LV = 10, GEAR_LV_STEP = 0.1;
// Shards of that very item per upgrade level (520 for +10). Nothing stands in for them. UPGRADE_RATE is unused (kept for older clients).
const UPGRADE_COST = [5, 10, 15, 20, 30, 40, 60, 80, 110, 150], UPGRADE_RATE = [1, 1, 1, 1];
// 10 shards of one chosen item, by rarity: diamonds, or gold where the gold price is not 0. CRAFT_SHARDS of an item you do not own build it.
const ITEM_SHARD_PRICE = [55, 150, 675, 1200], ITEM_SHARD_GOLD = [1050, 3000, 0, 0], CRAFT_SHARDS = [30, 40, 50, 60];
const UPGRADE_MIN_OWN = UPGRADE_COST;
function upgradeCost(level, rarity, have) {
  const need = UPGRADE_COST[level], minimum = UPGRADE_MIN_OWN[level];
  // own = shards of the item this level takes (all of them); short = how many the player still lacks
  return { need, minimum, own: need, uni: 0, short: Math.max(0, need - (have || 0)) };
}
const gearBase = (id) => String(id == null ? '' : id).split('+')[0], gearLv = (id) => Math.max(0, Math.min(GEAR_MAX_LV, (String(id == null ? '' : id).split('+')[1] | 0)));
const gearById = (id) => { const b = gearBase(id); return GEAR.find((g) => g.id === b) || null; };
// each level adds 0.1 to the item's strongest plus
function gearAtLv(g, lv) { if (!lv) return g; let best = null; for (const k in g.mods) if (g.mods[k] > 0 && (best === null || g.mods[k] > g.mods[best])) best = k;
  const mods = Object.assign({}, g.mods); if (best) mods[best] = Math.round((mods[best] + GEAR_LV_STEP * lv) * 100) / 100; return Object.assign({}, g, { lv, mods }); }
// one item per slot (later ids win); unknown ids are ignored
function gearSet(ids) { const by = {}; for (const id of ids || []) { const g = gearById(id); if (g) by[g.slot] = gearAtLv(g, gearLv(id)); } return by; }
function gearMods(ids) {
  const out = { spd: 0, jmp: 0, pow: 0, rch: 0, ctl: 0, sta: 0 }, set = gearSet(ids);
  for (const k in set) for (const s in set[k].mods) out[s] += set[k].mods[s];
  for (const b of setBonus(ids)) {
    out[b.stat] += b.bonus;
    if (b.n === b.size) out[SET_PERKS[perkOf(b)].stat] += 0.25;
  }
  return out;
}
// Base stats plus every modifier from the equipped items and set bonuses.
function effStats(id, gear) {
  const c = CHARS.find((c) => c.id === id) || CHARS[0], m = gearMods(gear), out = {};
  for (const s of STAT_KEYS) out[s] = c.stats[s] + m[s];
  return out;
}
// power rating = net stat points x 100 (1800 for any character without gear)
function powerOf(id, gear) { const e = effStats(id, gear); return Math.round(STAT_KEYS.reduce((a, s) => a + e[s], 0) * 100); }

function charStats(id, gear) {
  const s = effStats(id, gear);
  return {
    speed: 4.76 + s.spd * 0.10,
    accel: 13.01 + s.spd * 0.33,
    jumpVy: 4.34 + s.jmp * 0.20,
    power: 0.93 + s.pow * 0.04,
    reach: 1.0495 + s.rch * 0.0085,
    control: 0.91 + s.ctl * 0.03,
    endurance: 1 + (3 - s.sta) * 0.055,  // drain multiplier: 1.11 (sta 1) .. 0.89 (sta 5); recovery is divided by it
  };
}

const DIFF = [
  // miss: chance of an unforced error on any shot (more when stretched)
  { name: 'Dễ',      speed: 3.0, react: 0.36, skill: 0.52, smash: 0.2,  jump: false, judge: 0.2,  attack: 0, miss: 0.12 },
  { name: 'Vừa',     speed: 3.7, react: 0.15, skill: 0.72, smash: 0.6,  jump: true,  judge: 0.5,  attack: 2, miss: 0.04 },
  { name: 'Khó',     speed: 4.1, react: 0.08, skill: 0.84, smash: 0.7,  jump: true,  judge: 0.85, attack: 2, miss: 0.05 },
  { name: 'Cao thủ', speed: 4.5, react: 0.04, skill: 0.93, smash: 0.95, jump: true,  judge: 0.97, attack: 2, miss: 0.025 },
  { name: 'Thách đấu', speed: 4.7, react: 0.03, skill: 0.96, smash: 1.0, jump: true,  judge: 1.0,  attack: 2, miss: 0.015 },   // the challenger: faster, almost no unforced errors, and it wears a full outfit set
];

const VENUES = [   // no wind anywhere: every court plays the same
  { id: 'bamboo', name: 'Rừng Tre Xanh', desc: 'Sân lát gỗ giữa rừng tre.', wind: 'none', max: 0 },
  { id: 'lantern', name: 'Phố Đèn Lồng', desc: 'Sân giữa phố cổ treo đèn lồng đỏ.', wind: 'none', max: 0 },
  { id: 'lotus', name: 'Hồ Sen', desc: 'Sân nổi trên mặt hồ đầy sen.', wind: 'none', max: 0 },
  { id: 'terrace', name: 'Ruộng Bậc Thang', desc: 'Sân trên lưng đồi mùa lúa chín.', wind: 'none', max: 0 },
  { id: 'island', name: 'Đảo Dừa', desc: 'Sân cát trắng giữa hàng dừa.', wind: 'none', max: 0 },
  { id: 'desert', name: 'Sa Mạc Vàng', desc: 'Sân dưới chân kim tự tháp.', wind: 'none', max: 0 },
  { id: 'ice', name: 'Hang Băng', desc: 'Sân trong hang băng xanh lấp lánh.', wind: 'none', max: 0 },
  { id: 'volcano', name: 'Núi Lửa', desc: 'Sân đá đen cạnh dòng dung nham.', wind: 'none', max: 0 },
  { id: 'space', name: 'Trạm Vũ Trụ', desc: 'Sân lơ lửng giữa các vì sao.', wind: 'none', max: 0 },
  { id: 'neon', name: 'Thành Phố Neon', desc: 'Sân trên nóc nhà giữa phố đêm rực đèn.', wind: 'none', max: 0 },
  { id: 'candy', name: 'Xứ Kẹo Ngọt', desc: 'Sân giữa rừng kẹo mút.', wind: 'none', max: 0 },
  { id: 'mushroom', name: 'Rừng Nấm', desc: 'Sân dưới những cây nấm khổng lồ.', wind: 'none', max: 0 },
  { id: 'castle', name: 'Sân Lâu Đài', desc: 'Sân trong sân lâu đài đá.', wind: 'none', max: 0 },
  { id: 'sakura', name: 'Vườn Anh Đào', desc: 'Sân giữa mùa hoa anh đào.', wind: 'none', max: 0 },
  { id: 'ocean', name: 'Thủy Cung', desc: 'Sân dưới đáy biển giữa san hô.', wind: 'none', max: 0 },
];

const SHOTS = {
  smash:      { angles: [-14, -10, -7, -4, -1, 3, 7], vmax: 32, name: 'Đập' },
  drive:      { angles: [3, 6, 9, 13, 17, 22], vmax: 21, name: 'Tạt' },
  clear:      { angles: [50, 56, 44, 38], vmax: 24, name: 'Phông' },
  lift:       { angles: [52, 60, 45, 40], vmax: 24, name: 'Lốp' },
  drop:       { angles: [12, 18, 25, 32, 40], vmax: 15, name: 'Bỏ nhỏ' },
  net:        { angles: [30, 40, 50, 60, 68, 75], vmax: 11, name: 'Bỏ lưới' },
  serveHigh:  { angles: [56, 62, 50], vmax: 22, name: 'Giao cao' },
  serveShort: { angles: [24, 30, 36, 40, 44, 52], vmax: 13.5, name: 'Giao ngắn' },
};

for (const k in SHOTS) SHOTS[k].vmax *= PACE;

// ------------------------------------------------------------------ helpers
const rand = (a, b) => a + Math.random() * (b - a);
const randn = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const sgn = (team) => (team === 0 ? 1 : -1);                 // team 0 lives on z>0
const courtX = (team, right) => sgn(team) * (right ? 1 : -1);  // x sign of a team's right/left court

function stepShuttle(p, v, dt, w) {
  v.y -= G * dt;
  const rx = v.x - (w ? w.x * PACE : 0), rz = v.z - (w ? w.z * PACE : 0), ry = v.y;
  const f = DRAG * Math.hypot(rx, ry, rz) * dt;
  v.x -= rx * f; v.y -= ry * f; v.z -= rz * f;
  p.x += v.x * dt; p.y += v.y * dt; p.z += v.z * dt;
}

// serves: the server has time to read the wind, so aim off to cancel the drift (full compensation)
function aimIntoWind(from, target, shot, w, powerMul) {
  if (!w || (!w.x && !w.z)) return solveShot(from, target, shot, w, powerMul, 1);
  const aim = { x: target.x, z: target.z };
  let v = null;
  for (let i = 0; i < 4; i++) {
    v = solveShot(from, aim, shot, w, powerMul, 1);
    const r = simLand(from, v, w);
    const ex = r.x - target.x, ez = r.z - target.z;
    if (Math.hypot(ex, ez) < 0.05) break;
    aim.x -= ex; aim.z -= ez;
  }
  return v;
}

// a smash is hit flat out: full racket speed at the steepest downward angle that still clears the net and lands
// in the court (instead of easing off to reach a set spot). Lower contact = flatter, higher/jumping = steeper.
function smashShot(m, from, target, shot, powerMul, team) {
  const dx = target.x - from.x, dz = target.z - from.z, D = Math.hypot(dx, dz) || 0.01;
  const ux = dx / D, uz = dz / D, side = -sgn(team);
  for (const k of [1, 0.9, 0.8]) for (let deg = -24; deg <= 10; deg += 2) {
    const sp = shot.vmax * (powerMul || 1) * k;
    const a = deg * Math.PI / 180, v = { x: ux * Math.cos(a) * sp, y: Math.sin(a) * sp, z: uz * Math.cos(a) * sp };
    const r = simLand(from, v, m.wind);
    const depth = r.z * side;
    if (r.crossY !== null && r.crossY > NET_H + 0.08 && depth > 1.2 && depth < HALF_L - 0.25 && Math.abs(r.x) < m.halfW - 0.1) return v;
  }
  return null;   // no flat-out line works from here: fall back to a placed shot
}

// Position where a physics step intersects the net plane, not its end-of-step position.
function netCrossing(x, y, z, p) {
  if (z === 0 || Math.sign(z) === Math.sign(p.z)) return null;
  const f = z / (z - p.z);
  return { x: lerp(x, p.x, f), y: lerp(y, p.y, f) };
}

function simLand(p0, v0, w, record, maxT) {
  const p = { x: p0.x, y: p0.y, z: p0.z }, v = { x: v0.x, y: v0.y, z: v0.z };
  let crossY = null, t = 0;
  const pts = record ? [] : null;
  const lim = maxT || 6;
  while (t < lim) {
    const px = p.x, py = p.y, pz = p.z;
    stepShuttle(p, v, DT, w); t += DT;
    if (record) pts.push({ x: p.x, y: p.y, z: p.z, t });
    const cross = crossY === null ? netCrossing(px, py, pz, p) : null;
    if (cross) crossY = cross.y;
    if (p.y <= 0) break;
  }
  return { x: p.x, z: p.z, t, crossY, pts };
}

function solveShot(from, target, shot, w, powerMul, comp) {
  const dx = target.x - from.x, dz = target.z - from.z;
  const D = Math.hypot(dx, dz) || 0.01;
  const ux = dx / D, uz = dz / D;
  const vmax = shot.vmax * (powerMul || 1);
  const k = comp === undefined ? 0.55 : comp;              // in rallies players only half-compensate the wind
  const ww = w ? { x: w.x * k, z: w.z * k } : null;
  let best = null;
  const score = (c) => Math.min(c.clear, 0.3) * 3 - Math.max(0, c.short);
  for (const deg of shot.angles) {
    const a = deg * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
    const mk = (s) => ({ x: ux * ca * s, y: sa * s, z: uz * ca * s });
    let lo = 0.5, hi = vmax, r;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      r = simLand(from, mk(mid), ww);
      const dist = (r.x - from.x) * ux + (r.z - from.z) * uz;
      if (dist < D) lo = mid; else hi = mid;
    }
    const v = mk(hi);
    r = simLand(from, v, ww);
    const clear = r.crossY !== null ? r.crossY - NET_H : -9;
    const dist = (r.x - from.x) * ux + (r.z - from.z) * uz;
    const cand = { v, clear, short: D - dist };
    if (clear > 0.12 && cand.short < 0.4) return v;
    if (!best || score(cand) > score(best)) best = cand;
  }
  return best.v;
}

// ------------------------------------------------------------------ stamina
// a.sta: 1 = fresh, 0 = exhausted. Below 70% fatigue gradually affects movement and shots.
const STA_FREE = 0.7;
const POINT_REST = 0.010, POINT_REST_DEEP = 0.05;   // between points: +1% of the bar, plus 5% of whatever is missing
const STA_RATE = 1;      // costs below are fractions of the full bar before endurance
const fatigue = (a) => clamp((STA_FREE - (a.sta === undefined ? 1 : a.sta)) / STA_FREE, 0, 1);
const fat = (a) => (a.tk ? fatigue(a) * a.tk : fatigue(a));   // a.tk: bosses that fall apart when tired
const tired = {
  move: (a) => 1 - 0.12 * fat(a),
  jump: (a) => 1 - 0.15 * fat(a),
  power: (a) => 1 - 0.15 * fat(a),
  control: (a) => 1 - 0.15 * fat(a),
};
function useStamina(m, a, amt) {
  const before = a.sta;
  a.sta = clamp(a.sta - amt * a.st.endurance * STA_RATE, 0, 1);
  if (before >= 0.3 && a.sta < 0.3) emit(m, { type: 'tired', i: a.i });
}
// deep: extra recovery per unit of missing stamina (a breather restores more the more tired you are), so long games
// settle at a tired-but-playable level instead of running everyone down to zero
function restAll(m, amt, deep) { for (const a of m.athletes) a.sta = clamp(a.sta + (amt + (deep || 0) * (1 - a.sta)) / a.st.endurance * (a.restK || 1), 0, 1); }
// control: 1 at ctl 3. ctlErr scales every kind of scatter (0.77 at ctl 5 fresh .. 1.3 at ctl 1; worse when tired)
const ctlErr = (a) => 1 / (a.st.control * tired.control(a));
// a heavy smash (power stat, taken high, hitter not tired) is harder to control for whoever has to return it
const HEAVY_REF = 1.05;
function heavyOf(m, a) {
  const s = m.shuttle, load = s.heavy && s.lastTeam !== a.team ? s.heavy : 0;
  if (a.boss && a.boss.id === 'wall' && a.boss.tier === 3 && !m.doubles && s.lastTeam !== a.team && s.lastShotName === 'smash') {
    const height = clamp((s.contactHeight - 2.70) / 0.45, 0, 1);
    return load + 0.9 * height * height * (3 - 2 * height);
  }
  return load;
}

// ------------------------------------------------------------------ boss mode (apply-boss-sim.py)
// A boss is a bot with a DIFF row of its own (a.d) and stat multipliers on top of a neutral body (3 in every stat; `char` is only its look).
// mul: multipliers on charStats (speed, accel, jumpVy, power, reach, control, endurance = stamina DRAIN, so > 1 is worse).
// dMul / dSet: multipliers on / fixed values of the DIFF row of the tier's base level. flags: noDive (no lunge for a ball it cannot run
// down), noJumpSmash (never smashes in the air), noDrive (drive -> clear), noJump (shown to the client; the row's jump:false does it).
// sta: jumpCost (x cost of a hop), restMul (x rest between points), tiredMul (x how hard fatigue bites).
// Tier n: base level BOSS_TIERS[n-1].diff, every multiplier at strength k (1 + (v - 1) * k; row multipliers v^k), then `tune[n-1]`
// (the values found by boss/balance.js). duo = the 2-against-1 buff.
const BOT_POW = [0.85, 0.92, 0.97, 1.04, 1.06], BOT_EDGE = [0.6, 0.2, 0.15, 0.05, 0.03];   // bots by level: smash/drive power, how far inside the side lines they aim
const dRow = (a) => a.d || DIFF[a.diff];
const dVal = (a, k, arr) => (a.d && a.d[k] !== undefined ? a.d[k] : arr[a.diff || 0]);
const BOSS_TIERS = [{ n: 1, name: 'I', diff: 2, k: 0.6 }, { n: 2, name: 'II', diff: 3, k: 1 }, { n: 3, name: 'III', diff: 4, k: 1.25 }];
const BOSS_DUO = { speed: 1.1, reach: 1.1, miss: 0.7 };
// Long exchanges in these one-against-two matchups give both teams less margin for error.
const LONG_RALLY = { after: 18, max: 2.2 };
const DUO_RALLY = { spring: { 3: LONG_RALLY }, blur: { 2: LONG_RALLY, 3: LONG_RALLY },
  wall: { 2: LONG_RALLY, 3: { after: 14, max: 3.2 } }, glass: { 2: LONG_RALLY, 3: { after: 18, max: 2.25 } } };
function rallyPressure(m) {
  const rule = m.duoRally;
  if (!rule || m.rally <= rule.after) return 1;
  return Math.min(rule.max, 1 + 0.8 * (m.rally - rule.after));
}
const BOSSES = [
  { id: 'giant', name: 'Khổng Lồ Rêu', char: 'bear', col: 0x5f8f4a, mul: { speed: 0.75, accel: 0.6, reach: 1.4, power: 1.2 }, scale: 1.6, reachH: 2.3, reachLo: 0.4, flags: { noDive: true },
    desc: 'To như quả núi phủ rêu: tay dài, đập nặng, nhưng chậm và không lao người được.', weak: 'Bỏ nhỏ sát lưới và hai góc lưới, kéo nó chạy.',
    tune: [{ scale: 1.7, mul: { speed: 0.82, accel: 0.7, reach: 1.175, power: 1.1 }, duo: { speed: 1.1623, reach: 1.2603, miss: 0.241, accel: 1.41, power: 1.4165, endurance: 0.732, control: 1.1927, react: 0.4856 } },
      { scale: 1.8, mul: { speed: 0.755, accel: 0.6749, reach: 1.2663, power: 1.2514, endurance: 0.9405, control: 1.0327 }, dMul: { miss: 0.7612, react: 0.8707 }, duo: { speed: 1.2128, reach: 1.2558, miss: 0.1573, accel: 1.5854, power: 1.3868, endurance: 0.691, control: 1.2379, react: 0.391 } },
      { scale: 1.9, mul: { speed: 0.6987, accel: 0.5235, reach: 1.44, power: 1.25, endurance: 0.9711, control: 1.0158 }, dMul: { miss: 0.92, react: 0.936 }, duo: { speed: 1.3949, reach: 1.099, miss: 0.0469, accel: 2.5244, power: 1.4, endurance: 0.5261, control: 1.4424, react: 0.2116 } }] },
  { id: 'spring', name: 'Chân Cót', char: 'frog', col: 0xe0b23a, mul: { jumpVy: 1.6, endurance: 1.25 }, scale: 1.1, dSet: { smash: 1 }, sta: { jumpCost: 2.5 },
    desc: 'Cỗ máy lò xo: quả nào cũng bật lên đập. Mỗi lần bật tốn sức gấp mấy lần người thường.', weak: 'Kéo dài pha cầu cho nó cạn dây cót; lúc nó đang lơ lửng thì đặt cầu sang góc kia.',
    tune: [{ mul: { jumpVy: 1.36, endurance: 1.4 }, sta: { jumpCost: 3.5 }, duo: { speed: 1.2827, reach: 1.2138, miss: 0.2091, power: 1.4468, accel: 1.4774, control: 1.2619, react: 0.3704 } },
      { mul: { jumpVy: 1.45, endurance: 1.2, power: 1.0705, speed: 1.0394, reach: 1.0358, accel: 1.0775, control: 1.0431 }, sta: { jumpCost: 2 }, dMul: { miss: 0.7479, react: 0.8316 }, duo: { speed: 1.3098, reach: 1.2821, miss: 0.1142, power: 1.5679, accel: 1.6321, control: 1.3412, react: 0.2523 } },
      { mul: { jumpVy: 1.4, endurance: 1, speed: 1.1898, reach: 1.1058, power: 0.9749, accel: 0.9828, control: 0.9805 }, sta: { jumpCost: 1.2 }, dMul: { miss: 0.6756, react: 1.0782 }, singles: { mul: { speed: 1.4, reach: 0.86, power: 1.33 }, dMul: { miss: 0.46 } }, duo: { speed: 1.1794, reach: 1.2308, miss: 0.1183, power: 1.6931, accel: 1.7227, control: 1.3917, react: 0.2581 } }] },
  { id: 'blur', name: 'Bóng Nhoè', char: 'fox', col: 0x6f7cff, mul: { speed: 1.35, accel: 1.6, power: 0.8, reach: 0.9 }, scale: 0.9, dMul: { react: 0.5 }, flags: { noJumpSmash: true },
    desc: 'Nhanh tới mức chỉ thấy cái bóng. Tay ngắn, đánh nhẹ, vội nên hay hỏng, không bao giờ nhảy đập.', weak: 'Đừng đua tốc độ: phông cao sâu rồi tự mình dứt điểm, nó không có đòn kết liễu.',
    tune: [{ mul: { speed: 1.075, accel: 1.3, power: 0.78, reach: 0.85 }, dMul: { miss: 2.3 }, duo: { speed: 1.2701, reach: 1.0995, miss: 0.241, accel: 1.3712, power: 1.5285, control: 1.3733, endurance: 0.8556, react: 0.4054 } },
      { mul: { speed: 1.1455, accel: 1.3871, power: 0.7547, reach: 0.8663, control: 1.0406, endurance: 0.9471 }, dMul: { miss: 2.3095, react: 0.8347 }, duo: { speed: 1.2986, reach: 1.1532, miss: 0.1102, accel: 1.5356, power: 1.9826, control: 1.5376, endurance: 0.8003, react: 0.2467 } },
      { mul: { speed: 1.2455, accel: 1.5207, power: 0.8065, reach: 0.8838, control: 0.9949, endurance: 0.996 }, dMul: { miss: 1.8347, react: 1.0152 }, duo: { speed: 1.2356, reach: 1.24, miss: 0.067, accel: 1.4467, power: 2.22, control: 1.6082, endurance: 0.7448, react: 0.1798 } }] },
  { id: 'cannon', name: 'Pháo Lệch', char: 'tiger', col: 0x8a2f2f, mul: { power: 1.35, control: 0.75, speed: 0.9 }, scale: 1.15, dMul: { miss: 2.5 },
    desc: 'Bắn cầu như đạn pháo nhưng ngắm lệch: rất hay đánh hỏng.', weak: 'Trả cầu an toàn và chờ nó tự bắn ra ngoài; đừng đứng sát lưới.',
    tune: [{ dMul: { miss: 0.95 }, mul: { power: 1.21, control: 0.85, speed: 0.94 }, duo: { speed: 1.221, reach: 1.15, miss: 0.7298, power: 1.27, control: 1.3547, accel: 1.2669, endurance: 0.8123, react: 0.5611 } },
      { mul: { power: 1.4017, control: 0.8329, speed: 0.9544, accel: 1.0643, reach: 1.0286, endurance: 0.9469 }, dMul: { miss: 0.8766, react: 0.8628 }, duo: { speed: 1.2453, reach: 1.1492, miss: 0.6614, power: 1.191, control: 1.5088, accel: 1.331, endurance: 0.7777, react: 0.4684 } },
      { mul: { power: 1.45, control: 0.8338, speed: 0.9776, reach: 1.0555, accel: 1.0124, endurance: 0.9892 }, dMul: { miss: 0.7, react: 0.9703 }, singles: { mul: { speed: 1.065584, power: 1.6675, reach: 0.958 }, cap: 0.20, slope: 0.30 }, duo: { speed: 1.2238, reach: 1.147, miss: 0.6485, power: 1.1622, control: 1.5375, accel: 1.3773, endurance: 0.7547, react: 0.4518 } }] },
  { id: 'wall', name: 'Tường Trăm Mắt', char: 'panda', col: 0xc96a4a, mul: { reach: 1.25, control: 1.2, power: 0.75 }, scale: 1.2, dMul: { miss: 0.1 }, dSet: { smash: 0, attack: 2, jump: false }, flags: { noJump: true },
    desc: 'Bức tường biết đánh cầu: gần như không bao giờ hỏng, chỉ chặn và đẩy cầu lại. Không đập, không nhảy, chậm chân.', weak: 'Kéo nó từ góc này sang góc kia, phông qua đầu rồi bỏ nhỏ: nó không tự ghi điểm bằng đòn mạnh.',
    tune: [{ mul: { reach: 1.15, control: 1.12, power: 0.85, speed: 0.815 }, d: { reach: 1 }, duo: { speed: 1.1921, reach: 1.1137, miss: 0.597, control: 1.214, power: 1.4239, accel: 1.2391, endurance: 0.8601, react: 0.5196 } },
      { mul: { reach: 1.1935, control: 1.2665, power: 0.913, speed: 0.8599, accel: 1.0767, endurance: 0.9493 }, d: { reach: 0.99 }, dMul: { miss: 0.8371, react: 0.7979 }, duo: { speed: 1.073, reach: 1.073, miss: 0.005, power: 2.5, accel: 2.2, control: 1.8, endurance: 0.35, react: 0.05 } },
      { mul: { reach: 1.19, control: 1.24, power: 0.84, speed: 0.9162, accel: 1.0198, endurance: 0.9851 }, d: { reach: 1.05 }, dMul: { miss: 0.9565, react: 0.9452 }, singles: { mul: { reach: 1.24 } }, duo: { speed: 1.066, reach: 1.065, miss: 0.005, power: 2.72, accel: 2.3, control: 1.8, endurance: 0.35, react: 0.05 } }] },
  { id: 'glass', name: 'Thuỷ Tinh Nứt', char: 'unicorn', col: 0x9fe0ff, mul: { speed: 1.25, power: 1.15, control: 1.1, endurance: 1.8 }, scale: 1, sta: { restMul: 0.5, tiredMul: 3 },
    desc: 'Mấy điểm đầu nhanh và mạnh khủng khiếp, rồi nứt dần: mau mệt, nghỉ không lại sức.', weak: 'Sống sót qua mấy điểm đầu, kéo pha cầu thật dài; càng về cuối nó càng vỡ.',
    tune: [{ mul: { speed: 1.15, power: 1.09, control: 1.06, endurance: 1.48 }, duo: { speed: 1.2757, reach: 1.18, miss: 0.4508, power: 1.38, control: 1.1888, accel: 1.2819, react: 0.6031 } },
      { mul: { speed: 1.3067, power: 1.2267, control: 1.1505, endurance: 1.6, accel: 1.0815, reach: 1.0316 }, sta: { restMul: 0.6, tiredMul: 2.5 }, dMul: { miss: 0.7842, react: 0.8571 }, duo: { speed: 1.1847, reach: 1.1073, miss: 0.1102, power: 1.4266, control: 1.3907, accel: 1.3912, react: 0.2467 } },
      { mul: { speed: 1.3258, power: 1.2466, control: 1.1502, endurance: 1.2, accel: 1.0245, reach: 1.0067 }, sta: { restMul: 0.8, tiredMul: 2.2 }, dMul: { miss: 0.9402, react: 0.9616 }, singles: { mul: { speed: 1.55, reach: 0.835, power: 1.62 }, dMul: { miss: 0.51711 } }, duo: { speed: 1.2032, reach: 1.2147, miss: 0.2032, power: 1.4038, control: 1.3195, accel: 1.6184, react: 0.3637 } }] },
];
// Keep the stored lesson private to the authoritative sim. The client receives only `boss` below.
function bossLearnWeight(s) {
  if (!s.boss || s.boss.tier !== 3) return 1;
  const row = BOSSES.find((b) => b.id === s.boss.id), tune = row && row.tune && row.tune[2];
  const solo = !s.boss.duo && tune && tune.singles;
  const cap = solo && solo.cap || 0.30, slope = solo && solo.slope || cap;
  const records = s.learn && Array.isArray(s.learn.mem) ? s.learn.mem.length : 0;
  return clamp(records / 300 * slope, 0.004, cap);
}
function bossLearnCopy(L) {
  if (!L || typeof L !== 'object') return { front: 0, bad: {} };
  const out = { front: +L.front || 0, bad: Object.assign({}, L.bad || {}), pos: Object.assign({}, L.pos || {}), T: {}, mem: [] };
  for (const k in L.T || {}) if (Array.isArray(L.T[k])) out.T[k] = L.T[k].slice();
  if (Array.isArray(L.mem)) out.mem = L.mem.filter((r) => Array.isArray(r)).map((r) => r.slice());
  return out;
}
// the slot of a boss for createMatch (and for the start message: the client builds the same athlete from it)
function bossSlot(id, tier, duo, learn) {
  const B = BOSSES.find((b) => b.id === id), T = BOSS_TIERS[(tier | 0) - 1]; if (!B || !T) return null;
  const original = (B.tune && B.tune[T.n - 1]) || {}, singles = !duo && original.singles;
  const tn = singles ? { ...original, mul: { ...original.mul, ...singles.mul }, dMul: { ...original.dMul, ...singles.dMul } } : original;
  const k = T.k, sc = (v) => 1 + (v - 1) * k, r4 = (v) => Math.round(v * 10000) / 10000;
  const mul = {}; for (const s in B.mul) mul[s] = sc(B.mul[s]); Object.assign(mul, tn.mul);
  const D = duo ? Object.assign({}, BOSS_DUO, B.duo, tn.duo) : {}, ROW = { miss: 1, react: 1, skill: 1, smash: 1, judge: 1 };   // duo: row keys multiply the row, the others the stats
  for (const s in D) if (!ROW[s]) mul[s] = (mul[s] || 1) * D[s];
  for (const s in mul) mul[s] = r4(mul[s]);
  const base = DIFF[T.diff], d = { name: B.name, speed: base.speed, react: base.react, skill: base.skill, smash: base.smash, jump: base.jump, judge: base.judge, attack: base.attack, miss: base.miss, reach: BOT_REACH[T.diff], pow: BOT_POW[T.diff], edge: BOT_EDGE[T.diff] };
  for (const s in B.dMul || {}) d[s] *= Math.pow(B.dMul[s], k);
  for (const s in tn.dMul || {}) d[s] *= tn.dMul[s];
  Object.assign(d, B.dSet, tn.d);
  for (const s in D) if (ROW[s]) d[s] = s === 'miss' || s === 'react' ? d[s] * D[s] : Math.min(1, d[s] * D[s]);
  // bots feel only half of the speed / acceleration stats (BOT_SPD); a boss's multipliers are meant in full, so the row carries the rest
  const ms = mul.speed || 1, ma = mul.accel || 1, half = (v) => 1 + (v - 1) * BOT_SPD;
  d.speed = d.speed * ms / half(ms); d.accK = ma / half(ma);
  for (const s in d) if (typeof d[s] === 'number') d[s] = r4(d[s]);
  const sta = {}; for (const s in B.sta || {}) sta[s] = r4(sc(B.sta[s])); Object.assign(sta, tn.sta);
  return { name: B.name, char: B.char, hand: B.hand || 'R', ctrl: 'bot', diff: Math.min(3, T.diff), team: 1, gear: GEAR.filter((g) => g.boss === B.id && g.tier === T.n).map((g) => g.id),
    ...(learn ? { learn: bossLearnCopy(learn) } : {}),
    boss: { id: B.id, tier: T.n, duo: !!duo, mul, scale: r4(tn.scale || sc(B.scale || 1)), reachH: r4(tn.reachH || lerp(REACH_H, B.reachH || REACH_H, k)), reachLo: r4(tn.reachLo || lerp(0.15, B.reachLo || 0.15, k)), d, flags: Object.assign({}, B.flags, tn.flags), sta } };
}
// physical stats of a slot: charStats, or for a boss the neutral body times its multipliers (its worn set is only for show)
function slotStats(s) {
  const b = s && s.boss; if (!b) return charStats(s.char, s.gear);
  const st = charStats('cat', []); for (const k in st) if (b.mul && b.mul[k] > 0) st[k] *= b.mul[k];
  return st;
}
// everything else a boss descriptor puts on an athlete. The client calls this on its own athlete objects (makeView) with the descriptor
// from the start message, so inReachAt / moveAthlete / the shot preview read the same numbers as the server.
function bossApply(a, b) {
  if (!b) return a;
  const s = b.sta || {};
  a.boss = b; a.d = b.d; a.flags = b.flags || {}; a.scale = b.scale || 1; a.reachH = b.reachH || REACH_H; a.reachLo = b.reachLo || 0.15;
  a.jumpK = s.jumpCost || 1; a.restK = s.restMul || 1; a.tk = s.tiredMul || 1; a.accK = (b.d && b.d.accK) || 1;
  return a;
}
// The gear gate of a tier (owner, 2026-11-25): tier I needs nothing; tier II is tuned for a full Hiếm set at +10 or a full Sử thi set at
// +5; tier III for a full Sử thi set at +10 or a full Huyền thoại set at +5. [rarity, level] pairs; bossRecPower = the lower power rating
// of the two loadouts on that character (a six-piece set of that rarity at that level, with its set bonus).
const BOSS_GATE = [[], [[1, 10], [2, 5]], [[2, 10], [3, 5]]];
function bossRecPower(char, tier) {
  const gate = BOSS_GATE[(tier | 0) - 1] || []; let best = 0;
  for (const [rar, lv] of gate) { const st = GEAR_SETS.find((x) => !x.boss && setSize(x.id) === 6 && GEAR.find((g) => g.set === x.id).rar === rar); if (!st) continue;
    const p = powerOf(char, GEAR.filter((g) => g.set === st.id).map((g) => g.id + '+' + lv)); if (!best || p < best) best = p; }
  return best || powerOf(char, []);
}
// which team a slot plays for: slot.team when given, otherwise the old index rule (first half of the slots = team 0)
const slotTeam = (s, i, mode) => (s && (s.team === 0 || s.team === 1) ? s.team : i < (mode === '2v2' ? 2 : 1) ? 0 : 1);

// ------------------------------------------------------------------ series (3v3 team elimination)
// Two players, three characters each, one against one. A game is an ordinary singles game (11, win by 2, cap 15). The character that loses
// it is out; the next one of that side comes in fresh and serves. The one that stays keeps its stamina and gets only `rest` (an ordinary
// break between games gives 0.28; 0.28 / 3 as first planned made the one that stays lose 7 of 10 next games against Kho bots, tools/series.js). Whoever has nobody left loses: "first to three games" with a change of character after each game.
// opts.series = { squads: [[slot, slot, slot], [slot, slot, slot]] }; opts.slots = the first slot of each squad.
const SERIES = { size: 3, rest: 0.19, breakT: 4.5 };
// a bot between two levels of DIFF (2.4 = 40% of the way from Kho to Cao thu): ranked needs finer steps than the five of the bot menu
function botRow(level) {
  const lv = clamp(level, 0, DIFF.length - 1), i = Math.min(DIFF.length - 2, Math.floor(lv)), k = lv - i, A = DIFF[i], B = DIFF[i + 1], row = { name: (k < 0.5 ? A : B).name, jump: k < 0.5 ? A.jump : B.jump, attack: k < 0.5 ? A.attack : B.attack, level: lv };
  for (const f of ['speed', 'react', 'skill', 'smash', 'judge', 'miss']) row[f] = lerp(A[f], B[f], k);
  row.reach = lerp(BOT_REACH[i], BOT_REACH[i + 1], k); row.pow = lerp(BOT_POW[i], BOT_POW[i + 1], k); row.edge = lerp(BOT_EDGE[i], BOT_EDGE[i + 1], k);
  return row;
}
function seriesNext(m) {   // after the break: the beaten side's next character takes over the seat
  const Q = m.series, L = Q.loser, a = m.athletes.find((x) => x.team === L), stay = m.athletes.find((x) => x.team !== L), s = Q.squads[L][++Q.at[L]];
  a.char = s.char; a.hand = s.hand === 'L' ? 'L' : 'R'; a.gear = Object.values(gearSet(s.gear)).map((g) => (g.lv ? g.id + '+' + g.lv : g.id)); a.st = slotStats(s);
  a.perks = setBonus(s.gear || []).filter((b) => b.n === b.size).map(perkOf); a.sta = 1; a.mood = 0; a.reachT0 = -1;
  stay.sta = clamp(stay.sta + Q.rest / stay.st.endurance, 0, 1);
  m.score = [0, 0]; m.gameNo++; m.intervalDone = false; m.serverTeam = L;
  startServe(m);
  emit(m, { type: 'sub', i: a.i, team: L, n: Q.at[L], char: a.char, hand: a.hand, gear: a.gear });
  emit(m, { type: 'gameStart', gameNo: m.gameNo });
}
// a side gives up (left and did not come back): the match ends at once
function concede(m, team) {
  if (m.state === 'over') return;
  m.toss = null; m.state = 'over'; m.winner = 1 - team;
  emit(m, { type: 'over', winner: m.winner, score: m.score.slice(), games: m.games.slice(), gameScores: m.gameScores.slice(), why: 'forfeit' });
}

// ------------------------------------------------------------------ match
/*
 opts: { mode:'1v1'|'2v2', points:11|21, games:1|3 (best of), venue:index, hitStop:bool,
         slots:[{ name, char, ctrl:'human'|'bot', diff }] }   (2v2: slots 0,1 = team 0; 2,3 = team 1)
*/
function createMatch(opts) {
  const doubles = opts.mode === '2v2';
  const m = {
    opts, doubles, venue: VENUES[opts.venue] || VENUES[0],
    halfW: doubles ? DBL_W : HALF_W,
    athletes: [], shuttle: null,
    state: 'serve', stateT: 0, clock: 0, hitStop: 0,
    score: [0, 0], games: [0, 0], gameNo: 1, gamesToWin: Math.ceil((opts.games || 1) / 2), gameScores: [], serverTeam: 0, serverIdx: 0, receiverIdx: 1,
    right: [0, 0], left: [0, 0],
    wind: { x: 0, z: 0 }, windBase: Math.random() * Math.PI * 2,
    rally: 0, longest: 0, serveShot: false, winner: -1, pointsLog: [],
    events: [], hist: [],
  };
  const per = doubles ? 2 : 1;
  opts.slots.forEach((s, i) => {
    const team = s.team === 0 || s.team === 1 ? s.team : i < per ? 0 : 1;
    const perks = s.boss ? [] : setBonus(s.gear || []).filter(b => b.n === b.size).map(perkOf);
    m.athletes.push({
      perks, perksUsed: {},
      i, team, name: s.name || (s.ctrl === 'bot' ? 'Bot' : 'Người chơi'), char: s.char, hand: s.hand === 'L' ? 'L' : 'R', ctrl: s.ctrl, diff: s.diff || 0,
      ...(s.learn ? { learn: bossLearnCopy(s.learn) } : ((s.learnCollect || s.boss) ? { learn: { front: 0, bad: {} } } : {})), learnActive: s.learnActive !== undefined ? !!s.learnActive : (!!s.boss && s.boss.tier === 3) || (!s.boss && (s.diff || 0) >= 4), learnCollect: s.learnCollect !== undefined ? !!s.learnCollect : !!s.boss || (!s.boss && (s.diff || 0) >= 4), learnWeight: s.learnWeight !== undefined ? clamp(+s.learnWeight || 0, 0, 1) : bossLearnWeight(s),
      sta: 1, reachT0: -1, hitQueue: 0, hitPower: undefined, ignoreHit: false, st: slotStats(s), gear: Object.values(gearSet(s.gear)).map(g => g.lv ? g.id + '+' + g.lv : g.id), assist: s.ctrl === 'human' ? clamp(s.assist === undefined ? 1 : s.assist | 0, 0, 2) : 0,
      x: 0, z: sgn(team) * 4, vx: 0, vz: 0, jumpY: 0, vy: 0,
      swingT: -1, swingHigh: true, swingHit: false,
      diveT: -1, diveDx: 0, diveDz: 0, recoverT: 0,
      splitT: 0, mood: 0, emote: 0, emoteT: 0, lag: 0,
      tx: 0, tz: sgn(team) * 4, jumpAt: -1, plan: null, home: { x: 0, z: sgn(team) * 3.7 },
      input: { x: 0, y: 0, hit: false, jump: false, dive: false, emote: 0, power: -1, hold: false, holdPower: 0 },
      stats: { hits: 0, perfect: 0, smash: 0, dives: 0, diveSaves: 0, winners: 0, errors: 0 },
    });
    bossApply(m.athletes[i], s.boss);
    if (s.row && !s.boss) m.athletes[i].d = s.row;   // a bot of a fractional level (botRow)
  });
  if (opts.series) { m.series = { squads: opts.series.squads, at: [0, 0], out: [], loser: -1, rest: opts.series.rest === undefined ? SERIES.rest : opts.series.rest }; m.gamesToWin = opts.series.squads[0].length; }
  for (let t = 0; t < 2; t++) {
    const mem = m.athletes.filter((a) => a.team === t);
    if (doubles && mem.length === 1) mem[0].solo = true;   // one against two on the doubles court
    if (doubles && opts.slots.length === 3 && mem.length === 1 && mem[0].boss && mem[0].boss.duo) {
      const b = mem[0].boss;
      m.duoRally = (DUO_RALLY[b.id] || {})[b.tier];
    }
    m.right[t] = mem[0].i; m.left[t] = (mem[1] || mem[0]).i;
  }
  m.shuttle = { p: { x: 0, y: 1, z: 2 }, v: { x: 0, y: 0, z: 0 }, live: false, held: true, last: -1, lastTeam: -1, netted: false, landed: false, pred: null };
  m.serverTeam = Math.random() < 0.5 ? 0 : 1;
  if (opts.firstServe !== undefined) m.serverTeam = opts.firstServe;
  startServe(m);
  return m;
}

function emit(m, e) { m.events.push(e); }

function newWind(m) {
  const v = m.venue, w = m.wind;
  if (v.wind === 'none') { w.x = w.z = 0; return; }
  let ang, str;
  if (v.wind === 'steady') { ang = (Math.cos(m.windBase) >= 0 ? 0 : Math.PI) + randn() * 0.12; str = v.max * rand(0.8, 1.0); }
  else if (v.wind === 'gusty') { ang = (Math.random() < 0.5 ? 0 : Math.PI) + randn() * 0.5; str = v.max * rand(0.3, 1.0); }
  else { ang = Math.random() * Math.PI * 2; str = v.max * rand(0.3, 1.0); }
  w.x = Math.cos(ang) * str; w.z = Math.sin(ang) * str;
}

function startServe(m) {
  m.state = 'serve'; m.stateT = 0; m.rally = 0; m.serveShot = false; m.toss = null;
  for (const o of m.athletes) { o.ignoreHit = false; o.plantT = 0; }   // serve4: a press swallowed after an auto-hit must not eat the serve key
  m.hist.length = 0;
  const T = m.serverTeam, R = 1 - T;
  const right = m.score[T] % 2 === 0;
  m.serverIdx = right ? m.right[T] : m.left[T];
  m.receiverIdx = right ? m.right[R] : m.left[R];
  const d = m.doubles;
  for (const a of m.athletes) {
    a.vx = a.vz = 0; a.jumpY = 0; a.vy = 0; a.swingT = -1; a.diveT = -1; a.recoverT = 0; a.jumpAt = -1; a.plan = null; a.hitQueue = 0;
    a.perksUsed = {};
    const isRight = a.i === m.right[a.team];
    const myRight = d ? isRight : right;
    if (a.i === m.serverIdx) { a.x = courtX(T, right) * 1.0; a.z = sgn(T) * (d ? 2.5 : 2.5); }
    else if (a.i === m.receiverIdx) { a.x = courtX(R, right) * 1.0; a.z = sgn(R) * (d ? 2.6 : 3.0); }
    else { a.x = courtX(a.team, !right) * 1.35; a.z = sgn(a.team) * 4.4; }
    a.home = { x: d && !a.solo ? courtX(a.team, myRight) * 1.3 : 0, z: sgn(a.team) * (d && !a.solo ? 3.4 : 3.7) }; if (a.learnActive && a.learn) a.home.z = sgn(a.team) * clamp(Math.abs(a.home.z) - a.learn.front * 0.8 * (a.learnWeight === undefined ? 1 : a.learnWeight), 2.5, 4.5);   // the challenger's learned base position
    a.tx = a.x; a.tz = a.z;
  }
  const s = m.shuttle;
  s.live = false; s.held = true; s.last = -1; s.lastTeam = -1; s.netted = false; s.landed = false; s.pred = null; s.heavy = 0;
  holdShuttle(m);
  newWind(m);
  emit(m, { type: 'serve', server: m.serverIdx });
}

// serve stance (keep equal to game.js serveYawSide / serveYawCross): the server stands turned toward its racket side, less on the
// court whose diagonal receiver is on the free-hand side (right court for a right-hander). SERVE_AT = where that drawn address
// meets the shuttle, in the body frame [forward, toward the free hand, height] (m), measured on all characters (servefix/tools/geo.cjs).
// serve3: SERVE_AT is where the serve swing meets the dropped shuttle (under the hand that let go). SERVE_DROP = seconds between the
// serve key and the hit (the hand lets go, the shuttle drops, the racket swings through it); 0 = hit at once.
const SERVE_TURN = [1.10, 0.47], SERVE_AT = [[0.50, 0.30, 0.40], [0.46, 0.23, 0.38]], SERVE_DROP = 0.18;
// where the serve is hit, relative to the server: [x, y, z] on court (same for the sim and for the swing the client draws)
// serve4: ONE decision for the body turn of a serve (the sim launches for it, the client draws it): 1 = cross court (the smaller turn)
const SERVE_PLANT = 0.12;   // the server stands still from the drop until this long after the hit (s)
function serveTurnK(m, a) { return (m.score[a.team] % 2 === 0) === (a.hand !== 'L') ? 1 : 0; }
function serveTurn(m, a) { return SERVE_TURN[serveTurnK(m, a)]; }
function serveAtOf(hs, sg, k) {   // hs: +1 right-hander, -1 left-hander; sg: sgn(team); k: serveTurnK
  const t = SERVE_TURN[k], b = SERVE_AT[k], c = Math.cos(t), n = Math.sin(t);
  const f = b[0] * c + b[1] * n, side = b[1] * c - b[0] * n;   // forward (to the net) and toward the free-hand side, on court
  return [-sg * hs * side, b[2], -sg * f];
}
function serveAt(m) {
  const a = m.athletes[m.serverIdx];
  return serveAtOf(a.hand === 'L' ? -1 : 1, sgn(a.team), serveTurnK(m, a));
}
function holdShuttle(m) {
  const a = m.athletes[m.serverIdx], o = serveAt(m);
  m.shuttle.p.x = a.x + o[0]; m.shuttle.p.y = o[1]; m.shuttle.p.z = a.z + o[2];
}

const ASSIST_REACH = [1, 1.08, 1.2];
const BOT_REACH = [1.0, 1.12, 1.14, 1.2, 1.23];   // stronger bots lunge further instead of running faster
// bots run at their difficulty's pace, so foot speed is their binding limit and every bit of it decides rallies;
// a human already outruns them. Bots therefore feel only half of the speed stat's spread (same win value per point).
const BOT_SPD = 0.5;
const botPace = (a) => 1 + (a.st.speed / 5.06 - 1) * BOT_SPD;
const REACH_H = 1.8;   // top of the racket's reach standing (the models are drawn to match)
function inReachAt(a, p) {
  const dh = Math.hypot(p.x - a.x, p.z - a.z);
  const diving = a.diveT >= 0;
  const rH = (diving ? 1.75 : 1.05) * a.st.reach * (a.ctrl === 'bot' ? dVal(a, 'reach', BOT_REACH) : ASSIST_REACH[a.assist || 0]) + (a._extra || 0);
  const yMin = diving ? 0.0 : a.reachLo || 0.15;
  const yMax = diving ? 1.2 : ((a.reachH || REACH_H) + a.jumpY + (a.assist ? 0.12 : 0)) * (1 + (a.st.reach - 1) * 0.5);
  return { ok: dh < rH && p.y > yMin && p.y < yMax, dh, rH };
}
function inReach(m, a) { return inReachAt(a, m.shuttle.p); }

function histAt(m, t) {
  const h = m.hist;
  for (let i = h.length - 1; i >= 0; i--) if (h[i].t <= t) return h[i];
  return h[0];
}

function activatePerk(m, a, kind) {
  if (!a.perks?.includes(kind) || a.perksUsed[kind]) return false;
  a.perksUsed[kind] = true;
  emit(m, { type: 'setPerk', i: a.i, kind });
  return true;
}
function doHit(m, a, shotName, target, q, label, pw) {
  const s = m.shuttle, shot = SHOTS[shotName];
  if (m.doubles && m.serveShot && a.team !== s.lastTeam && a.i !== m.receiverIdx) {
    s.live = false; s.held = false; s.landed = true; s.pred = null;
    m.hist.length = 0;
    awardPoint(m, m.serverTeam, 'Sai người đỡ giao cầu');
    return;
  }
  // Rewind samples belong only to the current flight, never the incoming shot we just returned.
  m.hist.length = 0;
  if (pw !== undefined && pw > 0.92) q *= 1 - (pw - 0.92) * 0.6;
  if (m.serveShot && activatePerk(m, a, 'precision')) q = Math.min(1, q + 0.12);
  if (a.jumpY > 0.2 && activatePerk(m, a, 'aerial')) q = Math.min(1, q + 0.12);
  if (m.rally >= 5 && activatePerk(m,a,'rally')) a.sta = Math.min(1,a.sta+0.06);
  const err = 1 - q;
  // how far off target a shot lands. Players: Perfect = exactly where aimed, Good = ~15-20 cm off,
  // poor timing = ~0.5-0.7 m off (so aiming at the lines with a poor hit is risky)
  const human = a.ctrl === 'human';
  const off = human ? (q > 0.9 ? 0 : Math.pow(err, 1.1) * 1.75 * ctlErr(a) * rallyPressure(m)) : err * 1.1 * ctlErr(a);   // Good ~25-30 cm, poor ~0.7-0.9 m
  const t = { x: target.x + randn() * off, z: target.z + randn() * off * (human ? 1.25 : 1.1) };
  let blunder = 0;
  if (a._blunder) {   // bot unforced error: into the net, or wide / long
    a._blunder = false;
    const kind = Math.random();
    if (kind < 0.45) blunder = 1;
    else if (kind < 0.75) t.x = (Math.sign(target.x) || 1) * (m.halfW + rand(0.2, 0.7));
    else t.z = target.z + Math.sign(target.z) * rand(1.0, 1.8);
  }
  const from = { x: s.p.x, y: s.p.y, z: s.p.z };
  // challenger matches keep a full record of every rally (m.dareLog): each hit with who played it, from where, which shot, aimed
  // where, and where the other player stood and whether they were down. [who, x, z, shot, aim x, aim z, other x, other z, other down]
  if (m.dareOn === undefined) m.dareOn = m.athletes.some((x) => x.learnCollect || (x.ctrl === 'bot' && x.diff >= 4));
  if (m.dareOn) { const o = m.athletes.find((x) => x.team !== a.team), r1 = (v) => Math.round(v * 10) / 10, cur = m.dareCur || (m.dareCur = []);
    // ... then: match clock, seconds since the previous hit (how rushed), contact point of the shuttle x z y (= where the previous shot really
    // arrived), jump height, hit quality 0..1, stamina of the hitter and of the other player, where this shot will really go x z, forced error
    const r2 = (v) => Math.round(v * 100) / 100, dt = s.hitClock === undefined ? 0 : m.clock - s.hitClock;
    if (cur.length < 80) cur.push([a.ctrl === 'bot' ? 'B' : 'P', r1(a.x), r1(a.z), shotName, r1(target.x), r1(target.z), r1(o.x), r1(o.z), o.diveT >= 0 || o.recoverT > 0 ? 1 : 0,
      r2(m.clock), r2(dt), r1(from.x), r1(from.z), r1(from.y), r2(a.jumpY || 0), r2(q), r2(a.sta), r2(o.sta), r1(t.x), r1(t.z), blunder]); }
  a.dareDt = s.hitClock === undefined ? 1.5 : Math.min(3, m.clock - s.hitClock); s.hitClock = m.clock;   // the time this player had for the shot
  m.shuttle.lastShotName = shotName;   // what kind of shot is in the air (the challenger's situation uses the incoming one)
  const botPow = a.ctrl === 'bot' && (shotName === 'smash' || shotName === 'drive') ? dVal(a, 'pow', BOT_POW) : a.ctrl === 'human' && shotName === 'smash' ? 1.12 : 1;
  useStamina(m, a, shotName === 'smash' ? 0.014 : shotName === 'serveHigh' || shotName === 'serveShort' ? 0.002 : shotName === 'drive' || shotName === 'clear' || shotName === 'lift' ? 0.004 : 0.003);
  // assisted players leap into their smashes like the bots do: the contact is taken high
  const assistedContact = 2.05 + (a.st.jumpVy - 4.94) * 0.2 + 0.30 * tired.jump(a);
  if (shotName === 'smash' && human && a.assist && from.y < assistedContact && a.sta >= 0.15) { from.y = assistedContact; s.p.y = assistedContact; if (a.jumpY === 0) { a.vy = a.st.jumpVy * 0.85; a.jumpY = 0.001; } }
  // a smash taken higher (jump) comes down harder: +/- 2.5% per 10 cm of contact height around 2.4 m
  const hf = shotName === 'smash' ? clamp(1 + (from.y - 2.4) * 0.25, 0.88, 1.1) : 1;
  const boost = shotName === 'smash' && activatePerk(m,a,'smash') ? 1.08 : 1;
  const pm = boost * botPow * hf * (shotName === 'smash' || shotName === 'drive' ? a.st.power * tired.power(a) : 1) * (pw !== undefined && (shotName === 'smash' || shotName === 'drive') ? 0.86 + 0.26 * pw : 1);
  const isServe = shotName === 'serveHigh' || shotName === 'serveShort';
  // wind: serves and Perfect hits read it fully; Good hits mostly; poor hits barely (the wind gets them)
  const comp = isServe || (human && q > 0.9) ? 1 : human ? (q > 0.62 ? 0.8 : 0.25) : 0.55;
  // the player aims off for the part of the wind they read (comp); the rest still pushes the shuttle
  const readWind = m.wind && comp < 1 ? { x: m.wind.x * comp, z: m.wind.z * comp } : m.wind;
  let v = shotName === 'smash' ? smashShot(m, from, t, shot, pm, a.team) : null;
  if (!v) v = human || isServe ? aimIntoWind(from, t, shot, readWind, pm) : solveShot(from, t, shot, m.wind, pm, comp);
  // a Perfect hit always clears the net: if this line would clip the tape, lift it a little until it doesn't
  if (human && q > 0.9 && !isServe) {
    for (let i = 0; i < 12; i++) { const r = simLand(from, v, m.wind); if (r.crossY === null || r.crossY > NET_H + 0.08) break; v.y += 0.5 * PACE; }
  }
  let mult = 1 + randn() * err * 0.07 * ctlErr(a);
  if (q < 0.22) mult *= rand(0.72, 0.9);
  if (blunder) mult *= rand(0.5, 0.65);
  s.v.x = v.x * mult; s.v.y = v.y * mult; s.v.z = v.z * mult;
  s.live = true; s.held = false; s.netted = false; s.last = a.i; s.lastTeam = a.team;
  s.contactHeight = from.y;
  s.heavy = shotName === 'smash' ? a.st.power * tired.power(a) * hf / HEAVY_REF - 1 : 0;
  m.serveShot = shotName === 'serveHigh' || shotName === 'serveShort';
  m.rally++;
  a.stats.hits++;
  if (a.diveT >= 0) a._diveHit = true;
  if (shotName === 'smash') a.stats.smash++;
  if (q > 0.9 && !m.serveShot) a.stats.perfect++;
  const speed = Math.hypot(s.v.x, s.v.y, s.v.z);
  if (shotName === 'smash' && q > 0.7 && m.opts.hitStop) m.hitStop = q > 0.9 ? 0.1 : 0.06;
  emit(m, { type: 'hit', i: a.i, shot: shotName, q, label: label || null, speed, x: s.p.x, y: s.p.y, z: s.p.z, pw: pw === undefined ? -1 : Math.round(pw * 100) / 100 });
  // split step for the receiving team
  for (const o of m.athletes) if (o.team !== a.team) { o.splitT = 0.28; o.swingHit = false; o.hitQueue = 0; o.ignoreHit = false; }
  // predict
  const r = simLand(s.p, s.v, m.wind, true);
  s.pred = { x: r.x, z: r.z, t: r.t, inside: Math.abs(r.x) <= m.halfW + 0.02 && Math.abs(r.z) <= HALF_L + 0.02 };
  if (m.serveShot && s.pred.inside && serveFault(m, r.x, r.z, a.team)) s.pred.inside = false;   // wrong box counts as out
  planTeam(m, 1 - a.team, r, s.pred.inside);
  coverHomes(m, a.team);
  for (const o of m.athletes) if (o.team === a.team && o.ctrl === 'bot') { o.plan = null; o.tx = o.home.x; o.tz = o.home.z; o.jumpAt = -1; }
  // singles only: these learned waiting spots are built from one-against-one rallies and pull the bot toward the centre line; in doubles
  // they overrode the pair's court coverage (coverHomes above) and made the challenger pair lose to the level below it
  if (a.ctrl === 'bot' && a.learnActive && a.learn && a.lastShot && !m.doubles) {   // the challenger goes where the reply to this shot, in this situation, usually comes back
    const R = a.learn.T && a.lastKey && a.learn.T['r|' + a.lastKey + '|' + a.lastShot], n = R ? R[0] + R[1] + R[2] : 0, P = a.learn.pos && a.learn.pos[a.lastShot];
    if (n >= 3) a.tz = sgn(a.team) * clamp(Math.abs(a.home.z) - ((R[0] - R[2]) / n) * 1.2, 2.3, 4.7); else if (P) a.tz = sgn(a.team) * clamp(Math.abs(a.home.z) - P * 0.8, 2.3, 4.7);
    // the reasons it lost after this shot in this situation: beaten wide -> wait on the centre line; beaten for pace -> wait half a step deeper
    const Y = a.learn.T && a.lastKey && a.learn.T['y|' + a.lastKey + '|' + a.lastShot], yn = Y ? Y[0] + Y[1] + Y[2] + Y[3] + Y[4] : 0;
    const X = a.learn.T && a.lastKey && a.learn.T['x|' + a.lastKey + '|' + a.lastShot], xn = X ? X[0] + X[1] + X[2] : 0;   // the side the reply usually comes to: wait there
    if (xn >= 3) { const top = X[0] > X[2] ? 0 : 2; a.tx = X[top] / xn > 0.55 ? (top === 0 ? -1.1 : 1.1) * sgn(a.team) : X[1] / xn > 0.55 ? 0 : a.tx; }
    if (yn >= 3) { if (Y[2] / yn > 0.4 && xn < 3) a.tx = 0; if (Y[3] / yn > 0.4) a.tz = sgn(a.team) * clamp(Math.abs(a.tz) + 0.45, 2.3, 4.9); }
    // concrete memory: after this shot, in moments like this one, the reply came back to these exact spots - go to their weighted middle
    { const mr = a.hist && a.hist.length ? a.hist[a.hist.length - 1][3] : null; if (mr && a.learn.mem) { let k0 = 0, ux = 0, uz = 0; dareNear(a.learn, mr, (r, k) => { if (r[6] === mr[6] && r[11] > -8) { k0 += k; ux += k * r[11]; uz += k * r[12]; } });
        if (k0 >= 1.2) { a.tx = clamp(ux / k0, -2.2, 2.2) * sgn(a.team); a.tz = sgn(a.team) * clamp(uz / k0, 1.0, 5.4); } } }
    // ...but never far from the middle: waiting at one side leaves the other corner open. After a high ball (the opponent will attack)
    // it may lean 0.5 m at most, after anything else 1.2 m.
    { const lim = a.lastShot === 'lift' || a.lastShot === 'clear' ? 0.5 : 1.2; a.tx = clamp(a.tx, -lim, lim); }
    if (a.boss) {
      a.tx = lerp(a.home.x, a.tx, a.learnWeight);
      a.tz = lerp(a.home.z, a.tz, a.learnWeight);
    }
  }   // the challenger's learned spot after this very shot
}

function chooseTarget(m, a, shotName, aimX, pw) {
  const opps = m.athletes.filter((o) => o.team !== a.team);
  const zs = -sgn(a.team);
  const deepD = m.doubles ? [4.9, 5.9] : [5.2, 6.1];
  const k01 = (lo, hi) => clamp((pw - lo) / (hi - lo), 0, 1);
  let depth = pw !== undefined ? {
    smash: lerp(3.0, 4.6, k01(0.72, 1)), drive: lerp(4.2, m.doubles ? 5.5 : 5.9, k01(0.72, 1)),
    clear: lerp(4.3, m.doubles ? 5.8 : 6.15, k01(0.35, 0.72)), lift: lerp(4.4, m.doubles ? 5.8 : 6.1, k01(0.4, 1)),
    drop: lerp(0.8, 2.4, k01(0, 0.35)), net: lerp(0.5, 1.6, k01(0, 0.4)),
    serveHigh: m.doubles ? rand(5.1, 5.6) : rand(5.6, 6.2), serveShort: rand(2.1, 2.5),
  }[shotName] : {
    smash: rand(3.0, 5.4), drive: rand(4.0, 5.6), clear: rand(deepD[0], deepD[1]), lift: rand(5.0, 6.0),
    drop: rand(1.0, 2.3), net: rand(0.6, 1.5),
    serveHigh: m.doubles ? rand(5.1, 5.6) : rand(5.6, 6.2), serveShort: rand(2.1, 2.5),
  }[shotName];
  // drops / net shots from deep in the court need more room to clear the net
  // touch: a controlled player drops it tighter to the net (ctl 5: 20% shorter, ctl 1: 20% longer)
  if (shotName === 'drop' || shotName === 'net') depth = Math.max(depth * (2 - a.st.control), Math.abs(a.z) * 0.36 - 0.2);
  const W = m.doubles ? 2.6 : 2.2;
  // stronger bots place closer to the lines; a player's control stat does the same, gently (ctl 5: 0.36 m from the line, ctl 1: 0.44 m),
  // which is what control buys someone whose timing is already Perfect
  const edge = a.ctrl === 'bot' ? dVal(a, 'edge', BOT_EDGE) : clamp(0.4 - (a.st.control - 1) * 0.6, 0.2, 0.6);
  let x;
  if (aimX) x = aimX * rand(W - 0.3, W + 0.05) * sgn(a.team);   // aiming goes for the lines: risky unless Perfect
  else {
    let best = -1, bx = 0;
    for (const cx of [-2.2, -1.4, -0.6, 0.6, 1.4, 2.2]) {
      const px = cx * (W - edge) / 2.2;
      let dmin = 99;
      for (const o of opps) dmin = Math.min(dmin, Math.abs(px - o.x) + Math.abs(zs * depth - o.z) * 0.3);
      const sc = dmin + Math.random() * 1.2;
      if (sc > best) { best = sc; bx = px; }
    }
    x = bx;
  }
  return { x: clamp(x, -W, W), z: zs * depth };
}

// ------------------------------------------------------------------ bots
// doubles: a bot holds the half of the court its partner is not standing in (sides are re-read on every hit)
function coverHomes(m, team) {
  if (!m.doubles) return;
  const t = m.athletes.filter((o) => o.team === team); if (t.length !== 2) return;
  const hx = Math.max(Math.abs(t[0].home.x), Math.abs(t[1].home.x), 1), side = t[0].x >= t[1].x ? 1 : -1;
  if (t[0].ctrl === 'bot') t[0].home.x = side * hx;
  if (t[1].ctrl === 'bot') t[1].home.x = -side * hx;
}
// the mate who is not taking the shuttle: opposite half, and behind a front contact / in front of a deep one
function coverSpot(b, p, sg, taker, m) {
  const az = Math.abs(p.z), hx = Math.abs(b.home.x) || 1;
  b.plan = { yield: true, to: taker.i, t0: m.clock, react: 0 };
  b.tx = Math.abs(p.x) < 0.4 ? b.home.x : (p.x > 0 ? -hx : hx) * 0.8;
  b.tz = sg * (az < 2.6 ? 4.3 : az > 4.5 ? 2.9 : Math.abs(b.home.z));
}
function planTeam(m, team, r, landIn) {
  const mates = m.athletes.filter((o) => o.team === team);
  const bots = mates.filter((o) => o.ctrl === 'bot');
  const human = mates.find((o) => o.ctrl === 'human');
  if (!bots.length) return;
  const sg = sgn(team);
  coverHomes(m, team);
  const rcv = m.doubles && m.serveShot ? m.athletes[m.receiverIdx] : null;   // doubles: only the receiver may return a serve
  const margin = m.serveShot && !landIn ? 1 : Math.max(Math.abs(r.x) - m.halfW, Math.abs(r.z) - HALF_L);
  let best = null;
  for (const b of bots) {
    b.plan = null; b.jumpAt = -1; b._cand = null;
    const d = dRow(b), rh = b.reachH || REACH_H;
    const contactReact = b.boss && b.boss.id === 'blur' && b.boss.tier === 3 && !m.doubles && m.shuttle.lastShotName === 'smash' ? clamp((m.shuttle.p.y - 2.85) * 0.32, 0, 0.16) : 0;
    if (rcv && b !== rcv) { b.plan = { leave: true, t0: m.clock, react: d.react + contactReact }; b.tx = b.home.x; b.tz = b.home.z; continue; }
    if (!landIn && margin > 0.12 && Math.random() < d.judge) { b.plan = { leave: true, t0: m.clock, react: d.react + contactReact }; b.tx = b.home.x; b.tz = b.home.z; continue; }
    const spd = d.speed * botPace(b) * tired.move(b);
    const jv = b.st.jumpVy * tired.jump(b);
    const yMax = d.jump ? rh + jv * jv / 26 : rh - 0.1;
    const cands = [];
    for (let i = 0; i < r.pts.length; i += 2) {
      const p = r.pts[i];
      if (p.z * sg < 0.35 || p.y < (b.reachLo ? b.reachLo + 0.15 : 0.3) || p.y > yMax) continue;
      const dist = Math.max(0, Math.hypot(p.x - b.x, p.z - b.z) - 0.75 * b.st.reach * dVal(b, 'reach', BOT_REACH));
      if (dist / spd + d.react + contactReact <= p.t) cands.push(p);
    }
    let pick, slack = 0;
    if (cands.length) {
      if (d.attack === 2) pick = cands.reduce((x, y) => (y.y > x.y + 0.05 ? y : x));
      else if (d.attack === 1) pick = cands[Math.floor(cands.length * rand(0.3, 0.8))];
      else pick = cands[Math.floor(cands.length * rand(0.6, 0.95))];
      slack = cands.length;
    } else {
      const last = r.pts[r.pts.length - 1];
      pick = { x: last.x, z: last.z, y: 0.4, t: last.t, desperate: true };
    }
    const dist = Math.hypot(pick.x - b.x, pick.z - b.z);
    const cost = dist - slack * 0.002 + (cands.length ? 0 : 2.5);   // a mate who can really get there goes before one who would have to lunge
    b._cand = { pick, cost, dist, react: d.react + contactReact };
    if (!best || cost < best._cand.cost) best = b;
  }
  if (!best) return;
  // with a human partner: leave shots on the human's half when they're nearby
  // with a human partner: the nearer one takes it. The human gets it when they are practically there already,
  // or when the bot could only lunge and the human is closer. The bot then covers and steps in only if the human is far off.
  if (human && best._cand && !rcv) {
    const c = best._cand, p = c.pick;
    const hd = Math.hypot(p.x - human.x, p.z - human.z);
    if ((hd < 1.4 && hd <= c.dist + 0.3) || (p.desperate && hd < c.dist)) { for (const b of bots) if (!b.plan) coverSpot(b, p, sg, human, m); return; }
  }
  for (const b of bots) {
    if (b.plan) continue;
    if (b !== best) { coverSpot(b, best._cand.pick, sg, best, m); continue; }
    const p = b._cand.pick;
    b.plan = { p, react: b._cand.react, t0: m.clock };
    b.tx = p.x - sg * 0.3; b.tz = p.z + sg * 0.25;
    b.jumpAt = p.y > (b.reachH || REACH_H) - 0.05 ? m.clock + Math.max(0, p.t - 0.38) : -1;
  }
}

// The challenger (level 5) learns inside a match. b.learn.bad[shot] counts how often a shot of its own was followed by a lost point
// (its own error, or the reply won the rally); a shot that keeps failing is swapped for another one that fits the contact height.
// b.learn.front moves its base position: forward after losing to short replies while it stood deep, back after being lobbed.
// Situation table (L.T, flat: key -> numbers). A situation = where the bot is (net / mid / rear), where the nearest opponent is, and
// whether that opponent is down (diving or getting up).
//   'c|sit|shot' = [times played, rallies won]      -> which shot pays in this situation
//   'r|sit|shot' = [short, mid, deep]               -> where the reply to that shot comes back (where the bot had to hit it, or where it landed)
//   'y|sit|shot' = [beaten short, beaten deep, beaten wide, beaten for pace, own error]   -> why the rally was lost after that shot
//   'x|sit|shot' = [its left, centre, its right]      -> which side of its court the reply comes to (seen from the bot)
const dareSide = (u) => (u < -0.9 ? 0 : u > 0.9 ? 2 : 1);
const dareZone = (z) => (z < 2.6 ? 0 : z < 4.6 ? 1 : 2), DARE_SHOTS = ['smash', 'clear', 'drop', 'drive', 'net', 'lift'];
function dareKey(m, b) { let o = null; for (const x of m.athletes) if (x.team !== b.team && (!o || Math.abs(x.z) < Math.abs(o.z))) o = x; const inc = m.shuttle.lastShotName; return '' + dareZone(Math.abs(b.z)) + dareZone(Math.abs(o.z)) + (o.diveT >= 0 || o.recoverT > 0 ? 1 : 0) + (inc === 'smash' || inc === 'drive' ? 2 : inc === 'drop' || inc === 'net' ? 0 : 1); }   // 4th: the shot coming at it - soft (drop / net), high (clear / lift / serve) or fast (smash / drive)
function dareCell(L, k, n) { const T = L.T || (L.T = {}); return T[k] || (T[k] = new Array(n).fill(0)); }
// ---- concrete memory (L.mem): one record for every shot the challenger has played, with the exact positions, not zones.
// r = [its x, its depth, opponent x, opponent depth, opponent down, incoming shot class, shot, aim x, aim depth, weight, won, reply x, reply depth]
// (x seen from the bot's own end, depth = distance from the net; reply = where the answer to that shot came back, -9 = unknown).
// A decision looks up the records closest to the present moment and asks what happened there.
function dareCtx(m, b) { let o = null; for (const x of m.athletes) if (x.team !== b.team && (!o || Math.abs(x.z) < Math.abs(o.z))) o = x; const sg = sgn(b.team), inc = m.shuttle.lastShotName;
  const c = [b.x * sg, Math.abs(b.z), o.x * sg, Math.abs(o.z), o.diveT >= 0 || o.recoverT > 0 ? 1 : 0, inc === 'smash' || inc === 'drive' ? 2 : inc === 'drop' || inc === 'net' ? 0 : 1]; c.dt = Math.round(Math.min(3, m.clock - (m.shuttle.hitClock === undefined ? m.clock - 1.5 : m.shuttle.hitClock)) * 100) / 100; c.sta = Math.round(b.sta * 100) / 100; return c; }
function dareNear(L, c, fn) { const M = L.mem; if (!M) return;
  const cd = c.length > 13 ? c[13] : c.dt, cs = c.length > 13 ? c[14] : c.sta;   // how rushed it is and how tired: only compared when both moments know them
  for (const r of M) { const base = (r.length > 13 && cd !== undefined ? Math.pow((r[13] - cd) / 0.9, 2) + Math.pow((r[14] - cs) / 0.6, 2) : 0) + Math.pow((r[1] - c[1]) / 1.2, 2) + Math.pow(r[3] - c[3], 2) + (r[4] !== c[4] ? 4 : 0) + (r[5] !== c[5] ? 1.5 : 0);
    const d = base + Math.pow((r[0] - c[0]) / 1.2, 2) + Math.pow(r[2] - c[2], 2); if (d < 2.5) fn(r, r[9] * Math.exp(-d));
    // the mirror image: what happened on the left teaches about the right too (weaker, forehand and backhand are not the same)
    const dm = base + Math.pow((-r[0] - c[0]) / 1.2, 2) + Math.pow(-r[2] - c[2], 2);
    if (dm < 2.5) { const q = r.slice(); q[0] = -r[0]; q[2] = -r[2]; q[7] = -r[7]; if (r[11] > -8) q[11] = -r[11]; fn(q, r[9] * Math.exp(-dm) * 0.6); } } }
function dareCompact(M, max) {
  const P = [0, 1, 2, 3, 7, 8, 13, 14];
  let spare = 2 * max;   // a heavy record with nothing like it left goes back to the end instead of being dropped (a bounded number of times)
  while (M.length > max) { const r = M.shift(); let best = null, bd = 1;
    for (const q of M) { if (q[6] !== r[6] || q[4] !== r[4] || q[5] !== r[5] || q[10] !== r[10] || q.length !== r.length) continue; let d = 0; for (const i of P) if (i < r.length) d = Math.max(d, Math.abs(q[i] - r[i]) / 0.7); if (d < bd) { bd = d; best = q; } }
    if (!best) { if (r[9] > 1.5 && spare-- > 0) M.push(r); continue; } const w = r[9], W = best[9], t = w + W; for (const i of P) if (i < r.length) best[i] = Math.round((best[i] * W + r[i] * w) / t * 100) / 100;
    if (r[11] > -8) { if (best[11] < -8) { best[11] = r[11]; best[12] = r[12]; } else if (Math.abs(best[11] - r[11]) < 1 && Math.abs(best[12] - r[12]) < 1) { best[11] = Math.round((best[11] * W + r[11] * w) / t * 100) / 100; best[12] = Math.round((best[12] * W + r[12] * w) / t * 100) / 100; } }
    best[9] = Math.min(Math.round(t * 100) / 100, 40); }
  return M; }
function botChooseShot(m, b) {
  let shot = botChooseShot0(m, b);
  if (b.learnCollect) {
    const lw = b.learnWeight === undefined ? 1 : b.learnWeight;
    const L = b.learn || (b.learn = { front: 0, bad: {} }), s = m.shuttle.p, az = Math.abs(b.z), key = dareKey(m, b), T = L.T || (L.T = {});
    if (b.lastKey && b.lastShot) { dareCell(L, 'r|' + b.lastKey + '|' + b.lastShot, 3)[dareZone(az)]++; dareCell(L, 'x|' + b.lastKey + '|' + b.lastShot, 3)[dareSide(b.x * sgn(b.team))]++; }   // the reply to its last shot came back to where it stands now
    const ctx = dareCtx(m, b);
    if (b.learnActive) {
    const ok = (x) => (x === 'smash' ? s.y > 1.58 && az < 5.6 && (!b.boss || (b.d.smash > 0 && b.sta >= 0.15 && !(b.flags.noJumpSmash && b.jumpY > 0.05))) : x === 'drive' ? s.y >= 1.5 && !(b.flags && b.flags.noDrive) : x === 'drop' ? s.y >= 1.75 : x === 'clear' ? s.y >= 1.05 : x === 'net' ? s.y < 1.75 && az < 3 : s.y < 1.5);
    const rate = (x) => { const c = T['c|' + key + '|' + x]; return c ? (c[1] + 1) / (c[0] + 2) : 0.5; }, c0 = T['c|' + key + '|' + shot], n = L.bad[shot] || 0;
    if (c0 && c0[0] >= 3 && (!b.boss || bossLearnChance(m, b, lw))) {            // enough rallies seen in this very situation: play what has won most here
      let best = shot, bs = rate(shot); for (const x of DARE_SHOTS) if (x !== shot && ok(x) && rate(x) > bs + 0.08) { bs = rate(x); best = x; }
      if (best !== shot && bossLearnChance(m, b, 0.8 * lw)) shot = best;
    } else if (n >= 2 && s.y >= 1.05 && Math.random() < Math.min(0.3 * lw, n * 0.05 * lw)) {   // no data for this situation yet: only a weak nudge from the plain "this shot keeps failing" memory
      const alt = ['clear', 'drop', 'drive', 'smash'].filter((x) => x !== shot && (L.bad[x] || 0) <= n && ok(x));
      if (alt.length) shot = alt[Math.floor(Math.random() * alt.length)];
    }
    { const sum = {}, win = {}; dareNear(L, ctx, (r, k) => { const x = DARE_SHOTS[r[6]]; sum[x] = (sum[x] || 0) + k; win[x] = (win[x] || 0) + k * r[10]; });   // what happened in the moments most like this one
      const sc = (x) => ((win[x] || 0) + 0.5) / ((sum[x] || 0) + 1);
      if ((sum[shot] || 0) >= 1.2 && (!b.boss || bossLearnChance(m, b, lw))) { let best = shot, bs = sc(shot); for (const x of DARE_SHOTS) if (x !== shot && ok(x) && (sum[x] || 0) >= 0.6 && sc(x) > bs + 0.1) { bs = sc(x); best = x; } if (best !== shot && bossLearnChance(m, b, 0.85 * lw)) shot = best; } }
    if (Math.random() < 0.05) { const any = DARE_SHOTS.filter(ok); if (any.length) shot = any[Math.floor(Math.random() * any.length)]; }   // now and then something else, so untried shots get a chance
    }
    b.prevShot = b.lastShot || null; b.prevKey = b.lastKey || null; b.lastShot = shot; b.lastKey = key;
    { const H = b.hist || (b.hist = []), pv = H[H.length - 1]; if (pv && pv[3]) { pv[3][11] = ctx[0]; pv[3][12] = ctx[1]; }   // the reply to its previous shot came back to exactly here
      H.push([key, shot, undefined, ctx.concat([DARE_SHOTS.indexOf(shot), 0, 0, 0, 0, -9, -9, ctx.dt, ctx.sta])]); if (H.length > 6) H.shift(); }   // its shots of this rally, oldest first
  }
  return shot;
}
// Position memory is kept per situation (pos[shot]: where to stand after playing that shot) so "come forward after my smash" and
// "stay back after my drop" do not overwrite each other. Two lessons in a row that contradict each other (beaten short, then beaten
// deep) pull the value back toward neutral and halve the step for that situation, so mixing drops and clears cannot drag it to and fro.
function botLesson(L, key, sign) {
  const P = L.pos || (L.pos = {}), D = L.dir || (L.dir = {}), T = L.step || (L.step = {}), v = P[key] || 0, st = T[key] || 0.45;
  if (D[key] && D[key] !== sign) { P[key] = Math.abs(v) <= st ? 0 : v - Math.sign(v) * st; T[key] = Math.max(0.15, st * 0.5); }   // contradiction: back toward neutral, smaller steps
  else { P[key] = clamp(v + sign * st, -0.8, 1.25); T[key] = Math.min(0.45, st * 1.25); }
  D[key] = sign;
}
// Direction: 's|sit|shot' = [played away from the opponent, rallies won, played at the opponent, rallies won]. Once a situation has
// been seen often enough and one direction clearly wins more, the target is moved to that side (the far side line, or the opponent's body).
function bossLearnChance(m, b, p) {
  if (!b.boss) return Math.random() < p;
  let h = 2166136261; const s = b.boss.id + '|' + b.boss.tier + '|' + Math.floor(m.clock * 10) + '|' + (b.lastKey || '') + '|' + (b.lastShot || '') + '|' + ((b.learn && b.learn.mem && b.learn.mem.length) || 0);
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) / 4294967296 < p;
}
function dareAim(m, b, shot, t) {
  if (!b.learn || !b.lastKey) return t;
  const lw = b.learnWeight === undefined ? 1 : b.learnWeight;
  let o = null; for (const x of m.athletes) if (x.team !== b.team && (!o || Math.abs(x.z) < Math.abs(o.z))) o = x;
  const W = m.halfW - 0.4, c = dareCell(b.learn, 's|' + b.lastKey + '|' + shot, 4), rA = (c[1] + 1) / (c[0] + 2), rS = (c[3] + 1) / (c[2] + 2);
  let away = Math.abs(t.x - o.x) > 1.2;
  if (!b.learnActive) {
    const last = b.hist[b.hist.length - 1];
    last[2] = away ? 0 : 1;
    last[3][7] = t.x * sgn(b.team); last[3][8] = Math.abs(t.z);
    return t;
  }
  if (c[0] + c[2] >= 4 && Math.abs(rA - rS) > 0.12 && bossLearnChance(m, b, 0.8 * lw) && (rA > rS) !== away) { away = !away; t.x = clamp(away ? (o.x > 0 ? -W : W) : o.x, -W, W); }
  const h = b.hist && b.hist[b.hist.length - 1]; if (h) h[2] = away ? 0 : 1;
  const mr = h && h[3], sg = sgn(b.team);
  if (mr && b.learn.mem) {      // where did this shot, from about here, against an opponent standing about there, win? its own aim, either side line or the middle
    const cand = [t.x * sg, -W, 0, W], S = [0, 0, 0, 0], V = [0, 0, 0, 0];
    dareNear(b.learn, mr, (r, k) => { if (r[6] !== mr[6]) return; for (let i = 0; i < 4; i++) { const g = k * Math.exp(-Math.pow((r[7] - cand[i]) / 0.9, 2)); S[i] += g; V[i] += g * r[10]; } });
    let bi = 0, bs = (V[0] + 0.5) / (S[0] + 1); for (let i = 1; i < 4; i++) { const v = (V[i] + 0.5) / (S[i] + 1); if (S[i] >= 0.8 && v > bs + 0.12) { bs = v; bi = i; } }
    if (bi && bossLearnChance(m, b, 0.85 * lw)) t.x = clamp(cand[bi] * sg, -W, W);
  }
  if (mr) { mr[7] = t.x * sg; mr[8] = Math.abs(t.z); }
  return t;
}
function botLearn(m, winner) {
  if (m.dareOn) { const s0 = m.shuttle.p, r1 = (v) => Math.round(v * 10) / 10, log = m.dareLog || (m.dareLog = []); log.push({ w: winner, last: m.shuttle.lastTeam, land: [r1(s0.x), r1(s0.z)], sc: m.score.slice(0, 2), t: Math.round(m.clock * 10) / 10, why: m.lastReason || "", ev: m.dareCur || [] }); if (log.length > 60) log.shift(); m.dareCur = []; }
  for (const b of m.athletes) if (b.learnCollect) {
    const L = b.learn || (b.learn = { front: 0, bad: {} }), sg = sgn(b.team), s = m.shuttle.p, sz = Math.abs(s.z), bz = Math.abs(b.z), won = winner === b.team, own = m.shuttle.lastTeam === b.team;
    const rec = (key, shot, wt) => { if (key && shot) { const c = dareCell(L, 'c|' + key + '|' + shot, 2); c[0] += wt; if (won) c[1] += wt; } };
    // every shot it played in this rally shares in the result: the last one fully, each earlier one half as much as the one after it
    // (1, 0.5, 0.25 ...). A rally it threw away with its own error is charged to that last shot alone.
    { const H = b.hist && b.hist.length ? b.hist : b.lastKey && b.lastShot ? [[b.lastKey, b.lastShot]] : []; let wt = 1; for (let i = H.length - 1; i >= 0; i--) { rec(H[i][0], H[i][1], wt); const mr = H[i][3]; if (mr) { mr[9] = wt; mr[10] = won ? 1 : 0; if (i === H.length - 1 && !won && !own && s.z * sg > 0) { mr[11] = s.x * sg; mr[12] = sz; } const M = L.mem || (L.mem = []); M.push(mr); dareCompact(M, 900); (b.newMem || (b.newMem = [])).push(mr); } if (H[i][2] !== undefined) { const c = dareCell(L, 's|' + H[i][0] + '|' + H[i][1], 4); c[H[i][2] * 2] += wt; if (won) c[H[i][2] * 2 + 1] += wt; } if (own && !won) break; wt *= 0.5; } }
    if (!won) {
      const mine = s.z * sg > 0 && !own;                                              // the reply landed on its side
      if (b.lastKey && b.lastShot) {
        const why = own ? 4 : !mine ? 3 : sz < 2.7 && bz > 3.2 ? 0 : sz > 4.6 && bz < 3.3 ? 1 : Math.abs(s.x - b.x) > 1.6 ? 2 : 3;
        dareCell(L, 'y|' + b.lastKey + '|' + b.lastShot, 5)[why]++;
        if (mine) { dareCell(L, 'r|' + b.lastKey + '|' + b.lastShot, 3)[dareZone(sz)]++; dareCell(L, 'x|' + b.lastKey + '|' + b.lastShot, 3)[dareSide(s.x * sg)]++; }
      }
      if (mine) {
        const sign = sz < 2.7 && bz > 3.2 ? 1 : sz > 4.6 && bz < 3.3 ? -1 : 0;   // beaten short while deep / beaten deep while close
        if (sign) { botLesson(L, b.lastShot || 'serve', sign); botLesson(L, '_all', sign); L.front = Math.round((L.pos._all || 0) * 50) / 100; }   // the general base moves half as far
      }
      if (b.lastShot) L.bad[b.lastShot] = (L.bad[b.lastShot] || 0) + 1;
      if (b.prevShot && b.prevShot !== b.lastShot && !own) L.bad[b.prevShot] = (L.bad[b.prevShot] || 0) + 0.4;
    } else if (b.lastShot && L.bad[b.lastShot]) L.bad[b.lastShot] = Math.max(0, L.bad[b.lastShot] - 0.5);   // it worked this time
    b.lastShot = null; b.prevShot = null; b.lastKey = null; b.prevKey = null; b.hist = [];
  }
}
function botChooseShot0(m, b) {
  const d = dRow(b), s = m.shuttle.p, az = Math.abs(b.z), fl = b.flags;
  if (!(fl && fl.noJumpSmash && b.jumpY > 0.05) && s.y > 1.58 && az < 5.6 && b.sta >= 0.15 && Math.random() < d.smash * clamp(b.sta / 0.6, 0.25, 1)) return 'smash';
  if (s.y < 1.05) return az < 2.6 && Math.random() < 0.55 ? 'net' : 'lift';
  const r = Math.random();
  let shot;
  if (m.doubles && !b.solo) shot = r < 0.3 ? 'clear' : r < 0.55 ? 'drop' : 'drive';
  else shot = r < 0.45 ? 'clear' : r < 0.75 ? 'drop' : 'drive';
  // smarter bots play away from the opponent: drop when they're deep, clear when they're up at the net
  if (d.attack >= 1 && Math.random() < 0.35 + d.attack * 0.2) {
    const opp = m.athletes.filter((o) => o.team !== b.team);
    const oz = Math.min(...opp.map((o) => Math.abs(o.z)));
    if (oz > 4.6) shot = 'drop'; else if (oz < 2.8) shot = 'clear';
  }
  if (fl && fl.noDrive && shot === 'drive') shot = 'clear';
  // low contact: a flat shot would hit the net, so lift it or play a soft net shot
  if (shot === 'drive' && s.y < 1.5) shot = az < 3 ? 'net' : 'clear';
  if (shot === 'drop' && s.y < 1.75) shot = 'net';
  return shot;
}

function serveTarget(m, a, short, aimX) {
  const R = 1 - a.team;
  const right = m.score[a.team] % 2 === 0;
  const cx = courtX(R, right);
  const W = m.doubles ? DBL_W : HALF_W;
  // aim inside the box with a safety margin from every line (aimX nudges toward the centre or the side line)
  const x = cx * clamp(rand(0.9, 1.6) + (aimX || 0) * 0.45 * sgn(a.team) * cx, 0.5, W - 0.5);
  const z = sgn(R) * (short ? rand(2.35, 2.7) : (m.doubles ? rand(5.0, 5.5) : rand(5.6, 6.2)));
  return { x, z };
}

// ------------------------------------------------------------------ athlete tick
function moveAthlete(m, a, mx, mz, speed, dt) {
  if (a.plantT > 0) { a.plantT -= dt; if (m.state === 'point' || a.diveT >= 0) a.plantT = 0; else { mx = mz = 0; a.vx = a.vz = 0; } }   // serve4: the server's feet stay where they are through the serve
  if (a.recoverT > 0) { a.recoverT -= dt; mx = mz = 0; }
  if (a.diveT >= 0) {
    a.diveT += dt;
    const k = Math.max(0, 1 - a.diveT / 0.35);
    a.x += a.diveDx * 8.5 * dt * k; a.z += a.diveDz * 8.5 * dt * k;
    if (a.diveT > 0.35) {
      a.diveT = -1; a.recoverT = 0.55 * (1 + 0.7 * fatigue(a)) * (activatePerk(m,a,'footwork') ? 0.65 : 1);
    }
    a.vx = a.vz = 0;
  } else {
    speed *= tired.move(a);
    const air = a.jumpY > 0 ? 0.6 : 1;
    const boost = a.splitT > 0 && m.opts.autoSplit !== false ? 1.08 : 1;
    const accel = a.ctrl === 'bot' ? 8 * (1 + (a.st.accel / 14 - 1) * BOT_SPD) * (a.accK || 1) : a.st.accel;   // bots build up speed and brake more gradually (looks like running, not sliding)
    a.vx = damp(a.vx, mx * speed * air * boost, accel, dt);
    a.vz = damp(a.vz, mz * speed * air * boost, accel, dt);
    a.x += a.vx * dt; a.z += a.vz * dt;
    if (m.state === 'rally') {
      const effort = Math.min(1, Math.hypot(a.vx, a.vz) / (a.st.speed * tired.move(a)));
      if (effort > 0.15) useStamina(m, a, effort * effort * 0.0015 * dt);   // running costs a little; no recovery during a rally
    }
  }
  if (a.jumpY > 0 || a.vy > 0) { a.vy -= 13 * dt; a.jumpY += a.vy * dt; if (a.jumpY <= 0) { a.jumpY = 0; a.vy = 0; } }
  a.x = clamp(a.x, -3.8, 3.8);
  const az = clamp(Math.abs(a.z) * (Math.sign(a.z) === sgn(a.team) ? 1 : -1), 0.45, 8.2);
  a.z = az * sgn(a.team);
  if (a.swingT >= 0) { a.swingT += dt; if (a.swingT > 0.4) a.swingT = -1; }
  if (a.splitT > 0) a.splitT -= dt;
  if (a.emoteT > 0) { a.emoteT -= dt; if (a.emoteT <= 0) a.emote = 0; }
}

// server and receiver must stay inside their diagonal service courts until the serve
// serve3: the limits keep the FEET inside the lines of the service court (feet reach 0.33 m from the centre point, lines are 0.055 m wide)
const BOX_IN = 0.36, BOX_BACK = 0.30;
function serviceBox(m, a) {
  if (a.i !== m.serverIdx && a.i !== m.receiverIdx) return null;
  const T = m.athletes[m.serverIdx].team, right = m.score[T] % 2 === 0;   // server's score even: right courts, odd: left courts
  const W = m.doubles ? DBL_W : HALF_W, back = m.doubles ? HALF_L - LONG_SERVE : HALF_L;
  return { sx: courtX(a.team, right), sz: sgn(a.team), x0: BOX_IN, x1: W - BOX_IN, z0: SHORT_LINE + BOX_IN, z1: back - BOX_BACK };
}
function keepInServiceBox(m, a) {
  const B = serviceBox(m, a); if (!B) return;
  const sx = B.sx, sz = B.sz;
  const ax = clamp(a.x * sx, B.x0, B.x1), az = clamp(a.z * sz, B.z0, B.z1);
  if (ax !== a.x * sx) a.vx = 0;
  if (az !== a.z * sz) a.vz = 0;
  a.x = ax * sx; a.z = az * sz;
}

function startSwing(m, a) {
  if (a.swingT >= 0 && a.swingT < 0.3) return false;
  a.swingT = 0; a.swingHit = false;
  a.swingHigh = m.shuttle.p.y > 1.3 || a.jumpY > 0.2;
  emit(m, { type: 'swing', i: a.i });
  return true;
}

function humanShot(m, a, iy, pw) {
  const s = m.shuttle.p, az = Math.abs(a.z);
  if (pw !== undefined) {
    if (s.y < 1.05) return pw < 0.4 ? 'net' : 'lift';
    if (s.y > 1.45 && (a.jumpY > 0.25 || a.assist) && pw >= 0.72 && a.sta >= 0.15) return 'smash';
    if (pw < 0.35) return s.y < 1.75 ? 'net' : 'drop';   // low shuttle: lift it softly over the net
    if (pw >= 0.72 && s.y > 1.35) return 'drive';
    return 'clear';
  }
  if ((a.jumpY > 0.25 || (a.assist && s.y > 1.7)) && s.y > 1.6 && iy <= 0.4) return 'smash';
  if (s.y < 1.05) return iy < -0.4 ? 'net' : (iy > 0.4 ? 'lift' : (az < 2.6 ? 'net' : 'lift'));
  if (iy > 0.4) return s.y < 1.75 ? 'net' : 'drop';
  if (iy < -0.4) return s.y > 1.58 && az > 2.5 ? 'smash' : 'drive';
  return 'clear';
}

// the shuttle must have fully crossed to your side before you (or a bot) can play it: no reaching over or through the net
const OWN_SIDE = 0.05;
const EARLY_BUFFER = 1.0;   // seconds a 'Thường/Dễ' press is remembered before the shuttle reaches the racket
function tickHuman(m, a, dt) {
  const inp = a.input, sg = sgn(a.team);
  // screen-space input -> world (team 1 sees the court from the other end)
  // never trust the wire: a crafted client could send a longer-than-unit (or non-numeric) move vector
  let ix = +inp.x, iy = +inp.y;
  if (!Number.isFinite(ix)) ix = 0;
  if (!Number.isFinite(iy)) iy = 0;
  const il = Math.hypot(ix, iy);
  if (il > 1) { ix /= il; iy /= il; }
  const wx = ix * sg, wz = iy * sg;
  const canMove = m.state === 'rally' || (m.state === 'serve' && !(m.toss && m.toss.i === a.i));   // before the serve both server and receiver can step around their box (the server not once the shuttle is dropped)
  if (inp.emote) { a.emote = inp.emote; a.emoteT = 2.4; emit(m, { type: 'emote', i: a.i, e: inp.emote }); inp.emote = 0; }
  if (inp.jump && a.jumpY === 0 && a.diveT < 0 && a.recoverT <= 0 && m.state === 'rally') { a.vy = a.st.jumpVy * tired.jump(a); a.jumpY = 0.001; useStamina(m, a, 0.01); emit(m, { type: 'jump', i: a.i }); }
  if (inp.dive && a.diveT < 0 && a.recoverT <= 0 && a.jumpY === 0 && canMove && m.state === 'rally') {
    let dx = wx, dz = wz;
    if (!dx && !dz && m.shuttle.pred) { dx = m.shuttle.pred.x - a.x; dz = m.shuttle.pred.z - a.z; }
    const l = Math.hypot(dx, dz) || 1; a.diveDx = dx / l; a.diveDz = dz / l;
    a.diveT = 0; a.swingT = -1; startSwing(m, a); a.swingHigh = false; a.stats.dives++;
    useStamina(m, a, 0.025); emit(m, { type: 'dive', i: a.i });
  }
  // same rule for the other numbers a client sends: a non-numeric power / aim must not reach the shot solver (NaN would poison the shuttle)
  const pwIn = inp.power === undefined ? -1 : +inp.power, aimIn = Number.isFinite(+inp.x) ? clamp(+inp.x, -1, 1) : 0;
  const PW = Number.isNaN(pwIn) || pwIn < 0 ? undefined : clamp(pwIn, 0, 1);
  if (inp.hit && a.ignoreHit) { inp.hit = false; a.ignoreHit = false; }
  const aimDir = (x) => (x > 0.35 ? 1 : x < -0.35 ? -1 : 0);
  if (inp.hit) {
    a.hitPower = PW; a.aimX = aimDir(inp.x);
    if (m.state === 'serve' && a.i === m.serverIdx) {
      serve(m, a, PW !== undefined ? PW < 0.4 : inp.y < -0.4, aimIn);
    } else if (m.state === 'rally') {
      const sh = m.shuttle;
      const inc = sh.live && !sh.netted && sh.lastTeam !== a.team;
      let rewound = false;
      if (a.assist && inc && sh.p.z * sg > OWN_SIDE && a.lag > 0.02 && !inReach(m, a).ok) {
        // online: the player sees the shuttle `lag` s late. If it reached the racket within that window,
        // the press was on time from their point of view: hit it from where it was (favour the player)
        for (const h of m.hist) {
          if (h.t < m.clock - a.lag - 0.04 || h.z * sg <= OWN_SIDE) continue;
          if (inReachAt(a, h).ok) { sh.p.x = h.x; sh.p.y = h.y; sh.p.z = h.z; a.hitQueue = m.clock - 0.12; a.reachT0 = -1; rewound = true; emit(m, { type: 'swing', i: a.i }); break; }
        }
      }
      if (rewound) { /* resolved by the buffered-hit code below */ }
      // with assist, every press while the shuttle is coming (or already at the racket) goes through the
      // buffered hit, which grades timing the same way the timing meter shows it
      else if (a.assist && inc) { a.hitQueue = m.clock; emit(m, { type: 'swing', i: a.i }); }
      else startSwing(m, a);
    }
  }
  inp.hit = inp.jump = inp.dive = false;
  const s = m.shuttle;
  const incoming = m.state === 'rally' && s.live && !s.netted && s.lastTeam !== a.team;
  // you can always move: a queued hit no longer freezes you (left/right while it is queued also sets the aim)
  let mx = canMove ? wx : 0, mz = canMove ? wz : 0;
  // clearly out: the assists leave it alone (the player can still play it by pressing hit)
  const clearlyOut = !!(s.pred && Math.max(Math.abs(s.pred.x) - m.halfW, Math.abs(s.pred.z) - HALF_L) > 0.3);
  // going out (even narrowly): nothing plays it for you - no buffered press, no held button, no auto hit, no auto dive
  const goingOut = !!(s.pred && Math.max(Math.abs(s.pred.x) - m.halfW, Math.abs(s.pred.z) - HALF_L) > 0.1);
  // assist: steer toward where the shuttle comes down when the player isn't moving
  // movement assists are for games vs bots only; online PvP sets opts.moveAssist = false
  const moveAssist = a.assist >= 1 && m.opts.moveAssist !== false;
  if (moveAssist && incoming && s.pred && (!clearlyOut || a.hitQueue > 0) && Math.hypot(mx, mz) < 0.1 && a.diveT < 0) {
    const tx = s.pred.x - sg * 0.25, tz = s.pred.z + sg * 0.35;
    const dx = tx - a.x, dz = tz - a.z, l = Math.hypot(dx, dz);
    if (l > 0.25 && Math.abs(s.pred.z) < HALF_L + 0.6 && Math.abs(s.pred.x) < m.halfW + 0.6) { const k = Math.min(1, l / 0.8) * (a.assist >= 2 ? 1 : 0.85); mx = dx / l * k; mz = dz / l * k; }
  }
  // assist: after our own shot, drift back to the base position when the player isn't steering
  if (moveAssist && m.state === 'rally' && s.live && s.lastTeam === a.team && Math.hypot(mx, mz) < 0.1 && a.diveT < 0) {
    const dx = a.home.x - a.x, dz = a.home.z - a.z, l = Math.hypot(dx, dz);
    if (l > 0.3) { const k = Math.min(1, l / 1.2) * (a.assist >= 2 ? 0.9 : 0.75); mx = dx / l * k; mz = dz / l * k; }
  }
  moveAthlete(m, a, mx, mz, a.st.speed, dt);
  if (m.state === 'serve') keepInServiceBox(m, a);

  // when did the shuttle come into reach? (pressing right as it arrives counts as on time)
  if (incoming && inReach(m, a).ok) { if (a.reachT0 < 0) a.reachT0 = m.clock; } else a.reachT0 = -1;
  // buffered hit: pressed early, fires the moment the shuttle reaches the racket
  if (a.hitQueue > 0) {
    const delay = m.clock - a.hitQueue;
    // an early press is remembered for at most 1 s (EARLY_BUFFER); earlier than that it is dropped and you must press again
    if (!incoming || delay > EARLY_BUFFER) a.hitQueue = 0;
    else {
      const r = inReach(m, a);
      // a shuttle that is clearly going out is left alone by an early (buffered) press: to play it anyway,
      // press when it is actually at the racket
      if (goingOut && r.ok && delay > 0.15) a.hitQueue = 0;
      else if (r.ok && s.p.z * sg > OWN_SIDE) {
        a.hitQueue = 0; a.swingT = 0; a.swingHit = true; a.swingHigh = s.p.y > 1.3;
        const lateBy = a.reachT0 >= 0 ? Math.max(0, m.clock - a.reachT0 - (a.lag || 0)) : 0;   // how long it had been at the racket (minus online lag)
        const c = 1 / ctlErr(a);   // control widens every timing window (and fatigue narrows it)
        let q = delay < 0.04 ? (lateBy < 0.2 * c ? 1 : lateBy < 0.35 * c ? 0.84 : 0.7) : delay <= 0.38 * c ? 1 : Math.max(0.6, 1 - (delay - 0.38 * c) * 0.4);
        q *= 1 - Math.max(0, r.dh / r.rH - 0.92) * 1.5;   // only a touch worse at the very edge of your reach
        q -= Math.max(0, heavyOf(m, a)) * 0.6;            // a heavy smash is hard to place back
        q = clamp(q, 0.45, 1);
        const pw = a.hitPower;
        const shot = humanShot(m, a, inp.y, pw);
        if (shot === 'smash' && a.jumpY === 0) { a.vy = a.st.jumpVy * 0.85 * tired.jump(a); a.jumpY = 0.001; }
        const ax = aimDir(inp.x) || a.aimX || 0;
        doHit(m, a, shot, chooseTarget(m, a, shot, ax, pw), q, shot === 'smash' ? 'smash' : q > 0.9 ? 'perfect' : delay < 0.05 ? 'late' : q > 0.62 ? 'good' : 'early', pw);
        return;
      }
      // shuttle dropping just out of reach: dive for it
      if (!goingOut && s.p.y < 1.1 && s.v.y < 0 && a.diveT < 0 && a.recoverT <= 0 && a.jumpY === 0) {
        const dx = s.p.x - a.x, dz = s.p.z - a.z, dist = Math.hypot(dx, dz);
        if (dist > r.rH && dist < r.rH + 0.9) { a.diveDx = dx / dist; a.diveDz = dz / dist; a.diveT = 0; a.stats.dives++; useStamina(m, a, 0.004); emit(m, { type: 'dive', i: a.i }); }   // automatic lunge (~50 a game vs a hard bot): priced like a bot's hop, not like a chosen dive (0.025)
      }
    }
  }

  // still holding the button when the shuttle arrives: hit with the current charge
  if (incoming && inp.hold && a.assist >= 1 && !goingOut && !a.swingHit && !(a.swingT >= 0 && a.swingT <= 0.28) && s.p.z * sg > OWN_SIDE) {
    const r = inReach(m, a);
    if (r.ok && s.v.y < 0 && (r.dh < 0.65 || s.p.y < 1.25)) {
      const pw = clamp(+inp.holdPower || 0, 0, 1);
      a.swingT = 0; a.swingHit = true; a.swingHigh = s.p.y > 1.3; a.ignoreHit = true;
      const shot = humanShot(m, a, inp.y, pw);
      if (shot === 'smash' && a.jumpY === 0) { a.vy = a.st.jumpVy * 0.85 * tired.jump(a); a.jumpY = 0.001; }
      const ax = aimDir(inp.x);
      doHit(m, a, shot, chooseTarget(m, a, shot, ax, pw), 0.88, shot === 'smash' ? 'smash' : 'good', pw);
      return;
    }
  }
  // auto hit: only the 'Dễ' assist (2) plays shots for you
  // auto save is an assist too: only in games vs bots (online sets opts.autoSave = false)
  if (incoming && a.assist >= 2 && m.opts.autoSave !== false && !goingOut && !a.swingHit && !(a.swingT >= 0 && a.swingT <= 0.28) && s.p.z * sg > OWN_SIDE) {
    const r = inReach(m, a);
    const leaving = s.v.y < 0 && (s.p.y < 0.55 || (a.assist >= 2 && (r.dh < 0.7 || s.p.y < 1.3)));
    if (r.ok && leaving) {
      a.swingT = 0; a.swingHit = true; a.swingHigh = s.p.y > 1.3;
      const q = a.assist >= 2 ? 0.74 : 0.5;
      const pw = a.assist >= 2 ? 0.5 : 0.45;
      const shot = humanShot(m, a, inp.y, pw);
      const ax = inp.x > 0.4 ? 1 : inp.x < -0.4 ? -1 : 0;
      doHit(m, a, shot, chooseTarget(m, a, shot, ax, pw), q, a.assist >= 2 ? 'good' : 'save', pw);
      return;
    }
  }
  const win = a.assist ? 0.3 : 0.24;
  if (incoming && a.swingT >= 0 && a.swingT <= win && !a.swingHit && s.p.z * sg > OWN_SIDE) {
    let r = inReach(m, a);
    if (!r.ok && a.lag > 0.01 && m.hist.length) { const h = histAt(m, m.clock - a.lag); if (h && h.z * sg > OWN_SIDE) { const r2 = inReachAt(a, h); if (r2.ok) r = r2; } }
    if (r.ok) {
      a.swingHit = true;
      const st = a.swingT, c = a.st.control * tired.control(a);
      const hiW = 0.15 * c * (1 + 0.3 * a.assist);
      const qt = st < 0.035 ? 0.55 + st * 6 : st <= hiW ? 1 : 1 - (st - hiW) * 4.5;
      const qd = 1 - Math.max(0, r.dh / r.rH - 0.45) * 0.6;
      let q = clamp(qt * qd - Math.max(0, heavyOf(m, a)) * 0.6, 0.1, 1);
      if (a.diveT >= 0) q = Math.min(q, 0.7);
      const pw = a.hitPower;
      const shot = humanShot(m, a, inp.y, pw);
      const ax = inp.x > 0.4 ? 1 : inp.x < -0.4 ? -1 : 0;
      const label = shot === 'smash' ? 'smash' : q > 0.9 ? 'perfect' : q > 0.62 ? 'good' : st < 0.035 ? 'late' : 'early';
      doHit(m, a, shot, chooseTarget(m, a, shot, ax, pw), q, label, pw);
    }
  }
}

function serve(m, a, short, aimX) {
  if (m.toss) return;   // already dropping
  if (SERVE_DROP > 0) {   // serve3: let go, drop, swing - the hit comes SERVE_DROP later (step); the server stands still meanwhile
    m.toss = { i: a.i, t: SERVE_DROP, short: !!short, aimX: aimX || 0 }; a.vx = a.vz = 0; a.plantT = SERVE_DROP + SERVE_PLANT;   // serve4: planted through the drop and the follow-through
    emit(m, { type: 'toss', i: a.i, short: !!short, d: SERVE_DROP, c: Math.round(m.clock * 1000) / 1000 });
    return;
  }
  serveHit(m, a, short, aimX);
}
function serveHit(m, a, short, aimX) {
  m.toss = null;
  a.swingT = 0; a.swingHigh = false;
  m.state = 'rally'; m.stateT = 0;
  const q = a.ctrl === 'bot' ? clamp(dRow(a).skill + 0.25, 0, 1) : 0.96;
  doHit(m, a, short ? 'serveShort' : 'serveHigh', serveTarget(m, a, short, aimX), q, null);
}

function tickBot(m, a, dt) {
  const d = dRow(a), s = m.shuttle, sg = sgn(a.team), noDive = !!(a.flags && a.flags.noDive);
  let mx = 0, mz = 0;
  if (m.state === 'serve') {
    if (a.i === m.serverIdx && m.stateT > 1.1) { serve(m, a, Math.random() < (m.doubles ? 0.7 : 0.45), 0); }
  } else if (m.state === 'rally') {
    const reacting = a.plan && m.clock - a.plan.t0 < a.plan.react;
    if (!reacting) {
      const dx = a.tx - a.x, dz = a.tz - a.z, l = Math.hypot(dx, dz);
      if (l > 0.06) { const k = Math.min(1, l / 0.5); mx = dx / l * k; mz = dz / l * k; }
    }
    if (a.jumpAt > 0 && m.clock >= a.jumpAt && a.jumpY === 0) { a.vy = a.st.jumpVy * tired.jump(a); a.jumpY = 0.001; a.jumpAt = -1; useStamina(m, a, 0.005 * (a.jumpK || 1)); }   // bots' routine hops to reach high balls
    if (s.live && !s.netted && s.lastTeam !== a.team && !(a.plan && a.plan.leave) && s.p.z * sg > OWN_SIDE) {
      const desperate = a.plan && a.plan.p && a.plan.p.desperate;
      // this shuttle is the partner's: stay out of it unless the partner is nowhere near and it is about to drop
      const yl = a.plan && a.plan.yield ? m.athletes[a.plan.to] : null;
      const mine = !yl || (s.v.y < 0 && s.p.y < 1.4 && Math.hypot(s.p.x - yl.x, s.p.z - yl.z) > 1.5);
      a._extra = desperate && a.diff > 0 && !noDive ? 0.35 : 0;
      const r = inReach(m, a);
      a._extra = 0;
      if (mine && r.ok && (s.v.y < 0 || r.dh < 0.55 || s.p.y < 1.2)) {
        if (desperate && r.dh > 0.9 && a.diveT < 0 && !noDive) { a.diveT = 0.2; a.diveDx = 0; a.diveDz = 0; a.stats.dives++; }
        a.swingT = 0; a.swingHigh = s.p.y > 1.3;
        const shot = botChooseShot(m, a);
        const heavy = heavyOf(m, a);
        let q = clamp(d.skill + randn() * 0.14 - (desperate ? 0.2 : 0) - heavy * 0.5, 0.15, 1);
        // a bot playing alongside a human is a dependable partner: far fewer unforced errors, steadier hands
        const partner = m.athletes.some((o) => o.team === a.team && o.ctrl === 'human');
        if (partner) q = clamp(q + 0.06, 0.15, 1);
        if (Math.random() < d.miss * rallyPressure(m) * (desperate ? 2.5 : 1) * (m.serveShot ? 0.3 : 1) * (partner ? 0.35 : m.doubles && !a.solo ? 1.9 : 1) * clamp(1 + (ctlErr(a) - 1) * 1.2, 0.5, 2) * clamp(1 + heavy * 2, 0.4, 2)) { q = 0.12; a._blunder = true; }
        doHit(m, a, shot, a.learnCollect ? dareAim(m, a, shot, chooseTarget(m, a, shot, 0)) : chooseTarget(m, a, shot, 0), q, shot === 'smash' ? 'smash' : null);
      }
    }
  }
  if (a.input.emote) { a.emote = a.input.emote; a.emoteT = 2.4; emit(m, { type: 'emote', i: a.i, e: a.input.emote }); a.input.emote = 0; }
  moveAthlete(m, a, mx, mz, d.speed * botPace(a), dt);
}

// ------------------------------------------------------------------ shuttle + rules
function tickShuttle(m, dt) {
  const s = m.shuttle;
  if (s.held) { holdShuttle(m); return; }
  if (!s.live && s.landed) return;
  const px = s.p.x, py = s.p.y, pz = s.p.z;
  stepShuttle(s.p, s.v, dt, s.netted ? null : m.wind);
  const cross = !s.netted ? netCrossing(px, py, pz, s.p) : null;
  const crossing = cross && Math.abs(cross.x) < DBL_W + 0.1 && cross.y < NET_H;
  const corkRadius = 0.035;
  if (crossing && cross.y > NET_H - corkRadius && Math.random() < 0.6) {
    // clipped the net tape but still rolls over: legal, and it dies just past the net
    m.hist.length = 0;
    s.p.x = cross.x; s.p.z = -Math.sign(pz) * 0.01;
    s.p.y = NET_H + 0.01;
    s.v.x *= 0.5; s.v.z *= 0.25; s.v.y = Math.max(0.5, Math.abs(s.v.y) * 0.3);
    emit(m, { type: 'netcord' });
    const r = simLand(s.p, s.v, m.wind, true);
    s.pred = { x: r.x, z: r.z, t: r.t, inside: Math.abs(r.x) <= m.halfW + 0.02 && Math.abs(r.z) <= HALF_L + 0.02 };
    planTeam(m, 1 - s.lastTeam, r, s.pred.inside);
  } else if (crossing) {
    m.hist.length = 0;
    s.p.x = cross.x; s.p.y = cross.y;
    s.netted = true;
    s.p.z = Math.sign(pz) * 0.04;
    s.v.x *= 0.1; s.v.z = -Math.sign(s.v.z) * 0.4; s.v.y = Math.min(0, s.v.y) * 0.2;
    emit(m, { type: 'net' });
  }
  m.hist.push({ t: m.clock, x: s.p.x, y: s.p.y, z: s.p.z });
  if (m.hist.length > 48) m.hist.shift();
  if (s.p.y <= 0) {
    s.p.y = 0; s.live = false; s.landed = true;
    const inside = Math.abs(s.p.x) <= m.halfW + 0.02 && Math.abs(s.p.z) <= HALF_L + 0.02;
    emit(m, { type: 'land', x: s.p.x, z: s.p.z, inside });
    if (m.state === 'rally') judge(m, inside);
  }
}

// a serve must land in the receiver's diagonal service court
function serveFault(m, x, z, serverTeam) {
  const R = 1 - serverTeam, right = m.score[serverTeam] % 2 === 0;
  const sx = courtX(R, right), sz = sgn(R), e = 0.02;
  const W = m.doubles ? DBL_W : HALF_W, back = m.doubles ? HALF_L - LONG_SERVE : HALF_L;
  const depth = z * sz, side = x * sx;
  if (depth < SHORT_LINE - e) return 'Giao ngắn';
  if (side < -e) return 'Giao sai ô';
  if (depth > back + e) return 'Giao dài';
  if (Math.abs(x) > W + e) return 'Giao ra ngoài';
  return null;
}

function judge(m, inside) {
  const s = m.shuttle, lt = s.lastTeam;
  let winner, why;
  // into the net from the hitter's own side. (A shuttle that had already crossed and was blown back into the far side of the net - only
  // possible with wind - is judged by where it comes down, like any other shuttle: it used to be scored against the hitter.)
  if (s.netted && Math.sign(s.p.z) === sgn(lt)) { winner = 1 - lt; why = 'Chạm lưới'; }
  else if (!inside) { winner = 1 - lt; why = 'Ra ngoài!'; }
  else if (m.serveShot && Math.sign(s.p.z) !== sgn(lt) && serveFault(m, s.p.x, s.p.z, lt)) { winner = 1 - lt; why = serveFault(m, s.p.x, s.p.z, lt); }
  else { winner = s.p.z > 0 ? 1 : 0; why = 'winner'; }
  const hitter = m.athletes[s.last];
  if (hitter) { if (winner === hitter.team) hitter.stats.winners++; else hitter.stats.errors++; if (hitter._diveHit && winner === hitter.team) hitter.stats.diveSaves++; }
  for (const a of m.athletes) a._diveHit = false;
  awardPoint(m, winner, why);
}

// the two ends of the court are mirror images except for the wind, so changing ends = turning the wind around
function changeEnds(m) { m.windBase += Math.PI; m.wind.x = -m.wind.x; m.wind.z = -m.wind.z; emit(m, { type: 'ends' }); }

function awardPoint(m, winner, why) {
  m.lastReason = why || ""; botLearn(m, winner);
  m.state = 'point'; m.stateT = 0;
  restAll(m, POINT_REST, POINT_REST_DEEP);  // brief point rest; cannot refund a typical rally while fresh
  for (const a of m.athletes) if (a.team !== winner && activatePerk(m,a,'recovery')) a.sta = Math.min(1,a.sta+0.05);
  const wasServing = m.serverTeam === winner;
  m.score[winner]++;
  m.longest = Math.max(m.longest, m.rally);
  m.pointsLog.push(winner);
  if (wasServing && m.doubles) { const t = m.right[winner]; m.right[winner] = m.left[winner]; m.left[winner] = t; }
  m.serverTeam = winner;
  for (const a of m.athletes) a.mood = a.team === winner ? 1 : -1;
  const P = m.opts.points, cap = P === 11 ? 15 : 30;
  const won = (a, b) => (a >= P && a - b >= 2) || a >= cap;
  const over = won(m.score[0], m.score[1]) || won(m.score[1], m.score[0]);
  const hi = Math.max(...m.score), lo = Math.min(...m.score);
  const gamePoint = !over && hi > lo && (hi >= P - 1 || hi === cap - 1) ? (m.score[0] > m.score[1] ? 0 : 1) : -1;
  // match point = game point in the deciding game (or the only game)
  const matchPoint = gamePoint >= 0 && m.games[gamePoint] + 1 >= m.gamesToWin;
  emit(m, { type: 'point', team: winner, why, rally: m.rally, score: m.score.slice(), gamePoint, matchPoint, games: m.games.slice() });
  // interval when the leader reaches 11 (6 in 11-point games); in the deciding game the players also change ends
  const mid = P === 21 ? 11 : 6;
  if (!over && !m.intervalDone && hi === mid) {
    m.intervalDone = true;
    m.stateT = -2.2;   // a longer pause before the next serve
    restAll(m, 0.12);
    const deciding = m.games[0] === m.gamesToWin - 1 && m.games[1] === m.gamesToWin - 1;
    if (deciding) changeEnds(m);
    emit(m, { type: 'interval', ends: deciding });
  }
  if (over) {
    m.games[winner]++;
    m.gameScores.push(m.score.slice());
    if (m.series) { const Q = m.series, L = Q.loser = 1 - winner; Q.out.push({ team: L, n: Q.at[L], by: Q.at[winner], score: m.score.slice(), sta: m.athletes.map((a) => a.sta) }); emit(m, { type: 'elim', team: L, n: Q.at[L], left: Q.squads[L].length - Q.at[L] - 1 }); }
    if (m.games[winner] >= m.gamesToWin) { m.state = 'overPending'; m.winner = winner; }
    else { m.state = 'gameBreak'; m.stateT = 0; emit(m, { type: 'game', team: winner, games: m.games.slice(), score: m.score.slice(), gameNo: m.gameNo }); }
  }
}

function step(m, dt) {
  dt = dt || DT;
  if (m.state === 'over') return;
  if (m.hitStop > 0) { m.hitStop -= dt; return; }
  m.clock += dt; m.stateT += dt;
  if (m.toss) { if (m.state !== 'serve') m.toss = null; else if ((m.toss.t -= dt) <= 1e-9) serveHit(m, m.athletes[m.toss.i], m.toss.short, m.toss.aimX); }
  for (const a of m.athletes) {
    if (a.ctrl === 'bot') tickBot(m, a, dt); else tickHuman(m, a, dt);
  }
  tickShuttle(m, dt);
  // serve clock
  if (m.state === 'serve') {
    const srv = m.athletes[m.serverIdx];
    if (srv.ctrl !== 'bot' && m.stateT > SERVE_CLOCK) serve(m, srv, false, 0);
  }
  if (m.state === 'point' && m.stateT > 1.8) startServe(m);
  if (m.series && m.state === 'gameBreak') { if (m.stateT > SERIES.breakT) seriesNext(m); }
  else if (m.state === 'gameBreak' && m.stateT > 3.2) { m.score = [0, 0]; m.gameNo++; m.intervalDone = false; restAll(m, 0.28); changeEnds(m); startServe(m); emit(m, { type: 'gameStart', gameNo: m.gameNo }); }
  if (m.state === 'overPending' && m.stateT > 2.0) { m.state = 'over'; emit(m, { type: 'over', winner: m.winner, score: m.score.slice(), games: m.games.slice(), gameScores: m.gameScores.slice() }); }
}

// ------------------------------------------------------------------ network snapshot
const r2 = (v) => Math.round(v * 100) / 100;
function snapshot(m) {
  const s = m.shuttle;
  return {
    c: r2(m.clock), st: m.state, sT: r2(m.stateT), sc: m.score, g: m.games, srv: m.serverIdx, rcv: m.receiverIdx, w: [r2(m.wind.x), r2(m.wind.z)],
    sh: [r2(s.p.x), r2(s.p.y), r2(s.p.z), r2(s.v.x), r2(s.v.y), r2(s.v.z), (s.live ? 1 : 0) | (s.held ? 2 : 0) | (s.netted ? 4 : 0) | (s.landed ? 8 : 0), s.last, s.lastTeam],
    pr: s.pred ? [r2(s.pred.x), r2(s.pred.z), s.pred.inside ? 1 : 0] : null,
    a: m.athletes.map((a) => [r2(a.x), r2(a.z), r2(a.jumpY), r2(a.vx), r2(a.vz), r2(a.swingT), a.swingHigh ? 1 : 0, r2(a.diveT), r2(a.recoverT), r2(a.diveDx), r2(a.diveDz), a.mood, a.emote, r2(a.splitT), r2(a.sta)]),
  };
}
// Online, on the player's own screen: their athlete answers the stick at once instead of waiting for the server's reply.
// P = { x, z, vx, vz, t, h: [] } is the locally predicted state; `a` holds the newest server state; lagT = how far the server's
// picture of me trails my inputs (round trip + a tick). The prediction uses the same movement rule as moveAthlete and is pulled
// toward the server by the error between where I predicted I was lagT ago and where the server says I am now.
function predictSelf(P, a, ix, iy, lagT, dt, free, pull, box) {
  P.t += dt;
  if (!free) {
    const k = 1 - Math.exp(-20 * dt); P.x += (a.x - P.x) * k; P.z += (a.z - P.z) * k; P.vx = a.vx; P.vz = a.vz; P.h.length = 0; return P;
  }
  const sg = sgn(a.team), l = Math.hypot(ix, iy); if (l > 1) { ix /= l; iy /= l; }
  const spd = a.st.speed * tired.move(a) * (a.jumpY > 0 ? 0.6 : 1);
  P.vx = damp(P.vx, ix * sg * spd, a.st.accel, dt); P.vz = damp(P.vz, iy * sg * spd, a.st.accel, dt);
  P.x += P.vx * dt; P.z += P.vz * dt;
  P.h.push({ t: P.t, x: P.x, z: P.z });
  while (P.h.length > 2 && P.h[1].t <= P.t - lagT) P.h.shift();
  const old = P.h[0], ex = old.x - a.x, ez = old.z - a.z, e = Math.hypot(ex, ez);
  if (e > 1.5) { P.x = a.x; P.z = a.z; P.vx = a.vx; P.vz = a.vz; P.h.length = 0; return P; }
  const k = 1 - Math.exp(-(pull || 6) * dt), cx = ex * k, cz = ez * k;
  P.x -= cx; P.z -= cz; for (const q of P.h) { q.x -= cx; q.z -= cz; }
  P.x = clamp(P.x, -3.8, 3.8); P.z = clamp(Math.abs(P.z) * (Math.sign(P.z) === sg ? 1 : -1), 0.45, 8.2) * sg;
  if (box) {   // serve3: the same service-court edge as the server applies (keepInServiceBox) - stop at it, do not walk past and get pulled back
    const bx = clamp(P.x * box.sx, box.x0, box.x1), bz = clamp(P.z * box.sz, box.z0, box.z1);
    if (bx !== P.x * box.sx) { P.x = bx * box.sx; P.vx = 0; } if (bz !== P.z * box.sz) { P.z = bz * box.sz; P.vz = 0; }
  }
  return P;
}
function applyAthleteSnap(a, v) {
  a.x = v[0]; a.z = v[1]; a.jumpY = v[2]; a.vx = v[3]; a.vz = v[4]; a.swingT = v[5]; a.swingHigh = !!v[6];
  a.diveT = v[7]; a.recoverT = v[8]; a.diveDx = v[9]; a.diveDz = v[10]; a.mood = v[11]; a.emote = v[12]; a.splitT = v[13]; if (v[14] !== undefined) a.sta = v[14];
}

return {
  DT, G, DRAG, NET_H, HALF_L, HALF_W, DBL_W, SHORT_LINE, LONG_SERVE, SERVE_CLOCK, SERVE_DROP, SERVE_PLANT, SERVE_TURN, serveAt, serveAtOf, serveTurn, serveTurnK, serviceBox,
  CHARS, DIFF, VENUES, SHOTS, charStats, fatigue,
  BOSSES, BOSS_TIERS, BOSS_DUO, BOSS_GEAR, BOSS_GEAR_SETS, BOSS_TYPE_COL, BOSS_GATE, bossRecPower, BOT_REACH, BOT_POW, BOT_EDGE, REACH_H, bossSlot, bossApply, slotStats, slotTeam,
  botLearn, botLesson, dareAim, dareSide, dareCtx, dareNear, dareCompact, botChooseShot, dareKey, dareZone, DARE_SHOTS,
  GEAR, GEAR_SLOTS, GEAR_SETS, SET_PERKS, perkOf, setBonus, setTiers, setSize, GEAR_MAX_LV, UPGRADE_COST, UPGRADE_RATE, ITEM_SHARD_PRICE, ITEM_SHARD_GOLD, CRAFT_SHARDS, upgradeCost, gearBase, gearLv, gearAtLv, GEAR_RARITY, gearById, gearSet, gearMods, effStats, powerOf,
  stepShuttle, simLand, solveShot, inReachAt, sgn,
  createMatch, step, snapshot, applyAthleteSnap, SERIES, botRow, concede,
  clamp, lerp, damp, rand, randn, predictSelf, moveAthlete,
};
});
