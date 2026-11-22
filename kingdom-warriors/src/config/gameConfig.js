/**
 * 全域遊戲設定 — 所有可調整的數值集中在這裡（角色數值在 data/characters.json）。
 */
export const GameConfig = Object.freeze({
  loop: {
    fixedDt: 1 / 60,
    maxSubSteps: 5,
  },

  camera: {
    // 正交攝影機：俯角約 45°、水平旋轉約 45°
    pitchDeg: 45,
    yawDeg: 45,
    distance: 60, // 攝影機與目標的距離（正交投影下只影響裁切，不影響大小）
    // 兩段縮放：可視高度（世界單位 / 公尺）
    zoomLevels: [22, 34],
    defaultZoomIndex: 0,
    followSharpness: 6, // 越大越緊跟（指數平滑）
    zoomSharpness: 8,
    lookAhead: 1.6, // 依移動方向稍微前視（公尺）
    lookAheadSharpness: 3,
    near: 0.1,
    far: 300,
  },

  combat: {
    maxEnemies: 96, // 物件池硬上限（含正在播放死亡演出的敵兵；存活上限見 battlefield.maxAlive）
    comboKeepTime: 3, // 多久沒命中就中斷連擊數（秒）
    hitStopTimeScale: 0.06, // Hit Stop 期間的時間倍率
  },

  ai: {
    maxAttackers: 3, // 同時攻擊玩家的普通敵兵上限（任務書 2～4）
    tokenTimeout: 2.5, // 拿到攻擊名額後若遲遲無法出手，自動釋放（秒）
    thinkInterval: 0.2, // AI 決策間隔（分時更新，每隻錯開）
    losInterval: 0.5, // 視線檢查間隔
    farThinkInterval: 0.6, // 遠離玩家（> farDistance）時降低決策頻率
    farDistance: 30,
    separationRadius: 1.4, // 群體分離作用距離（會加上自身半徑）
    separationWeight: 2.2,
    avoidLookAhead: 1.8, // 障礙物迴避探測距離
    alertRadius: 14, // 發現玩家時呼叫附近同伴的半徑
  },

  battlefield: {
    maxAlive: 48, // 據點生成器的全域存活上限（任務書：生成數量必須受全域敵人上限限制）
    maxAllies: 48, // 友軍物件池上限
    initialMorale: 50, // 雙方初始士氣
  },

  world: {
    halfSize: 90, // 可行走範圍 ±halfSize（公尺）
    groundSize: 260, // 草地平面邊長（比邊界大，避免邊緣露空）
    seed: 20261115, // 程序化場景亂數種子（固定 → 每次地圖一致）
  },

  rendering: {
    shadowMapSize: 2048,
    shadowArea: 45, // 陰影攝影機涵蓋範圍（跟隨玩家）
    fogColor: 0xb9c7cf,
    clearColor: 0xa9bcc8,
  },

  input: {
    bindings: {
      moveUp: ['KeyW', 'ArrowUp'],
      moveDown: ['KeyS', 'ArrowDown'],
      moveLeft: ['KeyA', 'ArrowLeft'],
      moveRight: ['KeyD', 'ArrowRight'],
      attack: ['KeyJ', 'Mouse0'],
      charge: ['KeyK', 'Mouse2'],
      musou: ['KeyL'],
      dodge: ['Space'],
      sprint: ['ShiftLeft', 'ShiftRight'],
      info: ['Tab'],
      command1: ['Digit1'],
      command2: ['Digit2'],
      command3: ['Digit3'],
      pause: ['Escape'],
      zoom: ['KeyZ'],
      debug: ['F3'],
    },
  },
});
