# 探索ロジックの現行仕様

編成探索（`src/engine/search.ts`）の、いま実際に動いている流れをまとめたもの。数式・個別の効果の細部は `CLAUDE.md`、全件探索の今後の計画は `docs/exhaustive-search-plan-v2.md`（元の計画 `exhaustive-search-plan.md` は履歴）を見る。

## 1. 全体の流れ

```
画面（SearchTab） → prepareSearch（prepare.ts）→ SearchInput
    → Web Worker（search.worker.ts）→ searchParties（ジェネレータ。search.ts）
        解（Solution）・進み具合（SearchProgress）・提案（Suggestion）・惜しい編成（NearMiss）を順に出す
```

- `prepareSearch`：所持サーヴァント（またはプリセット）・サポート・礼装・マスター礼装・クエストを、探索用のスペック（`UnitSpec` / `CeSpec` / `McSpec` / `QuestSpec`）に変換する。
- 探索は 1 ターン 1 Wave で倒しきる前提。最後の Wave だけは設定 `finalWaveTurns` で複数ターンにできる。
- 並列：`SearchTab` が複数の Worker に分け、`SearchInput.shard` で担当を分ける。結果は署名で重複を除いて合わせる。

## 2. 土台：シミュレータ

`battle.ts` の `simulate(plan, quest, …)` が、`Plan`（編成・各 Wave の宝具担当 `npOrder`・スキル使用 `skillUses`・礼装 `ces`・マスター礼装 `mc`）を最初から最後まで動かす。

- 不足があっても最後まで進め、`progress`（= 1 − 不足 / Wave 数）と最初の失敗（`failTurn` / `failKind`）を返す。
- `failKind`：`gauge`（NP 不足）・`damage`（火力不足）・`cooldown` / `invalid`（手が無効）など。探索はこの失敗の種類で「次に足す手」を決める。
- ダメージ・NP 獲得は `formula.ts`（32bit 浮動小数）。

## 3. `searchParties` の段階

1. **編成の列挙と足切り**：前衛 3 騎（サポートは 1 枠まで。サポート入りを先に）を列挙し、足切りの理由を数える（`SearchProgress.cuts`）。
   - コスト超過（`maxCost`）
   - 火力不足：全スキル・最強礼装・他の騎の宝具の強化まで足しても、どの Wave も倒せない（`upperBoundRatio`）
   - NP 供給不足（`gaugeSurplus`。宝具の NP 獲得の上限は `npRefundBound`）
   - 宝具火力 DB（設定 `npDb`）：どの Wave も撃てる騎がいない編成を先に落とす（`cuts.db`）
2. **通常探索**：通った編成について、宝具担当の並び（`npAssignments`。Wave ごとに誰が撃つか。撃たない Wave は通常カードで殴る騎を `cards` に持つ）ごとに `Planner.solve`。
3. **控えのある編成**：まず 4 騎（前衛 3 ＋控え 1）、次に有望な 4 騎へ控えを足した 5〜6 騎を `runParty` で探す（自爆・退避する騎の穴埋め。スキルで外れる騎は「どのターンのどのスキルで外れるか」の組み合わせを先に決めて `solve` に渡す）。オーダーチェンジで前衛を入れ替える編成も、通常探索のあとに探す。
4. **仕上げ**：解の重複を除き（`Planner.lateShift` でスキルを後ろのターンへずらして手番違いを 1 つに）、少しの強化の提案（`suggest`）と、解が無いときの惜しい編成（`nearMisses`）を出す。

簡易探索は時間制限・候補数の絞り込みあり。全件探索（`exhaustive`）は時間・結果数の上限なし、絞り込みなし、見込みの足切り（最大限の支援の進み具合による打ち切り）もしない。再開用に調べ終えた編成を保存する（`searchResume.ts`）。

## 4. 1 つの宝具担当の並びを解く：`Planner.solve`

礼装の決め方は **礼装なし → 仮想礼装 → 所持礼装** の順（仮想礼装は設定 `virtualCe`、既定 ON）。

