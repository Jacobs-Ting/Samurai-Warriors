# 架構決策紀錄（ADR）

給後續接手的開發者 / AI Agent。每條決策：做了什麼、為什麼、之後要注意什麼。

## ADR-001 固定時間步長 + 渲染插值
- `GameLoop` 以 1/60 秒固定步長呼叫 `Game.update(dt)`，每個 rAF 呼叫一次 `Game.render(alpha, frameDt)`。
- 邏輯實體保存 `prevX/prevZ/prevFacing`，View 依 `alpha` 插值，避免 144Hz 螢幕抖動。
- `loop.timeScale` 預留給無雙技慢動作與 Hit Stop（Phase 1 / 3）。
- 單影格最多補 5 步，超過則丟棄累積時間（低 FPS 時遊戲變慢而非爆衝）。

## ADR-002 邏輯與渲染分離
- `entities/`、`world/` 不建立任何 Three.js 物件。`Player` 只有數字狀態。
- `rendering/characters/*View` 實作 `{ object3D, sync(entity, alpha, dt), dispose() }`。
- 換成 GLB：新增 `GlbCharacterView`（GLTFLoader + AnimationMixer），在 `createCharacterView` 依
  `heroData.model.type === 'glb'` 分派即可，`Player` 不用改。

## ADR-003 攝影機
- 正交攝影機，俯角 45°、水平 45°（`gameConfig.camera`）。方向固定，只平移 → 不會因 lookAt 抖動。
- 跟隨「插值後」的玩家渲染位置，指數平滑（與幀率無關），加上依速度的前視。
- `CameraController.getMoveBasis()` 提供螢幕上/右對應的地面向量，`Player` 用它把 WASD 轉成世界方向。
- 兩段縮放 = 兩個正交可視高度 `zoomLevels`。

## ADR-004 輸入以「動作」為單位
- `InputManager` 將按鍵碼映射到動作名稱（`gameConfig.input.bindings`）。
- `isDown` / `wasPressed`（每個邏輯步驟結束時 `endStep()` 清除）。
- 暫停、縮放、除錯等 UI 動作使用 `onAction()` 立即回呼，不受暫停影響。

## ADR-005 戰場佈局是資料
- `world/BattlefieldLayout.js` 只描述位置（城牆線段、營寨、道路、旗幟…）。
- `BattlefieldBuilder` 依資料建模型並同時登記碰撞體；Phase 4 的 CapturePoint、SpawnDirector、
  Minimap 會讀同一份資料。營寨 `id`（`west-camp`、`east-camp`、`orc-warcamp`）即未來據點 id。
- 地面據點光環 mesh 命名為 `CaptureMarker:<id>`，旗幟可用 `FlagSystem.setFaction()` 換色。

## ADR-006 碰撞
- `CollisionWorld`：XZ 平面靜態碰撞（circle / capsule / box），均勻格子寬相位（8m 格）。
- 實體以圓形推出（`resolveCircle`），並夾在戰場邊界 ±`world.halfSize` 內。
- Phase 2 敵兵分離（Separation）可重用同一套格子做動態查詢。

## ADR-007 EventBus
- 跨系統只透過 `EventBus` + `GameEvents` 常數溝通。任務書第十二節的事件名稱已預先登記。
- `PLAYER_STATS_CHANGED` 的 payload 是 `player.stats` 本身（不每步配置新物件）；HUD 做 dirty check。

## ADR-008 效能基線
- 大量重複物件使用 `InstancedMesh`（樹 ~700、岩石、柵欄木樁、城垛）。
- 程序化材質全部快取共用（`ProceduralTextures`）。
- 陰影攝影機跟隨焦點並對齊陰影貼圖像素（避免陰影閃爍）。
- Phase 0 實測：約 210–235 draw calls、約 135k 三角形（軟體渲染環境量測，非實機 FPS）。
  Phase 2 加入大量敵兵前，可再合併靜態建築幾何以降低 draw call。

## ADR-009 單一檔案打包（可雙擊執行）
- 使用 `vite-plugin-singlefile`，`npm run build` 把 JS（含 Three.js）與 CSS 內嵌到 `dist/index.html`（約 630KB / gzip 165KB）。
  內嵌的 `<script type="module">` 沒有任何外部 import，所以 file:// 也能執行。
