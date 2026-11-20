# Closed-Loop Discovery（復刻 atsmatrix「CLOSED-LOOP DISCOVERY」Reels 的即時網頁版）

純前端，不用 build。three.js 與字體走 CDN，所以要連網。

```bash
cd /Users/kyc/PythonProject/interactiveSystem/Closed_Loop_Discovery
python3 -m http.server 8090
# 開 http://localhost:8090
```

直接雙擊 index.html 不行（ES module 不能用 file://），一定要用 http 伺服器。

## 檔案

- `index.html` 版面骨架：頂欄、六張階段卡、3D 視窗、底部三個圖表、跑馬燈。
- `style.css` 配色、字體、1206×1500 固定舞台（4:5）再等比縮放到視窗。
- `scene.js` three.js：程序化生成的分枝管、刺球、珠鏈、球團，加 bloom 和景深霧，右下 LENS 是同一場景的第二台相機。
- `app.js` 30 秒時間軸：切分頁、亮階段卡、換 3D 場景、彈標註卡、跑圖表和計數器。

## 調整

- 時間軸在 `app.js` 的 `TIMELINE`，每一格有 `t`（秒）、`scene`（對應 `scene.js` 的 `SCENES` 索引）、`card`（標註卡內容）。
- 3D 形體在 `scene.js` 的 `SCENES`，用 `makeBranchForm / makeSpiky / makeBeads / makeCluster / makeField` 組合，顏色直接改 hex。
- 配色在 `style.css` 的 `:root`。
