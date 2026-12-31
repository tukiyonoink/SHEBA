// 画面の説明チップ用の文（計算には使わない）。
// ゲームの説明文を「＆」「＋」で 1 効果 1 行に分け、設定しているレベルの値を各行に書き足す。
//   【朝のひばり EX】(CT6)
//   味方単体のNPを増やす(50%)
//   &「ターン終了時に自身のNPを減らす状態(1回/20%)」<強化扱い>を付与【デメリット】
//   +スター獲得(20個)
// 宝具のオーバーチャージで変わる値は、5 段階を「/」で並べる。
import type { NiceFunction, NiceNP, NiceSkill, SVal } from '../data/atlasTypes'

/** 値を出す段階（スキルは設定しているレベルの 1 つ、宝具は OC1〜5 の 5 つ） */
type Svals = (SVal | undefined)[]

/** 1 回の説明で使う効果と、出す値 */
interface Entry {
  f: NiceFunction
  levels: Svals
}

const round = (v: number) => Math.round(v * 100) / 100

/** 値の並びを「50%」か、段階で違えば「10/20/30%」の形にする（全部 0 なら空） */
function values(list: (number | undefined)[], unit: string, scale: number): string {
  if (!list.some((v) => typeof v === 'number' && v !== 0)) return ''
  const shown = list.map((v) => round((typeof v === 'number' ? v : 0) / scale))
  return `${new Set(shown).size === 1 ? shown[0] : shown.join('/')}${unit}`
}