- `npm run build:play` 另外複製到專案上一層 `../index.html`，作為使用者雙擊遊玩的版本。
- 原始碼入口 `kingdom-warriors/index.html` 若以 file:// 開啟，會顯示提示（以 `window.__KW_BOOTED__` 判斷是否已啟動）。
- **限制**：file:// 下瀏覽器禁止 fetch 外部檔案。日後加入 GLB 模型、音效、外部 JSON 時，必須
  (a) 以 import 方式讓 Vite 內嵌成 base64 / data URL，或 (b) 放棄雙擊版、改用伺服器（npm run preview / 部署）。
  所有資料檔目前都以 ES import 載入（例如 characters.json），不要改成 fetch()。

## ADR-010 戰鬥：動作時間軸 + 事件回饋（Phase 1）
- `SkillSystem` 管理玩家動作（`player.action`，重複使用同一物件）。每招 = startup / active / recovery，
  數值全在 `characters.json`。輸入緩衝 `inputBuffer`；後搖結束後 `comboResetTime` 內仍可接段；
  任一段後搖可取消成旋風斬。新英雄 / 新招式只需新增資料與姿勢，不需改流程。
- `CombatSystem` 只在 active 期間做判定；`action.id` 每招唯一，`enemy.lastHitAttackId` 保證
  「每次攻擊對同一敵人只造成一次傷害」。多段技日後以 `hitInterval` 擴充（重設 lastHitAttackId）。
- 傷害 = 招式傷害 − 敵人防禦（最低 1）。擊退方向 = 玩家→敵人 60% + 玩家面向 40%。
- 表現層全部是 EventBus 監聽者：`CombatFeedback` 把 `PLAYER_ATTACK_ACTIVE / ENEMY_HIT / ENEMY_KILLED /
  CAMERA_SHAKE / SKILL_UNAVAILABLE` 轉成刀光、火花、音效、傷害數字、鏡頭震動。拿掉它戰鬥規則不變。
- Hit Stop：`HIT_STOP` 事件 → Game 以真實時間計時，期間 `loop.timeScale = combat.hitStopTimeScale`，
  View 動畫與特效使用 `frameDt * timeScale`，所以畫面真的「頓」一下。
- 自動瞄準：`HitDetection.findAimTarget`；有方向輸入時只在 `autoAimAssistDeg` 內吸附。
- 敵人：`Enemy`（受擊狀態機：idle / stunned / knockback / airborne / down / dead）+ `EnemyManager`
  （物件池、分離、回收）。Phase 2 的 `EnemyFSM` 接手 idle 之後的行為，受擊狀態沿用。
- 敵人渲染：`EnemyRenderer` 監聽 SPAWNED / DESPAWNED，View 依類型池化；幾何共用、
  材質每隻複製（為了個別閃白）。大量敵兵時（Phase 2 後）可改成 InstancedMesh + 顏色屬性。
- 音效：`AudioManager` 以 Web Audio 合成（無音檔，雙擊版可用），同時發聲上限 24、同類音效最小間隔。

## ADR-011 敵軍 AI（Phase 2）
- **EnemyFSM**（`ai/EnemyFSM.js`）：所有普通敵兵共用，行為差異全部來自 `enemies.json`（速度、包圍距離、
  攻擊時序、撤退血量）。狀態：idle / patrol / approach / surround / attack / recover / retreat，
  受擊狀態 stunned / knockback / airborne / down / dead 由 `Enemy.applyHit` 進入並打斷行為。
- **決策與移動分離**：決策（換狀態、申請名額）分時執行（近 0.2s、遠 0.6s，每隻錯開）；
  視線 0.5s 一次（`CollisionWorld.lineOfSight`，只看城牆/建築/塔/山丘/帳篷）。
  移動（steering）每步執行：Seek + Arrival + Separation（SpatialHash 鄰近查詢）+ 障礙物迴避（前方探測、沿牆切線）。
- **AttackCoordinator**：同時持有攻擊名額者 ≤ `ai.maxAttackers`（預設 3）。名額優先給近的、等最久的；
  拿到名額 2.5s 內未出手會被收回；進入前搖時 `touch()` 重新計時，出手途中不會被收回。
  包圍站位用 12 個環繞角度槽，槽滿的敵兵站外圈。`isElite` 的敵人不佔名額（Phase 4~5 精英 / Boss 用）。
