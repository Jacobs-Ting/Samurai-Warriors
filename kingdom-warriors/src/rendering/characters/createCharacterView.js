import { KnightView } from './KnightView.js';
import { ArcherView } from './ArcherView.js';
import { NecromancerView } from './NecromancerView.js';
import { VanguardView } from './VanguardView.js';
import { GlbCharacterView } from './GlbCharacterView.js';

/**
 * 依英雄資料建立對應的 CharacterView。
 *
 *  - model.type = 'procedural'（預設）：程序化幾何模型（PROCEDURAL_VIEWS）
 *  - model.type = 'glb'：GlbCharacterView 載入 glTF / GLB 與動畫；
 *    載入完成前與載入失敗時顯示程序化模型（fallback），遊戲不會中斷。
 *
 * 新增英雄：在 PROCEDURAL_VIEWS 加入程序化模型（作為 fallback），正式美術完成後把 model.type 改為 'glb'。
 */
const PROCEDURAL_VIEWS = {
  knight: KnightView,
  archer: ArcherView,
  necromancer: NecromancerView,
  vanguard: VanguardView,
};

export function createCharacterView(heroData, hooks = {}) {
  const model = heroData.model ?? { type: 'procedural' };
  const ViewClass = PROCEDURAL_VIEWS[heroData.id];
  if (model.type === 'glb') {
    const fallback = ViewClass ? new ViewClass(heroData) : null;
    return new GlbCharacterView(heroData, fallback, hooks);
  }
  if (!ViewClass) {
    throw new Error(`[createCharacterView] 英雄 "${heroData.id}" 尚未實作模型。`);
  }
  return new ViewClass(heroData);
}
