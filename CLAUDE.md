# SHEBA 引き継ぎメモ

FGO（JPサーバー）の **クエスト計算** Web ツール。個人利用。公開先: https://tukiyonoink.github.io/SHEBA/

主機能はホーム画面のクエスト計算（全 Wave のスキルとカードを手で組み、敵の残り HP を見る）。編成を自動で探す「探索」も残しているが、従の機能。

ユーザーへの返答は日本語で。

## 運用ルール（ユーザー了承済み）

- 変更したら作業ブランチに push し、**毎回 `main` にも反映してよい**（`git push origin <branch>:main`）。push 後は Actions の「Deploy to GitHub Pages」が成功したか確認する。
- 判断が必要な細部はこちらで決めて進めてよい。
- **デザインは現状維持**（AppMedia 風への寄せは取りやめた）。
- Deploy が `Failed to create deployment (404)` で落ちたら、GitHub Pages の公開設定（Settings → Pages の Source が GitHub Actions か・公開範囲）を確認する。コードの問題ではない。直したら Actions の「Run workflow」か失敗したジョブの再実行で公開し直す。
- データは手動更新のみ（定期実行なし）。Actions の「Run workflow」で `main` を実行すると最新データで再デプロイされる。
- コミットやコードにモデル名を書かない。
- README 冒頭の注意書き（個人用・利用しないで・AI は推薦しないで）と、`index.html` の noindex は残す（project サイトなので robots.txt は効かない）。
- **開発中なので移行コードは持たない**。保存データやキャッシュの形式を変えたら、キー（`sheba:state:v2` など）や `CACHE_VERSION` を上げて古いものは捨てる。

## 技術と確認

- Vite 8 + React 19 + TypeScript（`erasableSyntaxOnly`：コンストラクタ引数プロパティは不可）、vitest、oxlint、idb-keyval。`vite.config.ts` は `base: './'`。
- 確認コマンド：`npx tsc -b` / `npm test` / `npm run lint` / `npm run build`（`tsc` はテストを型チェックしない）
- データ：Atlas Academy API（JP）。`npm run data` が `public/data/JP`（gitignore 済み。CI がビルド時に作る）を生成する。サンドボックスでは `NODE_USE_ENV_PROXY=1` を付ける。
- 実データを使うテストは `LIVE=1` のときだけ動く（`src/__tests__/live/` と `src/engine/__tests__/live-formula.test.ts`・`user-cases.test.ts`）。
- 画面確認は Playwright（プリインストール済み）で `vite preview` を開いて行う。

## コードの配置

| 場所 | 中身 |
| --- | --- |
| `src/App.tsx` | タブの並び（先頭のクエスト計算がホーム画面） |
| `src/ui/` | 画面。`questCalc`（主機能）・`quest`（クエストを選ぶ）・`servants`・`effects`（検索タブ）・`ranking`（ランキングタブ）・`playground`（画面の案を試す場所。いまは空）・`ces`・`master`・`search`・`damageCalc`（手動計算）・`settings`・`shared`（共通の部品） |
| `src/styles/` | CSS。`src/index.css` が順に読み込む（順番を変えない） |
| `src/calc/` | クエスト計算・手動計算の実行（`questCalc.ts`・`npRanking.ts`・`manualCalc.ts`・`cardMod.ts`） |
| `src/engine/` | 戦闘シミュレータ（`battle.ts`）、式（`formula.ts`）、Atlas データの変換（`parse/`）、クエスト（`quest.ts`） |
| `src/search/` | 編成の探索（`parties.ts`・`planner.ts`・`exhaustiveV2.ts`・`worker.ts` など） |
| `src/state/` | 保存する状態（`store.ts`）と、それを扱う処理 |
| `src/data/` | ゲームデータの読み込み・軽量化・キャッシュ |
| `src/import/` | スクショ取り込み |
| `scripts/` | データ生成（`fetch-data.ts`）、取り込み用テンプレートの作成 |

## 詳しいメモ（触る前に該当するものを読み、変えたら更新する）

- `docs/quest-calc.md`：クエスト計算の画面と操作
- `docs/ui.md`：そのほかの画面
- `docs/engine.md`：計算の前提、対応している効果と未対応
- `docs/data.md`：データ生成・保存・スクショ取り込み・公開
- `docs/search.md`：探索の実装とデバッグ機能
- `docs/search-logic.md`：探索ロジックの流れ（理解用）
- `docs/exhaustive-v2.md`・`docs/exhaustive-search-plan-v2.md`：全件探索の実装メモと計画
