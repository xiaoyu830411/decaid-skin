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
- 驗證狀態：目前驗證範圍為自動化測試與瀏覽器隔離 HTTP/WebSocket fixture 驗收；Decaid `simulate=1` 聯調、真機（DE1）、真實 Android 裝置、真實手機掃碼與區域網路下載均未驗證。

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
