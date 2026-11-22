import { DawnFortressLayout } from './BattlefieldLayout.js';

/**
 * 地獄戰場（第三章）戰場佈局 — 純資料（格式與其他章節相同）。
 *
 * 王國聖騎士團攻入地獄，在南方（+Z）建起哥德式石造的「聖焰營地」（沿用第一章要塞的幾何，換成哥德風格）。
 * 戰場充滿萬聖節風格：南瓜燈、墓碑、枯樹、鐵柵墓園、岩漿裂縫、蝙蝠與鬼火。
 * 西側是南瓜騎士盤踞的「荒骨墓園」，東側是小惡魔聚集的「血月祭壇」，北方（−Z）是南瓜魔王坐鎮的「地獄之門」。
 */
const F = DawnFortressLayout.fortress;

export const InfernalFieldLayout = Object.freeze({
  id: 'infernal-field',
  name: '地獄戰場',
  theme: 'hell',
  playerSpawn: { x: 0, z: 24, facing: Math.PI },

  fortress: { ...F, style: 'gothic' },

  camps: [
    {
      id: 'west-graveyard',
      name: '荒骨墓園',
      style: 'graveyard',
      x: -48,
      z: -12,
      radius: 11,
      gapAngle: 0.35,
      gapWidth: 1.0,
      tents: 6,
      captureRadius: 6,
      captureTime: 7,
      captain: 'pumpkinCaptain',
      garrison: [{ type: 'pumpkinKnight', count: 3 }, { type: 'imp', count: 3 }],
      spawner: { interval: 13, squad: [{ type: 'pumpkinKnight', count: 2 }, { type: 'imp', count: 2 }], target: 'gate' },
    },
    {
      id: 'east-altar',
      name: '血月祭壇',
      style: 'altar',
      x: 48,
      z: -12,
      radius: 11,
      gapAngle: Math.PI - 0.35,
      gapWidth: 1.0,
      tents: 5,
      captureRadius: 6,
      captureTime: 7,
      captain: 'impLord',
      garrison: [{ type: 'imp', count: 6 }],
      spawner: { interval: 12, squad: [{ type: 'imp', count: 4 }], target: 'ally:paladins' },
    },
    {
      id: 'hell-gate',
      name: '地獄之門',
      style: 'hellgate',
      x: 0,
      z: -60,
      radius: 15,
      gapAngle: Math.PI / 2,
      gapWidth: 0.9,
      tents: 6,
      captureRadius: 8,
      captureTime: 9,
      captain: 'pumpkinKing',
      captainIsGeneral: true,
      garrison: [{ type: 'pumpkinKnight', count: 4 }, { type: 'imp', count: 4 }],
      spawner: { interval: 12, squad: [{ type: 'imp', count: 3 }, { type: 'pumpkinKnight', count: 1 }], target: 'gate' },
    },
  ],

  allySquads: [
    { id: 'holy-guard', name: '聖焰守衛隊', x: 0, z: 31, mobile: true, composition: [{ type: 'alliedSoldier', count: 8 }] },
    {
      id: 'paladins',
      name: '東翼聖騎士團',
      x: 44,
      z: 24,
      mobile: false,
      commander: 'paladinCaptain',
      composition: [{ type: 'alliedSoldier', count: 6 }],
    },
  ],
  commands: {
    1: { id: 'gate', name: '防守營地大門', short: '守營門', x: 0, z: 31 },
    2: { id: 'west', name: '突擊荒骨墓園', short: '攻墓園', x: -44, z: -8, point: 'west-graveyard' },
    3: { id: 'east', name: '支援東翼聖騎士', short: '援東翼', x: 41, z: 22, squad: 'paladins' },
  },
  captureGarrison: [{ type: 'alliedSoldier', count: 4 }],

  structures: {
    gate: { id: 'gate', name: '聖焰營門', short: '營門', maxHp: 1500, x: 0, z: 37.6, attackWidth: 7 },
    keep: { id: 'keep', name: '聖焰大教堂', short: '教堂', maxHp: 2000, x: 0, z: 55.6, attackWidth: 12 },
  },

  roads: DawnFortressLayout.roads,

  // 燃燒的哥德石柱（取代瞭望塔）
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

  // 火山岩丘
  hills: [
    { x: -70, z: -62, r: 14, h: 8 },
    { x: 68, z: -58, r: 16, h: 9 },
    { x: -74, z: 6, r: 11, h: 6 },
    { x: 74, z: 18, r: 12, h: 6.5 },
    { x: -64, z: 64, r: 12, h: 6 },
    { x: 66, z: 66, r: 13, h: 6.5 },
  ],

  // 岩漿池（障礙物）
  lavaPools: [
    { x: 28, z: 10, r: 4.5 },
    { x: -26, z: 8, r: 4 },
    { x: -22, z: -36, r: 3.5 },
    { x: 24, z: -38, r: 3.8 },
    { x: -58, z: 40, r: 3.2 },
    { x: 60, z: 44, r: 3.5 },
  ],

  keepClear: [
    { x: 0, z: 26, r: 14 },
    { x: -48, z: -12, r: 16 },
    { x: 48, z: -12, r: 16 },
    { x: 0, z: -60, r: 20 },
    { x: 44, z: 24, r: 7 },
    { x: 28, z: 10, r: 7 },
    { x: -26, z: 8, r: 6.5 },
    { x: -22, z: -36, r: 6 },
    { x: 24, z: -38, r: 6 },
  ],
});
