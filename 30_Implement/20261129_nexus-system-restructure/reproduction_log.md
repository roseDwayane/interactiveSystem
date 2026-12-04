# 重現紀錄（B3–B6、B8）

> **這裡記錄什麼**：六項重現測試的第一次結果、判定，以及之後每次標記變動。
> **資料**：全部是合成資料（Sam、Alex 都是假名）。沒有使用真實語音、聲紋、模型或鏡頭，也沒有讀取 `speakers.json`。
> **路徑**：輸出中的專案路徑已改成 `<repo>`，其餘內容未改。

## 1. 判定

| ID | 判定 | 預期值（目標） | 實際值 |
|---|---|---|---|
| **B3 client** | ✅ 已重現 | `guest/none`、2 次連線、最後使用 guest 提示詞、要求重新連線 1 次 | `guest/none`、1 次連線、使用 gate 提示詞、要求重新連線 0 次 |
| **B4 client** | ✅ 已重現 | 全程 `unknown`、START 前要求重新連線 0 次、START 後 1 次連線並使用 gate | 新的 `status` 處理完就變成 Sam（START 前），要求重新連線 1 次；START 後 1 次連線，提示詞裡有 Sam 的名字 |
| **B4 server** | ✅ 已重現 | 新訂閱者收到的姓名清單為 `[]` | `["Sam"]` |
| **B5 client** | ✅ 已重現 | `unknown`、`unknown`、`unknown`、`verified` | `unknown`、`unknown`、`verified`、`verified` |
| **B6 client** | ✅ 已重現 | `verified`，名稱為 Sam | `unknown`，沒有名稱 |
| **B8 client** | ✅ 已重現 | 前四步 `unknown`，第二筆結果後 `verified`（Sam），沒有重新載入 | 五步都是 `guest`，沒有名稱，沒有重新載入 |

六項的前置檢查都通過，都只在唯一的目標判斷失敗，實際值也和 Step 5 第 5.2 節推導的現況相同。因此加上 **6 個標記**：client 5 個、server 1 個。

### 這些判定不能證明的事

- **B4 的兩個測試分別測 client 和 server，不代表真實服務加真實頁面的完整流程已重現**。完整流程由 M3 驗收。
- B5、B6、B8 的 client 測試使用模擬的聲紋服務，也不代表真實服務的完整流程已重現（M2、M8）。
- B8 從登錄後的 `status` 訊息開始，沒有操作 12 秒錄音。
- B3 測的是「聲紋服務從未連上」。「連上後又斷線」不在這項測試內。
- B7 是已知限制，沒有安排重現。

## 2. 第一次執行

| 項目 | 內容 |
|---|---|
| 時間 | Sun Nov 29 18:17:22 PST 2026 |
| 測試前的 commit | `2c49b59`（加上當時還沒提交的重現測試） |
| 產品程式 | `client/src`、`client/public`、`client/index.html`、`client/vite.config.ts` 和 `mlx/` 的四個產品檔案，與 `34f6322` 相比**沒有差異** |
| 標記 | 沒有任何預期失敗標記，也沒有記錄已知錯誤 |
| 前置條件 | `preflight`、`network`、`navigation` 共 16 項先全部通過 |
| 指令 | `./nexus.sh e2e repro`；`pytest tests -q -k "not_replayed_after"`（其餘參數同 Step 5 第 4.2 節） |

### 第一次執行前對測試的修改

五項 client 測試由一位作者撰寫，**作者和審查者都沒有執行過**。兩位審查者檢查後，在第一次執行前完成以下修改。第一次執行後只加上標記，**沒有修改操作步驟、目標值或判斷條件**。

