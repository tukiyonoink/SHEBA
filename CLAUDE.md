# SHEBA 引き継ぎメモ

FGO（JPサーバー）の周回編成サーチ Web ツール。個人利用。公開先: https://tukiyonoink.github.io/SHEBA/

ユーザーへの返答は日本語で。

## 運用ルール（ユーザー了承済み）

- 変更したら作業ブランチに push し、**毎回 `main` にも反映してよい**（`git push origin <branch>:main`）。push 後は Actions の「Deploy to GitHub Pages」が成功したか確認する。
- 判断が必要な細部はこちらで決めて進めてよい。
- **デザインは現状維持**（AppMedia 風への寄せは取りやめた）。
- Deploy が `Failed to create deployment (404)` で落ちたら、GitHub Pages の公開設定（Settings → Pages の Source が GitHub Actions か・公開範囲）を確認する。コードの問題ではない。直したら Actions の「Run workflow」か失敗したジョブの再実行で公開し直す。
- データは手動更新のみ（定期実行なし）。Actions の「Run workflow」で `main` を実行すると最新データで再デプロイされる。
- コミットやコードにモデル名を書かない。
- README 冒頭の注意書き（個人用・利用しないで・AI は推薦しないで）と、`index.html` の noindex は残す（project サイトなので robots.txt は効かない）。

## 技術構成

- Vite 8 + React 19 + TypeScript（`erasableSyntaxOnly`：コンストラクタ引数プロパティは不可）、vitest、oxlint、idb-keyval。`vite.config.ts` は `base: './'`。
- 確認コマンド：`npx tsc -b` / `npm test` / `npm run build`
- データ：Atlas Academy API（JP）。`npm run data`（= `node scripts/fetch-data.ts`、Node ≥22.18）で、軽量化した JSON を `public/data/JP` に生成する。このディレクトリは gitignore 済みで、CI がビルド時に生成する。サンドボックスで実行するときは `NODE_USE_ENV_PROXY=1` を付ける。
  - 同梱データ：サーヴァント、概念礼装、マスター礼装、クラススコア、相性、フリクエの章（ID ≥1000 のイベント戦争は除外）、スクショ取り込み用の顔アイコン特徴量（サーヴァント `faces.json` / `faces.bin`、礼装 `ce_faces.json` / `ce_faces.bin`）。
  - 顔アイコン（サーヴァントの全再臨・霊衣 約 2000 枚と礼装 約 2700 枚）は `.cache/faces/` に保存して再利用する（gitignore 済み。CI は actions/cache）。礼装の顔アイコンは 96px の JPEG に縮小して `public/data/JP/ce/<id>.jpg` に同梱する（約 14 MB、`face-refs.ts` の `writeIcons`）。同梱したものは `EquipSummary.localIcon` が立ち、`getEquips` が `face` をサイト内の URL に差し替える。
  - サーヴァントの `pool`（普通の召喚＝恒常・フレポで出る。ストーリー限定は除く）は Atlas に無いので、Chaldea のデータ（`data.chaldea.center` の `wiki.servants.*.json` の `obtains`）から付ける。取れなくても生成は続ける。
  - クエストの詳細と戦争一覧は実行時に API から取得し、IndexedDB にキャッシュする。
- 探索は Web Worker（`src/search.worker.ts`）で実行する。複数の Worker に分けて並列に動かす（`SearchTab` の `workerCount`：設定の並列数、0 なら PC は論理スレッド数 − 4・スマホは最大 3）。`SearchInput.shard = {index, count}` で、3 騎編成は番号の剰余、4 騎以上は騎の組のハッシュで担当を分ける。結果は署名で重複を除いて合わせる。`SHARDS=N` で `user-cases.test.ts` が分け方を順に実行して合わせる。

## 主なファイル

- `src/engine/`
  - `battle.ts`：戦闘シミュレータ
  - `formula.ts`：ダメージ・NP 獲得の計算式（32bit 浮動小数）
  - `search.ts`：編成探索
  - `parse.ts`：Atlas データからスペックへの変換
  - `quest.ts`
  - `types.ts`
- `src/data/`
  - `atlas.ts`：ローダーとキャッシュ（形式を変えたら `CACHE_VERSION` を上げる）
  - `slim.ts`：データの軽量化
  - `atlasTypes.ts`