- **警報**：敵兵第一次看到玩家時呼叫 `ai.alertRadius` 內同伴；SpawnDirector 生成時可直接給 `alertTarget`。
- **位置約束**：steering 的分離是軟性的，EnemyManager 另做硬性不重疊（同樣用格子，非 O(n²)）。
- **玩家受傷**：`CombatSystem.resolveEnemyAttack` 以敵人扇形判定 → `Player.takeHit`
  （傷害 × 100/(100+防禦)、硬直 0.32s、無敵 0.6s；`defense.superArmor` 列出的動作不會被打斷）。
  `PLAYER_DEFEATED` → 戰敗畫面 → `Game.restart()`（Phase 4 改由 MissionManager 判定失敗）。
- **敵兵模型合併**：`EnemyModels` 依骨架節點合併零件（頂點色）＋合併描邊，每名敵兵 14 draw call；
  同類共用幾何，每隻一個材質（emissive 用於受擊閃白 / 前搖發紅）。
- **玩家透視剪影**：騎士材質寫入模板值 1，剪影材質 `depthFunc: Greater` + `stencilFunc: NotEqual`，
  只畫在被擋住的像素。注意：renderer 需 `stencil: true`，且遊戲 canvas 不可先被其他程式碼取得 context。

## ADR-012 無雙必殺技（Phase 3）
- 數值與演出參數在 `characters.json` 的 `knight.musou`。新英雄的無雙技只需新增資料 + 姿勢 + 判定形狀。
- `SkillSystem`：能量 ≥ cost 時按 L 以 `kind: 'musou'` 動作發動（能量歸零）；可在受擊硬直中發動（脫困）。
  動作帶 `invulnerable: true`，`Player.isInvulnerable` 涵蓋整個施放期間。active 開始時發 `MUSOU_IMPACT`，結束發 `MUSOU_ENDED {hits, kills}`。
- `CombatSystem`：musou 與旋風斬一樣用圓形判定；無雙技的命中 / 擊破不回充能量，也不觸發 Hit Stop（改用慢動作）。
- **時間控制**（`Game.render`）：Hit Stop 與慢動作取較慢者 → `loop.timeScale`；慢動作以真實時間計時，
  前 60% 維持 `slowMoScale`，之後二次曲線回到 1。
- **鏡頭**：`CameraController.setZoomMultiplier(m, sharpness)` 與玩家的兩段縮放相乘，演出結束恢復 1。
- **表現**：`CombatFeedback` 處理光柱、收攏光粒、三層衝擊波、地面閃光、放射火花、技名大字、擊破結算、全螢幕閃光。
- **無障礙 / 舒適度設定**：`screenShake`（震動倍率）、`flashEffects`（全螢幕閃光）、`particleDensity`（粒子量），
  保存在 LocalStorage，即時套用。
- 敵人擊飛速度上限 16 m/s（約 4.6m 高），避免輕型敵人飛出畫面。

## ADR-013 大型戰場（Phase 4）
- **BattlefieldManager**：一張戰場的規則中樞。持有 CapturePoint ×3、Structure（gate、keep）、MissionManager；
  開戰佈置守備與隊長；執行任務 actions；追蹤 waveId 存活數 → `WAVE_CLEARED`；隊長 / 將領陣亡 → 事件。
- **資料驅動**：據點（守備、隊長、生成器、佔領半徑 / 時間）在 `BattlefieldLayout.camps`；
  建築耐久在 `structures`；任務流程在 `data/missions.json`（steps → objectives + onStart actions）。
  新章節 = 新 layout + 新 missions 章節，不需改程式。
- **MissionManager**：objective 只靠事件完成（WAVE_CLEARED / CAPTURE_POINT_CAPTURED / ENEMY_GENERAL_DEFEATED），
  失敗靠 PLAYER_DEFEATED / KEEP_DESTROYED。完成目標回充無雙 `musouPerObjective`。
- **CapturePoint**：enemy / contested / allied。隊長存活不能佔領；據點內 ≥3 敵兵時進度暫停；離開會緩慢倒退。
  生成器只在任務 activate 後運作，每 interval 秒呼叫 `spawnSquad`，被全域上限擋下時 2 秒後重試。
