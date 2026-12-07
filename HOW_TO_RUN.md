# NEXUS · 一套可操作的互動系統

三個視覺模式疊在同一個網頁上，底下是一條從頭到尾不中斷的 PersonaPlex 全雙工語音對話：

| 模式 | 畫面 | 用途 | 原始實驗場 |
|---|---|---|---|
| **Embodied** | 粒子人形 | 身份確認（聲紋）、快速問答 | `Humanoid_Particle_Shader` |
| **World** | 全像卡片輪播 | 選擇要進行的工作（9 張卡） | `World_Cards` |
| **Assistant** | 平面儀表板 | 該工作的詳細資訊（Closed-Loop Discovery 示範；HYPERSCANNING 卡是 EyeGaze-Multimodal 的融合回放，橫式，每一格都能點開詳細頁；SYSTEM 卡是 NEXUS 本機狀態） | `Closed_Loop_Discovery` · `tools/pack_hyperscan.py` · `tools/pack_hyperscan_details.mjs` |

輸入來源四條，都匯進同一個「意圖」通道，由外殼依目前模式決定意義：

1. **語音指令**：瀏覽器 Web Speech API 聽使用者（中英文都可，Chrome / Safari）。**整句話必須就是一個指令**，前面可以加「請」「幫我」或 please；句子裡只是提到「工作」「天氣」這類字，不會切換畫面。只有說「暫停」或 pause 才會暫停。
2. **模型的確認句**：PersonaPlex 被提示在切換時說固定句子（“Entering world mode.” / “Opening Projects.” / “Going back.” / “Returning home.”），逐字稿一出現就切換。
3. **頭部／手勢**：MediaPipe（`Head_Hand_Tracking` 的移植）：頭部視差、捏合拖曳、揮手、捏一下、雙手拉開／靠近。
4. **鍵盤／輸入框**：`1` 待機、`2` World、`3`（在 World 中）打開聚焦的卡、`← →`、`Enter`、`Esc`、`P`、`G`、`C`、`M`、`/`、`H`。

## 啟動

```bash
./nexus.sh build                                   # 第一次，或改過 personaplex/client 之後
./nexus.sh local -q 8                              # 本機 MLX 跑模型（M4 Pro 48 GB 可）+ 聲紋辨識
./nexus.sh remote https://personaplex.fixcollege.xyz 你的KEY   # 或：接遠端 PersonaPlex + 聲紋辨識
./nexus.sh ui                                      # 只看畫面（沒有語音後端）
# 開 http://localhost:8998 → 按 START
```

`local` 與 `remote` 現在都會做聲紋辨識（`--no-speaker-id` 關掉，`--speaker-threshold 0.4` 調嚴）。
聲紋登錄仍在首頁 **Speakers** 面板（錄 12 秒），登錄檔在 `personaplex/personaplex_mlx/speakers.json`。

## 一次完整的流程

1. **START**：要麥克風；勾選的話同時開鏡頭（MediaPipe 由 CDN 載入，第一次約 10 MB）與語音指令。
   人形組合完成後，NEXUS 用首頁選的提示詞開口。預設的「gate」會打招呼、請你說名字；如果這時已經是訪客（見第 2 點），就改用訪客提示詞。
2. **身份確認**：按 START 後講幾句話，relay／server 的 ECAPA-TDNN 在**同一次對話中**連續兩次認出同一人（分數門檻由服務的 `--speaker-threshold` 決定，預設 0.35）→
   HUD 顯示 `ID · SAM ✓ 0.62`、記錄 `IDENTITY LOCKED`，並**自動以該人的 operator 人設重新連線**（人形散開再組合，模型會叫你的名字）。
   **START 前不會自動成為訪客**，所以可以先登錄聲紋再按 START，不必重新載入頁面。START 後：
   - **服務已就緒，但沒有登錄任何聲紋**：立刻以訪客進入。
   - **沒有聲紋服務**：等 6 秒後以訪客進入。
   - 隨時可以說「訪客模式」或按 `G`。身份確定後，重新載入頁面前不會再改變。

   不論自動或手動成為訪客，**只有預設的 gate 提示詞會換成訪客提示詞，自訂的提示詞會保留**。START 前只更換提示詞；START 後，提示詞改變時才會重新連線。
   **如果在對話結束後（例如按下 Disconnect，或畫面已顯示 New Conversation）才自動成為訪客，不會開始新的對話，也不會再送出麥克風聲音。** 如果還在連線，會等對話開啟後才改用訪客提示詞。
   已知限制：如果在對話開著或連線中時自動成為訪客，而對話剛好在幾毫秒內結束（按下 Disconnect，或伺服器關閉），新的對話仍可能開始。
   未確認身份前，進入 World 的指令會被擋下（`GATE · IDENTITY REQUIRED`）。