| 測試 | 修改 | 原因 |
|---|---|---|
| B3 | 變成訪客後固定觀察 5 秒，不在出現第二次連線時就停止 | 才能發現多出來的第三次連線 |
| B4 | 提示詞裡如果只有 Sam 的名字，記為 `names Sam`，不只記為 `other` | 避免把其他提示詞問題當成 B4 |
| B5 | 中間的結果由「分數 0.1」改成「安靜」 | 真實服務會平均分數，無法依序產生原本的四筆結果。審查者以真實的 `poll()` 搭配假向量，確認能依序產生 Sam 0.60 → `null` → Sam 0.61 → Sam 0.62 |
| B6 | 記錄結果後，再送一筆 0.60 作為對照，必須變成 `verified` | 錯誤結果和頁面初始狀態相同。對照通過，才能證明頁面確實處理了聲紋結果 |
| 共用 | 連線關閉時，頁面會收到 `close`；其他主機或埠不再由模擬連線回應；檢查舊的語音連線已關閉；每筆新結果的時間遞增；重送最後一筆 poll 結果 | 讓模擬更接近真實服務，也避免漏掉外部連線 |

### 當時的測試檔（SHA-256）

```text
0005f35556928c1641545ee20f046c51ec5baf8145fe589f09a73e2672189d37  personaplex/client/e2e/repro/b3.spec.ts
87a015bdc0dbbdef69e76e5b76c83e785b08ee0c31f384514e7c11eb4615e2c4  personaplex/client/e2e/repro/b4.spec.ts
46639f3631bbd6fe4b3181fbefd7d0972fcf6b82b31bda7aef1c5f4bba95a3e9  personaplex/client/e2e/repro/b5.spec.ts
f5c350a6603f39e47bb82fcc0b283c6a1535e815e85483abd79039d82ebc47a9  personaplex/client/e2e/repro/b6.spec.ts
7a636f0dca6755d467c26ecde30013176831a62d914df4482aa89e5ae45590cb  personaplex/client/e2e/repro/b8.spec.ts
138e6e19675413bb70d2551081419c47b725b20517866e45698ac9f31d4c3beb  personaplex/client/e2e/support/app.ts
333c613c9e5b4346e50b6b58dc80a5962b690cbb9b8caac7a647806f30acf61f  personaplex/client/e2e/support/browser.ts
f05592a4d531c5c50daaaa5cedfd07aa5eeedce2cc4979c9b289b6e3174111ba  personaplex/client/e2e/support/knownBug.ts
e9eecacad3592eb9b525deddb357fed8a5e89c47feb72fba2a33e356659355b3  personaplex/client/e2e/support/mockChat.ts
c4f4b76f9ba63548f06bc8df1d4f7977f2a57a4510488f7ff50b8d8e63d27d9d  personaplex/client/e2e/support/mockSpeaker.ts
6b1173c43d024e9c8b491df6bb22c1b10ae2c72b58189736bd948be96eaab8de  personaplex/client/e2e/support/netLog.ts
3eabaf3faf68ae134e0a83bcde92da304a451ae4df5e668e28adbe82db4e97e9  personaplex/client/e2e/support/network.ts
87eb47a7a397d1fb7cc465fbb8971e715fca9f0a4300da82106fe90adc13ba6d  personaplex/client/e2e/support/site.ts
47156307316e9ba8ddc73ec499cc4f377c1f42150a27ee2a1eec563b9f5b78b1  personaplex/personaplex_mlx/tests/test_speaker_service.py
edc78308ce8ebb5c154c4fbc0600474d6589bcfb541ebb205d4371a5f66018df  personaplex/personaplex_mlx/tests/fakes.py
```

### 完整輸出：pytest

