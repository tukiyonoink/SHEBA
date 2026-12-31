import { useRef, useState } from 'react'
import { clearCache } from '../../data/atlas'
import { CRITERION_LABEL } from '../../search/types'
import { type AppState, type Settings, costForMasterLevel, exportState, importState } from '../../state/store'
import { NumberInput, Section } from '../shared/common'

export function SettingsTab({
  state,
  update,
  replace,
}: {
  state: AppState
  update: (fn: (s: AppState) => AppState) => void
  replace: (s: AppState) => void
}) {
  const s = state.settings
  const set = (p: Partial<Settings>) => update((st) => ({ ...st, settings: { ...st.settings, ...p } }))
  const fileRef = useRef<HTMLInputElement>(null)
  const [msg, setMsg] = useState('')
  const [masterLv, setMasterLv] = useState(200)

  // 並べ替え：つまみ（≡）をドラッグして、指・カーソルの位置の行へ動かす
  const listRef = useRef<HTMLOListElement>(null)
  const [dragging, setDragging] = useState<number | null>(null)
  const dragStart = (i: number, ev: React.PointerEvent) => {
    ev.preventDefault()
    ;(ev.currentTarget as HTMLElement).setPointerCapture(ev.pointerId)
    setDragging(i)
  }
  const dragMove = (ev: React.PointerEvent) => {
    if (dragging === null || !listRef.current) return
    const rows = [...listRef.current.children] as HTMLElement[]
    let j = rows.findIndex((r) => ev.clientY < r.getBoundingClientRect().top + r.offsetHeight / 2)
    if (j < 0) j = rows.length - 1
    if (j === dragging) return
    const c = [...s.criteria]
    const [x] = c.splice(dragging, 1)
    c.splice(j, 0, x)
    set({ criteria: c })
    setDragging(j)
  }

  return (
    <div>
      <Section title="探索の条件">
        <div className="settings">
          <label>
            <input type="checkbox" checked={s.allowPunch} onChange={(e) => set({ allowPunch: e.target.checked })} />
            殴りを許容する（宝具で倒しきれない敵を、前衛で一番弱いカードで倒せれば OK）
          </label>
          <label>
            <input
              type="checkbox"
              checked={s.allowCrit}
              disabled={!s.allowPunch}
              onChange={(e) => set({ allowCrit: e.target.checked })}
            />
            殴りをクリティカルで計算する（スター 50 個以上ある前提）
          </label>
          <label title="礼装なしで足りないとき、所持礼装を調べる前に、ATK・開始時 NP だけを持つ仮想礼装（効果は自由）で解けるかを試し、必要な最小の ATK・NP を結果に出します。">
            <input type="checkbox" checked={s.virtualCe !== false} onChange={(e) => set({ virtualCe: e.target.checked })} />
            仮想礼装（ATK・開始時 NP だけで効果は自由）で解けるかを先に調べる
          </label>
          <label title="オンにすると、同じ礼装を、所持している枚数より多く使う編成も探します。">
            <input type="checkbox" checked={s.ceOverCount ?? false} onChange={(e) => set({ ceOverCount: e.target.checked })} />
            同じ礼装を所持数より多く使ってよい（既定オフ）
          </label>
          <label title="攻撃で出るスターを計算し、クリティカルはスターが 50 個以上あるターンだけにします。スターは前のターンの攻撃（カードの色・位置・クリティカル・オーバーキル・スター発生率アップ）で決まり、スキルでスターを増やすものも数えます。誰にどれだけ集まるかは見ません。">
            <input type="checkbox" checked={s.allowStar ?? false} disabled={!s.allowPunch || !s.allowCrit} onChange={(e) => set({ allowStar: e.target.checked })} />
            スターを計算する（クリティカルはスター 50 個以上のターンだけ。既定オフ）
          </label>
          <label title="宝具を撃つ騎が 1 騎のターンに、その騎の通常カード 2 枚→宝具→Extra Attack を使います。デッキの中から強い 2 枚を選び、必要なカードが配られる前提です（実際は配り次第で、オーダーチェンジで前のカードを引き継ぐなどの工夫が要ります）。通常カードの NP 獲得は宝具でゲージを使い切るので数えません。">
            <input type="checkbox" checked={s.allowBrave ?? false} onChange={(e) => set({ allowBrave: e.target.checked })} />
            ブレイブチェイン（通常カード 2 枚＋宝具＋Extra Attack）を使う（必要なカードが配られる前提）
          </label>
          <label title="宝具を撃たない wave を、その騎の通常カード 3 枚→Extra Attack で倒す編成も探します。デッキの中から強い 3 枚を選び、必要なカードが配られる前提です（カード固定のスキルなどで揃える想定）。通常カードの NP 獲得も数えます。">
            <input type="checkbox" checked={s.allowCardWave ?? false} onChange={(e) => set({ allowCardWave: e.target.checked })} />
            宝具を撃たない wave（通常カード 3 枚＋Extra Attack）も探す（必要なカードが配られる前提）
          </label>
          <label title="即死効果（スキル・宝具）を持つサーヴァントがいるとき、敵を即死させて倒せるものとして探します。成功率（宝具・スキルの即死率 × 敵の即死率）が 100% になる確殺のときだけ倒し、確殺にならない場合は効かないものとして扱います。">
            <input type="checkbox" checked={s.allowInstantDeath ?? false} onChange={(e) => set({ allowInstantDeath: e.target.checked })} />
            敵への即死を使う（確殺のときだけ。確殺にならなければ効かない扱い）
          </label>
          <label>
            <input
              type="checkbox"
              checked={s.allowOrderChange}
              onChange={(e) => set({ allowOrderChange: e.target.checked })}
            />
            オーダーチェンジ（礼装スキル）で控えと入れ替える編成も探す（前衛 3 騎＋控え 1 騎・1 回のみ。サポートは入れ替えない前提）
          </label>
          <span className="row wrap">
            <label title="サポートとその礼装は数えません。0 にすると制限なし">
              コスト上限
              <NumberInput value={s.maxCost} min={0} max={200} width={64} onChange={(v) => set({ maxCost: v })} />
            </label>
            <label title="マスターレベルを入れると、そのレベルのコスト上限を設定します">
              マスター Lv から計算
              <NumberInput
                value={masterLv}
                min={1}
                max={200}
                width={64}
                onChange={(v) => {
                  setMasterLv(v)
                  set({ maxCost: costForMasterLevel(v) })
                }}
              />
            </label>
            <small className="muted">（Lv150 で 113、Lv200 で最大の 118。0 にすると制限なし）</small>
          </span>
          <label title="2 以上にすると、最後の Wave の敵を複数ターンかけて倒す編成も探します（冠位研鑽戦のような HP の大きいボス用）。宝具は撃てるターンに撃つ前提で、敵の攻撃・スキルは考えません。">
            最後の Wave にかけてよい最大ターン数
            <NumberInput value={s.finalWaveTurns ?? 1} min={1} max={8} width={44} onChange={(v) => set({ finalWaveTurns: v })} />
          </label>
          <label>
            1 Wave あたりの宝具の最大数
            <NumberInput value={s.maxNpPerWave} min={1} max={3} width={44} onChange={(v) => set({ maxNpPerWave: v })} />
          </label>
          <label>
            <input
              type="checkbox"
              checked={s.overkillOnKillingHit}
              onChange={(e) => set({ overkillOnKillingHit: e.target.checked })}
            />
            撃破したヒットもオーバーキル扱いにする（ゲームの判定。オフにすると NP 回収を少なめに見る安全側）
          </label>
          <label title="ダメージの乱数。最低（0.9）なら確実に倒せる編成だけが出ます。平均（1.0）や最高（1.1）にすると、運が良ければ倒せる編成も出ます。">
            乱数
            <select value={s.randomRate ?? 0.9} onChange={(e) => set({ randomRate: Number(e.target.value) })}>
              <option value={0.9}>最低（0.9・確実）</option>
              <option value={0.95}>0.95</option>
              <option value={1}>平均（1.0）</option>
              <option value={1.05}>1.05</option>
              <option value={1.1}>最高（1.1・高乱数）</option>
            </select>
          </label>
          <label>
            探索の制限時間（秒）
            <NumberInput value={s.timeLimitSec} min={5} max={3600} width={72} onChange={(v) => set({ timeLimitSec: v })} />
          </label>
          <label title="解が見つからなかったとき、続けて追加探索（許容育成まで上げて、必要な強化だけを探す）を自動で行います。オフでも、探索のあとに出る「追加探索」ボタンで行えます。">
            <input type="checkbox" checked={s.autoExtra ?? false} onChange={(e) => set({ autoExtra: e.target.checked })} />
            解が無いとき、自動で追加探索する
          </label>
          <label title="追加探索で、乱数を平均（1.0）にした場合も探します。オフなら、乱数は上の設定（既定は最低乱数）だけで考えます。">
            <input type="checkbox" checked={s.extraTryMaxRate ?? false} onChange={(e) => set({ extraTryMaxRate: e.target.checked })} />
            追加探索で、乱数 1.0 の場合も試す
          </label>
          <label title="全件探索の制限時間。既定は 10 分。時間内に調べ切れなかったときは「時間切れ」と出ます。">
            全件探索の制限時間（分）
            <NumberInput value={s.exhaustiveLimitMin ?? 10} min={1} max={1440} width={72} onChange={(v) => set({ exhaustiveLimitMin: v })} />
          </label>
          <label title="全件探索 v2：宝具威力ランキングの上位から使う騎の数。補助宝具を持つ騎とサポートは順位によらず使います。0 なら全員">
            全件探索 v2：宝具威力の上位（0 = 全員）
            <NumberInput value={s.v2NpTop ?? 30} min={0} max={500} width={72} onChange={(v) => set({ v2NpTop: v })} />
          </label>
          <label title="全件探索 v2：カード威力ランキングの上位から使う騎の数（通常カードを使う設定のときだけ）。0 なら全員">
            全件探索 v2：カード威力の上位（0 = 全員）
            <NumberInput value={s.v2CardTop ?? 30} min={0} max={500} width={72} onChange={(v) => set({ v2CardTop: v })} />
          </label>
          <label title="探索を分けて同時に動かす数。0 なら端末に合わせて自動（パソコンは論理スレッド数 − 4、スマホは最大 3）">
            並列数（0 = 自動）
            <NumberInput value={s.workers ?? 0} min={0} max={32} width={64} onChange={(v) => set({ workers: v })} />
          </label>
          <label>
            結果の最大件数
            <NumberInput value={s.maxResults} min={10} max={1000} width={64} onChange={(v) => set({ maxResults: v })} />
          </label>
          <label>
            <input
              type="checkbox"
              checked={s.supportCeFromOwned}
              onChange={(e) => set({ supportCeFromOwned: e.target.checked })}
            />
            サポートにも礼装を装備させる（所持礼装と同じものを限凸で持っている前提）
          </label>
        </div>
      </Section>

      <Section title="演出時間の目安">
        <div className="settings">
          <label>
            宝具 1 回（秒・サーヴァント個別設定がない場合）
            <NumberInput value={s.defaultNpSeconds} min={0} max={120} width={56} onChange={(v) => set({ defaultNpSeconds: v })} />
          </label>
          <label>
            スキル 1 回（秒）
            <NumberInput value={s.skillSeconds} min={0} max={30} width={56} onChange={(v) => set({ skillSeconds: v })} />
          </label>
          <label>
            通常攻撃 1 回（秒）
            <NumberInput value={s.punchSeconds} min={0} max={30} width={56} onChange={(v) => set({ punchSeconds: v })} />
          </label>
        </div>
      </Section>

      <Section title="結果の並べ方（上ほど優先）">
        <ol className="criteria" ref={listRef}>
          {s.criteria.map((c, i) => (
            <li key={c} className={dragging === i ? 'dragging' : ''}>
              <span
                className="drag-handle"
                role="button"
                aria-label="ドラッグして並べ替え"
                title="ドラッグして並べ替え"
                onPointerDown={(ev) => dragStart(i, ev)}
                onPointerMove={dragMove}
                onPointerUp={() => setDragging(null)}
                onPointerCancel={() => setDragging(null)}
              >
                ≡
              </span>
              <span>{CRITERION_LABEL[c]}</span>
            </li>
          ))}
        </ol>
      </Section>

      <Section title="データの保存・読み込み">
        <p className="muted">入力内容はこのブラウザに自動保存されます。別の端末に移すときは書き出し・読み込みを使ってください。</p>
        <div className="row wrap">
          <button
            onClick={() => {
              const blob = new Blob([exportState(state)], { type: 'application/json' })
              const a = document.createElement('a')
              a.href = URL.createObjectURL(blob)
              a.download = 'sheba-data.json'
              a.click()
              URL.revokeObjectURL(a.href)
            }}
          >
            JSON を書き出す
          </button>
          <button onClick={() => fileRef.current?.click()}>JSON を読み込む</button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              try {
                replace(importState(await f.text()))
                setMsg('読み込みました')
              } catch (err) {
                setMsg(`読み込み失敗: ${err instanceof Error ? err.message : String(err)}`)
              }
              e.target.value = ''
            }}
          />
          <button
            onClick={async () => {
              await clearCache()
              setMsg('ゲームデータのキャッシュを消去しました。次回の読み込みで最新データを取得します。')
            }}
          >
            ゲームデータを再取得
          </button>
          <button
            onClick={async () => {
              if (!confirm('登録したサーヴァント・礼装・設定と、ゲームデータのキャッシュ・探索の途中経過をすべて削除します。よろしいですか？')) return
              await clearCache()
              localStorage.clear()
              location.reload()
            }}
          >
            保存データとキャッシュをすべて削除
          </button>
        </div>
        {msg && <p>{msg}</p>}
      </Section>
    </div>
  )
}