3. **進入 World**：說「進入工作模式」「開始工作」“let's work” / 揮手 / 捏一下 / `2`。
   模型若回 “Entering world mode.” 也會切換。
4. **選卡**：揮手或 `← →` 或捏合拖曳切換；說「打開專案」“open markets” 直接跳到那張並打開；捏一下 / `Enter` 打開聚焦的卡。
   打開時卡片朝相機放大，接著切到 Assistant。
5. **Assistant**：儀表板標題換成該卡（PLATE · PROJECTS 等）。打開 **SYSTEM** 會顯示 NEXUS 本機狀態：模式、鏡頭、語音辨識和語音連線，每秒更新；「暫停」停止更新，「繼續」立即重新讀取，「下一步／上一步」切換選取的項目；讀不到狀態時會顯示「資料無法使用」，仍可按 Esc 返回。其他 7 張卡使用同一個 Closed-Loop Discovery 示範畫面（內容是示範資料，不是該卡的真實資料）。打開 **HYPERSCANNING** 則是橫式的 EyeGaze-Multimodal 融合回放（240 個時間窗、30 秒一圈），「下一步／上一步」跳到下一個事件（融合救回單一模態的錯誤，或互動階段切換）。說「暫停／繼續／下一步／上一步」、捏一下暫停、揮手切換階段、雙手靠近或說「返回」回 World。

   **HYPERSCANNING 的詳細頁**：畫面上的 14 格（頂列的階段色帶和準確率、六個步驟、四個面板、中央的 3D 視圖、α 時間軸）都可以用滑鼠點開，或用 Tab 選取後按 Enter。
   - 也可以**說出格子的名稱**（整句就是名稱，前面可以加「打開」「顯示」「看一下」或 open、show）：「時間軸」「準確率」「階段」「第三步」「步驟五」「步驟3」「面板二」「腦波編碼器」「事件」「這個視窗」，或 timeline、accuracy、step 3、step three、panel 2、eeg encoder、event log、this window。只說「EEG」「注視」「融合」是打開 HYPERSCANNING 卡，不是打開某一格。名稱只在 Assistant 有用；再說一次開著的那一格，頁面維持開著。用說的或手勢打開時，鍵盤焦點不會移進頁面。
   - **手勢**：游標在某一格上時捏一下放開，打開那一格；詳細頁開著時，在 ✕ 或頁面外捏一下會關閉它（和滑鼠一樣）；其他地方捏一下仍是暫停／繼續。用的是開始捏合的位置。
   - 打開時重播會暫停，關閉後回到原本的狀態（原本在播放就繼續，原本暫停就維持暫停；開著時自己按過 P，就維持你按的狀態）。
   - 關閉：點 ✕、點頁面外，或按 Esc。**有詳細頁開著時，Esc（和「返回」）只關閉詳細頁，再按一次才回 World。**
   - 有詳細頁開著時，← →（和「下一步／上一步」）換到相鄰那一格的詳細頁。
   - 「事件清單」和「α 時間軸」的詳細頁裡，點一個事件或曲線上的一點，會關閉頁面並跳到那個時間窗。
   - 每個區塊下方都標明資料來源：`SYNTH` 是合成的重播，`REAL` 是真實結果，並寫出是哪一次執行、幾筆樣本、如何切分。
   - **重播**：有真實軌跡（`hyperscan_real.*`，見「調整」）時播放它，否則播放合成軌跡。真實軌跡是訓練好的模型在一對受試者的驗證 trial 上的逐窗結果，32 個頻道；頂列的 SOURCE 會寫 `REAL · PAIR <編號> · N <時間窗數>`，頂列的準確率就是這些時間窗的準確率。面板 I 顯示模型實際的兩張輸入影像（一個 trial 一張，它的時間窗共用）；3D 視圖的電極位置是標準 10-20 位置，左側只列出這個時間窗相關最強的 8 個頻道。
   - 真實結果來自另一個檔案（見「調整」的說明）。沒有那個檔案時，詳細頁仍可打開，需要它的區塊會顯示 `DETAIL DATA MISSING`。
   - **II · EEG ENCODER 頁的最後是 pseudo-dyad 檢查**：把驗證樣本的 player B 換成另一對、同一狀態的 player B（從沒一起玩過）再給 EEG 模型，看準確率會不會下降；也列出依 pair 切分的另一個模型、從特徵認出是哪一對的探針、每個同步指標拿掉後的變化，以及模型之前的原始同步真假比較。每一塊都寫明是哪個模型、哪種切分、幾筆樣本；5 個 seed 全部列出。依 pair 切分那次的樣本數檔案裡沒有寫，頁面上的數字是由準確率反推的最小樣本數，標成 `FROM THE ACCURACIES`。
   - 要先按 START，否則首頁的設定卡片會蓋住儀表板中央。
