// 画面の説明チップ用の文（計算には使わない）。
// ゲームの説明文を「＆」「＋」で 1 効果 1 行に分け、データの値（レベル 1〜最大の幅）を各行に書き足す。
//   【朝のひばり EX】(CT8→6)
//   味方単体のNPを増やす(30〜50%)
//   &「ターン終了時に自身のNPを減らす状態(1回/20%)」<強化扱い>を付与【デメリット】
//   +スター獲得(10〜20個)
import type { NiceFunction, NiceNP, NiceSkill, SVal } from '../data/atlasTypes'

/** 同じ効果の、レベルを変えたときの値 */
type Svals = (SVal | undefined)[]

/** 1 回の説明で使う効果と、幅を出すレベルごとの値 */
interface Entry {
  f: NiceFunction
  levels: Svals
}

const round = (v: number) => Math.round(v * 100) / 100

/** 値の並びを「30〜50%」の形にする（同じなら 1 つ） */
function range(values: (number | undefined)[], unit: string, scale: number): string {
  const list = values.filter((v): v is number => typeof v === 'number' && v !== 0)
  if (!list.length) return ''
  const first = round(list[0] / scale)
  const last = round(list[list.length - 1] / scale)
  return `${first === last ? first : `${first}〜${last}`}${unit}`
}

/** buff や function の種類ごとの、値の単位と割る数 */
function unitOf(f: NiceFunction): [string, number] | null {
  if (f.funcType.startsWith('damageNp')) return ['%', 10]
  if (f.funcType.startsWith('addState')) {
    const t = f.buffs[0]?.type ?? ''
    if (t === 'regainNp') return ['%', 100]
    if (t === 'regainStar') return ['個', 1]
    if (t === 'upChagetd') return ['段階', 1]
    if (['regainHp', 'reduceHp', 'guts', 'addDamage', 'subSelfdamage', 'addSelfdamage', 'addMaxhp', 'subMaxhp'].includes(t)) return ['', 1]
    return t === 'gutsRatio' || /^(up|down)/.test(t) ? ['%', 10] : null
  }
  if (/^(gainNp|lossNp)/.test(f.funcType)) return ['%', 100]
  if (f.funcType === 'gainStar' || f.funcType === 'lossStar') return ['個', 1]
  if (f.funcType === 'gainHpPer') return ['%', 10]
  if (f.funcType === 'shortenSkill') return ['ターン', 1]
  if (/^(gainHp|lossHp|hastenNpturn|delayNpturn)/.test(f.funcType)) return ['', 1]
  return null
}

/** 値の幅。値を持たない効果（スタンなど）は、100% 未満なら成功率を出す */
function amountOf({ f, levels }: Entry, segment: string): string {
  // 中で別のスキルを呼ぶ効果（ターン終了時に NP 減少など）は、呼び先の値を出す
  if (/Function/.test(f.buffs[0]?.type ?? '')) {
    // 「」の中に効果がいくつもあるときは、どの値か決められないので出さない
    if (/「[^」]*[＆＋]/.test(segment)) return ''
    const sub = f.sub?.find((x) => x.funcTargetTeam !== 'enemy' && unitOf(x))
    if (!sub) return ''
    const unit = unitOf(sub)!
    return range(levels.map((s) => sub.svals[Math.min((s?.Value2 as number | undefined) ?? 1, sub.svals.length) - 1]?.Value), ...unit)
  }
  const unit = unitOf(f)
  const value = unit ? range(levels.map((s) => s?.Value), ...unit) : ''
  const rates = levels.map((s) => s?.Rate)
  const chance = rates.every((r) => typeof r === 'number' && r > 0 && r < 1000) ? range(rates as number[], '%', 10) : ''
  if (chance && (!value || segment.includes('確率'))) return [value, `確率${chance}`].filter(Boolean).join('・')
  const bonus = f.funcType === 'damageNpIndividual' ? range(levels.map((s) => s?.Correction as number | undefined), '%', 10) : ''
  return bonus ? `${value}・特攻${bonus}` : value
}

const buffType = (...types: string[]) => (f: NiceFunction) => f.funcType.startsWith('addState') && types.includes(f.buffs[0]?.type ?? '')
const func = (re: RegExp) => (f: NiceFunction) => re.test(f.funcType)
const card = (name: string) => (f: NiceFunction) => buffType('upCommandall')(f) && f.buffs[0].name.includes(name)