/** buff や function の種類ごとの、値の単位と割る数 */
function unitOf(f: NiceFunction): [string, number] | null {
  if (f.funcType.startsWith('damageNp')) return ['%', 10]
  if (f.funcType.startsWith('addState')) {
    const t = f.buffs[0]?.type ?? ''
    if (t === 'regainNp' || t === 'regainNpParty') return ['%', 100]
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
export function amountOf({ f, levels }: Entry, segment: string): string {
  // 中で別のスキルを呼ぶ効果（ターン終了時に NP 減少など）は、呼び先の値を出す
  if (/Function/.test(f.buffs[0]?.type ?? '')) {
    // 「」の中に効果がいくつもあるときは、どの値か決められないので出さない
    if (/「[^」]*[＆＋]/.test(segment)) return ''
    const sub = f.sub?.find((x) => forPlayer(x) && unitOf(x))
    if (!sub) return ''
    const unit = unitOf(sub)!
    return values(levels.map((s) => sub.svals[Math.min((s?.Value2 as number | undefined) ?? 1, sub.svals.length) - 1]?.Value), ...unit)
  }
  // 敵のチャージを減らす効果の値は、プレイヤー側では段数（説明文にある）なので確率だけ出す
  const unit = segment.includes('チャージを') ? null : unitOf(f)
  const value = unit ? values(levels.map((s) => s?.Value), ...unit) : ''
  const rates = levels.map((s) => s?.Rate)
  // 100% 未満か、オーバーチャージで変わるときに出す
  const uncertain = rates.every((r) => typeof r === 'number' && r > 0) && (rates.some((r) => (r as number) < 1000) || new Set(rates).size > 1)
  const chance = uncertain ? values(rates as number[], '%', 10) : ''
  if (chance && (!value || segment.includes('確率'))) return [value, `確率${chance}`].filter(Boolean).join('・')
  const bonus = /^damageNp(State)?Individual(Fix)?$/.test(f.funcType) ? values(levels.map((s) => s?.Correction as number | undefined), '%', 10) : ''
  // HP が少ないほど威力が上がる宝具の、上乗せの最大値
  const low = f.funcType === 'damageNpHpratioLow' ? values(levels.map((s) => s?.Target as number | undefined), '%', 10) : ''
  return [value, bonus && `特攻${bonus}`, low && `最大+${low}`].filter(Boolean).join('・')
}

const buffType = (...types: string[]) => (f: NiceFunction) => f.funcType.startsWith('addState') && types.includes(f.buffs[0]?.type ?? '')
const func = (re: RegExp) => (f: NiceFunction) => re.test(f.funcType)
const resist = (name: string) => (f: NiceFunction) => buffType('upDefencecommandall', 'downDefencecommandall')(f) && f.buffs[0].name.includes(name)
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
  [/クリティカル威力(?!耐性)/, buffType('upCriticaldamage', 'downCriticaldamage')],
  [/クリティカル発生/, buffType('upCriticalrate', 'downCriticalrate')],
  [/宝具威力/, buffType('upNpdamage', 'downNpdamage')],
  [/チャージ段階|オーバーチャージ/, buffType('upChagetd')],
  [/特攻/, buffType('upDamage', 'upDamageIndividuality', 'upDamageIndividualityActiveonly')],
  [/与ダメージプラス/, buffType('addDamage')],
  [/ダメージカット/, buffType('subSelfdamage')],
  [/付与成功率/, buffType('upGrantstate', 'downGrantstate')],
  [/弱体耐性/, buffType('upTolerance', 'downTolerance')],
  [/防御力/, buffType('upDefence', 'downDefence')],
  [/Arts攻撃耐性/, resist('Arts')],
  [/Buster攻撃耐性/, resist('Buster')],
  [/Quick攻撃耐性/, resist('Quick')],
  [/クリティカル威力耐性/, buffType('upDefenceCriticaldamage', 'downDefenceCriticaldamage')],
  [/被ダメージが増える|被ダメージプラス/, buffType('addSelfdamage')],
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

/** アペンドなどの説明の穴（{{1:Value:m}} = 1 番目の効果の値を 1/10 して）を、そのレベル（未開放は 1）の値で埋める */
export function fillDetail(detail: string, functions: NiceFunction[], level = 1): string {
  return detail.replace(/\{\{(\d+):(\w+):(\w+)\}\}/g, (_, n: string, field: string, format: string) => {
    const svals = functions[Number(n) - 1]?.svals ?? []
    const s = svals[Math.min(Math.max(level, 1), svals.length) - 1]
    return values([s?.[field] as number | undefined], '', format === 'm' ? 10 : format === 'y' ? 100 : 1) || '?'
  })
}

/**
 * プレイヤーが使うときに働く効果か。funcTargetTeam は対象の陣営なので、
 * 敵が対象の効果は「enemy」、味方が対象の効果は「player」のほうがプレイヤーの使う分（もう一方は敵が使うとき用）
 */
export const forPlayer = (f: NiceFunction) => f.funcTargetTeam !== (f.funcTargetType.startsWith('enemy') ? 'player' : 'enemy')

/** 説明の行ごとに、値を持つ効果を対応させる */
function matchLines(detail: string, entries: Entry[]): { mark: string; text: string; used?: Entry }[] {
  const rest = entries.filter((e) => forPlayer(e.f) && !e.f.funcquestTvals?.length)
  return splitEffects(detail).map(({ mark, text }) => {
    for (const [word, match] of RULES) {
      if (!word.test(text)) continue
      const i = rest.findIndex((e) => match(e.f))
      if (i < 0) continue
      let [used] = rest.splice(i, 1)
      // 威力が 2 つの効果に分かれている宝具（アーラシュ）は足して出す
      if (used.f.funcType === 'damageNp') {
        for (let k = rest.findIndex((e) => e.f.funcType === 'damageNp'); k >= 0; k = rest.findIndex((e) => e.f.funcType === 'damageNp')) {
          const [more] = rest.splice(k, 1)
          used = { f: used.f, levels: used.levels.map((s, j) => s && { ...s, Value: (s.Value ?? 0) + (more.levels[j]?.Value ?? 0) }) }
        }
      }
      return { mark, text, used }
    }
    return { mark, text }
  })
}

const lines = (detail: string, entries: Entry[]) => matchLines(detail, entries).map(({ mark, text, used }) => mark + (used ? withAmount(text, amountOf(used, text)) : text))

/** レベルで値が変わる効果の表の 1 行 */
export interface LevelRow {
  label: string
  values: string[]
}

/** entries の levels をレベル順（添字 0 = Lv1）にしたものから、値が変わる行だけを作る */
function levelRows(detail: string, entries: Entry[], count: number): LevelRow[] {
  const matched = matchLines(detail, entries)
  const used = new Set(matched.map((m) => m.used?.f))
  // 説明の行に対応しなかった効果（1 文に複数の効果があるものなど）は、効果の名前で行を足す
  const others = entries
    .filter(({ f }) => !used.has(f) && forPlayer(f) && !f.funcquestTvals?.length && !f.funcType.startsWith('damageNp'))
    .map((e) => ({ text: e.f.buffs[0]?.name || (/^gainNp/.test(e.f.funcType) ? 'NP増加' : /^gainStar/.test(e.f.funcType) ? 'スター獲得' : /^gainHp/.test(e.f.funcType) ? 'HP回復' : ''), used: e }))
  const rows = [...matched, ...others].flatMap(({ text, used }) => {
    if (!used || !text) return []
    let values = Array.from({ length: count }, (_, i) => amountOf({ f: used.f, levels: [used.levels[i]] }, text))
    // 「確率」は見出しに回す（100% になるレベルは値が空になるので埋める）
    const chance = values.some((v) => v.includes('確率'))
    if (chance) values = values.map((v) => v.replace('確率', '') || '100%')
    return new Set(values).size > 1 ? [{ label: chance && !text.includes('確率') ? `${text}（確率）` : text, values }] : []
  })
  // 対象違いで同じ内容の行は 1 つにする
  return [...new Map(rows.map((r) => [`${r.label}:${r.values.join()}`, r])).values()]
}

/** スキルレベルごとの CT と効果量 */
export function skillTable(skill: NiceSkill): LevelRow[] {
  const count = Math.max(skill.coolDown.length, ...skill.functions.map((f) => f.svals.length))
  if (!skill.detail || count < 2) return []
  const ct = new Set(skill.coolDown).size > 1 ? [{ label: 'CT', values: skill.coolDown.map(String) }] : []
  return [...ct, ...levelRows(formDetail(skill.detail, skill.id), skill.functions.map((f) => ({ f, levels: f.svals })), count)]
}

/** 宝具レベルごとの効果量（OC は 1 段階目） */
export function npTable(np: NiceNP): LevelRow[] {
  if (!np.detail) return []
  return levelRows(np.detail, np.functions.map((f) => ({ f, levels: f.svals })), 5)
}

/** 姿ごとに効果が違うスキル：そのスキル ID が使う段落の見出し */
const FORM_SECTION: Record<number, string> = {
  // U-オルガマリー
  2512650: '第三',
  2513450: '第三',
  2514650: '第三',
  2516650: '第一',
  2517450: '第一',
  2518650: '第一',
  // プトレマイオス
  2281650: '第1・第2',
  2281675: '第3段階',
  // メリュジーヌ
  888550: '第1・第2',
  888575: '第3段階',
  // ジキル＆ハイド
  2694801: 'ジキル',
  2694851: 'ハイド',
}

/** 説明文から、今の姿の段落だけを残す（姿の見出しより前の注意書きは残す） */
export function formDetail(detail: string, id: number): string {
  const word = FORM_SECTION[id]
  if (!word) return detail
  const parts = detail.split(/(【[^】]*(?:姿の時|ジキル時|ハイド時)】)/)
  const at = parts.findIndex((p, i) => i % 2 === 1 && p.includes(word))
  return at < 0 ? detail : `${parts[0]}${parts[at + 1]}`.trim()
}

/** スキルの説明チップ。値と CT は設定しているレベルのもの（0 = 未開放はレベル 1 の値） */
export function skillTip(skill: NiceSkill, level: number): string {
  const lv = Math.max(level, 1)
  const at = <T>(list: T[]) => list[Math.min(lv, list.length) - 1]
  const cd = at(skill.coolDown)
  const head = `【${skill.name}】${cd ? `(CT${cd})` : ''}${level === 0 ? ' 未開放' : ''}`
  if (!skill.detail) return head
  // 穴を埋める説明（アペンド）は、値が文の中に入る
  if (skill.detail.includes('{{')) return [head, fillDetail(skill.detail, skill.functions, lv)].join('\n')
  return [head, ...lines(formDetail(skill.detail, skill.id), skill.functions.map((f) => ({ f, levels: [at(f.svals)] })))].join('\n')
}

/** 宝具の説明チップ。値は設定している宝具レベルのもの。OC で変わる値は OC1〜5 を並べる */
export function npTip(np: NiceNP, level: number): string {
  const head = `【${np.name}】`
  if (!np.detail) return head
  const entries = np.functions.map((f) => {
    const i = Math.min(Math.max(level, 1), f.svals.length) - 1
    return { f, levels: [f.svals, f.svals2, f.svals3, f.svals4, f.svals5].map((l) => (l ?? f.svals)[i]) }
  })
  return [head, ...lines(np.detail, entries)].join('\n')
}

/** 付いているバフの値の文（単位は buff の種類で決まる。値の無いものは空） */
export function buffValue(type: string, value: number): string {
  const unit = unitOf({ funcType: 'addState', buffs: [{ type }] } as unknown as NiceFunction)
  return unit ? values([value], ...unit) : ''
}
