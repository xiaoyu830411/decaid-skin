# EasyMode

[简体中文](./README.md) | **繁體中文** | [English](./README.en.md)

面向新手的 Decent 咖啡機 Skin（manifest id `easy-mode`）：封面流選飲品、沖煮頭實體按鈕出杯，家人無需懂參數。

## 功能概覽

- 封面流橫滑選飲品：停穩後配方自動同步到咖啡機，按沖煮頭實體按鈕出杯，主頁沒有「開始」按鈕
- 三步飲品精靈：基本資訊 → 配方參數與粉碗 → 選擇萃取曲線，支援多語言飲品內容
- 自由創作：真實 DE1 v2 曲線的結構化多階段編輯器與曲線庫管理
- 萃取歷史：真實 Shot 記錄、互動曲線、階段報告與分享
- 熱水、蒸氣、沖煮頭沖洗的參數設定與水箱水位顯示
- 系統設定與兩秒長按休眠；介面語言為簡體中文、繁體中文、English

## 執行宿主與邊界

EasyMode 是執行於官方 Decaid App（Flutter 宿主）內的網頁 Skin，透過宿主提供的 REST 與 WebSocket API 與 DE1 咖啡機及藍牙裝置通訊。本專案不修改官方 Decaid App，也不以安裝外掛作為產品需求。

本倉庫自包含：複製、建置與測試不需要任何同層倉庫。

## 開發

需要 Node 22 與 npm。

```bash
git clone https://github.com/xiaoyu830411/decaid-skin.git
cd decaid-skin
npm ci               # 依 package-lock 乾淨安裝（與 CI 一致）
npm run dev          # 瀏覽器開發預覽
npm test             # vitest 單次執行（TDD 紅-綠-重構）
npm run test:watch   # vitest watch 模式
npm run typecheck    # tsc --noEmit
npm run build        # tsc --noEmit + vite build → dist/（含舊 WebView legacy 產物）
npm run preview      # 本機預覽 dist/ 建置產物
```

## 建置產物與安裝到 Decaid

`npm run build` 的輸出為 `dist/`。兩種現有安裝方式：

1. **Live-edit**：Decaid 設定 → "Live-edit from folder..." 指向 `dist/`（即改即看）
2. **ZIP 安裝**：進入 `dist/` 後壓縮其內部內容（確保 `manifest.json` 位於 ZIP 根目錄），Decaid → Launcher → Skins → Install skin → 選擇 ZIP

## 測試、建置與 CI

- 測試：vitest + jsdom + Testing Library；遵循 TDD 紅-綠-重構，提交前必須全綠。
- 建置：`npm run build`（型別檢查 + Vite 正式建置，含 legacy 產物）。
- CI：GitHub Actions（`.github/workflows/build.yml`）在 main 分支推送與 Pull Request 上執行 `npm ci`、`npm test`、`npm run build`，並把 `dist/` 壓成 `easy-mode.zip` 建置產物。
- 驗證狀態：自動化測試與瀏覽器隔離 HTTP/WebSocket fixture 驗收均有執行；維護者已回報目前功能集通過一輪真機 review，但這不代表所有機型和情境均已涵蓋。Decaid `simulate=1`、真實手機掃碼與區域網路下載未單獨確認；各發布安裝包均需按其提交與 SHA-256 單獨驗收。

## 文件

- 設計共識：[docs/DESIGN.md](./docs/DESIGN.md)
- 逐頁實作計畫：[docs/IMPLEMENTATION-PLAN.md](./docs/IMPLEMENTATION-PLAN.md)
- 領域術語：[CONTEXT.md](./CONTEXT.md)
- 架構決策：[docs/adr/](./docs/adr/)
- AI 協作規範：[AGENTS.md](./AGENTS.md)

註：DESIGN、IMPLEMENTATION-PLAN、CONTEXT 與 ADR 目前僅提供簡體中文版本，尚未翻譯。

## 授權

本專案以 [MIT 授權條款](./LICENSE)發布。安裝包內同時包含 `LICENSE` 與 `THIRD_PARTY_NOTICES.md`。

## AI 輔助開發

本專案使用 AI 輔助開發。使用 Claude Code、Codex、Copilot 或其他 AI 工具繼續開發時：

1. 在工具中開啟本倉庫，並明確要求它先閱讀 [AGENTS.md](./AGENTS.md)；該文件是工具無關的統一規則。
2. 讓它按需閱讀 `CONTEXT.md`、`docs/DESIGN.md`、`docs/IMPLEMENTATION-PLAN.md` 和相關 ADR，再確定修改範圍與公開測試接縫。
3. 每次給一個邊界清晰的任務，要求遵守 TDD、提供真實測試輸出並區分 fixture 與真實裝置驗證；由你 review 通過後，再授權提交或推送。

### 建議的專案啟動提示詞

將下面內容複製到已開啟本倉庫的新 AI 工作階段，並取代最後一行的任務佔位：

```text
你正在接手 EasyMode（decaid-skin）倉庫。先不要修改原始碼或文件，按以下順序開始：

1. 閱讀 AGENTS.md，並把它作為唯一協作基線；再按需閱讀 README.md、CONTEXT.md、docs/DESIGN.md、docs/IMPLEMENTATION-PLAN.md 和 docs/adr/ 中與本任務相關的決策。
2. 檢查目前分支、工作樹和可用腳本，保護現有改動。按 README 準備 Node 22 與依賴，執行 npm test 和 npm run typecheck 取得基線；如失敗，回報真實輸出，不要把它描述為通過。
3. 複述本次任務，列出建議的修改範圍、公開測試接縫和實施步驟。如有多種方案或需求空白，先向我提問；等我確認後再實施。
4. 每次只做一個邊界清晰的垂直切片，嚴格先寫公開接縫上的失敗測試，再做最小實現轉綠。外部資料必須先校驗，關鍵路徑保留分級日誌，不得靜默吞掉錯誤。若任務包含頁面，每完成一個頁面先交給我 review。
5. 完成後執行相關測試、全量 npm test、npm run typecheck 和 npm run build，提供真實結果與未驗證範圍；fixture 或模擬器結果不得描述成真機驗證。
6. 先交給我 review。只有明確 review 通過或我明確授權後才能提交；未經單獨授權，不 push、不建立 tag、不發布 Release。

【本次任務：在這裡填寫一個邊界清晰的任務】
```