/** 説明の行に合う効果の見分け方（上から順に試す） */
const RULES: [RegExp, (f: NiceFunction) => boolean][] = [
  [/「/, (f) => /Function/.test(f.buffs[0]?.type ?? '')],
  [/な.{0,14}攻撃(?!力|強化)|攻撃\[/, func(/^damageNp/)],
  [/宝具威力アップブースト/, buffType('buffRate')],
  [/NP獲得量/, buffType('upDropnp', 'downDropnp')],
  [/NP(が)?.{0,4}獲得状態|毎ターンNP/, buffType('regainNp')],
  [/NPを(少し)?(減ら)/, func(/^lossNp/)],
  [/NPを.{0,6}(増|獲得|チャージ)|NPチャージ/, func(/^gainNp/)],
  [/スター集中/, buffType('upStarweight', 'downStarweight')],
  [/スター発生/, buffType('upCriticalpoint', 'downCriticalpoint')],
  [/毎ターン.*スター|スター獲得状態/, buffType('regainStar')],
  [/スター.{0,6}獲得/, func(/^gainStar/)],
  [/Arts.*カード性能|Artsカード/, card('Arts')],
  [/Buster.*カード性能|Busterカード/, card('Buster')],
  [/Quick.*カード性能|Quickカード/, card('Quick')],
  [/クリティカル威力/, buffType('upCriticaldamage', 'downCriticaldamage')],
  [/クリティカル発生/, buffType('upCriticalrate', 'downCriticalrate')],
  [/宝具威力/, buffType('upNpdamage', 'downNpdamage')],
  [/チャージ段階|オーバーチャージ/, buffType('upChagetd')],
  [/特攻/, buffType('upDamage', 'upDamageIndividuality', 'upDamageIndividualityActiveonly')],
  [/与ダメージプラス/, buffType('addDamage')],
  [/ダメージカット/, buffType('subSelfdamage')],
  [/付与成功率/, buffType('upGrantstate', 'downGrantstate')],
  [/弱体耐性/, buffType('upTolerance', 'downTolerance')],
  [/防御力/, buffType('upDefence', 'downDefence', 'downDefencecommandall')],
  [/攻撃力/, buffType('upAtk', 'downAtk')],
  [/ターゲット集中/, buffType('upHate')],
  [/対粛正防御/, buffType('specialInvincible')],
  [/無敵貫通/, buffType('pierceInvincible')],
  [/無敵状態/, buffType('invincible')],
  [/回避/, buffType('avoidance')],
  [/ガッツ/, buffType('guts', 'gutsRatio')],
  [/HP回復状態|毎ターンHP/, buffType('regainHp')],
  [/HPを.{0,4}回復/, func(/^gainHp/)],
  [/HPを.{0,4}減ら/, func(/^lossHp/)],
  [/スキルチャージ/, func(/^shortenSkill/)],
  [/即死/, func(/instantDeath|forceInstantDeath/)],
  [/スタン|行動不能|魅了/, buffType('donotAct')],
  [/やけど|呪い|毒/, buffType('reduceHp', 'upFuncHpReduce')],
  [/チャージを.{0,6}(減ら)/, func(/^delayNpturn/)],
]

/** 説明文を「＆」「＋」で分ける（「」や <> の中は分けない） */
export function splitEffects(detail: string): { mark: string; text: string }[] {
  const out = [{ mark: '', text: '' }]
  let depth = 0
  for (const c of detail) {
    if ('「『<〔'.includes(c)) depth++
    else if ('」』>〕'.includes(c)) depth--
    if (depth <= 0 && '＆&＋+'.includes(c)) out.push({ mark: c === '＆' || c === '&' ? '&' : '+', text: '' })
    else out[out.length - 1].text += c
  }
  return out.map((s) => ({ mark: s.mark, text: s.text.trim() })).filter((s) => s.text)
}

/** 行に値を書き足す。「(3ターン)」「(1回)」があれば、その中に「/値」で入れる */
function withAmount(text: string, amount: string): string {
  if (!amount) return text
  const spans = [...text.matchAll(/[(（][^()（）]*(?:ターン|回)[)）]/g)]
  const last = spans[spans.length - 1]
  if (!last) return `${text}(${amount})`
  const at = last.index + last[0].length - 1
  return `${text.slice(0, at)}/${amount}${text.slice(at)}`
}

/** アペンドなどの説明の穴（{{1:Value:m}} = 1 番目の効果の値を 1/10 して）を埋める。level を省くと全レベルの幅 */
export function fillDetail(detail: string, functions: NiceFunction[], level?: number): string {
  return detail.replace(/\{\{(\d+):(\w+):(\w+)\}\}/g, (_, n: string, field: string, format: string) => {
    const svals = functions[Number(n) - 1]?.svals ?? []
    const list = level ? [svals[Math.min(level, svals.length) - 1]] : svals
    return range(list.map((s) => s?.[field] as number | undefined), '', format === 'm' ? 10 : format === 'y' ? 100 : 1) || '?'
  })
}

function lines(detail: string, entries: Entry[]): string[] {
  const rest = entries.filter((e) => e.f.funcTargetTeam !== 'enemy' && !e.f.funcquestTvals?.length)
  return splitEffects(detail).map(({ mark, text }) => {
    for (const [word, match] of RULES) {
      if (!word.test(text)) continue
      const i = rest.findIndex((e) => match(e.f))
      if (i < 0) continue
      const [used] = rest.splice(i, 1)
      return mark + withAmount(text, amountOf(used, text))
    }
    return mark + text
  })
}

/** スキルの説明チップ。値と CT はレベル 1 から最大までの幅 */
export function skillTip(skill: NiceSkill): string {
  const cd = range(skill.coolDown.length ? [skill.coolDown[0], skill.coolDown[skill.coolDown.length - 1]] : [], '', 1).replace('〜', '→')
  const head = `【${skill.name}】${cd ? `(CT${cd})` : ''}`
  if (!skill.detail) return head
  // 穴を埋める説明（アペンド）は、値が文の中に入る
  if (skill.detail.includes('{{')) return [head, fillDetail(skill.detail, skill.functions)].join('\n')
  return [head, ...lines(skill.detail, skill.functions.map((f) => ({ f, levels: f.svals })))].join('\n')
}

/** 宝具の説明チップ。宝具レベルで変わる値は Lv1〜5、OC で変わる値は OC1〜5 の幅 */
export function npTip(np: NiceNP, level: number): string {
  const head = `【${np.name}】`
  if (!np.detail) return head
  const entries = np.functions.map((f) => {
    const byLevel = f.svals.slice(0, 5)
    const varies = (list: Svals) => new Set(list.map((s) => `${s?.Value}/${s?.Rate}/${s?.Correction}`)).size > 1
    const i = Math.min(Math.max(level, 1), f.svals.length) - 1
    const byOc = [f.svals, f.svals2, f.svals3, f.svals4, f.svals5].map((l) => (l ?? f.svals)[i])
    return { f, levels: varies(byLevel) ? byLevel : byOc }
  })
  return [head, ...lines(np.detail, entries)].join('\n')
}