6. **回到待機**：說「回到待機」“home” 或 `1`。對話全程沒有中斷，你隨時可以問它問題。

右上角 `/` 輸入框可以直接打指令（沒有麥克風時測試用），`H` 顯示完整操作說明。

## 程式位置（整合層）

| 檔案 | 內容 |
|---|---|
| `nexus.sh` | 啟動器：build / local / remote / ui；檢查：check / e2e |
| `personaplex/client/src/nexus/NexusShell.tsx` | 外殼：把畫面、輸入和下面的模組接起來；處理語音文字與模型的確認句 |
| `personaplex/client/src/nexus/modeRules.ts`、`navigation.ts` | 指令在每個模式的意義（只做決定）；依決定操作畫面、儲存狀態和寫入紀錄，包括 350／650 ms 延遲 |
| `personaplex/client/src/nexus/identityRules.ts`、`identityGate.ts` | 身份規則（哪些結果算數、要連續認出幾次）；處理聲紋結果、等待聲紋服務和重新連線 |
| `personaplex/client/src/nexus/keyboard.ts` | 每個按鍵的功能 |
| `personaplex/client/src/nexus/voiceSession.ts` | 設定提示詞並重新連線；由 `Queue.tsx` 登記語音連線 |
| `personaplex/client/src/nexus/ports.ts` | 內層使用的介面，外層負責提供；`testing/fakePorts.ts` 是測試用的替身 |
| `personaplex/client/src/nexus/systemStatus.ts` | SYSTEM 儀表板讀取的 NEXUS 本機狀態（模式、鏡頭、語音辨識、語音連線）；`app.tsx` 把它交給 `NexusShell` |
| `personaplex/client/src/nexus/intents.ts` | 中英文指令 → 意圖；模型確認句的嚴格比對（卡片別名在 `cardCatalog.ts`） |
| `personaplex/client/src/nexus/speech.ts` | Web Speech API 封裝（自動重啟、離線退避） |
| `personaplex/client/src/nexus/transcript.ts` | 把模型逐字稿拼成句子；回音偵測（丟掉 ASR 聽到的模型自己的聲音） |
| `personaplex/client/src/nexus/prompts.ts`、`promptPolicy.ts` | gate / guest / operator(name) 三段提示詞；訪客要使用哪一段 |
| `personaplex/client/src/nexus/bus.ts` | 共享狀態 + 意圖通道，不需要瀏覽器就能載入。`app.tsx` 設定初始語言和 `window.__nexus`（可在 devtools 看） |
| `personaplex/client/src/nexus/NexusHUD.tsx`、`nexus.css` | 頂欄、提示、系統紀錄、鏡頭預覽、手勢游標、說明 |
| `personaplex/client/src/tracking/` | `tracker.ts`（MediaPipe）、`gestures.ts`、`controller.ts`（手勢 → 各模式動作、揮手偵測） |
| `personaplex/client/src/world/` | World 移植：`world.ts`（含 open 動畫、頭部視差）、`cardCatalog.ts`（卡片目錄：資料與別名）、`cards.ts`（圖示與 HTML）、`world.css` |
| `personaplex/client/src/dashboard/` | Assistant 移植：`types.ts`（儀表板共用介面與 SYSTEM 狀態介面）、`registry.ts`（卡片的儀表板種類 → 儀表板）、`dashboard.ts`（Closed-Loop Discovery 示範：pause / next / prev / setHeader）、`system/`（SYSTEM 儀表板）、`scene.ts`、`dashboard.css` |
| `personaplex/personaplex_mlx/speaker_service.py` | 聲紋服務（從 remote_proxy 抽出），`server.py` 與 `remote_proxy.py` 共用 |
| `personaplex/client/eslint-layers.js` | 分層規則：內層不得 import 外層，也不得使用瀏覽器功能 |
| `personaplex/client/e2e/`、`personaplex/client/tests/` | 瀏覽器測試（Playwright）；檢查原始碼的 Vitest 測試（分層規則、檔案位置、卡片目錄與儀表板、說明中的指令、模式記錄） |
| `personaplex/personaplex_mlx/tests/` | 聲紋服務的測試（pytest，使用假模型） |