1. **最大限の支援プラン**（`maxPlan`）：使えるスキル・マスター礼装を先に全部使ったプランを 1 回シミュレート。
   - 火力のバフは使えるようになり次第すべて使う。NP を増やすだけのスキルは、足りないターンに最小のものから足す。自分に不利な効果のスキルは最後のターンだけ。
   - 倒せれば `minimize` で不要な手（スキル・宝具担当・礼装）を削って解にする。
2. 倒せなければ、**進み具合**（最大限の支援でどこまで進むか）が基準（簡易 0.85、宝具担当が複数 0.75、スキルで退場する編成 0.45）に届くときだけ次へ進む。全件探索は基準なしで進む。
3. **ビームサーチ**（`Planner.search`）：
   - 開始は何も使っていないプラン。失敗の種類に応じて `candidates` が次の 1 手を全部出す。
   - 手の種類：騎のスキル、マスター礼装のスキル、礼装を付ける手。
   - シミュレートして進み具合が良くなった手（または同じ位置で少しだけ止まる手）を残し、進み具合 → 止まった回数 → スキル数の順に並べて上位 `beamWidth` 件だけ残す（簡易 4、全件 `FULL_BEAM` = 48）。同じ手の集合（順不同）は `planSignature` で 1 つにする。
   - 成功した手が出た反復で打ち切り、`minimize` で削る。
4. 失敗が `gauge` の手の選び方：
   - **まずスキル**：ゲージを増やすスキルだけを候補にする。
   - **スキルが尽きたとき（使用済み・CT 中）だけ NP 礼装を検討する**（`candidates` の `allowCe && !(gaugeFail && out.length)`）。
   - 火力不足（`damage`）のときは、火力のバフのスキルと、ATK・威力の礼装を同じ段に並べる。
5. 礼装の候補（`ceCandidates`）：下位互換の礼装を外し、「総合・威力・ゲージ」の 3 つの順位を交互に取る。仮想礼装（ATK だけ・NP だけ・両方）は最大の値で試し、解が出たあと `refineVirtual` が必要な最小まで下げ、条件を満たす所持礼装を併記する。
6. 解が出たあとの調整：`ceAlternatives`（礼装を外す・下位に替えても同じ成績か）→ `Solution.ceAlt`。

## 5. 解の評価

`computeMetrics` が各解の指標を出し、設定の「結果の並べ方」の順（既定：ターン数 → オダチェン・自爆の少なさ → スキル数 → 演出時間 → 礼装の空き枠）で比べる。表示はパレート解（`paretoFront`）と、項目ごとの最良（`bestPerCriterion`）。

## 6. デバッグ機能

- **探索木**（`trace.ts` の `Tracer` → `SearchTree.tsx`）：編成（足切りの理由）、宝具担当の並び、ビームに残った手を記録して図にする。出発点のノードは出さず、最初の手は宝具担当の直下に並ぶ。同じターンのスキルは順不同の組として 1 ノードにまとめる。
- **ステップ実行**（`SearchSettings.stepMode`）：`searchParties` が区切り（フェーズ・ステップ）で止まり、Worker が「次へ」の指示を待つ。フェーズは `STEP_PHASES`。ステップの内側（`solve` の中）は分けない。
- **デバッグ用プリセット**（`debugPreset.ts`）：固定の編成・ステージで探索し、探索木を必ず記録する。

## 7. 確認方法

- `npx tsc -b` / `npm test` / `npm run build`。
- 実データ：`LIVE=1 N=3 [EXH=1] [SHOW=1] npx vitest run src/engine/__tests__/preset-live.test.ts --disableConsoleIntercept`。高難易度は `user-cases.test.ts` の `CASES=custom QUEST=…`。
- 探索木・ステップ実行：`trace.test.ts`、`step-live.test.ts`（LIVE=1）。

## 8. 既知の限界

- 全件探索でも、スキルが残る間は NP 礼装を検討しない（スキルを減らして礼装で補う解は出ない）。
- 敵の能動スキル・ガッツ・自滅による入れ替え、NP の代わりにクリティカルで倒す編成の探索は未対応。
- 殴りは「前衛で最も弱い騎の最弱カード」が既定で、騎とカードを選ぶ殴りは未対応。
