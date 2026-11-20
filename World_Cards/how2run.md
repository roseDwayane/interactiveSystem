# World Cards（NEXUS World 模式：全像卡片輪播）

透視網格地板的 3D 場景，中央一排玻璃卡片輪播。聚焦卡片有橘色四角括號與光暈，其餘變暗退後；
切換時卡片拖出殘影（文字疊影），一道光柱由上而下掃過新聚焦的卡片。

## 執行

```bash
cd /Users/kyc/PythonProject/interactiveSystem/World_Cards
python3 -m http.server 8082
# 開 http://localhost:8082
```

模組與字型從 CDN 載入（three@0.160.0，與其他資料夾相同），不用安裝任何套件。

## 操作

| 動作 | 效果 |
|---|---|
| `←` `→` 或 `A` `D` | 上一張／下一張 |
| 滾輪（橫向或縱向）、拖曳滑過 | 切換卡片 |
| 點兩側的卡片 | 直接聚焦那張 |
| `1`–`8` | 跳到第 n 張 |
| 移動滑鼠 | 相機微視差 |

## 檔案

| 檔案 | 內容 |
|---|---|
| `cards.js` | 卡片資料陣列 `CARDS`（編號、狀態、PHASE、圖示、標題、摘要、telemetry 數列、兩個數字、底部 chip）、inline SVG 圖示、`sparkline()` 折線圖產生器、`cardHTML()` 模板。改內容或加卡片只動這裡。 |
| `index.html` | 三層畫面：WebGL（地板網格 shader、星塵、光柱 shader、聚焦光暈、UnrealBloom）、CSS3D（HTML 卡片放進同一台相機的 3D 空間）、HUD（左上標題、右上時鐘、底部 chips 與提示、左下 SYSTEM LOG）。 |

## 原理

- **卡片在 3D 裡**：用 three.js 的 `CSS3DRenderer`，每張卡片是一個 320×470 px 的 `div`，縮放 0.0075 放進世界座標，與 WebGL 共用同一台 `camera`，所以透視、旋轉、退後都一致。
- **排列**：以聚焦索引為中心，第 d 張放在 `x = d·SPACING`、`z = -|d|·RECEDE`、`rotation.y = -d·TURN`，形成弧形；透明度與縮放隨 |d| 遞減，超過 `VISIBLE` 張就隱藏。
- **切換動畫**：每張卡片有「目標」與「目前」兩組位置，每幀用指數衰減（`EASE_MAIN`）追上目標。
- **殘影**：每張卡片另有一份 DOM 複製品（`.ghost`，只留線條與文字），用更慢的速度（`EASE_GHOST`）追同一個目標；透明度等於它和本體的距離，所以移動時拖出疊影、停下後自動消失。這就是影片裡 SYSTEMYSTEM 的效果。
- **光柱**：一片直立的加色混合平面，shader 裡有常駐的細微光束，切換時 `uSweep` 從 0 跑到 1，一條暖色亮帶由上往下掃過。
- **地板**：一片 80×80 平面，shader 用 `fwidth` 畫抗鋸齒格線，依距離淡出，並在聚焦卡片正下方疊一個藍橘光暈，`uFocus` 跟著卡片 x 移動。

## 調整

- 卡片間距／弧度／退後距離：`index.html` 開頭的 `SPACING`、`TURN`、`RECEDE`。
- 殘影拖多長：`EASE_GHOST` 越小拖越長；本體速度是 `EASE_MAIN`。
- 光柱掃描速度：`frame()` 裡 `sweepT += dt * 1.35`。
- 泛光強度：`new UnrealBloomPass(…, strength 0.55, radius 0.5, threshold 0.55)`。
- 卡片尺寸：改 CSS `.card` 的 `width/height` 後同步 `CARD_PX`。

## 已知限制

- 卡片**不能用 `backdrop-filter`**：在 CSS3D 的 `matrix3d` 變換下 Chromium 會把整張卡片渲染成一團模糊，玻璃感改用半透明漸層與內陰影。殘影也不能用 `mix-blend-mode`，同樣會讓整個 CSS3D 層糊掉。
- WebGL 層永遠在 CSS 卡片之下，所以光柱是「透過」卡片的半透明背景看到，不會蓋在文字上。

## 下一步

- 接 `../Head_Hand_Tracking/tracker.js`：偵測食指 x 在 300 ms 內的位移當作揮動，呼叫 `focus(focused ± 1)`。
- 接語音：意圖解析出卡片名稱後呼叫 `focus(index)`，並往 `log()` 丟 `COGNITION QUERY`。