```text
F                                                                        [100%]
=================================== FAILURES ===================================
________ test_a_result_is_not_replayed_after_its_conversation_has_ended ________

profiles = PosixPath('/private/var/folders/8m/mtt164y15v37wmfflmxh8sx40000gn/T/pytest-of-kyc/pytest-424/test_a_result_is_not_replayed_0/speakers.json')

    def test_a_result_is_not_replayed_after_its_conversation_has_ended(profiles):
        svc = scripted_service(profiles)
    
        async def scenario(client):
            first, _ = await subscribe(client)
            async with conversation(svc, [SAM]):
                during = await first.received()
            after = await first.received()
            return during, after, (await subscribe(client))[1]
    
        during, after, greeting = serve(svc, scenario)
        assert [message["speaker"] for message in during] == ["Sam"]
        assert [message["speaker"] for message in after] == [None]  # the conversation has ended
        assert greeting[0] == status()
    
        observed = [message["speaker"] for message in greeting[1:] if message["speaker"] is not None]
        if observed != []:
>           raise TargetMismatch(f"expected [], got {observed}")
E           test_speaker_service.TargetMismatch: expected [], got ['Sam']

tests/test_speaker_service.py:291: TargetMismatch
=========================== short test summary info ============================
FAILED tests/test_speaker_service.py::test_a_result_is_not_replayed_after_its_conversation_has_ended
1 failed, 88 deselected in 0.92s
pytest exit=1
```

### 完整輸出：Playwright

略過建置訊息，從測試開始的地方收錄。