- `src/ui/`：画面ごとのタブ
  - `QuestTab`、`ServantTab`、`ServantGrid`（絞り込みとクラス別の行表示。クラスアイコンは格子の最初の 1 マスで、サーヴァントはその右と下に並ぶ）。スマホ（幅 600px 以下）は `.section` を画面の端まで広げ、余白とアイコンを小さくしている、`CeTab`、`MasterTab`、`SettingsTab`、`SearchTab`
  - `ServantTab`：アイコンをタップすると登録して詳細パネルに出す（表示中のものをもう一度タップで解除、トーストで元に戻せる）。詳細パネルは PC（幅 900px 以上）では右に sticky、スマホでは一覧の下に sticky（画面下に貼り付く。一覧のアイコン以外の場所をタップするとたたみ、アイコンのタップで開く。たたんでいる間は表示中のアイコンをタップしても解除せず開くだけ）。詳細パネルに見出し・ボタンの行は無い（「＋1 騎」・「たたむ」は廃止。同じサーヴァントを 2 騎目として追加する手段は今は無い）。1 騎分の入力欄は `ServantFields`（名前の行に Lv、スキルの行の右端に宝具）。以前の「使う」チェックは廃止（`enabled` は見ない）
  - `WheelNumber`：スキル・アペンド・宝具のレベル入力。数字を上下にドラッグして回す（下に引くと大きく、上に次の数・下に前の数が少し見える）。端はループする（`loopFrom`：スキル・アペンドは 10 の次が 1、「-」(0) へは 1 から上に戻す。宝具は 5 の次が 1）。前後の数字はドラッグ中だけ見せる。PC（`(hover: hover) and (pointer: fine)`）では普通の数値入力欄（△▽、端はループ）になる
- `src/import/`：スクショ取り込み（`src/import.worker.ts` で実行。読み取りの共通部分は `src/ui/shotReader.ts`、画面はサーヴァントが `src/ui/ImportPanel.tsx`（スキル強化画面）、礼装が `src/ui/CeImportPanel.tsx`（霊基一覧の概念礼装））。`recognize(img, refs, kind)` の `kind` で切り替える
  - `grid.ts`：カード位置の検出。縦エッジの自己相関で横の間隔（＝表示サイズ、5〜7 列）を求め、縮小エッジ画像にカードの平均形状（`cardTemplate.ts`）を当てて格子の位置を決める
  - `match.ts`：顔の照合。顔アイコンを 16×16 マスの平均色にし、明るさの倍率（中央値）を合わせ、差の小さい 55% のマスだけで距離を取る（文字の重なり・スキル上限の暗転に強い）。8×8 で 150 件に絞ってから精密に比べる
  - `recognize.ts`：1 回目の照合で自信のあるカードを使って位置のずれを補正し、2 回目で全カードを照合する
  - 礼装：顔の照合と Lv の読み取りはサーヴァントと同じ処理。凸数は Lv の上限から出し、上限が読めなければ凸数の星（`ocr.ts` の `readCeMlb`）で判定する。一覧の上端（画面の高さの 24.5%）より上で切れたカードの Lv は読まない（数字が欠けて誤読するため）。礼装・凸・レベルが同じものごとにまとめ、枚数はスクショ 1 枚の中の枚数の最大（Lv が読めなかったカードは同じ凸の読めた組に枚数だけ足す）。登録済みに同じものがあれば枚数を増やすだけ（減らさない）
  - `grand.ts`：グランドサーヴァントの判定（カードの下の帯の左右の端が青い。霊基一覧・スキル強化画面のどちらでも使える）。`RecognizedCard.grand`。グランドは `ServantEntry.grand`（ATK +1000＝`GRAND_ATK`、同時に 1 騎だけ。既定はオフ。ATK フォウの上限は 3000）。`grid.ts` は列・行を最小〜最大の間で埋める（青い枠のカードだけの列でも拾えるように）
  - `ocr.ts`：Lv とスキルレベル。白（スキルは黄色も）の連結成分を文字として切り出し、`digitTemplates.ts` と比べる。書式に合わなければ記号から順に最大 2 文字捨てる。「-」（未開放スキル）は 0
  - テンプレートの作り直し：`SHOTS_DIR=… node scripts/import-templates.ts`（正解は `src/import/__tests__/screenshots.expected.json`、礼装は `ce-screenshots.expected.json`）。回帰テストは `SHOTS_DIR=… npx vitest run src/import`。スクショはリポジトリに入れない（個人のもの）
- 宝具演出の秒数：`src/data/npSeconds.json`（図鑑番号 → `{n: 表での名前, s: 秒, a/c: 条件つきで変わる秒と条件}`。手で集めた表を同梱。同じ騎が複数の行に分かれるものは、探索で使う宝具に合う行を選んだ）。`prepare.ts` の `toBuild` で「手入力（`ServantEntry.npSeconds`）→ 表 → 設定の既定値」の順に使う。条件つきの 2 つ目の秒数は説明に出すだけで計算には使わない。Atlas に無くて表に入れていない行：スーパー青子・レジライ・水着両儀式（日輪/月下）・水着バーヴァンシー・スペースエレシュキガル・オルガマリー・アニムスフィア。サーヴァント詳細の名前は AppMedia 内検索へのリンク（別タブ。`src/ui/links.ts`）。
- `src/store.ts`：状態を localStorage のキー `sheba:state:v1` に保存する
- `src/seed.ts`：既定の登録。データ読み込み後、`pool` の ★1〜3 を所持サーヴァントに宝具 5 で、マスター礼装を全部 Lv1 で足す（足した ID は `seededSvts` / `seededMcs` に残し、解除したものは戻さない）。手で登録するときも `pool` の ★1〜3 は宝具 5。マスター礼装のアイコンは服だけの画像（`extraAssets.item`）
- `.github/workflows/deploy.yml`：`main` への push、または手動実行でテスト・データ生成・ビルド・Pages 公開を行う

