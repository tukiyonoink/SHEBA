import type { ServantEntry } from '../store'
import { NumberInput } from './common'

/** レアリティごとの最終再臨時のレベル上限 */
const NATURAL_MAX_LEVEL: Record<number, number> = { 5: 90, 4: 80, 3: 70, 2: 65, 1: 60, 0: 65 }

/** 1 騎分の育成状況の入力欄。登録済み一覧と詳細シートで共用する */
export function ServantFields({
  entry: e,
  rarity,
  defaultNpSeconds,
  onPatch,
  onDelete,
}: {
  entry: ServantEntry
  rarity?: number
  defaultNpSeconds: number
  onPatch: (p: Partial<ServantEntry>) => void
  onDelete: () => void
}) {
  const natural = rarity === undefined ? undefined : NATURAL_MAX_LEVEL[rarity]
  const levelPresets = [...new Set([natural, 100, 120].filter((v): v is number => v !== undefined))]
  return (
    <div className="svt-fields">
      <label>
        使う
        <input type="checkbox" checked={e.enabled} onChange={(ev) => onPatch({ enabled: ev.target.checked })} />
      </label>
      <span className="field">
        Lv
        <NumberInput value={e.level} min={1} max={120} onChange={(v) => onPatch({ level: v })} />
        {levelPresets.map((lv) => (
          <button
            key={lv}
            className={`mini ${e.level === lv ? 'active' : ''}`}
            title={lv === natural ? '最終再臨時の上限' : undefined}
            onClick={() => onPatch({ level: lv })}
          >
            {lv === natural ? `上限` : lv}
          </button>
        ))}
      </span>
      <span className="field">
        宝具Lv
        <span className="seg">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={e.npLevel === n ? 'active' : ''} onClick={() => onPatch({ npLevel: n })}>
              {n}
            </button>
          ))}
        </span>
      </span>
      <span className="field" title="スキルレベル（0 = 未開放）">
        スキル
        {e.skills.map((lv, i) => (
          <NumberInput
            key={i}
            value={lv}
            min={0}
            max={10}
            width={44}
            title={`スキル${i + 1}`}
            onChange={(v) => {
              const skills = [...e.skills] as ServantEntry['skills']
              skills[i] = v
              onPatch({ skills })
            }}
          />
        ))}
      </span>
      <span className="field" title="アペンドスキル 1〜5 のレベル（0 = 未開放）。2 番目が開始時 NP チャージ。">
        アペンド
        {e.appends.map((lv, i) => (
          <NumberInput
            key={i}
            value={lv}
            min={0}
            max={10}
            width={44}
            title={`アペンド${i + 1}`}
            onChange={(v) => {
              const appends = [...e.appends] as ServantEntry['appends']
              appends[i] = v
              onPatch({ appends })
            }}
          />
        ))}
      </span>
      <label>
        ATKフォウ
        <NumberInput value={e.fou} min={0} max={2000} width={64} onChange={(v) => onPatch({ fou: v })} />
      </label>
      <label title="宝具演出の秒数。空欄なら設定の既定値を使います。">
        宝具秒数
        <input
          type="number"
          style={{ width: 56 }}
          value={e.npSeconds ?? ''}
          placeholder={String(defaultNpSeconds)}
          onChange={(ev) => onPatch({ npSeconds: ev.target.value === '' ? undefined : Number(ev.target.value) })}
        />
      </label>
      <button className="danger" onClick={onDelete}>
        削除
      </button>
    </div>
  )
}
