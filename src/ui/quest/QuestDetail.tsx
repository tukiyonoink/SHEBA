// クエストの枠の下：消費・絆・EXP・ドロップ・初回クリア報酬。
import { getDropItems, getQuestPhase, type DropItem } from '../../data/atlas'
import { useAsync } from '../shared/common'

/** 1 周あたりの数：1 未満は確率（%）、それ以上は個数 */
const rate = (n: number) => (n >= 1 ? `×${+n.toFixed(1)}` : `${+(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`)

function Item({ item, text }: { item?: DropItem; text: string }) {
  if (!item) return null
  return (
    <span className="qc-drop-item" title={item.name}>
      <img src={item.icon} alt={item.name} loading="lazy" />
      <small>{text}</small>
    </span>
  )
}

export function QuestDetail({ questId, phase }: { questId: number; phase: number }) {
  const quest = useAsync(() => getQuestPhase(questId, phase), [questId, phase])
  const items = useAsync(getDropItems, [])
  const q = quest.data?.id === questId ? quest.data : undefined
  if (!q) return null
  // 敵ごとに分かれている同じ物はまとめる
  const drops = new Map<number, number>()
  for (const d of q.drops ?? []) drops.set(d.objectId, (drops.get(d.objectId) ?? 0) + d.dropExpected * d.num)
  const runs = Math.max(0, ...(q.drops ?? []).map((d) => d.runs))
  const cost = [
    q.consume ? `${q.consumeType?.includes('rp') ? 'BP' : 'AP'} ${q.consume}` : '',
    ...(q.consumeItem ?? []).map((c) => `${c.item.name} ×${c.amount}`),
  ].filter(Boolean)
  const perAp = q.consume && q.bond ? Math.round((q.bond / q.consume) * 10) / 10 : null
  return (
    <div className="qc-quest-detail">
      <dl>
        <dt>消費</dt>
        <dd>{cost.join('・') || 'なし'}</dd>
        <dt>絆</dt>
        <dd>
          {(q.bond ?? 0).toLocaleString()}
          {perAp !== null && <small className="muted">（AP あたり {perAp}）</small>}
        </dd>
        <dt>EXP</dt>
        <dd>{(q.exp ?? 0).toLocaleString()}</dd>
      </dl>
      {drops.size > 0 && (
        <>
          <b>
            ドロップ<small className="muted">（1 周あたり・{runs.toLocaleString()} 周の集計）</small>
          </b>
          <div className="qc-drop-items">
            {[...drops].map(([id, n]) => (
              <Item key={id} item={items.data?.[id]} text={rate(n)} />
            ))}
          </div>
        </>
      )}
      {!!q.gifts?.length && (
        <>
          <b>初回クリア報酬</b>
          <div className="qc-drop-items">
            {q.gifts.map((g, i) => (
              <Item key={i} item={items.data?.[g.objectId]} text={`×${g.num.toLocaleString()}`} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}