原本三個獨立資料夾（`World_Cards`、`Closed_Loop_Discovery`、`Head_Hand_Tracking`）保留不動，仍可各自 `python3 -m http.server` 單獨看。

## 檢查

修改程式後執行：

```bash
./nexus.sh check              # 型別檢查、lint、Vitest、pytest；最後一行必須是 check: 4/4 passed
./nexus.sh e2e                # 重新建置並執行所有瀏覽器測試；最後一行必須是 e2e: passed
./nexus.sh e2e navigation     # 只跑部分測試；就算全部通過，也不算完整通過（exit code 是 2）
```

- `check` 某一項失敗時，仍會執行其他項目。只要有一項失敗或缺少工具，整體就算失敗。
- `e2e` 每次都從目前的原始碼建置，不會使用或修改 `client/dist`，也不讀取 `.env.local`。後面只能加測試檔名，不能加其他參數。測試使用 8997、8996 和 8995 埠（正式頁面、記錄頁、SYSTEM 記錄頁）；任一個已被占用就會失敗。記錄頁（`e2e/harness/`）用替身取代首頁、World 和儀表板；SYSTEM 記錄頁（`e2e/harness/system/`）只取代首頁和 World，並提供讀不到或讀到錯誤資料的狀態，只供測試使用。
- 完整的 `e2e` 約需 13 分鐘。**期間不要讓電腦睡眠（包括闔上螢幕），也不要同時執行語音模型或其他瀏覽器測試**，否則可能逾時。如果期間睡眠過，結果不算數，請重新執行。
- `e2e/fixtures/` 是重構前記錄的行為，測試只會比對。**`modeMapping.json` 是設計出來的對照資料，不是記錄。** 只有修正行為時，才能更新受影響的預期值。`e2e/record/` 的錄製程式只適用於重構前的版本，現在會拒絕執行。
- 兩個指令都**不會自動安裝工具**，也不會使用真實的麥克風、鏡頭、模型或聲紋。測試前後會比較 `speakers.json` 的大小和修改時間，有變動就算失敗。
- `e2e` 會阻擋對外連線，包括 Google Fonts，因此測試畫面會使用替代字型。
- **已確認、尚未修正的問題**會標成「預期失敗」，不會讓檢查失敗。**目前兩份清單都是空的**，所以沒有預期失敗的測試；以下說明之後需要時的做法：
  - `e2e` 會在 `e2e/repro/` 的測試前顯示 ✘，但仍計入 `passed`。最後的 `Known bugs still present in the tests that ran` 會列出這次確認過的編號。
  - pytest 顯示為 `x` 和 `xfailed`。
  - 修好後要移除標記，並從清單刪除編號；只要標記還在，檢查就會失敗。清單在 `e2e/support/strictReporter.ts` 和 `personaplex_mlx/tests/conftest.py`。不在清單中的測試不能標成預期失敗；所有測試都不能跳過或重試。
- 在六個 NEXUS 目錄新增檔案時，也要在 `client/eslint-layers.js` 登記它屬於哪一層，否則 `check` 會失敗。
- HYPERSCANNING 詳細頁的測試**從不使用真實結果**：瀏覽器測試會自己回答 `/data/hyperscan_details.json` 的請求，內容是自製的假資料 `e2e/fixtures/hyperscan_details.json`（30 筆樣本、3 個頻道）。這個檔案由 `tools/fake_hyperscan_analysis.mjs` 產生的假資料夾打包而成；改了打包程式或假資料後要重新產生，否則 `check` 會指出兩者不一致：
  ```bash
  node tools/fake_hyperscan_analysis.mjs /tmp/fake-analysis
  node tools/pack_hyperscan_details.mjs --analysis /tmp/fake-analysis --quoted /tmp/fake-analysis/quoted.json --out personaplex/client/e2e/fixtures
  ```
- 自動測試不能代替真人語音、鏡頭和真實模型的測試。

第一次使用時，先安裝測試工具。這些檢查只在 Node 24.13.0 測試過；`client/.nvmrc` 指定的 20.12.2 **太舊，不符合 lint 工具的版本要求**：

```bash
cd personaplex/client && npm ci && ./node_modules/.bin/playwright install chromium
cd ../personaplex_mlx && uv pip install --python ../.venv-mlx/bin/python -r requirements-dev.txt
```

## 調整

