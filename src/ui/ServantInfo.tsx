import { getServant } from '../data/atlas'
import type { NiceNP, NiceServant, NiceSkill } from '../data/atlasTypes'
import type { ServantEntry } from '../store'
import { ATTRIBUTE_LABEL, useAsync } from './common'

const CARD_LABEL: Record<string, { label: string; cls: string }> = {
  '1': { label: 'Arts', cls: 'arts' },
  '2': { label: 'Buster', cls: 'buster' },
  '3': { label: 'Quick', cls: 'quick' },
  arts: { label: 'Arts', cls: 'arts' },
  buster: { label: 'Buster', cls: 'buster' },
  quick: { label: 'Quick', cls: 'quick' },
}

/** 同じ番号のスキルのうち、強化後（priority 最大）のものを選ぶ */
function latest(skills: NiceSkill[]): NiceSkill[] {
  const byNum = new Map<number, NiceSkill>()
  for (const s of skills) {
    const cur = byNum.get(s.num)
    if (!cur || s.priority > cur.priority || (s.priority === cur.priority && s.id > cur.id)) byNum.set(s.num, s)
  }
  return [...byNum.values()].sort((a, b) => a.num - b.num)
}

/** 宝具は強化後（priority 最大）の、カードのあるものを選ぶ */
function latestNp(nps: NiceNP[]): NiceNP | undefined {
  return [...nps].filter((n) => CARD_LABEL[n.card]).sort((a, b) => b.priority - a.priority || b.id - a.id)[0]
}

const at = (arr: number[] | undefined, lv: number) => arr?.[Math.min(Math.max(lv, 1), arr.length) - 1]

function Skill({ s, lv }: { s: NiceSkill; lv?: number }) {
  const ct = lv && lv > 0 ? at(s.coolDown, lv) : undefined
  return (
    <li>
      <div className="info-line">
        <b>{s.name}</b>
        {lv !== undefined && <small className="muted">{lv === 0 ? ' 未開放' : ` Lv${lv}`}</small>}
        {ct !== undefined && <small className="muted"> ・CT {ct}</small>}
      </div>
      {s.detail && <div className="info-detail">{s.detail}</div>}
    </li>
  )
}

/** サーヴァントの詳細（ステータス・スキル・宝具・パッシブ）。入力済みのレベルに合わせて表示する */
export function ServantInfo({ svtId, entry, open }: { svtId: number; entry?: ServantEntry; open?: boolean }) {
  const { data: s, error, loading } = useAsync<NiceServant>(() => getServant(svtId), [svtId])
  if (loading && !s) return <p className="muted">詳細を読み込み中…</p>
  if (!s) return <p className="error">詳細を読み込めませんでした{error ? `（${error}）` : ''}。</p>
  const lv = entry?.level ?? s.lvMax
  const atk = at(s.atkGrowth, lv)
  const hp = at(s.hpGrowth, lv)
  const fou = entry?.fou ?? 0
  const np = latestNp(s.noblePhantasms)
  const npCard = np ? CARD_LABEL[np.card] : undefined
  const npGain = np?.npGain?.np?.[0]
  const skills = latest(s.skills)
  const appends = [...s.appendPassive].sort((a, b) => a.num - b.num)
  return (
    <details className="svt-info" open={open}>
      <summary>詳細（ステータス・スキル・宝具）</summary>
      <div className="info-body">
        <div className="info-stats">
          <span>{ATTRIBUTE_LABEL[s.attribute] ?? s.attribute}属性</span>
          <span>コスト {s.cost}</span>
          <span className="info-deck">
            {s.cards.map((c, i) => (
              <i key={i} className={`card-chip ${CARD_LABEL[c]?.cls ?? ''}`} title={CARD_LABEL[c]?.label}>
                {(CARD_LABEL[c]?.label ?? c)[0]}
              </i>
            ))}
          </span>
        </div>
        <div className="info-stats">
          <span>
            Lv{lv}：ATK {atk?.toLocaleString() ?? '-'}
            {fou > 0 && ` (+${fou})`}
          </span>
          <span>HP {hp?.toLocaleString() ?? '-'}</span>
        </div>
        {s.traits.length > 0 && <div className="info-traits muted">{s.traits.map((t) => t.name).join('・')}</div>}
        {np && (
          <div className="info-block">
            <h4>宝具</h4>
            <div className="info-line">
              <b>{np.name}</b>
              {npCard && <i className={`card-chip ${npCard.cls}`}>{npCard.label[0]}</i>}
              {npGain !== undefined && <small className="muted"> ・NP獲得 {(npGain / 100).toFixed(2)}%</small>}
              {entry && <small className="muted"> ・宝具Lv{entry.npLevel}</small>}
            </div>
            {np.detail && <div className="info-detail">{np.detail}</div>}
          </div>
        )}
        <div className="info-block">
          <h4>スキル</h4>
          <ul>
            {skills.map((k, i) => (
              <Skill key={k.id} s={k} lv={entry?.skills[i]} />
            ))}
          </ul>
        </div>
        {s.classPassive.length > 0 && (
          <div className="info-block">
            <h4>クラススキル</h4>
            <ul>
              {latest(s.classPassive).map((k) => (
                <Skill key={k.id} s={k} />
              ))}
            </ul>
          </div>
        )}
        {appends.length > 0 && (
          <div className="info-block">
            <h4>アペンドスキル</h4>
            <ul>
              {appends.map((a, i) => (
                <Skill key={a.skill.id} s={a.skill} lv={entry?.appends[i]} />
              ))}
            </ul>
          </div>
        )}
      </div>
    </details>
  )
}
