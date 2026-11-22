/**
 * 黎明要塞（第一章）戰場佈局 — 純資料，不含任何 Three.js 物件。
 *
 * 同一份佈局同時用於：
 *  - rendering/BattlefieldBuilder.js 建立場景模型
 *  - CollisionWorld 建立碰撞體
 *  - （未來）Minimap、CapturePoint、SpawnDirector
 *
 * 座標：公尺，XZ 平面。南方（+Z）為王國要塞，北方（−Z）為獸人軍陣地。
 */
export const DawnFortressLayout = Object.freeze({
  id: 'dawn-fortress',
  name: '黎明要塞',
  playerSpawn: { x: 0, z: 24, facing: Math.PI }, // 面向北方（−Z）

  // ── 王國要塞 ───────────────────────────────────────────
  fortress: {
    wallHeight: 6,
    wallThickness: 2.4,
    // 城牆以線段描述；城門缺口位於南牆中央 x ∈ [-4, 4]
    walls: [
      { ax: -36, az: 40, bx: -4.2, bz: 40 },
      { ax: 4.2, az: 40, bx: 36, bz: 40 },
      { ax: -36, az: 40, bx: -36, bz: 74 },
      { ax: 36, az: 40, bx: 36, bz: 74 },
      { ax: -36, az: 74, bx: 36, bz: 74 },
    ],
    towers: [
      { x: -36, z: 40, r: 3, h: 10 },
      { x: 36, z: 40, r: 3, h: 10 },
      { x: -36, z: 74, r: 3, h: 10 },
      { x: 36, z: 74, r: 3, h: 10 },
      { x: -5.8, z: 40, r: 2.4, h: 9 },
      { x: 5.8, z: 40, r: 2.4, h: 9 },
    ],
    gate: { x: 0, z: 40, width: 8, height: 5.5 },
    keep: { x: 0, z: 62, w: 16, d: 10, h: 10 },
    barracks: [
      { x: -22, z: 56, w: 9, d: 6, h: 4, rot: 0 },
      { x: 22, z: 56, w: 9, d: 6, h: 4, rot: 0 },
    ],
  },

  // ── 敵軍營寨 = 據點（CapturePoint）────────────────────
  //  garrison：開戰時駐守的部隊；captain：據點隊長（擊敗後才能佔領）
  //  spawner：據點受敵軍控制時每 interval 秒派出一隊，攻擊 target（gate = 城門，之後自動改攻主堡）
  camps: [
    {
      id: 'west-camp',
      name: '西側營寨',
      x: -48,
      z: -12,
      radius: 11,
      gapAngle: 0.35, // 開口方向（弧度，0 = +X）
      gapWidth: 1.0,
      tents: 4,
      captureRadius: 6,
      captureTime: 7,
      captain: 'orcCaptain',
      garrison: [{ type: 'goblin', count: 5 }, { type: 'orcInfantry', count: 3 }],
      spawner: { interval: 12, squad: [{ type: 'goblin', count: 3 }, { type: 'orcInfantry', count: 2 }], target: 'gate' },
    },
    {
      id: 'east-camp',
      name: '東側營寨',
      x: 48,
      z: -12,
      radius: 11,
      gapAngle: Math.PI - 0.35,
      gapWidth: 1.0,
      tents: 4,
      captureRadius: 6,
      captureTime: 7,
      captain: 'orcCaptain',
      garrison: [{ type: 'goblin', count: 5 }, { type: 'orcInfantry', count: 3 }],
      // 東營的派兵優先攻擊東翼守備隊；東翼覆滅後改攻城門
      spawner: { interval: 12, squad: [{ type: 'goblin', count: 3 }, { type: 'orcInfantry', count: 2 }], target: 'ally:east-wing' },
    },
    {
      id: 'orc-warcamp',
      name: '獸人本陣',
      x: 0,
      z: -60,
      radius: 15,
      gapAngle: Math.PI / 2, // 朝南（+Z）
      gapWidth: 0.8,
      tents: 7,
      captureRadius: 8,
      captureTime: 9,
      captain: 'orcWarlord', // 敵軍隊長（第一章最終目標）
      captainIsGeneral: true,
      garrison: [{ type: 'goblin', count: 6 }, { type: 'orcInfantry', count: 4 }],
      spawner: { interval: 12, squad: [{ type: 'goblin', count: 2 }, { type: 'orcInfantry', count: 3 }], target: 'gate' },
    },
  ],

  // ── 友軍部隊 ─────────────────────────────────────
  //  mobile：可用 1/2/3 指揮的部隊；其餘為駐守部隊
  allySquads: [
    {
      id: 'royal-guard',
      name: '王城近衛隊',
      x: 0,
      z: 31,
      mobile: true,
      composition: [{ type: 'alliedSoldier', count: 8 }],
    },
    {
      id: 'east-wing',
      name: '東翼守備隊',
      x: 44,
      z: 24,
      mobile: false,
      commander: 'alliedCommander',
      composition: [{ type: 'alliedSoldier', count: 6 }],
    },
  ],
  // 戰術指令目的地（任務書第十一節）
  commands: {
    1: { id: 'gate', name: '防守城門', x: 0, z: 31 },
    2: { id: 'west', name: '突擊西側營寨', x: -44, z: -8, point: 'west-camp' },
    3: { id: 'east', name: '支援東側友軍', x: 41, z: 22, squad: 'east-wing' },
  },
  // 佔領據點後派出的駐守友軍（任務書第九節：派出少量友軍）
  captureGarrison: [{ type: 'alliedSoldier', count: 4 }],

  // ── 我方建築耐久（城門被破 → 敵軍改攻主堡；主堡陷落 = 任務失敗）────
  structures: {
    gate: { id: 'gate', name: '中央城門', maxHp: 1500, x: 0, z: 37.6, attackWidth: 7 },
    keep: { id: 'keep', name: '黎明主堡', maxHp: 2000, x: 0, z: 55.6, attackWidth: 12 },
  },

  // ── 道路（中心線 + 寬度）──────────────────────────────
  roads: [
    { points: [[0, 70], [0, 40], [0, 10], [0, -20], [0, -46]], width: 7 },
    { points: [[0, -4], [-18, -8], [-38, -11]], width: 5 },
    { points: [[0, -4], [18, -8], [38, -11]], width: 5 },
    { points: [[-30, 40], [-60, 34], [-86, 30]], width: 4 },
  ],

  // ── 瞭望塔 ──────────────────────────────────────────
  watchtowers: [
    { x: -32, z: -28, faction: 'enemy' },
    { x: 32, z: -28, faction: 'enemy' },
    { x: -18, z: -48, faction: 'enemy' },
    { x: 18, z: -48, faction: 'enemy' },
    { x: -62, z: 26, faction: 'allied' },
  ],

  // ── 軍旗（另外營寨內也會自動插旗）──────────────────────
  banners: [
    { x: -9, z: 38, faction: 'allied' },
    { x: 9, z: 38, faction: 'allied' },
    { x: -36, z: 38, faction: 'allied' },
    { x: 36, z: 38, faction: 'allied' },
    { x: 0, z: 56, faction: 'allied' },
    { x: -6, z: 22, faction: 'allied' },
    { x: 6, z: 22, faction: 'allied' },
  ],

  // ── 山丘（裝飾地形 + 碰撞）────────────────────────────
  hills: [
    { x: -70, z: -62, r: 16, h: 6 },
    { x: 68, z: -58, r: 18, h: 7 },
    { x: -74, z: 6, r: 12, h: 4.5 },
    { x: 74, z: 18, r: 13, h: 5 },
    { x: -64, z: 64, r: 14, h: 5 },
    { x: 66, z: 66, r: 15, h: 5.5 },
    { x: 30, z: 14, r: 7, h: 2.2 },
    { x: -26, z: 10, r: 6, h: 2 },
  ],

  // 程序化散佈岩石與樹木時需避開的區域（圓）
  keepClear: [
    { x: 0, z: 26, r: 14 },
    { x: -48, z: -12, r: 16 },
    { x: 48, z: -12, r: 16 },
    { x: 0, z: -60, r: 20 },
  ],
});