- 指令詞：`intents.ts` 的 `R`（使用者，整句比對）、`MODEL`（模型確認句）；卡片別名在 `world/cardCatalog.ts` 每張卡的 `aliases`。
- 手勢靈敏度：`tracking/controller.ts` 的 `SWIPE_DIST`、`DRAG_STEP`、`ZOOM_IN/OUT`；捏合門檻在 `tracker.ts` 的 `PINCH_ON/OFF`。
- 身份門檻：啟動服務時用 `--speaker-threshold` 設定，預設 0.35；**網頁沒有另外的門檻**。需要連續認出幾次：`identityRules.ts` 的 `VERIFY_HITS`；等待聲紋服務的時間：`identityGate.ts` 的 `SPEAKER_WAIT_MS`。
- 打開卡片的延遲：`navigation.ts` 的 `OPEN_AFTER_FOCUS_MS`、`OPEN_ON_ARRIVAL_MS`。
- 語音指令語言：頂欄下拉（zh-TW / en-US / ja-JP）。
- 卡片對應的儀表板標題：`world/cardCatalog.ts` 每張卡的 `dash`。
- **新增一張卡**：卡片只在 `world/cardCatalog.ts` 定義一次，World、語音指令和模型提示詞的卡片名稱與數量都會跟著改變。規則：`title` 是一個全大寫英文字；`aliases` 是使用者可以說的名稱，必須包含 `title` 的小寫（模型說 “Opening <卡名>.” 時才找得到），只能用小寫英文、數字、中文和單一空白，也不能和其他卡重複（只差空白也算重複）；`dash.kind` 必須是已登錄的儀表板（`loop`、`hyperscan` 或 `system`，沒寫就是 `loop`）；`icon` 要在 `world/cards.ts` 的 `ICONS` 中；別名不能和指令相同（例如 `home`、`next`、`工作`），否則卡片會先比對，指令就會失效。違反這些規則時，`./nexus.sh check` 會失敗並列出卡片與欄位或別名。**另外，有些測試刻意固定目前的 9 張卡、66 個別名、三種提示詞和卡片記錄，新增卡片時要一起更新它們**（`check` 會列出是哪些測試）。新的儀表板種類要在 `dashboard/DashboardView.tsx` 登錄。
- **產生並播放 HYPERSCANNING 的真實重播**（需要模型權重和原始資料，所以在實驗室的機器上執行）：
  ```bash
  # 在有權重與資料的機器上，於 EyeGaze-Multimodal 專案根目錄
  python 7_Analysis/video/dump_fusion_trace.py --source real --image_base_path <gaze 影像資料夾>
  # 把 7_Analysis/video/trace_real.npz 複製回來，然後在這個 repo：
  personaplex/.venv-mlx/bin/python tools/pack_hyperscan.py --trace <trace_real.npz>
  ./nexus.sh build
  ```
  - `dump_fusion_trace.py` 使用和分析程式相同的驗證集切分，並和 `7_Analysis/raw_result/fuzzy_fusion/` 的 `predictions.csv` 與融合參數逐筆核對，不一致就不寫出。選哪一對受試者的規則寫在程式裡，也寫進軌跡（預設是驗證 trial 最多的那一對；可用 `--pair` 指定）。輸出是 `trace_real.npz`，不覆蓋影片用的 `trace.npz`。
  - 打包出來的 `public/data/hyperscan_real.json` 和 `.bin` 是真實資料，**git 會忽略它們，請不要提交，也不要發佈在這台機器上建置的 `client/dist`**。刪掉這兩個檔案，就回到合成重播。
  - 電極位置在 `tools/eeg_positions_32.json`（MNE 的 standard_1020，頻道順序和 EEGseg CSV 相同）。
- **更新 HYPERSCANNING 詳細頁的真實結果**：
  ```bash
  node tools/pack_hyperscan_details.mjs          # 預設讀取這個 repo 旁邊的 ../EyeGaze-Multimodal/7_Analysis
  node tools/pack_hyperscan_details.mjs --analysis <7_Analysis 資料夾>
  ./nexus.sh build                                # 重新建置後才會出現在 http://localhost:8998
  ```
  - 輸出是 `personaplex/client/public/data/hyperscan_details.json`。**這個檔案是真實實驗結果，git 會忽略它，請不要提交，也不要發佈在這台機器上建置的 `client/dist`**（建置時會把它複製進去）。
  - 任何來源檔案、欄位或核對不符時，打包程式不會寫出任何東西，並指出是哪個檔案的哪個欄位。它也會核對畫面上引用的數字（`src/dashboard/hyperscan/quoted.json`）。
  - 它從不讀取 `7_Analysis/outputs/`。
  - pseudo-dyad 的結果在 `7_Analysis/results/pseudo_dyad/`（`p2_*`、`identity_probe_summary.json`、`ibs_measure_*.json`、`ibs_real_vs_pseudo.csv`、`diagnostic_reductions.csv`），缺任何一個就不會寫出。在這之前打包的檔案仍可使用，EEG 頁的最後會提示重新打包。
  - 新增一格的詳細頁內容：在 `dashboard/hyperscan/` 寫一個 view（參考 `fusionViews.ts`），登記在 `pages.ts`；需要新的結果時，在打包程式加一節，並在 `details.ts` 加上型別。每個區塊都要用 `realSource` 或 `synthSource` 標明來源。
