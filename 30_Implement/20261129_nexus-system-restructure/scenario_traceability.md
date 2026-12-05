# Scenario 對照表（DL-17）

> 每個 story 完成時更新。**「演練」不會在 `check` 或 `e2e` 中執行，不能算成自動測試。**
> 自動測試只使用合成資料與模擬連線。真實語音、鏡頭、聲紋和模型見 [manual_acceptance.md](manual_acceptance.md)。

## 總覽

| 完成的 story | 有證據的 scenario | 其中自動測試 | 其中暫存副本演練 | 其中未重現紀錄 |
|---|---:|---:|---:|---:|
| Story 1–9 | 22/22 | 20 | 2 | 0 |

## Story 1：一次檢查就知道既有行為是否改變

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：現況通過檢查 | 自動測試 | `./nexus.sh check`；`src/nexus/intents.test.ts` 的 27 句（「下一步」「上一步」目前都是 `null`） | 4/4，exit code 0；27/27 符合記錄 | `4d9680a`（另從 `git archive` 取出的副本重跑，也得到 4/4） |
| S2：非預期的改變會被擋下 | **暫存副本演練** | 在副本中讓「下一個」回傳 `prev`。Vitest 顯示 `what the user says > 下一個`，預期 `next`，實際 `prev`；1,531 項中只有這項失敗 | 最後一行是 `check: 3/4 passed`，exit code 1 | `23d2665`（第四輪） |

## Story 2：說明列出的指令都有效（B1）

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：在 Assistant 切換步驟 | 自動測試 | `e2e/commands.spec.ts`：在記錄頁用真實的 Shell 和假的語音辨識說「下一步」「上一步」；`intents.test.ts` 的 2 句基準 | 意圖依序為 `next`、`prev`，儀表板的 `next()`、`prev()` 各呼叫 1 次；沒有比對到的句子不呼叫任何東西 | `3b818ab` |
| S2：說明中的其他指令維持有效 | 自動測試 | `intents.test.ts` 的 5 個說明指令；`tests/helpCommands.test.mjs` 讀取 HUD 的文字，13 個指令都必須有效 | 無法比對的指令 0 個 | `3b818ab` |

真實瀏覽器語音辨識由 M5 驗收，尚未執行。

## Story 3：日常對話不會誤觸指令（B2、UC-3）

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：接受清單全部有效 | 自動測試 | `intents.test.ts`：14 句和它們加上「請」「幫我」`please` 的說法、66 個單獨別名（與測試中另外寫出的對照表比對）、每種指令的中英文說法 | 錯誤 0 | `7d4db2b` |
| S2：不接受清單不會觸發動作 | 自動測試 | `intents.test.ts`：8 句、`hold` 等 4 個舊的暫停說法、句首或句尾多出文字的句子都是 `null`。`e2e/commands.spec.ts`：8 句各在原本會產生效果的狀態說出 | 都得到 `null`；在瀏覽器中被聽到（`ok: false`），沒有任何介面呼叫，模式、聚焦卡片和開啟的卡片都不變 | `7d4db2b`（瀏覽器測試自 `11d61ab` 起） |

TE-7（接受 14 句和 66 個別名，不接受 8 句）：錯誤 0。真實瀏覽器語音辨識由 M5 驗收，尚未執行。

## Story 8：新增卡片只需定義一次

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：新增測試卡 | **暫存副本演練**（純函式另有自動測試） | 自動測試：`intents.test.ts`、`prompts.test.ts`、`cards.test.ts` 傳入含 TESTCARD 的清單；`tests/cardCatalogUse.test.mjs` 不傳清單，改用加入 TESTCARD 的卡片目錄。演練：只在副本的 `cardCatalog.ts` 加入 TESTCARD，執行 `e2e/drills/testcard.drill.ts` | World 有 10 張卡；打字、語音和模型確認句都找到 TESTCARD；guest 和 operator 提示詞都包含 TESTCARD 和 `ten`；另外兩份清單不需要修改 | 演練：`cea25c3`，8.7 後用 `009b030` 再執行；自動測試：`009b030` |
| S2：定義不完整會被擋下 | 自動測試；exit code 由演練確認 | `cardCatalog.test.ts`、`tests/cardDashboards.test.mjs`；副本中缺少別名和未登錄種類的卡片 | `check` exit code 1，錯誤列出 `TESTCARD` 與 `aliases` 或 `dash.kind` | `cea25c3`（演練）、`009b030`（自動測試） |

正式產品仍是 9 張卡（`preflight.spec.ts`）。