- **攻城 AI**：敵人帶 `objective = { structure }` 時進入 `siege` 狀態，前往 `structure.getAttackSpot()` 攻擊；
  玩家進入 `ai.engageRange` 才迎戰，超過 `disengageRange` 或失去視線回去攻城。城門被毀 → 改攻主堡
  （先走到城門口再進城，作為沒有 NavMesh 的簡化路徑）。城門碰撞體 `CollisionWorld.setEnabled(false)`。
- **精英**：`isElite` 不佔攻擊名額；`poise` 霸體值（擊退力 < poise 只扣血不硬直）；`leash` 離據點太遠會返回。
  模型用 `model / modelScale / tint` 重用獸人模型做變體。
- **上限**：`combat.maxEnemies`（96）是物件池硬上限（含死亡演出中的屍體）；`battlefield.maxAlive`（48）是生成器的存活上限。
  任務波次與隊長不受生成器上限影響（任務關鍵）。
- **表現**：`BattlefieldView` 監聽事件做旗幟換色、據點光環顏色、城門受擊晃動 / 倒塌、主堡閃紅、精英腳下光環。
  HUD：任務列表、城門 / 主堡耐久、佔領進度、精英大型血條、畫面邊緣目標指標、勝敗結算。
- 三層戰場模擬：目前只有 Level 1；`BattlefieldManager.updateFarSimulation()` 預留給 SquadManager（Level 2/3）。

## ADR-014 戰場指揮、士氣、事件、Boss（Phase 5）
- **友軍 = Enemy 類別的另一個陣營**：`allies.json` 與 `enemies.json` 同結構；第二個 `EnemyManager` 實例
  （事件 `ALLY_SPAWNED / ALLY_DESPAWNED`）＋ `AllyAI`。物理、受擊、渲染（`EnemyRenderer` 以 `faction: 'allied'` 建立）全部共用。
- **共用移動**：`ai/Steering.js`（Seek / Arrival / Separation / 障礙迴避 / findNearest），EnemyFSM、AllyAI、BossAI 共用。
- **敵我交戰**：敵兵在玩家 > 7m 時，`allyEngageRange` 內的友軍會成為目標（`skirmish` 狀態）；友軍就近迎敵（leash 限制離陣形距離）。
  判定都走 `CombatSystem.resolveUnitAttack`：友軍擊殺發 `ENEMY_KILLED { source: 'ally' }`（任務 / 波次照算，但不計玩家擊殺、連擊、無雙）。
  跨陣營不重疊由 `Game._separateFactions()` 處理（兩邊的 SpatialHash）。
- **AllySquad**：錨點以行軍速度移向目的地（會繞開靜態障礙、成員落後時放慢），成員依每排 4 人的陣形取得 post。
  戰術指令只改目的地；效果（城門受損倍率、佔領速度倍率）在 `BattlefieldManager._updateCommandEffects / _captureSpeed` 計算。
  東營派兵目標 `ally:east-wing`（`objective = { squad }`），部隊覆滅後改攻城門。
- **MoraleSystem**：只由事件改變；對外只提供倍率（攻擊冷卻、派兵間隔、撤退加成、佔領速度），不碰生命值。
- **BattleEventDirector**：`battleEvents.json` 描述每個事件的提示、對話、士氣、小地圖閃爍、音效、節流。
  戰場相關的 HUD 提示已全部移到這份資料（HUD 只保留任務開場與一般訊息）。
- **BossAI**（`entities/Boss.js`）：`type.boss` 的敵人由 EnemyFSM 轉交；招式資料在 `bossMoves`。
  格擋在 `Enemy.applyHit`（正面輕攻擊減傷、重擊破防 → `guardBroken`）；大招前搖 `superArmor`（只有無雙打斷）。
  第二階段 `BOSS_PHASE_CHANGED` → BattlefieldManager 召喚援兵。預警圖形（直線 / 圓形）在 EnemyRenderer。
- **Minimap**：Canvas 2D，方向與攝影機一致；靜態底圖只畫一次，動態層 15Hz；`MINIMAP_PING` 事件閃爍。

## ADR-015 公開試玩版：效能、畫質、音樂、GLB（Phase 6）

- **單位 Instancing（UnitBatcher）**：每種模型 × 每個骨架節點一個 `InstancedMesh`（固定容量），EnemyRenderer 每影格
  只更新骨架節點矩陣，再把世界矩陣、色調、受擊發光（自訂 `instanceEmissive` attribute）寫入批次。
  draw call 從 818 → 150（48 敵 + 15 友，測試環境量測）。描邊也以批次繪製（低畫質關閉）；代價：小兵不再有 x-ray 剪影（騎士仍有）。