```text
Running 5 tests using 1 worker

  ✘  1 e2e/repro/b3.spec.ts:12:1 › an automatic guest continues with the guest prompt (17.8s)
  ✘  2 e2e/repro/b4.spec.ts:11:1 › a replayed result and a status message do not verify anyone (6.8s)
  ✘  3 e2e/repro/b5.spec.ts:12:1 › a result naming nobody restarts the count (5.6s)
  ✘  4 e2e/repro/b6.spec.ts:11:1 › the page accepts results that pass a lower service threshold (5.2s)
  ✘  5 e2e/repro/b8.spec.ts:14:1 › the first person enrolled before START can be verified without a reload (5.5s)


  1) e2e/repro/b3.spec.ts:12:1 › an automatic guest continues with the guest prompt ────────────────

    Error: prompts sent: ["You are NEXUS, the calm voice of a personal operating system. Someone just walked up. Greet them in one short sentence and ask them to say their name so their voice can be verified. Keep every reply under two sentences. While they are unverified, politely answer small questions but do not open any work views."]

    expect(received).toEqual(expected) // deep equality

    - Expected  - 3
    + Received  + 3

      Object {
    -   "connections": 2,
    -   "lastPrompt": "guest",
    +   "connections": 1,
    +   "lastPrompt": "gate",
        "method": "none",
    -   "reconnectRequests": 1,
    +   "reconnectRequests": 0,
        "status": "guest",
      }

      63 |     reconnectRequests: 1,
      64 |   };
    > 65 |   expect(observed, `prompts sent: ${JSON.stringify(chat.prompts)}`).toEqual(target);
         |                                                                     ^
      66 | });
      67 |
        at <repo>/personaplex/client/e2e/repro/b3.spec.ts:65:69

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    node_modules/.cache/nexus-e2e/results/repro-b3-an-automatic-guest-continues-with-the-guest-prompt/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: node_modules/.cache/nexus-e2e/results/repro-b3-an-automatic-guest-continues-with-the-guest-prompt/error-context.md

  2) e2e/repro/b4.spec.ts:11:1 › a replayed result and a status message do not verify anyone ───────

    Error: prompts sent: ["You are NEXUS, the calm voice of Sam's personal operating system. Sam's identity was just verified by voice; welcome Sam back by name in one short sentence, then wait. Help briefly with questions. The system has a World view with nine work cards: System, Social, Markets, Projects, Weather, Cognition, Hyperscanning, Intel and Audio. When Sam asks to start working or to see the world view, say exactly: Entering world mode. When Sam asks to open one of the cards, say exactly: Opening <card name>. When Sam asks to go back, say exactly: Going back. When Sam asks for the avatar or standby view, say exactly: Returning home. Otherwise answer normally in one or two sentences."]

    expect(received).toEqual(expected) // deep equality

    - Expected  - 5
    + Received  + 5

      Object {
    -   "afterNewProfile": "unknown",
    +   "afterNewProfile": "verified",
        "afterStaleResult": "unknown",
    -   "afterStart": "unknown",
    +   "afterStart": "verified",
        "connections": 1,
    -   "lastPrompt": "gate",
    -   "name": null,
    -   "reconnectRequestsBeforeStart": 0,
    +   "lastPrompt": "names Sam",
    +   "name": "Sam",
    +   "reconnectRequestsBeforeStart": 1,
      }

      62 |     lastPrompt: "gate",
      63 |   };
    > 64 |   expect(observed, `prompts sent: ${JSON.stringify(chat.prompts)}`).toEqual(target);
         |                                                                     ^
      65 | });
      66 |
        at <repo>/personaplex/client/e2e/repro/b4.spec.ts:64:69

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    node_modules/.cache/nexus-e2e/results/repro-b4-a-replayed-result-b11da-essage-do-not-verify-anyone/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: node_modules/.cache/nexus-e2e/results/repro-b4-a-replayed-result-b11da-essage-do-not-verify-anyone/error-context.md

  3) e2e/repro/b5.spec.ts:12:1 › a result naming nobody restarts the count ─────────────────────────

    Error: expect(received).toEqual(expected) // deep equality

    - Expected  - 1
    + Received  + 1

      Object {
        "afterFirstSam": "unknown",
        "afterNobody": "unknown",
    -   "afterSecondSam": "unknown",
    +   "afterSecondSam": "verified",
        "afterThirdSam": "verified",
      }

      48 |     afterThirdSam: "verified",
      49 |   };
    > 50 |   expect(observed).toEqual(target);
         |                    ^
      51 | });
      52 |
        at <repo>/personaplex/client/e2e/repro/b5.spec.ts:50:20

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    node_modules/.cache/nexus-e2e/results/repro-b5-a-result-naming-nobody-restarts-the-count/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: node_modules/.cache/nexus-e2e/results/repro-b5-a-result-naming-nobody-restarts-the-count/error-context.md

  4) e2e/repro/b6.spec.ts:11:1 › the page accepts results that pass a lower service threshold ──────

    Error: expect(received).toEqual(expected) // deep equality

    - Expected  - 2
    + Received  + 2

      Object {
    -   "name": "Sam",
    -   "status": "verified",
    +   "name": null,
    +   "status": "unknown",
      }

      36 |   const observed = { status: identity.status, name: identity.name };
      37 |   const target: typeof observed = { status: "verified", name: "Sam" };
    > 38 |   expect(observed).toEqual(target);
         |                    ^
      39 | });
      40 |
        at <repo>/personaplex/client/e2e/repro/b6.spec.ts:38:20

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    node_modules/.cache/nexus-e2e/results/repro-b6-the-page-accepts--afabe-s-a-lower-service-threshold/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: node_modules/.cache/nexus-e2e/results/repro-b6-the-page-accepts--afabe-s-a-lower-service-threshold/error-context.md

  5) e2e/repro/b8.spec.ts:14:1 › the first person enrolled before START can be verified without a reload 

    Error: expect(received).toEqual(expected) // deep equality

    - Expected  - 6
    + Received  + 6

      Object {
    -   "afterEnrolment": "unknown",
    -   "afterFirstResult": "unknown",
    -   "afterSecondResult": "verified",
    -   "afterStart": "unknown",
    -   "beforeEnrolment": "unknown",
    -   "name": "Sam",
    +   "afterEnrolment": "guest",
    +   "afterFirstResult": "guest",
    +   "afterSecondResult": "guest",
    +   "afterStart": "guest",
    +   "beforeEnrolment": "guest",
    +   "name": null,
        "reloaded": false,
      }

      61 |     reloaded: false,
      62 |   };
    > 63 |   expect(observed).toEqual(target);
         |                    ^
      64 | });
      65 |
        at <repo>/personaplex/client/e2e/repro/b8.spec.ts:63:20

    attachment #1: screenshot (image/png) ──────────────────────────────────────────────────────────
    node_modules/.cache/nexus-e2e/results/repro-b8-the-first-person--b8fff-e-verified-without-a-reload/test-failed-1.png
    ────────────────────────────────────────────────────────────────────────────────────────────────

    Error Context: node_modules/.cache/nexus-e2e/results/repro-b8-the-first-person--b8fff-e-verified-without-a-reload/error-context.md

  5 failed
    e2e/repro/b3.spec.ts:12:1 › an automatic guest continues with the guest prompt ─────────────────
    e2e/repro/b4.spec.ts:11:1 › a replayed result and a status message do not verify anyone ────────
    e2e/repro/b5.spec.ts:12:1 › a result naming nobody restarts the count ──────────────────────────
    e2e/repro/b6.spec.ts:11:1 › the page accepts results that pass a lower service threshold ───────
    e2e/repro/b8.spec.ts:14:1 › the first person enrolled before START can be verified without a reload 
e2e: FAILED
e2e exit=1
```

