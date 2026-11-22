import { DawnFortressLayout } from './BattlefieldLayout.js';
import { SunscarCanyonLayout } from './SunscarCanyonLayout.js';
import { InfernalFieldLayout } from './InfernalFieldLayout.js';
import { SakuraCastleLayout } from './SakuraCastleLayout.js';
import missionData from '../data/missions.json';

/**
 * 章節（關卡）登錄表：戰場佈局 + 任務 + 環境主題 + 介面文字。
 *
 * 新增章節：寫一份 Layout（world/）、在 missions.json 加任務（可附 battleEvents 覆寫），再在這裡登錄。
 * 換章節會重新載入頁面（Game 與場景只在建構時依章節建立；重建一次最單純也最不容易漏清理）。
 */
export const THEMES = {
  grassland: {
    fogColor: 0xb9c7cf,
    clearColor: 0xa9bcc8,
    fogNear: 85,
    fogFar: 175,
    hemiSky: 0xdfe8f2,
    hemiGround: 0x4e5e34,
    hemiIntensity: 1.5,
    sunColor: 0xffe6c4,
    sunIntensity: 2.6,
    exposure: 1.05,
  },
  desert: {
    fogColor: 0xe8cfa0,
    clearColor: 0xe2c592,
    fogNear: 80,
    fogFar: 170,
    hemiSky: 0xfff0d8,
    hemiGround: 0x9a7444,
    hemiIntensity: 1.55,
    sunColor: 0xffe0b0,
    sunIntensity: 2.9,
    exposure: 1.0,
  },
  // 血月夜晚：紫色霧、橘紅月光（亮度保留，讓單位仍看得清楚）
  hell: {
    fogColor: 0x2e2440,
    clearColor: 0x1e1828,
    fogNear: 70,
    fogFar: 160,
    hemiSky: 0xa892d0,
    hemiGround: 0x2a1c34,
    hemiIntensity: 1.35,
    sunColor: 0xffc8a8,
    sunIntensity: 2.3,
    exposure: 1.15,
  },
  // 春日午後：暖白陽光、淡粉霧氣
  sengoku: {
    fogColor: 0xf0d8e0,
    clearColor: 0xe8d0dc,
    fogNear: 85,
    fogFar: 175,
    hemiSky: 0xfff0f4,
    hemiGround: 0x5a6a3a,
    hemiIntensity: 1.5,
    sunColor: 0xfff0d8,
    sunIntensity: 2.6,
    exposure: 1.05,
  },
};

export const LEVELS = {
  chapter1: {
    id: 'chapter1',
    number: 1,
    name: '黎明要塞',
    title: '第一章　黎明要塞',
    layout: DawnFortressLayout,
    mission: missionData.chapter1,
    theme: 'grassland',
    music: 'dawn',
    summary: '獸人大軍兵臨城下。擊退先鋒、守住城門、奪回兩座營寨，最後擊敗獸人督軍格拉茲。',
    enemiesLabel: '獸人軍團',
    texts: {
      victory: '獸人督軍倒下，黎明要塞守住了！',
      defeatKeep: '黎明主堡陷落……王國的防線崩潰了。',
      help: '擊退獸人先鋒、守住城門、奪取兩座營寨，最後擊敗獸人督軍格拉茲。敵人腳下出現紅色預警時記得走位！',
      captureHint: '擊敗據點隊長後才能佔領',
    },
  },
  chapter2: {
    id: 'chapter2',
    number: 2,
    name: '灼砂峽谷',
    title: '第二章　灼砂峽谷',
    layout: SunscarCanyonLayout,
    mission: missionData.chapter2,
    theme: 'desert',
    music: 'desert',
    summary: '沙海深處的怪獸甦醒了。擊退沙蟲伏擊、守住灼砂前哨、淨化兩座巢穴，最後討伐巨蛛薩拉卡。',
    enemiesLabel: '沙漠怪獸',
    texts: {
      victory: '巨蛛薩拉卡倒下，灼砂峽谷重見天日！',
      defeatKeep: '前哨指揮所被蟲群吞沒……商路從此斷絕。',
      help: '沙蟲會鑽入地下高速接近，冒出時地面會揚起沙塵；毒蠍的尾針會讓你中毒（生命條變綠，持續扣血）。巨蛛的毒液會在地上留下毒池，別站在裡面！',
      captureHint: '擊敗巢穴首領後才能淨化',
    },
  },
  chapter3: {
    id: 'chapter3',
    number: 3,
    name: '地獄戰場',
    title: '第三章　地獄戰場',
    layout: InfernalFieldLayout,
    mission: missionData.chapter3,
    theme: 'hell',
    music: 'hell',
    summary: '血月下的地獄戰場，南瓜燈在墳間閃爍。擊退小惡魔、守住聖焰營地、淨化墓園與祭壇，最後討伐南瓜魔王卡波拉。',
    enemiesLabel: '地獄魔物',
    texts: {
      victory: '南瓜魔王的火焰熄滅了，地獄之門緩緩關上！',
      defeatKeep: '聖焰大教堂陷落……地獄的火吞沒了營地。',
      help: '小惡魔速度快、會飛撲但很脆弱；南瓜頭騎士耐打、輕攻擊打不斷，鐮刀橫掃範圍很大。南瓜魔王會丟出燃燒的南瓜炸彈，落地留下火焰（生命條變橘、持續灼燒），別站在火裡！',
      captureHint: '擊敗首領後才能淨化',
    },
  },
  chapter4: {
    id: 'chapter4',
    number: 4,
    name: '櫻華戰國',
    title: '第四章　櫻華戰國',
    layout: SakuraCastleLayout,
    mission: missionData.chapter4,
    theme: 'sengoku',
    music: 'sengoku',
    summary: '櫻花盛開的東方島國陷入戰亂。擊退浪人、守住櫻華城、攻下浪人山寨與武士陣屋，最後討伐修羅大將朧月玄齋。',
    enemiesLabel: '浪人與武士',
    texts: {
      victory: '修羅大將倒下，櫻花再次在和平的春風中飄落！',
      defeatKeep: '櫻華城天守陷落……戰火燒盡了滿城櫻花。',
      help: '浪人動作快、居合突進距離長，受傷後會脫離戰鬥再殺回來；武士重甲有架勢，輕攻擊打不斷，袈裟斬範圍大。修羅大將的居合突進速度極快，看到直線預警立刻橫移！',
      captureHint: '擊敗據點大將後才能攻下',
    },
  },
};

export const LEVEL_ORDER = ['chapter1', 'chapter2', 'chapter3', 'chapter4'];

export function getLevel(id) {
  return LEVELS[id] ?? LEVELS.chapter1;
}

export function nextLevelId(id) {
  const i = LEVEL_ORDER.indexOf(id);
  return i >= 0 && i < LEVEL_ORDER.length - 1 ? LEVEL_ORDER[i + 1] : null;
}