- **TESTCARD 演練**：`e2e/drills/testcard.drill.ts` 只能在暫存副本中執行，用法寫在檔案開頭；`check` 和 `e2e` 不會執行它。

## 已知限制

- **同時只能有一個對話。** 聲紋服務會把所有對話的聲音放在一起辨識，也無法分辨結果屬於哪個瀏覽器。**多人同時使用，或同時開啟多個分頁進行對話時，可能混淆身份**。`conversationId` 和 `seq` 只能防止在同一個對話中重複計算，不能解決這個問題。這項風險尚未用真實語音重現。
- 語音指令用的是瀏覽器內建辨識（Chrome 會送到 Google），離線時會自動關閉並在 HUD 顯示 `ASR ERROR`；此時仍可靠模型確認句、手勢與鍵盤操作。
- PersonaPlex 的人設在連線時固定，所以身份確認後是「重新連線」換人設，約 5 秒的散開／重組動畫，對話脈絡會重置。
- Assistant 的儀表板：SYSTEM 和 HYPERSCANNING 有自己的儀表板，其他 7 張卡共用 Closed-Loop Discovery 示範，只有標題換。要讓一張卡有自己的儀表板：在 `dashboard/` 寫一個建立函式，在 `DashboardView.tsx` 登錄一個新的種類，再把該卡的 `dash.kind` 改成它。儀表板需要讀取 NEXUS 狀態時，請透過建立時傳入的介面（見 `dashboard/types.ts` 的 `DashboardDeps`），不要直接讀取 `nexusBus` 或 `visualBus`；lint 對 `dashboard/system/` 和 `dashboard/hyperscan/` 強制這條規則（後者只多允許讀取頭部姿態 `nexus/pose`），新的儀表板資料夾要在 `client/eslint-layers.js` 的 `MODULES` 加上同樣的規則。
- HYPERSCANNING 的重播是一對受試者的時間窗（真實軌跡）或合成軌跡；詳細頁的真實結果是全部驗證樣本的彙總，兩者不是同一批資料，頁面上分開標示；每個區塊都寫明它來自哪一次執行、幾筆樣本、如何切分。真實軌跡的 α 變化比合成的小很多，這是模型實際的行為。
- 測試從不播放真實軌跡：`./nexus.sh e2e` 建置後會刪掉 `hyperscan_real.*` 和 `hyperscan_details.json`，需要真實軌跡的測試會播放自製的假資料 `e2e/fixtures/hyperscan_real.{json,bin}`（由 `tools/fake_hyperscan_trace.py` 產生、`tools/pack_hyperscan.py` 打包）。打包程式的測試需要 `personaplex/.venv-mlx` 的 Python。
- 沒按 START 時，首頁的設定卡片會蓋住所有儀表板的中央並擋住滑鼠。
- 儀表板可以在自己上面開一個頁面（目前只有 HYPERSCANNING）：實作 `Dashboard` 的 `closeDetail()`，`back` 就會先關閉它。因為語音、手勢和模型說的「返回／下一步／上一步」和按鍵是同一個指令，它們在詳細頁開著時也有同樣的效果。
- 用名稱打開頁面：在 `world/cardCatalog.ts` 的卡片加上 `pages`（每頁一個 `id` 和可以說的名稱），並實作 `Dashboard` 的 `openDetail(id)`。名稱的規則和卡片別名一樣，也不能和任何卡片別名或其他頁的名稱相同，`check` 會檢查。說出名稱會產生帶 `page` 的 `open` 指令；它不經過模式規則，只在 Assistant 交給畫面上的儀表板，所以不會在 World 打開聚焦的卡。模型的確認句不會打開頁面。

---

# 附：PersonaPlex × Humanoid Particle Shader（Embodied 層的細節）