## Story 9：一張卡片有專屬儀表板（UC-9）

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：顯示專屬內容並維持操作 | 自動測試 | `e2e/systemDashboard.spec.ts` 的 S1（正式頁面）；`systemStatus.test.ts`、`tests/cardDashboards.test.mjs` | 顯示 SYSTEM 和「資料來源：NEXUS 本機狀態」，四項數值，沒有 `TPI1Δ`；暫停後數值不再更新，繼續後立即更新；下一步、上一步移動選取；返回 World 後停止，換成其他種類時被取代 | `5e5e41b` |
| S2：無法取得資料時仍可離開 | 自動測試 | `e2e/systemDashboard.spec.ts` 的兩項 S2 和讀取次數測試（SYSTEM 記錄頁） | 顯示「資料無法使用」，四項都沒有數值；之後讀取失敗時清除舊數值；按 Esc 後模式是 `world`，沒有未處理的錯誤；離開後不再讀取 | `5e5e41b` |

真實瀏覽器由 M7 驗收，尚未執行。

## Story 7：模式與身份規則可獨立驗證

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：涵蓋所有模式與意圖組合 | 自動測試 | 在 Node 中：`modeRules.test.ts` 比對 72 筆的下一個模式與要求的動作，`navigation.test.ts` 比對整筆記錄和每次介面呼叫。在瀏覽器中：`modeMatrix.spec.ts` 用真實的 Shell 重新執行，並確認來源只影響 Assistant 的 `pause` | 72/72 與重構前（只修過 lint 的 Shell）的記錄相同；其他 194 筆記錄也相同 | `check`、`e2e`：`fbb97bc` 的內容 |
| S2：身份未知時維持限制 | 自動測試 | 使用同樣三個測試，比對 `gate` 的 7 筆記錄。另外補錄一筆：身份未知時，Assistant 拒絕開啟另一張卡片，原本的卡片不變 | 7/7 | 同上 |

真實的 3D 畫面和儀表板不在這些比對中，部分由 `navigation.spec.ts` 和 `shell.spec.ts` 檢查。M1、M6 仍未執行。

## Story 4：只用目前對話的新語音確認身份

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：舊結果與狀態訊息不能確認身份（B4） | 自動測試 | 網頁：`repro/b4.spec.ts`；`identity.spec.ts` 測試 START 前的兩筆結果、START 前後各一筆、狀態訊息不會重複計算、更換對話時重新計數、斷線後重送，以及漏掉結果時重新計數；也有 `identityRules.test.ts`、`identityGate.test.ts` 和 `speakerClient.test.ts`。服務：`test_speaker_service.py` 的對話結束、取消、兩個對話重疊等測試，以及 `test_speaker_contract.py` | 身份仍是 `unknown`，要求重新連線 0 次 | 服務 `ef90d8c`；網頁 `264af0d`、`2c9e443` |
| S2：中間辨識失敗須重新計算（B5） | 自動測試 | `repro/b5.spec.ts`（安靜）、`identity.spec.ts`（有聲音但認不出是誰）、`identityRules.test.ts`、`identityGate.test.ts` | Sam（0.60）→ 沒認出人 → Sam（0.61）仍是 `unknown`；再收到 Sam（0.62）才變成 `verified` | `248a5e4` |
| S3：連續兩筆新結果確認身份 | 自動測試 | `identity.spec.ts` 使用預設和自訂提示詞，`identityRules.test.ts`、`identityGate.test.ts` | 0.60、0.61 後變成 `verified`，並以 Sam 的 operator 提示詞重新連線一次 | `264af0d` |

以上都使用合成資料，**沒有使用真實語音**。M2、M3、M8 仍未執行；執行前要重新啟動聲紋服務。同時有多個對話時，不在這些測試的保證範圍內（B7）。

## Story 5：身份門檻只需設定一次

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：較低門檻會生效 | 自動測試 | 服務：`test_speaker_threshold.py`（門檻 0.30、分數 0.32）。網頁：`repro/b6.spec.ts`（兩筆 0.32）、`identity.spec.ts`（0.31、0.32）、`identityRules.test.ts`、`identityGate.test.ts` | 服務回傳 Sam；網頁變成 `verified` | 服務測試 `2c49b59`，在 `1d8e166` 重新執行；網頁 `1d8e166` |
| S2：較高門檻會生效 | 自動測試 | 服務：`test_speaker_threshold.py`（門檻 0.40、分數 0.38）。網頁：`identity.spec.ts`（最像 Sam，分數 0.38、0.38、0.9，但姓名是 `null`）、`identityRules.test.ts`、`identityGate.test.ts`、`speakerClient.test.ts` | 服務的 `speaker` 是 `null`；網頁仍是 `unknown` | 同上 |

服務和網頁分開測試，**沒有使用真實語音**。M2、M8 仍未執行。

## Story 6：訪客流程一致