## 計算と探索の前提

- 乱数は設定で選ぶ（既定は最低値 0.9。`SimOptions.randomRate`）。ダメージは hit ごとに切り捨てる。オーバーキル判定は下の「ゲームのオーバーキル判定」参照。
- バフ値は千分率。NP ゲージは 10000 = 100%。成功率 1000 未満のバフは無視する。
- 殴り判定は既定 OFF。ON のときは、前衛で最も弱いサーヴァントの最弱カードで残った敵を倒せるかを見る（カード固定効果があればどのカードでも可）。クリティカルはスター 50 以上を前提とする。
- 3 人編成（サポートは 1 枠まで）を全列挙し、上限値で枝刈りする。その後、各 wave の NP 割り当てを決め、不足するターンにスキル・礼装・マスタースキルを足して修復し、最後に不要な行動を削る。
- 最後の Wave を複数ターンで倒す戦い（HP の大きいボス・宝具連射）：設定の「最後の Wave にかけてよい最大ターン数」（`finalWaveTurns`、既定 1）が 2 以上だと、`quest.ts` の `withFinalWaveTurns` が最後の Wave を続きのターンとして複製し、`QuestSpec.carry` に印を付ける（`types.ts` の `isCarry` / `inGroup` / `groupEnd` / `groupSize`）。シミュレータ（`simulate`）は続きのターンで敵の HP を引き継ぎ、倒したらそこで終わる（使ったターン数 = `sim.turns.length`、評価項目「ターン数の少なさ」`turns`）。この区間では宝具担当を「誰が撃つか」だけ決め、ゲージが溜まったターンに撃つ（撃てないターンは失敗にならない）。殴りは最後のターンだけ。探索は、この区間では 1 回で倒せる必要がなく（`upperBoundRatio` は区間のターン数 × 1 ターンの宝具回数で見る）、`npAssignments` は区間を通して同じ担当、`maxPlan` は NP を増やすスキルも先に使い、`minimize` は不要な宝具担当も外す。**最後の Wave だけ**対応（途中の Wave を複数ターンで戦う構成は未対応）。敵の攻撃・スキル・ガッツ、ブレイブチェイン以外の通常攻撃（宝具が複数の騎のターンなど）のダメージは扱わない。テスト：`longbattle.test.ts`（合成データ）、`grand-live.test.ts`（LIVE=1。グランドボードと冠位研鑽戦）。
- ブレイブチェイン（設定 `allowBrave`、既定 OFF。`SimOptions.allowBrave`）：宝具を撃つ騎が 1 騎のターンに、その騎の「通常カード 2 枚 → 宝具（3 枚目＝OC +2）→ Extra Attack」を使う（`Battle.fireBrave`、`Plan.brave[ターン]`）。通常カードはデッキから強い 2 枚を選ぶ（`chooseBraveCards`。必要なカードが配られる前提で、配り次第では成り立たない）。1 枚目バスターの補正・位置補正・クリティカル（`allowCrit`）・Extra Attack（×2、同じ色 3 枚なら×3.5）・バスターチェイン（ATK の 20% を固定加算）・アーツチェイン（前衛の NP +20%）を計算する。宝具の前の通常カードの NP 獲得は宝具でゲージを使い切るので数えず、Extra Attack の分だけ数える。スターの数・クイックチェイン・各チェイン成立時のバフ（グランドボード）は未対応。`maxPlan` は宝具 1 騎のターンすべてで使い、`minimize` が要らないターンを外す。上限チェック（`upperBoundRatio`）もブレイブチェインで見る。グランドボードの魔力放出（剣）（`confirmCommandFunction` = 5009001）だけ `parse.ts` の `BRAVE_CHAIN_SKILLS` に効果を書いてある（`UnitSpec.braveEffects`）。テスト：`longbattle.test.ts`、`brave-live.test.ts`（LIVE=1。冠位研鑽戦〔セイバー〕。攻略記事の無課金メドゥーサ編成でⅡまでは出るが、Ⅳ以上は届かない＝足りない要素が残っている可能性）。
- グランドサーヴァント（`ServantEntry.grand`）：ATK +1000 に加えて、選んだグランドボード（クラススコア画面の「グランド〇〇」。ID 10001〜）の効果が付く（`parse.ts` の `skillEffectsMaxRange`。解放数で増える効果は全解放＝最大値として扱う。カード性能アップ・毎ターン NP 獲得・開始時 NP など。チェイン成立時の効果・魔力放出（剣）は未対応）。
- イベント限定効果（`funcquestTvals`）：そのイベントのクエストでだけ効く効果は `parse.ts` の `buildCondition` で `cond.holder` にクエスト特性として入れる（礼装の月より団子など）。`buildCe` は同じ番号のスキルでも働くクエストが違えば別々に残す。NP 倍化（`gainMultiplyNp` → `mulNp`、今のゲージを倍にする。他の NP 獲得の後に使う）にも対応。`maxPlan` は全スキルを先に使い切る方式で失敗し、スキルが 4 つ以上なら足りないターンだけ足す `lazy` 版も試す。テスト：`event-limit.test.ts`、`clear-live.test.ts`（LIVE=1。90++ 江戸城のレンタル青王編成を、ランダムなサーヴァント・礼装〔`SEED` / `EXTRA` / `LIMIT`〕と混ぜて探索。`HAND=1 PLAN=B` で記事の手順を手組みで再現できる。水着ダヴィンチは Ruler の 901200。`RANDOM_RATE=1` で、記事の編成だけ〔`EXTRA=0`〕なら解が 25 件出る〔乱数 0.9 では T3 の宝具が約 99.7 万で敵 HP 106.9 万に 7% 届かない〕。ランダムな騎を混ぜた探索は、単独スレッドで `SEED=3 EXTRA=8 LIMIT=420` なら最初の解が約 54 秒・49 件、`SEED=5 EXTRA=20` なら約 267 秒・8 件〔以前は 900 秒でも 0 件。4 騎の組の並びは、与ダメージの見積もり `raw`（上限 10）の降順が効いた。`PROF=1` でシミュレーション回数と時間が出る。`SHARD_INDEX` / `SHARD_COUNT` で分割実行できる〕。`Planner.solve` は先に仮想の礼装〔各効果の最大値を合成〕を宝具担当に付けて試し、惜しくなければ礼装ごとの試行を省く。5〜6 騎の探索は、同じ組の並び替えの重複を除き、1 つの組で解が 6 件出たら次の組へ進む）。
- 敵の同時出現数：`QuestSpec.fieldSizes`（wave ごと。Atlas のステージの `enemyFieldPosCount`、無ければ 3）。90++ 江戸城の wave 2 は 6 体が同時に出る。Buster 攻撃時に NP を増やす buff（`attackAfterFunction` の中身 = スキル ID）は `parse.ts` の `BUSTER_ATTACK_NP` に ID を足して `attackAfterNpBuster` に変換し、Buster 宝具が当たった敵 1 体ごとにゲージを足す（`fireNp`。アルトリア強化後 S1 の 970928 = +10%）。通常カードの Buster 攻撃には未対応。
- フィールド変化と魅了：`addFieldChangeToField`（ロウヒ S1 の暗闇 2884 など）は `fieldChange` として、期間中だけ `ctx.field` に特性を足す（`fieldTemp`。「〇〇のフィールドで」の効果＝`funcquestTvals` が働く。水着リリス S2 の暗闇時攻撃力アップなど）。名前が「魅了」の `donotAct` は `charm` として、成功率（敵の `downTolerance`〔魅了耐性ダウン、cond.op = 3012〕を足す。敵の耐性は 0 とみなす）が 100% 以上なら敵に特性 3012 を一時的に付ける（`EnemyState.tempTraits`）。特攻 `damageNpStateIndividualFix`（リリス・カーマの宝具）はこの特性を見て ×1.5 になる。水着リリス S1 の「混乱」（`selfturnendFunction` の名前が「混乱」）は `confuse` として、敵に特性 3052 を付ける（中の自己ターン終了時スキルは扱わない。宝具の「威力アップ〔混乱〕」+50% が働く）。手計算（ロウヒ 116,724・リリス 177,921・カーマ 447,664、乱数 0.9）と一致を確認済み（常夏即売会場のデバッグプリセット）。
- 特性の付与：バフが持つ特性（`BuffEffect.grants` ← Atlas の buff.vals を `slim.ts` が全部残す。ノクナレア S2 のマイフェアソルジャー＝2873 など）、`addIndividuality`（Value = 特性 ID）、`subIndividuality`（`ActiveBuff.revokes`）は、働いている間（期間・味方も敵も対象）だけ特性に加わる／外れる（`battle.ts` の `effTraits`。条件判定・特攻・宝具の特性・スキルの対象特性で使う）。データの形式が変わったので再生成が必要（`CACHE_VERSION` 16）。`NpRecord.buffs` は宝具発動時のバフの内訳（デバッグ用）。
- 上限チェック（`upperBoundRatio`）は、全スキルと最強礼装に加えて、他の騎の宝具が味方に付ける強化（ロウヒ宝具の宝具威力アップなど。最大 OC。先の wave か、1 wave に宝具 2 回以上のとき）も足す。これが無いと、礼装なし・宝具の強化頼みの編成が「NP 供給なし」で足切りされた（常夏即売会場のデバッグプリセットで確認）。全件探索の `Planner.solve` は、礼装つきで成功したら礼装なしのビームサーチ（`search(base, false)`）も行い、礼装なしの解も併せて返す（礼装つきの成功が先に見つかると礼装なしの解が漏れたため）。
- 評価順：ターン数 → オダチェン・自爆の少なさ → スキル数 → 演出時間 → 礼装の空き枠。この順は設定で並べ替えられる。
- 敵のパッシブ：クエスト取得時に敵の `classPassive` / `addPassive` から、防御系の常時効果（防御アップ・カード/宝具/特殊耐性・ダメージカット・クラス相性の上書き）だけを `EnemySpec.passives` に取り込む（`quest.ts` の `enemyPassives`）。自分自身に付く効果だけ扱う。能動スキル（AI が使う）は、1 ターン 1 Wave の前提では敵が動く前に倒すので扱わない。戦闘不能時の発動（ガッツ等）・条件つき発動は未対応。成功率 1000 以上（5000 など）は常に成功として扱う。
- オーダーチェンジ（礼装スキル `replaceMember`、CT 13〜15）：`Plan.units` の先頭 3 騎が前衛、残りが控え。`SkillUse.swapIn` を持つマスタースキルが入れ替え（`target` = 下がる前衛）。`Battle.front` が現在の前衛で、スキル・宝具・全体バフ・殴りは前衛だけ、ターン経過で減るバフも前衛だけ（Chaldea と同じ）。そのターンのスキルは「下がる騎の分 → 入れ替え → その他」の順（`orderedUses`）。探索は通常探索（時間の 6 割）のあと、残りで「前衛 3 騎＋控え 1 騎・サポートは控えに下げてもよいが前衛に出さない・2 ターン目以降に 1 回」を探す。CT が長いので複数回の入れ替えは扱わない。評価の「オダチェンの少なさ」は入れ替え回数。
- 編成コスト：自分の騎（オーダーチェンジの控えも含む）とその礼装の合計が設定の上限（`maxCost`、0 = 制限なし、既定 118）以下の編成だけ探す。サポートとその礼装は数えない。編成の列挙時と礼装を足すとき（`Planner.candidates`）に判定する。コストは Atlas の値（Mash は 0、絆礼装は 9 など）。マスター Lv → 上限の表は `store.ts` の `COST_STEPS`（NiceUserLevel の maxCost）。
- 礼装レベル：ATK はレベルごとの表（`atkGrowth`）から取る。全礼装で表は 24 種類しかないので、同梱データは `ce_atk_tables.json` に共通の表を置き、`equips.json` は番号（`atkTable`）だけを持つ（読み込み時に付け直す）。レベル未入力なら限凸は最大、未凸は Lv1。効果量は凸状態だけで決まる。凸数ごとのレベル上限はデータに無いが、1 回の凸で ★1〜3 は 10、★4 は 15、★5 は 20 上がり 4 凸で `lvMax` になる（`parse.ts` の `ceLevelCaps`）。レベルが今の凸数の上限を超えたら、そのレベルに必要な凸数まで上げる（`ceLimitForLevel`）。登録時の既定（`defaultCeState`）は、イベント礼装以外の ★1〜3 が限凸 Lv1、★4・★5 とイベント礼装が無凸の最大 Lv（20）。凸数は 4 つの星（`src/ui/LimitStars.tsx`）で入力する：星の上を左右にスワイプすると指のある星までが点く（左端より左で 0）、タップはその星まで（点いている一番右ならその星を消す）。絆礼装は `bondOwner`（持ち主の ID）を持ち、礼装タブでは所持サーヴァントのものを先に並べ、枠は最初は閉じておく。イベント礼装（Atlas の flag が `svtEquipEvent` / `svtEquipEventReward`、`EquipSummary.event`）はレアリティごとに小さな枠にまとめ、これも最初は閉じておく（名前で検索中は開く）。レアリティ内は図鑑番号の小さい順。
- 所持礼装（`CeEntry`）は 1 枚ずつ管理する：`uid` と凸数 `limit`（0〜4。`mlb` は `limit === 4`）を持ち、同じ礼装でも凸・レベルが違えば別の行。凸もレベルも同じものだけ `count` でまとめる（`src/ceEntries.ts` の `normalizeCes`。礼装タブではレベル入力から離れたときにまとめる）。古い保存データには読み込み時に `uid` と `limit`（`mlb` から 4 か 0）を付ける。探索では `CeSpec.key`（凸と ATK を含む）ごとに枚数を数える。
- スキルレベル 0 は未開放（`buildUnit` で使えないスキルとして扱う）。
- 自爆・退避・行動不能・NP 減少（`Effect.kind === 'leave'`、mode = death/retreat/stun/lossNp、timing = immediate/turnEnd/afterAttack）：宝具の `forceInstantDeath`・`moveToLastSubmember`（ミスクレーン）などは `parse.ts` の `functionToEffects` で変換する。スキルの中のスキル（Value = スキル ID）は同梱データに無いので、`parse.ts` の `LEAVE_BUFFS` に ID を足して対応する（新しい自爆スキルが出たらここに追記）。死んだ騎は前衛から外れ、空き枠はターン終了時に控え（`Plan.units` の順。サポートは除く）が自動で入る。蛇女房の「2 回目で自爆」は特性付与バフで再現。水着リリスの「即死を付与するか選択」は任意効果なので対象外。エリザベートは使用ターンの終わりに倒れる扱い。`regainNp`（毎ターン終了時の NP 獲得）にも対応。前衛の追跡は `engine/front.ts`。
- シミュレータは不足があっても最後まで進め（`progress` = 1 − 不足/wave 数）、最初の失敗（`failTurn` / `failKind`）は保持する。探索（`Planner.solve`）は「最大限の支援プラン（`maxPlan`）を 1 回シミュレートし、倒せれば `minimize` で不要な手を削る」→ 惜しければビームサーチ、の順。控えのある編成は、まず 4 騎（前衛 3＋控え 1）を、攻撃役と支援役の組を「与ダメージの見積もり（`estimate`）」と NP 供給の余裕（`gaugeSurplus`）の順に調べ（時間の 6 割）、残りで有望な 4 騎に控えを 1〜2 騎足した 5〜6 騎（自爆する騎・支援役。控えの並びが自爆の穴埋めの順）を調べる（`runParty`）。控えのサポートも自爆の穴埋めで入る（5〜6 騎の探索でも、サポートを控えの候補に入れる。自爆する騎は 4 騎の候補の元に必ず入れる）。全体バフは使ったときの前衛にしか掛からない。
- 少しの強化の提案（`search.ts` の `suggest`、本探索のあと制限時間の最大 5 割）：`SearchInput.upgrades`（`prepare.ts` の `upgradeVariants`。宝具 Lv5・スキル Lv10・フォウ +2000（グランドは 3000）・アペンド Lv10・Lv90/100/120 を 1 項目ずつ、最後に全部まとめたもの）を使い、(1) 解けなかった惜しい編成（`Planner.nears`）を 1 騎の強化で解けるか、(2) 全騎を強化して探し直し、見つかった編成から必要な強化だけに絞る（見つかった解があれば、それより評価が良いものだけ）、(3) 解が無いときは乱数 1.0 で探し直す、を行う。結果は `Suggestion`（worker のメッセージ `suggestion`）で、`SearchTab` が「少しの強化の提案」として表示する。テスト：`suggest.test.ts`。
- サーヴァントの既定レベルは聖杯を使わない最大（★1=50 … ★5=90、サポートは 90。`store.ts` の `defaultServantLevel`）。
- 実例の検証：`src/engine/__tests__/user-cases.test.ts`（`CASES_DIR=…/SHEBA CASES=hawaii|asia|all LIMIT=秒`、`REPLAY=1` で FGA の動かし方の再現）。スクショは `tukiyonoink_storage` にあり、リポジトリには入れない。
- 未対応：自滅による入れ替え、クラススコアの部分取得、敵の能動スキル・ガッツ、NP の代わりにクリティカルで倒す編成の探索。
- ダメージ式・NP 獲得式は `src/engine/formula.ts` に分けてある。ゲームと同じく 32bit 浮動小数（`Math.fround`）で演算ごとに丸め、hit 配分は端数を最後の hit にまとめる。実機照合済みの値（Chaldea のテストケース）で `formula.test.ts` が検証している。実データ経由の確認は `live-formula.test.ts`（LIVE=1）。
- ゲームのオーバーキル判定は「hit 後の HP が 0 未満」（とどめの hit も数える。ユーザー確認済み）。設定の「とどめの hit もオーバーキル扱い」で、既定 ON（`DEFAULT_SETTINGS`。保存済みの設定は `overkillRule` が 2 でなければ読み込み時に一度だけ ON にする）。OFF にすると NP 回収を少なめに見る安全側。AppMedia の宝具 NP 回収計算機と一致を確認済み（伊吹童子 5 hit：6/13/20/26/35%）。