PersonaPlex 的網頁 UI 已換成粒子人頭：待機時是光球，連線後炸開、重組成人頭；
臉部橘色核心與一圈圈往外擴散的波紋跟著模型的聲音跳動，藍色 Fresnel 輪廓與光環跟著你的麥克風呼吸，
右上角 `STATUS` 顯示對話狀態（OFFLINE / CONNECTING / STANDBY / LISTENING / THINKING / SPEAKING）。

## 1. 建置前端（改過 `client/` 之後才需要重做）

```bash
cd personaplex/client
npm install            # 若 ~/.npm 權限壞掉：npm install --cache /tmp/npmcache
npm run build          # 產出 client/dist
```

## 2. 啟動伺服器（Apple Silicon / MLX）

```bash
cd personaplex/personaplex_mlx
source ../.venv-mlx/bin/activate
python server.py -q 8                  # 開 http://localhost:8998
```

`server.py` 現在預設會服務 `client/dist`；想用 NVIDIA 原版 UI 加 `--static hf`，
要指定別的目錄加 `--static /path/to/dir`。

## 2b. 不在本機跑模型：改用遠端 PersonaPlex 伺服器

遠端（例如 `https://personaplex.fixcollege.xyz`）需要 API key，它會說「Open this page once as /?api_key=<key>」。
兩種接法，擇一：

**A. 本機只跑一個小 relay（最穩，不用猜遠端怎麼驗證）**

```bash
cd personaplex/personaplex_mlx && source ../.venv-mlx/bin/activate
python remote_proxy.py --remote https://personaplex.fixcollege.xyz --api-key 你的KEY
# 開 http://localhost:8998，首頁 Server 欄位留空即可
```

它只服務 `client/dist` 並把 `/api/chat` 的 WebSocket 轉去遠端：先用 `/?api_key=` 開一次拿 cookie，
再連 `wss://…/api/chat?…&api_key=KEY`。金鑰錯會在終端印 `upstream HTTP 401`。不載入任何模型。

**B. 瀏覽器直連遠端（連 Python 都不用）**

```bash
cd personaplex/client && npx vite preview --port 8998    # 或任何靜態伺服器服務 dist/
```

首頁展開 **Server**，填遠端網址與 API key（存在 localStorage），或直接開
`http://localhost:8998/?worker_addr=https://personaplex.fixcollege.xyz&api_key=你的KEY`。
前端會自動換成 `wss://` 並把 `api_key` 掛在 WebSocket 網址上。
如果遠端只認 cookie 不認網址參數，直連會被 401 擋掉，那就改用 A。

麥克風只能在 `https://` 或 `http://localhost` 使用，所以本機位址要用 localhost。

## 2c. 聲紋辨識：讓它知道是誰在講話（relay 模式）

`remote_proxy.py` 啟動時會順便載入 ECAPA-TDNN（speechbrain，CPU 跑，每次比對約 15 ms）。
麥克風串流經過 relay 時被攔下來解碼，每 0.5 秒拿最近 3 秒的有聲片段算一個聲紋向量，
跟登錄過的人比 cosine 相似度，結果推到瀏覽器右上角 `SPEAKER: SAM 0.62`。

```bash
cd personaplex/personaplex_mlx && source ../.venv-mlx/bin/activate
python remote_proxy.py --remote https://personaplex.fixcollege.xyz --api-key 你的KEY
#   --speakers speakers.json      登錄檔位置（預設 personaplex_mlx/speakers.json）
#   --speaker-threshold 0.35      要多像才報名字；誤認就調高，常常 UNKNOWN 就調低
#   --no-speaker-id               關掉
```

**登錄**：首頁展開 **Speakers**，輸入名字、按「錄 12 秒登錄」隨便講話。至少要抓到 4 秒有聲音的片段。
登錄完會顯示跟其他人的相似度，若超過 0.5 代表兩個人聲音很像或環境噪音太重，辨識會比較不穩。
也可以用 REST：`POST /api/speakers/enroll?name=Sam&rate=48000`，body 是 float32 PCM。