- **靜態合併**：BattlefieldBuilder 在標記動態物件（旗幟、城門、主堡、據點標記）後，依材質合併其餘靜態 mesh。
  旗幟改 FlagSystem 的 InstancedMesh（旗桿／頂飾／旗面），陣營變色只改 instance color。騎士各關節合併為單一頂點色材質。
- **QualityManager**：三組 preset（像素比上限、陰影尺寸／開關、粒子密度、描邊）+ 自動升降級（遲滯 4s / 20s），
  事件 `QUALITY_CHANGED` 讓其他系統跟著調整。**PerformanceMonitor**：180 影格環狀緩衝、1% low、分段計時、F3 曲線。
- **音訊**：AudioManager 分 master → music / sfx 兩條 bus（各自音量）。MusicDirector 以 lookahead 排程器
  （setTimeout 25ms 檢查、提前 0.1s 排入 AudioContext 時間）程序化生成 D 小調 104 BPM 配樂，五層（pad / bass /
  drums / melody / boss），依強度 calm / battle / boss 淡入淡出；暫停時 duck，勝利 fanfare，戰敗淡出。
  強度由 Game 每 0.5 秒判定（督軍 28m 內 → boss；16m 內有敵或城門受擊 → battle；否則 calm）。
- **特效**：SwordTrail（環狀緩衝 28 點三角帶、加法混合、真實時間淡出，招式不同顏色）；命中星芒（Sprite 池 10）；
  塵土（Points 200，一般混合）在敵兵落地、高速滑行、Boss 衝撞、玩家衝刺時產生。皆為預先配置，執行中不配置記憶體。
- **GLB 管線**：`createCharacterView` 依 `model.type` 分派。GlbCharacterView 以 GLTFLoader 載入、AnimationMixer
  crossFade 切換；狀態優先序 death > hurt > 招式 > 衝刺/跑 > 待機；招式動畫以 `clip.duration / 招式總時間` 調整速度，
  `action.id` 改變才從頭播放。程序化模型作為載入中／失敗時的 fallback。
- **標題畫面**：Game.showTitle() 以暫停的遊戲迴圈渲染真實戰場（攝影機環繞）；「開始戰役」為使用者手勢，同時解鎖音訊。
- **部署**：`netlify.toml`、`.github/workflows/deploy-pages.yml`；Vite `base: './'` 讓 dist 可放在任何子路徑。

## ADR-016 第二英雄：弓箭手與遠程戰鬥

- **英雄資料驅動**：`characters.json` 中 `implemented: true` 的英雄都會出現在標題畫面（`select` 區塊放卡片文字、
  HUD 說明、對話用的稱謂 `rank` / `weaponName`）。選擇存在 Settings（localStorage `hero`）。
- **換英雄不重建系統**：其他系統持有 Player / SkillSystem / CombatSystem 的參照，所以 `Game.setHero()` 只呼叫各自的
  `setHero(heroData)` 換資料，模型（CharacterView）與 HUD 文字則直接替換。只在開戰前（標題畫面）呼叫。
- **射擊招式**：招式定義有 `projectile` 時，CombatSystem 在有效判定開始時呼叫 `ProjectileSystem.fire()`（只射一次，
  `action.fired`），不做扇形判定。ProjectileSystem 為純邏輯物件池（160）：每步以線段掃掠敵人圓形（高速不穿透）、
  依沿線距離處理貫穿、`lineOfSight` 撞牆即停。箭矢保存招式快照（SkillSystem 的 action 物件會被重複使用）。
  命中走 `CombatSystem.applyProjectileHit()`，與近戰共用傷害、連擊、無雙能量、Hit Stop、擊殺事件。
- **範圍技延伸**：`def.center`（範圍中心在玩家前方，SkillSystem.areaCenter）與 `def.pulses`（多波判定，每波新的命中 key
  並發 `MUSOU_PULSE`）。騎士資料沒有這兩個欄位，行為不變。`lunge` 可為負值（後躍）、`moveScale` 可逐招設定（邊走邊射）。
