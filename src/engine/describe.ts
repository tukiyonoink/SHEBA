// 画面の説明チップ用：スキル・宝具の効果量を、データの値から文にする（計算には使わない）。
import type { NiceFunction } from '../data/atlasTypes'

const TARGET: Record<string, string> = {
  self: '自身',
  ptOne: '味方単体',
  ptAll: '味方全体',
  ptOther: '自身以外の味方',
  ptFull: '味方全体（控え含む）',
  enemy: '敵単体',
  enemyAll: '敵全体',
}

/** バフでない効果の名前と、値の単位 */
const FUNC: Record<string, [string, 'np' | 'star' | 'num' | 'permille' | 'turn' | 'none']> = {
  gainNp: ['NP増加', 'np'],
  gainNpBuffIndividualSum: ['NP増加（1つにつき）', 'np'],
  gainNpIndividualSum: ['NP増加（1つにつき）', 'np'],
  gainNpTargetSum: ['NP増加（1体につき）', 'np'],
  lossNp: ['NP減少', 'np'],
  gainStar: ['スター獲得', 'star'],
  lossStar: ['スター減少', 'star'],
  gainHp: ['HP回復', 'num'],
  gainHpPer: ['HP回復', 'permille'],
  lossHp: ['HP減少', 'num'],
  lossHpSafe: ['HP減少', 'num'],
  shortenSkill: ['スキルチャージ短縮', 'turn'],
  hastenNpturn: ['敵チャージ増加', 'num'],
  delayNpturn: ['敵チャージ減少', 'num'],
  subState: ['状態解除', 'none'],
  instantDeath: ['即死', 'none'],
}

const percent = (v: number, unit = 10) => `${Math.round((v / unit) * 100) / 100}%`

/** level は 1 始まり（スキルレベル・宝具レベル） */
export function describeAmounts(functions: NiceFunction[], level: number): string[] {
  const out: string[] = []
  for (const f of functions) {
    // 敵が使ったときだけの効果と、イベント限定の効果は出さない
    if (f.funcTargetTeam === 'enemy' || f.funcquestTvals?.length) continue
    const s = f.svals[Math.min(Math.max(level, 1), f.svals.length) - 1]
    if (!s) continue
    const value = typeof s.Value === 'number' ? s.Value : undefined
    const buff = f.funcType.startsWith('addState') ? f.buffs[0] : undefined
    let name: string
    let amount = ''
    if (buff) {
      if (!buff.name) continue
      name = buff.name
      const t = buff.type
      if (value !== undefined && value !== 0) {
        if (t === 'regainNp') amount = percent(value, 100)
        else if (t === 'regainStar') amount = `${value}個`
        else if (t === 'upChagetd') amount = `${value}段階`
        else if (['regainHp', 'reduceHp', 'guts', 'addDamage', 'subSelfdamage', 'addSelfdamage', 'addMaxhp', 'subMaxhp'].includes(t)) amount = value.toLocaleString()
        else if (t === 'gutsRatio' || /^(up|down)/.test(t)) amount = percent(value)
      }
    } else if (f.funcType.startsWith('damageNp')) {
      if (value === undefined) continue
      name = '宝具ダメージ'
      amount = percent(value)
      const bonus = s.Correction
      if (f.funcType === 'damageNpIndividual' && typeof bonus === 'number') amount += `（特攻 ${percent(bonus)}）`
    } else {
      const known = FUNC[f.funcType]
      if (!known) continue
      name = known[0]
      const unit = known[1]
      if (value !== undefined && unit !== 'none')
        amount = unit === 'np' ? percent(value, 100) : unit === 'permille' ? percent(value) : unit === 'star' ? `${value}個` : unit === 'turn' ? `${value}ターン` : value.toLocaleString()
    }
    const rate = typeof s.Rate === 'number' && s.Rate > 0 && s.Rate < 1000 ? `確率${percent(s.Rate)}` : ''
    const span = [typeof s.Turn === 'number' && s.Turn > 0 ? `${s.Turn}T` : '', typeof s.Count === 'number' && s.Count > 0 ? `${s.Count}回` : ''].filter(Boolean).join('・')
    const line = `${TARGET[f.funcTargetType] ? `${TARGET[f.funcTargetType]}：` : ''}${name}${amount ? ` ${amount}` : ''}${rate ? ` ${rate}` : ''}${span ? `（${span}）` : ''}`
    if (!out.includes(line)) out.push(line)
  }
  return out
}

/** 説明チップの文。効果の説明は「＆」「＋」の前で改行し、続けて効果量を並べる */
export function tipText(title: string, detail?: string, amounts?: string[]): string {
  const lines = [title]
  if (detail) lines.push(detail.replace(/\s*([＆&＋+])\s*/g, '\n$1'))
  if (amounts?.length) lines.push('―― 効果量 ――', ...amounts)
  return lines.join('\n')
}