**辨識中**：開口約 1.5 到 2 秒後出現名字並持續更新，安靜後變回 `—`，講話但沒人符合顯示 `UNKNOWN`。
其他程式可以連 `ws://localhost:8998/api/speaker` 收 JSON（`{"type":"speaker","speaker":"Sam","score":0.62,...,"conversationId":"…","seq":7}`）。
- 每次對話都有不同的 `conversationId`；同一個對話中的 `seq` 從 1 開始遞增。**兩者都相同，就是同一筆結果**，例如連線中斷後重送的結果。
- 對話進行中加入，會先收到 `status`，如果已有結果，再收到最新一筆。對話結束時會先清除結果再通知，所以**之後加入的連線不會收到已結束對話的結果**。
- 網頁只計算 START 之後的新結果。重送的結果不算；**收到沒有認出人的新結果（例如安靜）會歸零**；換成新的對話，或 `seq` 不連續（代表中間漏掉了結果），就從這一筆重新計數。**缺少 `conversationId`、`seq`、`speaker` 或 `score` 的結果不能用來確認身份**，所以沒有重新啟動的舊版服務無法確認身份；可以按 `G` 以訪客進入。
- 修改 `speaker_service.py` 後，**要重新啟動 `./nexus.sh local` 或 `remote` 才會生效**。

限制：PersonaPlex 的 text prompt 連線時就固定了，模型本身不會因此知道是誰；要讓它用不同人設回應，
得辨識到之後用該人的 prompt 重新連線。直連遠端（沒有 relay）時這個功能不會出現。

## 3. 操作

- 首頁選 prompt / 聲音後按 **START**：光球會散開並組成人頭，狀態走 DISPERSING → ASSEMBLING... → STANDBY。
- 開口講話 → `LISTENING`；停下來等模型 → `THINKING`；模型出聲 → `SPEAKING`，臉部核心變亮變大、臉上出現波紋。
- 右下角 **Particle FX** 可調等高線數量、核心光、金色神經、地形、光暈。
- 離線時按 **SPACE** 可以預覽變形動畫；移動滑鼠會轉動人頭。
- 左下角是模型說的逐字稿；斷線後可下載這次對話的錄音。

## 程式位置

| 檔案 | 內容 |
|---|---|
| `personaplex/client/src/particles/shaders.ts` | GLSL：人頭 / 地形 / 光環，含 `uGlow` `uVoice` `uMic` `uRip[]` 這些聲音驅動的 uniform |
| `personaplex/client/src/particles/ParticleScene.ts` | three.js 場景、資料載入、RMS 音量量測、波紋觸發、狀態機 |
| `personaplex/client/src/particles/ParticleHead.tsx` | 全螢幕 canvas + HUD + 設定面板（React） |
| `personaplex/client/src/particles/visualBus.ts` | 把 AnalyserNode 與連線狀態從音訊 hooks 傳給場景 |
| `personaplex/client/public/data/*.bin` | 人頭粒子（Mixamo 網格切片）與馬特洪峰 DEM，從原本的 base64 轉成二進位 |
| `personaplex/personaplex_mlx/remote_proxy.py` | 本機 relay：服務 UI、把 /api/chat 轉去遠端、攔麥克風做聲紋辨識 |
| `personaplex/personaplex_mlx/speaker_id.py` | ECAPA-TDNN 聲紋：登錄、滑動視窗辨識、簡單能量 VAD |
| `personaplex/client/src/speaker/` | 瀏覽器端：/api/speaker 訂閱、登錄面板 |
| `personaplex/client/src/dashboard/hyperscan/` | HYPERSCANNING 卡的橫式儀表板：`data.ts` 載入 trace、`stage.ts` 兩顆粒子頭 + 共享螢幕 + 腦間弧線、`hyperscan.ts` 版面與回放。詳細頁：`cells.ts` 14 格與開關規則、`detailLayer.ts` 滑鼠與按鍵、`details.ts` 檢查真實結果檔、`pages.ts` 每一格對應的內容（`detailViews.ts`、`fusionViews.ts`、`encoderViews.ts`、`pseudoViews.ts`）、`charts.ts` 圖表、`quoted.json` 畫面引用的數字與出處 |
| `tools/pack_hyperscan_details.mjs` | 把 EyeGaze-Multimodal 的 `7_Analysis` 結果表打包成 `public/data/hyperscan_details.json`（真實結果，git 忽略）。`tools/fake_hyperscan_analysis.mjs` 產生測試用的假資料夾 |
| `tools/pack_hyperscan.py` | 把 EyeGaze-Multimodal 的軌跡打包給 HYPERSCANNING：合成的 `trace.npz` 變成 `public/data/hyperscan.{json,bin}`（提交）；真實的 `trace_real.npz` 變成 `hyperscan_real.{json,bin}`（git 忽略）。`tools/fake_hyperscan_trace.py` 產生測試用的假真實軌跡；`tools/eeg_positions_32.json` 是 32 個電極的標準位置 |

原本的單檔版本仍在 `Humanoid_Particle_Shader/index.html`（`python3 -m http.server 8080` 即可看）。