- **畫面**：ArcherView 繼承 KnightView（共用節點、合併、剪影、姿勢插值，只換零件與姿勢表 `poses`）；ProjectileView
  以 2 個 InstancedMesh 畫所有箭（箭身 + 光痕）；箭雨的落箭是 ProjectileSystem 的裝飾箭（無判定）。
  弓箭手沒有劍刃拖尾（`trail: false`）。

## ADR-017 第三英雄：死靈法師（中毒、召喚物、幽靈無雙）

- **中毒**：招式定義 `poison: { dps, duration }`。命中時寫入敵人的 `poisonTime / poisonDps`（刷新時間、取較高 dps），
  CombatSystem 每步結算（累積 3 點才扣一次，減少事件數）。毒傷不呼叫 `Enemy.applyHit`，所以**不硬直、不打斷敵人動作**；
  致死那一下才走 `_applyHit`，擊殺數、無雙能量、`ENEMY_KILLED` 與一般擊殺一致。中毒敵人以批次 emissive 綠色脈動表示。
- **召喚物**：骷髏步兵是友軍單位（allies.json `skeletonWarrior`，友軍 EnemyManager + AllyAI），但**不屬於任何部隊**。
  SummonSystem 每步把它們的 `post` 更新到玩家身後的環形站位，AllyAI 便會「跟隨玩家並在 leash 內迎擊」，不需要新的 AI。
  沒有部隊 → BattlefieldManager 的部隊陣亡、士氣、敵兵改目標等邏輯自然不觸發。召喚物擊殺在 `resolveUnitAttack` 計入玩家。
  存在時間到或超過上限（最舊的先消散）時直接進入 DEAD 狀態，走正常的屍體回收流程。
- **蓄力召喚**：招式定義 `summon: {type, count, life, max}`，有效判定開始時召喚一次（`action.fired`），同時保留圓形震開判定。
- **幽靈無雙**：沿用 ADR-016 的 `pulses` 多波範圍判定（中心在玩家身上）；畫面由 NecroEffects 的幽靈 Sprite 池
  （56 隻，跟隨施法者盤旋擴散）負責，與判定無關。毒霧、毒泡、召喚煙共用一個 RGBA Points 系統（420 粒）。
- **模型**：NecromancerView 繼承 KnightView（同 ArcherView 的作法），骷髏法杖沿用 sword 節點並抵銷手臂旋轉保持直立；
  骷髏步兵加入 EnemyModels（RigBuilder），與其他小兵一樣由 UnitBatcher instancing 繪製。

## ADR-018 第二章：章節系統與沙漠怪獸

- **章節登錄表**（`world/levels.js`）：每章 = Layout（純資料）+ 任務（missions.json）+ 環境主題（霧、光、天空）+ 音樂主題 + 介面文字。
  Game 建構時依章節建立場景、碰撞、BattlefieldManager；**換章節 = 存設定後重新載入頁面**（`Game.goToLevel`）。
  比起在執行中拆掉整個場景再重建，重新載入不會漏清任何狀態；「前往下一章」用 sessionStorage 一次性旗標讓重新載入後直接開戰。
- **戰場規則不變，只換資料**：第二章沿用第一章的任務結構（擊退波次 → 守城門 → 佔領兩個據點 → 擊敗將領），
  城門／主堡／據點／友軍指令全部由 Layout 與任務資料描述；戰場事件文字以任務的 `battleEvents` 覆寫 battleEvents.json。
- **場景**：BattlefieldBuilder 依 `layout.theme` 分派。沙漠專屬物件放在 `rendering/DesertProps.js`（巢穴、遺跡石柱、
  平頂山、邊界峭壁、仙人掌、棕櫚、綠洲、巨獸骨骸），城牆沿用要塞產生器（`fortress.style: 'adobe'` 換成沙岩與圓頂）。
- **非人形怪獸沿用 7 個骨架節點**：UnitBatcher（InstancedMesh）與骨架 rig 不需要改，只是每種怪獸對節點的「語意」不同
  （蠕蟲：torso/head = 上下體節、legs = 地表沙丘；蠍：head = 尾巴；蜘蛛：arms = 前肢）。模型定義帶 `kind`，
  EnemyRenderer 依 kind 選擇動畫（人形 / worm / scorpion / spider），倒地時甲殼類翻肚、蠕蟲向後倒。