## 3. 加上標記後的結果

| 檢查 | 結果 |
|---|---|
| `./nexus.sh e2e` | 21 項都符合預期：16 項一般測試通過，5 項與第一次的錯誤結果完全相同，列為預期失敗；exit code 0 |
| pytest | 88 項通過、1 項預期失敗（B4） |
| 標記 | `knownBug("B3"…)`、`"B4"`、`"B5"`、`"B6"`、`"B8"`，以及 pytest 的 `xfail(strict=True, raises=TargetMismatch, reason="B4")` |

**標記的行為**：先用六個暫時測試確認，確認後已刪除。只有結果和已記錄的錯誤完全相同時，才算預期失敗。問題修正後仍保留標記、出現另一種錯誤結果、有標記卻通過、逾時，以及前置檢查失敗，這五種情況都會讓整次執行失敗。

## 4. 標記變動紀錄

| 時間點 | Client | Server | 合計 | 說明 |
|---|---:|---:|---:|---|
| Sprint 1（1.4） | 5 | 1 | 6 | 第一次判定 |
| Sprint 1（1.6，`4d9680a`） | 5 | 1 | 6 | 六項結果都沒有改變，重現測試的步驟、目標值和判斷條件也都沒有修改。**只有標記的規則變嚴格**：`knownBug()` 比對結果後會留下紀錄，`strictReporter.ts` 確認有這筆紀錄，才把清單上的 B3、B4、B5、B6、B8 視為已知問題；pytest 只允許 B4 標成預期失敗。修正問題後，也要從 `strictReporter.ts` 或 `conftest.py` 的清單刪除編號 |
| Story 7 完成（`433b347`） | 5 | 1 | 6 | 重構沒有改變任何一項判定 |
| Story 4（4.1，`ef90d8c`） | 5 | 0 | 5 | B4 server 已修正。測試改成一般測試，目標仍是 `[]`；`conftest.py` 的清單已清空 |
| Story 4（4.2，`264af0d`） | 4 | 0 | 4 | B4 client 已修正，目標值沒有改變。先用舊測試執行，結果不再是原本的錯誤，所以直接失敗；確認後才移除標記 |
| Story 4（4.3，`248a5e4`） | 3 | 0 | 3 | B5 已修正，目標值沒有改變，確認方式和 B4 client 相同。**剩下 B3、B6、B8** |
| Story 5（5.1，`1d8e166`） | 2 | 0 | 2 | B6 已修正，目標值沒有改變。先用舊測試執行，結果不再是原本的錯誤；確認後才移除標記。**剩下 B3、B8** |
| Story 6（6.3，`c31801a`） | 1 | 0 | 1 | B3 已修正，目標值沒有改變。先用舊測試執行，結果從 1 次連線、gate、0 次重新連線，變成目標的 2 次連線、guest、1 次重新連線，所以直接失敗；確認後才移除標記。**剩下 B8**。這次修改也引入了麥克風問題，6.6、6.8 都只修好一部分，`54bf276`（6.9）修正已知的主要情況，仍有需要多個少見情況同時發生的限制，見 [sprint_log.md](sprint_log.md) |
| Story 6（6.4，`e5c1e30`） | 0 | 0 | **0** | B8 已修正，目標值沒有改變，確認方式相同。`strictReporter.ts` 和 `conftest.py` 的清單都已清空，**之後任何預期失敗都會讓檢查失敗** |
