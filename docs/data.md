# データ・保存・スクショ取り込み

## データ

- データ：Atlas Academy API（JP）。`npm run data`（= `node scripts/fetch-data.ts`、Node ≥22.18）で、軽量化した JSON を `public/data/JP` に生成する。このディレクトリは gitignore 済みで、CI がビルド時に生成する。サンドボックスで実行するときは `NODE_USE_ENV_PROXY=1` を付ける。
  - 同梱データ：サーヴァント、概念礼装、マスター礼装、クラススコア、相性、フリクエの章（ID ≥1000 のイベント戦争は除外）、スクショ取り込み用の顔アイコン特徴量（サーヴァント `faces.json` / `faces.bin`、礼装 `ce_faces.json` / `ce_faces.bin`）。
  - 顔アイコン（サーヴァントの全再臨・霊衣 約 2000 枚と礼装 約 2700 枚）は `.cache/faces/` に保存して再利用する（gitignore 済み。CI は actions/cache）。礼装の顔アイコンは 96px の JPEG に縮小して `public/data/JP/ce/<id>.jpg` に同梱する（約 14 MB、`face-refs.ts` の `writeIcons`）。同梱したものは `EquipSummary.localIcon` が立ち、`getEquips` が `face` をサイト内の URL に差し替える。
  - サーヴァントの `pool`（普通の召喚＝恒常・フレポで出る。ストーリー限定は除く）は Atlas に無いので、Chaldea のデータ（`data.chaldea.center` の `wiki.servants.*.json` の `obtains`）から付ける。取れなくても生成は続ける。
  - 敵の情報：メインストーリーのフリクエ（章の ID < 1000 の `free_quest_wars`。画面の既定の＝最後の進行度）と奏章（フリクエ・高難易度などの `free` / `event`）は `quests/<クエストID>_<進行度>.json` に同梱する。`getQuestPhase` は同梱を先に読み、無ければ API。整形は `slim.ts` の `slimQuestPhase`（敵の ATK・チャージ段数・スキル・宝具も残す。スキル・宝具の値は使うレベルの分だけ）。
  - 奏章のクエスト一覧は `wars/<章ID>.json` に控えを同梱する。`getWarQuests` は API を先に読み、失敗したときだけ控えを使う。
  - アイコンとバナー：生成する JSON の中のスキル・クラス・クラススコア・報酬のアイコンと、メインストーリーの章（ID < 1000）のバナーは `asset/` に Atlas と同じ並びで置き、URL を `data/JP/asset/…` に差し替える（`face-refs.ts` の `assetStore`）。報酬の礼装は `ce/` を使い回す。画面のコードに直接書く画像（クラス・検索の系統・ATK フォウ）は `src/data/assets.ts` にまとめ、`AssetImg`（同梱版が無ければ元の URL）で出す。イベント・冠位戴冠戦のバナー、地点の画像、コマンドコード、マスター礼装の絵は同梱しない。
  - ほかのクエストと章の一覧は実行時に API から取得し、IndexedDB にキャッシュする。
  - 顔アイコン：サーヴァントの全再臨・霊衣（128px の JPEG）と、同梱するクエストの敵（透過があるので PNG のまま）を `face/` に置く（`face-refs.ts` の `faceStore`）。生成する JSON の URL はサイト内の相対パス `data/JP/face/…` に差し替える。`skillForms.ts` の顔は読み込み時に差し替える（`localizeFormFaces`）。Atlas に画像が無いもの（敵の一部）は元の URL のまま。
- `src/data/`
  - `atlas.ts`：ローダーとキャッシュ（形式を変えたら `CACHE_VERSION` を上げる）
  - `slim.ts`：データの軽量化
  - `atlasTypes.ts`