| Scenario | 證據類型 | 證據 | 結果 | 受測版本 |
|---|---|---|---|---|
| S1：對話開始後自動成為訪客（B3） | 自動測試 | `repro/b3.spec.ts`；`identity.spec.ts` 中等待結束、START 後沒有聲紋資料，以及等第一次連線開啟後才重新連線的測試；`identityGate.test.ts`、`voiceSession.test.ts` | 使用預設 gate 時，身份是 `guest`，最後的對話使用訪客提示詞，只重新連線 1 次。React 晚一步回報開啟的情況由 6.9 的單元測試和副本演練涵蓋 | `54bf276` |
| S2：開始對話前成為訪客 | 自動測試 | `identity.spec.ts` 的「G before START」和「G without voice profiles」，以及 `identityGate.test.ts` | 第一次連線就使用訪客提示詞，沒有另外重新連線 | `4669668` |
| S3：保留自訂提示詞 | 自動測試 | `promptPolicy.test.ts`；`identity.spec.ts` 用輸入的提示詞測試手動成為訪客、沒有聲紋資料和沒有聲紋服務；另用選取的預設提示詞測試前兩種；也有 `identityGate.test.ts` | 提示詞不變，不會因為成為訪客而重新連線 | `4669668` |
| S4：首次登錄後可以確認身份（B8） | 自動測試 | `repro/b8.spec.ts`；`identity.spec.ts` 中聲紋服務斷線後重新連上的 2 項測試；`identityGate.test.ts`、`speakerClient.test.ts`。服務傳送新狀態：`test_speaker_service.py` | START 前都是 `unknown`，兩筆新結果後變成 Sam，不需要重新載入。**登錄時的 12 秒錄音沒有測試**，由 M2 驗收 | `4669668` |
| S5：START 時沒有聲紋資料 | 自動測試 | `identity.spec.ts` 中時間停住、START 後沒有新訊息的測試，以及兩種提示詞的「no voice profiles」；`identityGate.test.ts` | 立刻變成 `guest`（`none`），不會開始等待。使用預設 gate 時只有一次連線，而且使用訪客提示詞 | `4669668` |

此外，`identity.spec.ts` 用 7 項測試確認對話結束後，自動成為訪客不會開始新的對話：**使用者按 Disconnect、伺服器關閉、服務之後關閉、移除最後一份聲紋資料，以及第一次連線立刻關閉或被拒絕（3 項）**。已知限制見 [sprint_log.md](sprint_log.md)。真實語音和模型仍由 M2、M4 驗收，目前未執行。

## 失敗演練（1.7）

所有演練都使用暫存副本，不含真實的 `speakers.json`、`.env.local` 或 `pretrained_models`。比較過的項目在演練前後都相同，包括真實工具、快取、Python 套件清單、`git status`，以及 `speakers.json` 的大小和修改時間。第一、二輪由 agent 執行，第三、四輪由 Claude 執行。第三輪只比較 `speakers.json` 的屬性，其他三輪比較上述所有項目。

| 輪次 | 受測版本 | 內容 | 結果 |
|---|---|---|---|
| 第一輪 | 1.6 初版，未提交 | 對照組；`check` 8 次；`e2e` 3 次 | 12 項都符合預期 |
| 第二輪 | 依第一輪審查修正後，未提交 | 重做第一輪全部項目，另加跳過測試、聲紋檔改變、未登錄檔案、不允許的參數、拼錯指令和建置失敗等演練 | 原定的 11 次都符合預期。**另找到 1 個新漏洞**：pytest 測試失敗後，仍可用 exit code 0 結束 |
| 第三輪 | 依第二輪審查修正後，內容與 `4d9680a` 相同 | 重現第二輪找到的主要漏洞，加上正常情況的對照組，共 34 項；另比較 3 次建置 | 34 項都符合預期；3 次建置完全相同，也沒有出現假的設定值 |
| **第四輪** | **`23d2665`**，每次都用 `git archive` 取出全新副本 | 對照組；原定的 `check` 8 次和 `e2e` 3 次 | 12 項都符合預期；演練後 8997 埠已釋放 |

- **第四輪的演練 5（S2）第一次被判為不符合**：演練程式把錯誤輸出接在一般輸出後面，因此取錯最後一行。改成依實際順序合併後，只重跑演練 5；使用者看到的最後一行是 `check: 3/4 passed`。其他 11 項沒有重跑，它們的判定都已符合預期。
- **第三輪的建置比對第一次被判為不符合**，因為演練程式只搜尋 `leak`，也找到第三方套件的 `memory leak detected`。改成搜尋完整的假設定值，並比較全部 15 個檔案後，才確認結果。
- 第三輪沒有重做原定的 8 + 3 次演練，因此由第四輪補做。**`23d2665` 相較於 `4d9680a`，只多了執行紀錄，程式與檢查工具都相同。**
- 第二輪的聲紋檔測試只使用副本中的假檔案，不代表能偵測讀取，也無法偵測大小和修改時間都沒變的修改。