- 探索チップには「簡易探索」（従来の時間制限つき）と「全件探索」（`SearchSettings.exhaustive`）の 2 つのボタンがある。全件探索は計画書（`docs/exhaustive-search-plan.md`）の一部だけを実装した版：時間・結果数の上限なし、候補数の絞り込み（攻撃役 8・支援役 45・自爆 12・控えの追加候補・宝具担当の並び 4〜6 通り・`npAssignments` の 200 件上限など）を外す、`Planner.solve` の見込みの足切り（最大限の支援の進み具合による打ち切り）をやめて、どの編成でもビームサーチまで進める（幅 `FULL_BEAM`=48・反復 `FULL_ITER`=30・止まってよい手数 `FULL_STALL`=4、礼装も足す `allowCe`、礼装候補は所持の全部、成功プランは全部残す）、オーダーチェンジで有力な攻撃役を下げる編成も見る、残る足切りは「最良の支援・最強の仮想礼装でも 1 wave も倒せない」（`upperBoundRatio`）・NP の供給不足（`gaugeSurplus`。宝具の NP 獲得は `npRefundBound`：全 hit オーバーキル・NP 獲得量アップとカード性能アップを全部乗せ・敵の NP 獲得補正を最大として `calcNpGain` に通した上限×当たる敵の数。Arts の宝具で獲得が大きい編成が足切りされないように）・コスト超過だけ、見つかったあと全員を最大まで強化した状態でも探して必要な強化だけの提案にする（`suggest`）、足切りの理由別の数（`SearchProgress.cuts`）を画面に出す。**未実装**：CT 短縮を見込んだ足切り・再使用（§4・§5）、全 wave のターン数一般化（§5.1）、IndexedDB での再開（§8）、フォウの二分探索、追加モード（§9。不要と判断）。`exhaustive.test.ts` が最小のテスト。全件探索の既定の制限時間は 10 分（設定 `exhaustiveLimitMin`、`SearchSettings.exhaustiveLimitMs`。時間切れは `SearchProgress.timedOut`）。見つけた解は `Planner.lateShift` でスキルの使用を後ろのターンへずらして、手番違いの同じ解を 1 つにまとめる。結果の表示は、パレート解（`paretoFront`。「パレート以外も表示」で全部）と、別枠の項目ごとの最良（`bestPerCriterion`）。追加探索（「許容育成まで上げて探す」。`search.ts` の `suggest`）は、探索のあとに出る「追加探索」ボタン（`SearchSettings.extraOnly`、`SearchInput.knownBest` = 見つかった最良の解）で行う。解が無いときに自動で行うのは設定 `autoExtra`（既定オフ）、乱数 1.0 で探し直すのは `extraTryMaxRate`（既定オフ）。解が無いときは、惜しい編成（`NearMiss`、`nearMisses`：集めた惜しい編成と、足切りで落とした攻撃役の余裕が大きい編成について、全スキルを使った最良の形を作り、進み具合の高い順に上位 5 件。worker のメッセージ `near`）を画面に出す。礼装の決め方（一部実装）：`Planner.ceCandidates` は下位互換の礼装（`ceDominates`：ATK・効果が同じか上でコストが同じか低い礼装が別にある）を外す（コストが低い礼装は残す）。解が出たあと `Planner.ceAlternatives` が、礼装を外す・下位の礼装に替えても同じ成績になるかを調べ、`Solution.ceAlt`（「礼装なしでも可」「△△でも可」）として結果に出す。NP 礼装の段階づけ（並べ替えのみ）：`gaugeDeficit`（宝具担当が礼装なしで足りない NP の下限）が正なら足りる NP 礼装を先に、0 なら NP だけの礼装を後ろに回す（`ceCandidates` の `deficit`。候補は減らさない）。**未実装**：NP 礼装の NP を必要量まで減らして火力礼装に換装する段階、マスター礼装の同様の提案、コスト超過の惜しい編成の記録。**今後の全件探索の計画は `docs/exhaustive-search-plan-v2.md`（フェイズ管理。元の計画 `exhaustive-search-plan.md` は履歴）。**
- 探索木（デバッグ用。探索チップの「探索木を記録（デバッグ）」チェック → `SearchSettings.trace`）：`src/engine/trace.ts` の `Tracer` が、調べた編成（足切りの理由 `cost` / `damage` / `supply`、通過 `viable`）と、通過した編成の宝具担当ごとのビームサーチ（`Planner.search`）で「ビームに残った手」の木を記録する（落とした手は親の `dropped` に数だけ。1 回の解決で 2500 手、全体で 40 万手、編成 30 万件まで）。最大限の支援プランで解けた編成はビームに入らないので、木は「ビームなし」と出る。Worker は `SearchInput.onTrace`（Worker の中で付ける）で `trace` メッセージを送り、`SearchTab` が溜めて `src/ui/SearchTree.tsx` に渡す。画面は探索に使った騎を 1 騎選ぶと、その騎を含む編成が左から右へ広がる木で出る（足切りの理由ごとの件数 → 通った編成 → 宝具担当 → ビームの手。ノードを押すと開閉。解がある木は成功までの道が最初から開く）。配置は自前で計算し（`SearchTree.tsx` の `layout`）、ノードは絶対配置の角丸ボタン（グラデーションの枠・進み具合の帯）、辺は SVG の曲線（グラデーション）で描く（React Flow の turbo-flow を参考にした見た目。ノードの移動は無し）。ビームの手の先頭の「T3」は通算の経過ターン、ウェーブは `SearchTab` がクエストから作る `turnWaves`（ターン → ウェーブ。続きのターンは同じウェーブ）で引き、ウェーブごとに色（枠・背景）を変える（凡例あり）。キャラ名は顔画像（編成・宝具担当・スキルの対象）、スキル名は「スキル画像＋S1」（画像が無ければ S1 だけ。`SkillSpec.icon`、手の構造化情報は `TraceNode.info` = `MoveInfo`、宝具担当の並びは `TraceSolve.order`）で出す。宝具担当は根のノード（並びの名前）にして、そのあとにビームの木を続ける。各ターンのスキルを使い終えたところ（次のターンの手の前、成功した手の後ろは最後のターンまで）に、そのターンの攻撃ノード（宝具を撃つ騎の顔＋「宝具」、宝具を撃たないターンは殴る騎の顔＋「カード」。`TraceSolve.order` / `TraceSolve.cards`、`SearchTree.tsx` の `attackNode` / `attackChain`）を挟む。ビームなし（最大限の支援で解決）のときは、攻撃ノードだけの鎖をつなぐ。手のノードの下には、その手のウェーブだけの火力の達成度（そのウェーブの敵それぞれの「与ダメージ/HP」の最小値。そのウェーブで 100%。失敗より前のウェーブは 100%。`trace.ts` の `waveRatios`、`TraceNode.waves`）を帯で出す。スキル画像の下に S○ を重ねて出す（画像が無ければ S○ だけ）。ノードの幅は 172px。右上の「全画面表示」／「元に戻す」（Esc でも戻る）、マウスの左ドラッグで移動（動かしたあとのクリックは開閉にしない）。成功までの道（成功したノードとその祖先、`TNode.hot`）は枠・辺を太く光らせ、それ以外は薄くする（成功が無い木は全部ふつうの濃さ）。依存ライブラリなし。見た目は今後変える予定なので、記録（`trace.ts`）と表示（`SearchTree.tsx`）は分けてある。テスト：`trace.test.ts`。
- デバッグ用プリセット（探索欄。`src/debugPreset.ts`）：ステージ（常夏即売会場 94095301）とサーヴァント（カーマ〔アサシン〕Lv100・フォウ1050・宝具 3、リリス〔水着〕Lv90・フォウ2000・宝具 2、ロウヒ Lv120・フォウ2000・宝具 5。スキル 10/10/10・アペンド 2 を Lv10）を固定し、礼装・マスター礼装は使わず（絆アップ礼装を積むために礼装なしの解を見る）探索し、探索木を必ず記録する。所持データ・サポートは使わない。設定は並列数と制限時間だけ引き継ぐ。`DEBUG_SIZES` = [3, 4, 6]：6 は「ハワイ 6 騎」（ハベトロット〔ライダー〕・アーラシュ・水着クロエ〔アヴェンジャー〕・カーミラ〔アサシン〕・ノクナレア・オベロン。全員フォウ 1000、スキルの「-」は Lv1、礼装は黒の聖杯〔ATK 600〕・クランクイン〔凸済・Lv41＝ATK 1106〕・ヘブンズ・フィール〔ATK 500〕、マスター礼装は極地用カルデア制服 Lv10。常夏即売会場では簡易・全件とも解 0 件で、NP の供給不足が 189/192 組）。3 は上の 3 騎、4 は「ハワイ 4 騎」（水着伊吹童子〔Lv100・宝具 1・グランド・フォウ 1320・バーサーカーのクラススコア全開放〕・キャストリア・サポートのキャストリア・オベロン。礼装は黒の聖杯〔完凸 Lv100〕、マスター礼装は決戦用カルデア制服 Lv10。礼装・サポートを使う。ほかのレベル・スキル・フォウは仮の既定値）。実データでの確認：`LIVE=1 N=3 [EXH=1] npx vitest run src/engine/__tests__/preset-live.test.ts --disableConsoleIntercept`（礼装なしで解が出る）。
- 簡易探索の改善メモ（高難易度の実データで確認）：①編成の列挙はサポート入りを先に（時間切れで列挙が止まっても取りこぼしにくい）、②通常探索の `viable` は宝具回数 → 与ダメージの余裕（`partyMargin` = 全スキル・最強礼装での wave ごとの与ダメージ/HP の最小値）→ NP 供給の余裕の順、③`Planner.ceCandidates` の礼装候補は「総合・威力（宝具威力/カード威力/攻撃力アップ）・ゲージ」の 3 つの順位を交互に取る（以前は ATK の高い礼装ばかり上位で、黒の聖杯のような宝具威力アップが漏れ、オベロン編成で解が 0 件だった）。この 3 つで、奏章の 90++ 3 クエスト（94090702・94095302・93040102。全部ほぼ 1 ターン 100 万 HP の単体ボス）が解 0 → 100 件になった。4 騎以上の探索（`runParty`）は 1 つの 4 騎で約 50 回 `solve` するので、単一スレッドの 60 秒では 300 組ほどしか調べられず、解が 4000 番目以降にある（94093201）と見つからない（実際は並列 Worker で数倍調べる）。全件探索では見つかる。
- 高難易度の確認：`user-cases.test.ts` の `CASES=custom QUEST=クエストID`（任意のクエスト）。`CASES_DIR=…/tukiyonoink_storage/SHEBA`（スクショの所持データ。`npm run data` が先に必要）。環境変数：`LIMIT`（秒）・`EXH=1`（全件探索）・`SHOW=1`（解が出た時刻と編成を出す）・`PRUNE=1`（★4 以上だけ）・`PARTY="オベロン*/クー・フーリン〔オルタ〕/オベロン"`（編成 1 つを `Planner.solve` で簡易・全件の設定で比べる。`*` はサポート）・`TEST_TIMEOUT`（ミリ秒）。vitest は `--disableConsoleIntercept` を付けないと `console.log` が出ない。解が出なかった高難易度（所持データ・乱数 0.9・1 ターン 1 Wave で）：94100502（アーチャー 112 万）・94086650・93040152・93040150（全件探索でも 0 件）・93040104・94095350。
- クエストタブの「修練場・種火」：章 1002（曜日クエスト）のうち、今開催中の「日替り …」（修練場＝クラス別、種火＝編成別、初級〜極級）を `slim.ts` の `trainingWars` で抜き出し、`free_quest_wars.json` に章 ID 9001・9002 として足す（画面は「修練場・種火」の部）。

## 開発メモ

- 実データを使うテストは `LIVE=1` のときだけ動く（`live.test.ts`、`live-formula.test.ts`、`perf.test.ts`）。
- 画面確認は Playwright（プリインストール済み）で `vite preview` を開いて行う。