- 名前が「？？？」で効果の無い宝具は `slim.ts` の `isRealNp` で除く（宮本伊織はこの枠の優先度が本物より高い）。
- Atlas の名前がゲームと違うものは `data/slim.ts` の NAME_OVERRIDE（松永弾正）。
- サーヴァントの既定レベルは聖杯を使わない最大（★0=65、★1=60、★2=65、★3=70、★4=80、★5=90、サポートは 90。`store.ts` の `defaultServantLevel`）。

## スクショ取り込み

- `src/import/`：スクショ取り込み（`src/import/worker.ts` で実行。読み取りの共通部分は `src/ui/shared/shotReader.ts`、画面はサーヴァントが `src/ui/servants/ImportPanel.tsx`（スキル強化画面）、礼装が `src/ui/ces/CeImportPanel.tsx`（霊基一覧の概念礼装））。`recognize(img, refs, kind)` の `kind` で切り替える
  - `grid.ts`：カード位置の検出。縦エッジの自己相関で横の間隔（＝表示サイズ、5〜7 列）を求め、縮小エッジ画像にカードの平均形状（`cardTemplate.ts`）を当てて格子の位置を決める
  - `match.ts`：顔の照合。顔アイコンを 16×16 マスの平均色にし、明るさの倍率（中央値）を合わせ、差の小さい 55% のマスだけで距離を取る（文字の重なり・スキル上限の暗転に強い）。8×8 で 150 件に絞ってから精密に比べる
  - `recognize.ts`：1 回目の照合で自信のあるカードを使って位置のずれを補正し、2 回目で全カードを照合する
  - 礼装：顔の照合と Lv の読み取りはサーヴァントと同じ処理。凸数は Lv の上限から出し、上限が読めなければ凸数の星（`ocr.ts` の `readCeMlb`）で判定する。一覧の上端（画面の高さの 24.5%）より上で切れたカードの Lv は読まない（数字が欠けて誤読するため）。礼装・凸・レベルが同じものごとにまとめ、枚数はスクショ 1 枚の中の枚数の最大（Lv が読めなかったカードは同じ凸の読めた組に枚数だけ足す）。登録済みに同じものがあれば枚数を増やすだけ（減らさない）
  - `grand.ts`：グランドサーヴァントの判定（カードの下の帯の左右の端が青い。霊基一覧・スキル強化画面のどちらでも使える）。`RecognizedCard.grand`。グランドは `ServantEntry.grand`（ATK +1000＝`GRAND_ATK`、自分の騎はクラス枠ごとに 1 騎。既定はオフ。ATK フォウの上限は 3000）。`grid.ts` は列・行を最小〜最大の間で埋める（青い枠のカードだけの列でも拾えるように）
  - `ocr.ts`：Lv とスキルレベル。白（スキルは黄色も）の連結成分を文字として切り出し、`digitTemplates.ts` と比べる。書式に合わなければ記号から順に最大 2 文字捨てる。「-」（未開放スキル）は 0
  - テンプレートの作り直し：`SHOTS_DIR=… node scripts/import-templates.ts`（正解は `src/import/__tests__/screenshots.expected.json`、礼装は `ce-screenshots.expected.json`）。回帰テストは `SHOTS_DIR=… npx vitest run src/import`。スクショはリポジトリに入れない（個人のもの）

## 保存と公開

- `src/state/store.ts`：状態を localStorage のキー `sheba:state:v2` に保存する。**開発中なので移行コードは持たない**（形式を変えたらキーを上げ、古い保存データは捨てる。設定の「保存データとキャッシュをすべて削除」で全消去できる）
- `src/state/seed.ts`：既定の登録。データ読み込み後、マスター礼装を全部 Lv1 で足す（サーヴァントの自動登録は無い）（足した ID は `seededMcs` に残し、解除したものは戻さない）。手で登録するときは `pool` の ★1〜3 は宝具 5。マスター礼装のアイコンは服だけの画像（`extraAssets.item`）
- `.github/workflows/deploy.yml`：`main` への push、または手動実行でテスト・データ生成・ビルド・Pages 公開を行う