- **鑽地**（`type.ai.burrow`）：EnemyFSM 在一般狀態機之前處理；鑽地時 `isHittable = false`、不進空間雜湊（友軍與推擠都略過），
  破土前 0.5 秒預警（ENEMY_EMERGE_WARNING），破土時範圍傷害。
- **玩家中毒**：`attack.poison`（毒蠍）與 HazardSystem（巨蛛毒池）都呼叫 `Player.applyPoison`；CombatSystem 結算，毒傷不致死、不硬直。
- **Boss 招式改為可選**：BossAI 只使用 bossMoves 裡有的招式（巨蛛沒有格擋），新增 spit（落點追蹤 70% 前搖後鎖定 → 毒液飛行 → 落地傷害 + 毒池）。
- **修正：玩家碰撞速度**。原本以「碰撞修正後的實際位移」回推速度，若玩家被推出碰撞體（例如被擊退進障礙物），推出距離會變成
  極大的速度（實測 120 m/s，把玩家甩到地圖邊界）。改為只允許減速、不允許加速。
- **深度**：道路有 polygonOffset，貼地的半透明物件（毒池、綠洲水面、落點預警）需要更強的 polygonOffset 才不會被道路蓋住。

## ADR-019 第三章：地獄戰場（萬聖節風格）

- **只加資料與場景模組，不改戰場規則**：InfernalFieldLayout 沿用第一章要塞的幾何（`fortress.style: 'gothic'`），
  據點 style（graveyard / altar / hellgate）交給 `rendering/HellProps.js`。任務沿用同樣的四段結構。
- **場景動畫（animators）**：refs 新增 `animators: ((dt, t) => void)[]`，BattlefieldView 每影格呼叫。岩漿貼圖流動、火焰閃動、
  地獄之門漩渦、蝙蝠盤旋拍翅、鬼火飄浮、南瓜燈閃爍（共用一個材質改顏色）都走這裡；會動的 mesh 標記 `userData.dynamic`
  以免被靜態合併。大量重複物件（南瓜燈本體 + 發光五官、墓碑、枯樹、鐵柵、玄武岩）全部 InstancedMesh。
- **發光的岩漿裂縫**：地面材質加 emissiveMap（黑底橘線），不需要額外光源。
- **小惡魔、南瓜頭騎士是人形**，直接沿用人形動畫與 UnitBatcher；個性靠資料（速度、撲擊距離、逃跑機率、poise、攻擊角度）。
- **火焰 vs 毒**：持續傷害共用同一套機制（`Player.applyPoison(dps, duration, kind)`），kind = 'burn' 時 HUD 生命條變橘、
  數字橘色、提示「著火了」；Boss 的 spit 招式加 `kind: 'fire'` 就換成燃燒南瓜炸彈與火焰池（預警圈、飛行物、地面池的顏色跟著換）。
- **死亡特效**：敵人資料 `deathFx: 'fire' | 'pumpkin'`，CombatFeedback 依此產生火花 / 南瓜碎片。

## ADR-020 第四英雄：王國盾衛（擲盾彈射、盾牌震地）

- **原創造型**：青銅圓盾（青綠琺瑯環 + 八片放射銅楔）、青綠戰袍、鋼甲、銅冠脊開面盔、短鬚、披風；不使用任何既有角色的徽記或配色。
- **ShieldThrowSystem**（`combat/ShieldThrowSystem.js`）：招式資料帶 `ricochet` 時由 CombatSystem 交給它。狀態機 seek → straight → return：
  首擲只鎖定前方 ±60° 內的敵人，之後在 bounceRange 內找最近且未打過的敵人，每名敵人只受擊一次，彈數用完或沒有目標就飛回玩家；
  傷害走 `combat.applyProjectileHit`，事件 SHIELD_THROWN / SHIELD_BOUNCE / SHIELD_CAUGHT 供特效與音效使用。
- **shieldOut 鎖定**：盾牌飛出時 `player.shieldOut = true`，SkillSystem 不會開始連段或蓄力（輸入緩衝保留）；發動無雙、重新開始、換英雄時呼叫 `recall()` 立即收回。
- **VanguardView** 繼承 KnightView：盾牌掛在左臂，攻擊時轉向正面；刀光軌跡取盾緣兩點；盾牌飛出時隱藏手上的盾。
  無雙在 startup 期間覆寫身體高度做拋物線躍起（2.6m），落地瞬間進入擊地姿勢。
