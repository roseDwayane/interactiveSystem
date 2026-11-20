# Head & Hand Tracking（MediaPipe）

用瀏覽器端的 MediaPipe 抓**頭部位置／轉向**和**手部捏合手勢**，不用裝任何套件，模型從 CDN 載入。
這個資料夾是獨立的實驗場，之後再把輸出接到 `Humanoid_Particle_Shader`。

## 執行

```bash
cd /Users/kyc/PythonProject/interactiveSystem/Head_Hand_Tracking
python3 -m http.server 8081
# 開 http://localhost:8081 ，按「開啟鏡頭」或鍵盤 C
```

鏡頭只能在 `http://localhost` 或 `https://` 用。第一次載入要抓 wasm 與兩個模型（約 10 MB），之後瀏覽器會快取。

## 操作

| 動作 | 效果 |
|---|---|
| 身體左右／上下移動 | 相機跟著偏移但一直看著原點 → 視差，畫面有深度 |
| 靠近／遠離鏡頭 | 相機拉近／拉遠 |
| 頭的位置 | 3D 頭會轉向你 |
| 單手拇指＋食指**捏住拖曳** | 旋轉 3D 頭 |
| **雙手都捏住**、拉開或靠近 | 縮放 3D 頭 |
| **捏一下就放**（< 0.3 秒） | 選取游標指到的物件（變橘色），再捏一次取消 |

右下角是鏡頭預覽加骨架：藍色手骨架代表沒捏、橘色代表捏住。右上角 HUD 顯示 FPS、臉的 x/y/z 與 yaw/pitch、每隻手的捏合強度。

## 檔案

| 檔案 | 內容 |
|---|---|
| `tracker.js` | MediaPipe Face Landmarker + Hand Landmarker 封裝。輸出一個 `state` 物件：`face.{x,y,z,yaw,pitch,roll}`、`hands[].{label,pinch,index}`，座標已鏡像並正規化到 -1..1，並做了平滑。檔案開頭有完整欄位說明。 |
| `gestures.js` | 讀 `state.hands`，產生 `onRotate` / `onZoom` / `onSelect` 事件與 `cursor`。捏合有遲滯，快速捏放判定為點擊。 |
| `index.html` | three.js 示範場景：占位用的 3D 頭、浮動方塊、地板網格；把上面兩個模組接起來。 |

## 之後怎麼接到 Humanoid_Particle_Shader

`Humanoid_Particle_Shader/index.html` 現在用滑鼠位置 `mx, my` 轉動人頭（第 501 行附近），只要把它換成追蹤器的輸出：

```js
import { createTracker } from '../Head_Hand_Tracking/tracker.js';
import { createGestures } from '../Head_Hand_Tracking/gestures.js';

const tracker = await createTracker({});     // 不給 video 也可以，它會自己建一個隱藏的
await tracker.start();
const g = createGestures({
  onRotate: ({ dx, dy }) => { extraYaw += dx * 3; extraPitch -= dy * 3; },
  onZoom:   ({ scale }) => { groupScale = baseScale * scale; },
  onSelect: () => setTarget(!target),        // 捏一下 = 切換光球 / 人形
});

// 在 frame() 裡：
g.update(tracker.state);
if (tracker.state.face.present) { mx = tracker.state.face.x; my = -tracker.state.face.y; }  // 原本 my 是向下為正
group.rotation.y += (mx * 0.4 + idle + extraYaw - group.rotation.y) * 0.05;
```

視差則是把 `camera.position.x/y` 加上 `face.x * k`、`face.y * k` 後 `camera.lookAt(0, 0.05, 0)`，跟 `index.html` 裡 `frame()` 的做法一樣。
兩個 CDN 版本都是 three@0.160.0，可以直接共用。

## 調整

- 捏合太敏感／太遲鈍：改 `tracker.js` 的 `PINCH_ON` / `PINCH_OFF`。
- 左右手標籤相反：改 `tracker.js` 的 `SWAP_HANDEDNESS`。
- 抖動：調 `createTracker({ smoothing })`（預設 0.35，越大越穩但越慢）。
- 點擊判定：`gestures.js` 的 `TAP_MAX_MS` / `TAP_MAX_MOVE`。
- 只要臉不要手（省效能）：`createTracker({ hands: false })`。
