import { DawnFortressLayout } from './BattlefieldLayout.js';

/**
 * 櫻華戰國（第四章）戰場佈局 — 純資料（格式與其他章節相同）。
 *
 * 東方島國的春天。王國遠征軍協防南方（+Z）的「櫻華城」（沿用第一章要塞的幾何，換成和式城郭：石垣、白壁、黑瓦、天守）。
 * 西側是浪人盤據的「浪人山寨」（竹柵、茅草小屋），東側是武士駐紮的「武士陣屋」（陣幕、幟旗），
 * 北方（−Z）是修羅大將坐鎮的「修羅本陣」。戰場上滿是櫻花樹與飄落的花瓣，道路旁有鳥居與石燈籠。
 */
const F = DawnFortressLayout.fortress;

export const SakuraCastleLayout = Object.freeze({
  id: 'sakura-castle',
  name: '櫻華戰國',
  theme: 'sengoku',
  playerSpawn: { x: 0, z: 24, facing: Math.PI },

  fortress: { ...F, style: 'japanese' },

  camps: [
    {
      id: 'west-hideout',
      name: '浪人山寨',
      style: 'hideout',
      x: -48,
      z: -12,
      radius: 11,
      gapAngle: 0.35,
      gapWidth: 1.0,
      tents: 4,
      captureRadius: 6,
      captureTime: 7,
      captain: 'roninBoss',
      garrison: [{ type: 'ronin', count: 6 }, { type: 'samurai', count: 1 }],
      spawner: { interval: 12, squad: [{ type: 'ronin', count: 4 }], target: 'gate' },
    },
    {
      id: 'east-jinya',
      name: '武士陣屋',
      style: 'jinya',
      x: 48,
      z: -12,
      radius: 11,
      gapAngle: Math.PI - 0.35,
      gapWidth: 1.0,
      tents: 3,
      captureRadius: 6,
      captureTime: 7,
      captain: 'samuraiCaptain',
      garrison: [{ type: 'samurai', count: 4 }, { type: 'ronin', count: 2 }],
      spawner: { interval: 13, squad: [{ type: 'samurai', count: 2 }, { type: 'ronin', count: 1 }], target: 'ally:retainers' },
    },
    {
      id: 'shura-honjin',
      name: '修羅本陣',
      style: 'honjin',
      x: 0,
      z: -60,
      radius: 15,
      gapAngle: Math.PI / 2,
      gapWidth: 0.8,
      tents: 4,
      captureRadius: 8,
      captureTime: 9,
      captain: 'shuraWarlord',
      captainIsGeneral: true,
      garrison: [{ type: 'samurai', count: 4 }, { type: 'ronin', count: 4 }],
      spawner: { interval: 12, squad: [{ type: 'ronin', count: 3 }, { type: 'samurai', count: 1 }], target: 'gate' },
    },
  ],

  allySquads: [
    { id: 'expedition', name: '王國遠征軍', x: 0, z: 31, mobile: true, composition: [{ type: 'alliedSoldier', count: 8 }] },
    {
      id: 'retainers',
      name: '櫻華城守備隊',
      x: 44,
      z: 24,
      mobile: false,
      commander: 'castleRetainer',
      composition: [{ type: 'alliedSoldier', count: 6 }],
    },
  ],
  commands: {
    1: { id: 'gate', name: '防守大手門', short: '守城門', x: 0, z: 31 },
    2: { id: 'west', name: '突擊浪人山寨', short: '攻山寨', x: -44, z: -8, point: 'west-hideout' },
    3: { id: 'east', name: '支援櫻華城守備隊', short: '援東翼', x: 41, z: 22, squad: 'retainers' },
  },
  captureGarrison: [{ type: 'alliedSoldier', count: 4 }],

  structures: {
    gate: { id: 'gate', name: '大手門', short: '城門', maxHp: 1500, x: 0, z: 37.6, attackWidth: 7 },
    keep: { id: 'keep', name: '櫻華城天守', short: '天守', maxHp: 2000, x: 0, z: 55.6, attackWidth: 12 },
  },

  roads: DawnFortressLayout.roads,

  // 木造火見櫓（取代瞭望塔）
  watchtowers: [
    { x: -32, z: -28, faction: 'none' },
    { x: 32, z: -28, faction: 'none' },
    { x: -18, z: -48, faction: 'none' },
    { x: 18, z: -48, faction: 'none' },
    { x: -62, z: 26, faction: 'none' },
  ],

  banners: [
    { x: -9, z: 38, faction: 'allied' },
    { x: 9, z: 38, faction: 'allied' },
    { x: -36, z: 38, faction: 'allied' },
    { x: 36, z: 38, faction: 'allied' },
    { x: -6, z: 22, faction: 'allied' },
    { x: 6, z: 22, faction: 'allied' },
  ],

  hills: [
    { x: -70, z: -62, r: 16, h: 6 },
    { x: 68, z: -58, r: 18, h: 7 },
    { x: -74, z: 6, r: 12, h: 4.5 },
    { x: 74, z: 18, r: 13, h: 5 },
    { x: -64, z: 64, r: 14, h: 5 },
    { x: 66, z: 66, r: 15, h: 5.5 },
  ],

  // 錦鯉池（障礙物）
  ponds: [
    { x: 28, z: 10, r: 5 },
    { x: -26, z: 8, r: 4.5 },
    { x: -60, z: 42, r: 4 },
  ],

  // 鳥居：橫跨道路（x, z, 朝向 rot：0 = 門面朝 ±Z）
  toriis: [
    { x: 0, z: 12, rot: 0, s: 1.15 },
    { x: 0, z: -24, rot: 0, s: 1.0 },
    { x: -26, z: -9.5, rot: Math.PI / 2 - 0.2, s: 0.85 },
    { x: 26, z: -9.5, rot: Math.PI / 2 + 0.2, s: 0.85 },
  ],

  // 櫻花林（叢集中心）：其餘樹木程序化散佈
  sakuraGroves: [
    [-14, 16], [14, 18], [-20, -30], [22, -30], [-58, 18], [58, 2], [-36, 50], [-70, -30], [72, -22], [44, 50], [-10, -40], [12, -42],
  ],

  keepClear: [
    { x: 0, z: 26, r: 14 },
    { x: -48, z: -12, r: 16 },
    { x: 48, z: -12, r: 16 },
    { x: 0, z: -60, r: 20 },
    { x: 44, z: 24, r: 7 },
    { x: 28, z: 10, r: 8 },
    { x: -26, z: 8, r: 7.5 },
    { x: -60, z: 42, r: 6.5 },
  ],
});