- **盾牌震地**沿用 `def.center / def.pulses` 的多波範圍攻擊（MUSOU_PULSE），特效改為向外擴張的衝擊波環 + 塵土；
  不使用其他無雙的光柱，避免遮住躍起動作。

## ADR-021 第四章：櫻華戰國（日本戰國風、櫻花）

- **資料驅動**：`world/SakuraCastleLayout.js`（沿用第一章要塞幾何，`fortress.style: 'japanese'`）＋ missions.json `chapter4`
  ＋ enemies.json（ronin / samurai / roninBoss / samuraiCaptain / shuraWarlord）＋ allies.json（castleRetainer）＋ levels.js 登錄。
- **和式城郭**：BattlefieldBuilder 的 `createSengokuMaterials()`（白壁、黑瓦、石垣）與 `hipRoof()`；japanese 樣式的城牆改為
  石垣 + 白壁 + 瓦簷（不放城垛），塔樓改為兩層隅櫓，主堡改為三層天守（各層共用 keepMat，受攻擊時整座一起閃）。
- **SengokuProps.js**：浪人山寨（竹柵、茅草屋）、武士陣屋 / 修羅本陣（陣幕、幟旗、太鼓、篝火、金屏風）、火見櫓、
  鳥居（柱距依所在道路寬度自動計算）、石燈籠、錦鯉池（障礙物，錦鯉會游）、竹林、櫻花樹（InstancedMesh + instanceColor 粉色變化）。
- **飄落花瓣**：一個 `THREE.Points`（2600 點）由 animator 每影格更新位置，六成繞著櫻花樹落下、四成隨風飄過整個戰場。
  相機是正交投影，所以點大小用像素（`sizeAttenuation: false`）。
- **敵人**：浪人與武士是人形，沿用人形動畫與 UnitBatcher；Boss 沿用 Boss.js 的招式框架（沒有 spit，居合突進用 dash 參數表現）。
  死亡特效 `deathFx: 'sakura'`。配樂新增 `sengoku` 主題（D 都節音階）。

## ADR-022 掉落道具（回復藥 / 大回復藥 / 戰意之酒）

- **資料**：`data/items.json`（種類、掉落機率、拾取半徑 / 吸附 / 存在時間 / 上限）。
- **ItemSystem**（`combat/ItemSystem.js`）：訂閱 ENEMY_KILLED（任何來源的擊殺，含友軍與召喚物）與 BOSS_PHASE_CHANGED 決定掉落；
  固定步長 update 裡處理吸附、拾取、消失與戰意之酒倒數。事件 ITEM_DROPPED / ITEM_PICKED / ITEM_EXPIRED / ATTACK_BUFF_ENDED。
  大將（role = general）倒下時不掉落（任務已結束）。可注入 random 方便測試。
- **攻擊力倍率**：`player.attackMult` 只在 `CombatSystem._applyHit` 一處乘上（所有玩家傷害都經過這裡），毒霧則乘在施加的 dps 上；
  召喚物（骷髏步兵）的傷害不受影響。revive / restart / 換英雄時重置。
- **ItemView**：表現層（模型、地面光環、光柱、彈出 / 浮動 / 閃爍、玩家腳下的增益光環）；HUD.setAttackBuff 顯示剩餘秒數；
  CombatFeedback 負責拾取音效、綠色回復數字與提示文字。

## 已知限制 / 待辦
- 地形是平面；山丘只是裝飾 + 圓形碰撞（不能爬）。
- 音樂與音效皆為程序化合成，非錄音素材；音色較單純。
- 沒有正式美術 GLB 檔：管線已完成並以測試模型驗證，但專案內仍使用程序化騎士。敵兵仍為程序化 + Instancing（尚不支援 GLB 敵兵）。
- `TrainingEncounter` 已不再使用（Phase 4 起由 BattlefieldManager 取代），保留作訓練模式參考。
- 沒有導航網格：玩家躲進要塞內時，城牆外的敵兵只會走到最後目擊點附近（靠障礙物迴避繞行，複雜地形可能卡住）。
- draw call 已降至約 150；實機 FPS 未在真實 GPU 上量測（測試環境為軟體渲染），請以 F3 面板確認。
- 閃避（Space）尚未實作；目前只能靠走位離開紅色預警範圍。
