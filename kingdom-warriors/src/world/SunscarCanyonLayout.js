/**
 * 灼砂峽谷（第二章）戰場佈局 — 純資料（格式與 DawnFortressLayout 相同）。
 *
 * 南方（+Z）是王國的沙岩前哨站「灼砂前哨」與綠洲；北方（−Z）是巨蛛薩拉卡盤踞的蛛網巢窟。
 * 東西兩側是怪物巢穴（據點）：西側毒蠍巢、東側沙蟲巢。敵人不是軍隊而是沙漠怪獸。
 * theme: 'desert' 讓 BattlefieldBuilder 換成沙地、沙岩、平頂山、仙人掌與巢穴造型。
 */
export const SunscarCanyonLayout = Object.freeze({
  id: 'sunscar-canyon',
  name: '灼砂峽谷',
  theme: 'desert',
  playerSpawn: { x: 0, z: 24, facing: Math.PI },

  // ── 灼砂前哨（沙岩城牆；城門缺口位於南牆中央）────────────────
  fortress: {
    style: 'adobe',
    wallHeight: 5,
    wallThickness: 2.2,
    walls: [
      { ax: -30, az: 40, bx: -4.2, bz: 40 },
      { ax: 4.2, az: 40, bx: 30, bz: 40 },
      { ax: -30, az: 40, bx: -30, bz: 70 },
      { ax: 30, az: 40, bx: 30, bz: 70 },
      { ax: -30, az: 70, bx: 30, bz: 70 },
    ],
    towers: [
      { x: -30, z: 40, r: 2.8, h: 8 },
      { x: 30, z: 40, r: 2.8, h: 8 },
      { x: -30, z: 70, r: 2.8, h: 8 },
      { x: 30, z: 70, r: 2.8, h: 8 },
      { x: -5.8, z: 40, r: 2.2, h: 7.5 },
      { x: 5.8, z: 40, r: 2.2, h: 7.5 },
    ],
    gate: { x: 0, z: 40, width: 8, height: 4.6 },
    keep: { x: 0, z: 60, w: 14, d: 9, h: 8 },
    barracks: [
      { x: -19, z: 55, w: 8, d: 5, h: 3.5, rot: 0 },
      { x: 19, z: 55, w: 8, d: 5, h: 3.5, rot: 0 },
    ],
    // 前哨內的綠洲水池（裝飾 + 碰撞）
    oasis: { x: 0, z: 49, r: 3.2 },
  },

  // ── 怪物巢穴 = 據點 ─────────────────────────────────────────
  camps: [
    {
      id: 'west-nest',
      name: '西側毒蠍巢',
      style: 'nest',
      x: -46,
      z: -14,
      radius: 11,
      gapAngle: 0.35,
      gapWidth: 1.1,
      tents: 5,
      captureRadius: 6,
      captureTime: 7,
      captain: 'scorpionAlpha',
      garrison: [{ type: 'giantScorpion', count: 2 }, { type: 'sandWorm', count: 3 }],
      spawner: { interval: 13, squad: [{ type: 'sandWorm', count: 2 }, { type: 'giantScorpion', count: 1 }], target: 'gate' },
    },
    {
      id: 'east-nest',
      name: '東側沙蟲巢',
      style: 'nest',
      x: 46,
      z: -14,
      radius: 11,
      gapAngle: Math.PI - 0.35,
      gapWidth: 1.1,
      tents: 5,
      captureRadius: 6,
      captureTime: 7,
      captain: 'sandWormBrood',
      garrison: [{ type: 'sandWorm', count: 4 }, { type: 'giantScorpion', count: 1 }],
      // 東巢的蟲群優先襲擊東側商隊；商隊覆滅後改攻城門
      spawner: { interval: 13, squad: [{ type: 'sandWorm', count: 3 }], target: 'ally:caravan' },
    },
    {
      id: 'spider-lair',
      name: '巨蛛巢窟',
      style: 'lair',
      x: 0,
      z: -60,
      radius: 15,
      gapAngle: Math.PI / 2,
      gapWidth: 0.8,
      tents: 7,
      captureRadius: 8,
      captureTime: 9,
      captain: 'giantSpider',
      captainIsGeneral: true,
      garrison: [{ type: 'spiderling', count: 6 }, { type: 'giantScorpion', count: 2 }],
      spawner: { interval: 12, squad: [{ type: 'spiderling', count: 4 }, { type: 'sandWorm', count: 1 }], target: 'gate' },
    },
  ],

  // ── 友軍 ─────────────────────────────────────────────
  allySquads: [
    {
      id: 'outpost-guard',
      name: '前哨守備隊',
      x: 0,
      z: 31,
      mobile: true,
      composition: [{ type: 'alliedSoldier', count: 8 }],
    },
    {
      id: 'caravan',
      name: '東側商隊護衛',
      x: 40,
      z: 24,
      mobile: false,
      commander: 'caravanCaptain',
      composition: [{ type: 'alliedSoldier', count: 6 }],
    },
  ],
  commands: {
    1: { id: 'gate', name: '防守前哨城門', short: '守城門', x: 0, z: 31 },
    2: { id: 'west', name: '突擊西側毒蠍巢', short: '攻西巢', x: -42, z: -10, point: 'west-nest' },
    3: { id: 'east', name: '支援東側商隊', short: '援商隊', x: 37, z: 22, squad: 'caravan' },
  },
  captureGarrison: [{ type: 'alliedSoldier', count: 4 }],

  structures: {
    gate: { id: 'gate', name: '前哨城門', short: '城門', maxHp: 1300, x: 0, z: 37.6, attackWidth: 7 },
    keep: { id: 'keep', name: '前哨指揮所', short: '指揮所', maxHp: 1800, x: 0, z: 54.6, attackWidth: 11 },
  },

  // 商隊小徑
  roads: [
    { points: [[0, 43], [0, 40], [0, 10], [0, -20], [0, -44]], width: 6 },
    { points: [[0, -2], [-20, -8], [-36, -12]], width: 4.5 },
    { points: [[0, -2], [20, -8], [36, -12]], width: 4.5 },
    { points: [[30, 30], [56, 26], [86, 22]], width: 4 },
  ],

  // 古代遺跡石柱（取代第一章的瞭望塔，faction 無作用）
  watchtowers: [
    { x: -30, z: -32, faction: 'none' },
    { x: 30, z: -32, faction: 'none' },
    { x: -17, z: -44, faction: 'none' },
    { x: 17, z: -44, faction: 'none' },
    { x: -60, z: 24, faction: 'none' },
  ],

  banners: [
    { x: -9, z: 38, faction: 'allied' },
    { x: 9, z: 38, faction: 'allied' },
    { x: -30, z: 38, faction: 'allied' },
    { x: 30, z: 38, faction: 'allied' },
    { x: -6, z: 22, faction: 'allied' },
    { x: 6, z: 22, faction: 'allied' },
    { x: 44, z: 28, faction: 'allied' },
  ],

  // 平頂山（mesa）
  hills: [
    { x: -70, z: -60, r: 15, h: 9 },
    { x: 68, z: -56, r: 17, h: 10 },
    { x: -74, z: 4, r: 11, h: 7 },
    { x: 74, z: 16, r: 12, h: 7.5 },
    { x: -62, z: 62, r: 13, h: 8 },
    { x: 64, z: 64, r: 14, h: 8 },
    { x: 28, z: 10, r: 6, h: 3.5 },
    { x: -26, z: 8, r: 5.5, h: 3 },
  ],

  // 巨獸骨骸（地標）
  bones: [
    { x: -20, z: -26, len: 9, ribR: 2.2, rot: 0.6 },
    { x: 26, z: -30, len: 7, ribR: 1.8, rot: -1.1 },
    { x: -50, z: 32, len: 8, ribR: 2.0, rot: 2.0 },
  ],

  keepClear: [
    { x: -20, z: -26, r: 6 },
    { x: 26, z: -30, r: 5 },
    { x: -50, z: 32, r: 5 },
    { x: 0, z: 26, r: 14 },
    { x: -46, z: -14, r: 16 },
    { x: 46, z: -14, r: 16 },
    { x: 0, z: -60, r: 20 },
    { x: 40, z: 24, r: 7 },
  ],
});
