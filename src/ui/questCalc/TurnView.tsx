// クエスト計算の 1 ターン分：敵・手順・前衛（NP・スキル・カード・バフ）。
import { useCallback, useState, type CSSProperties, type MouseEvent } from 'react'
import type { CardSetting } from '../../calc/cardMod'
import { MAX_SEALS, SEAL_SLOT, type AutoCrit, type ManualValues, type QcMember, type QcSkill, type QcTurn, type QcTurnResult } from '../../calc/questCalc'
import type { CommandCodeSummary } from '../../data/slim'
import type { CardType, QuestSpec, SkillSpec } from '../../engine/types'
import { Face } from '../shared/common'
import { fieldLabels } from '../shared/traitNames'
import { BuffList, isDebuff } from './BuffList'
import { CardDeck } from './CardDeck'
import { cardInfo } from './cardInfo'
import { CardMenu, type CardMenuAt } from './CardMenu'
import { CommandSeal } from './CommandSeal'
import { EnemyList } from './EnemyList'
import { pct, starText } from './format'
import { ManualMenu } from './ManualMenu'
import type { SavedMember } from './saved'
import { SkillChooser, type Choosing } from './SkillChooser'
import { StepList } from './StepList'
import { useManualMenu } from './useManualMenu'
import { useRowAnimation } from './useRowAnimation'

/** 令呪（NP 100%）。スキルと同じ流れで対象を選ぶ */
const SEAL: SkillSpec = { owner: 'mc', slot: SEAL_SLOT, name: '令呪（NP 100%）', tip: `令呪：前衛 1 騎の NP を 100% 増やす（1 クエストで ${MAX_SEALS} 画まで）`, cooldown: 0, effects: [], relevant: true, needsTarget: true }

export function TurnView({
  wide, ignoreNp, extended, showBuffs, autoCrit, hitTip, reservedAt, onUse, fresh, onShown, quest, turn, no, count, result: r, members, saved, mcSkills, mcIcon, supports, onChange, onAdd, onRemove, canUndo, onUndo, onMoveStep, codes, onCardSetting,
}: {
  codes: CommandCodeSummary[]
  /** 騎の札ごとのコマンドコード・カード強化を変える（null で消す） */
  onCardSetting: (uid: string, key: string, setting: CardSetting | null) => void
  /** 手順の行を別のターンへ移す（kind = スキル / カード、index = そのターンでの位置、toId = 移し先のターン） */
  onMoveStep: (kind: 'skills' | 'cards', index: number, toId: string) => void
  wide: boolean
  ignoreNp: boolean
  /** 控えのスキルも使える */
  extended: boolean
  showBuffs: boolean
  autoCrit: AutoCrit
  hitTip: boolean
  /** 後のターンで使う予定なら、その Wave の番号 */
  reservedAt: (actor: string | 'mc', slot: number) => number | null
  onUse: (apply: (t: QcTurn) => QcTurn, actor: string | 'mc', slot: number) => void
  fresh: boolean
  onShown: () => void
  quest: QuestSpec
  turn: QcTurn
  no: number
  count: number
  result: QcTurnResult
  members: QcMember[]
  saved: SavedMember[]
  mcSkills: SkillSpec[]
  mcIcon?: string
  /** サポートの枠の番号 */
  supports: number[]
  onChange: (fn: (t: QcTurn) => QcTurn) => void
  onAdd: () => void
  onRemove: () => void
  canUndo: (actor: string | 'mc', slot: number) => boolean
  onUndo: (actor: string | 'mc', slot: number) => void
}) {
  const [choosing, setChoosing] = useState<Choosing | null>(null)
  /** デッキの札の右クリックメニュー */
  const [cardMenu, setCardMenu] = useState<CardMenuAt | null>(null)
  const openCardMenu = (ev: MouseEvent, uid: string, card: CardType, k: number) => {
    ev.preventDefault()
    setCardMenu({ x: ev.clientX, y: ev.clientY, uid, card, k, filter: '' })
  }
  const closeChooser = useCallback(() => setChoosing(null), [])
  const closeCardMenu = useCallback(() => setCardMenu(null), [])
  const { manualMenu, setManualMenu, manualHandlers, press } = useManualMenu()
  const setManual = (key: string, values: ManualValues | undefined) =>
    onChange((t) => {
      const next = { ...t.manual }
      if (values) next[key] = values
      else delete next[key]
      return { ...t, manual: Object.keys(next).length ? next : undefined }
    })
  const { row, remove } = useRowAnimation(fresh, onShown, onRemove)
  const enemies = quest.waves[turn.wave]
  const byUid = new Map(members.map((m) => [m.uid, m]))
  /** このターンの姿（変身後は顔・スキル・宝具・カードが変わる） */
  const specOf = (uid: string) => r.specs[uid] ?? byUid.get(uid)?.spec
  const face = (uid: string, size = 28) => <Face src={specOf(uid)?.face} size={size} />
  const isSupport = (uid: string) => supports.includes(saved.find((s) => s.entry.uid === uid)?.slot ?? -1)
  /** 手順と各ターンの顔。サポートには編成の枠と同じ「サポ」を付ける */
  const markedFace = (uid: string, size = 28) =>
    isSupport(uid) ? (
      <span className="qc-sp">
        {face(uid, size)}
        <span className="tag">サポ</span>
      </span>
    ) : (
      face(uid, size)
    )
  const skillOf = (actor: string | 'mc', slot: number) => (actor === 'mc' ? (slot === SEAL_SLOT ? SEAL : mcSkills[slot]) : specOf(actor)?.skills[slot])

  const addSkill = (s: Omit<QcSkill, 'enemy'>, before = false) => {
    onUse((t) => {
      const skill = { ...s, enemy: r.target }
      // 交代で下がった騎のスキルは、その交代より前に入れる
      const at = before ? t.skills.findIndex((x) => x.swapIn !== undefined && x.target === s.actor) : -1
      return { ...t, skills: at < 0 ? [...t.skills, skill] : [...t.skills.slice(0, at), skill, ...t.skills.slice(at)] }
    }, s.actor, s.slot)
    setChoosing(null)
  }
  /** このターンのオーダーチェンジで下がった騎（交代の前に使うスキルをまだ押せるようにする） */
  const swapped = turn.skills.filter((s, i) => s.swapIn !== undefined && !r.skillErrors[i] && s.target !== undefined && byUid.has(s.target) && !r.front.includes(s.target))
  /** 交代する前の前衛（下がった騎のスキルの対象） */
  const frontBefore = (out: string) => r.front.map((u) => (swapped.some((s) => s.target === out && s.swapIn === u) ? out : u))
  const tapSkill = (actor: string | 'mc', slot: number, before = false) => {
    const sk = skillOf(actor, slot)
    if (!sk) return
    if (sk.choices || sk.orderChange || sk.needsTarget) setChoosing({ actor, slot, orderChange: !!sk.orderChange, choice: !!sk.choices, before })
    else addSkill({ actor, slot }, before)
  }
  const tapTarget = (uid: string) => {
    if (!choosing) return
    addSkill({ actor: choosing.actor, slot: choosing.slot, target: uid, pick: choosing.pick }, choosing.before)
  }
  const tapChoice = (pick: number) => {
    if (!choosing) return
    const { actor, slot, edit, before } = choosing
    if (edit !== undefined) {
      onChange((t) => ({ ...t, skills: t.skills.map((x, k) => (k === edit ? { ...x, pick } : x)) }))
      setChoosing(null)
    } else if (skillOf(actor, slot)?.needsTarget) setChoosing({ ...choosing, choice: false, pick })
    else addSkill({ actor, slot, pick }, before)
  }
  const subs = members.filter((m) => !r.front.includes(m.uid))

  // CT中（使用済み）のスキルは、このターンで使っていれば取り消し、ほかのターンなら設定に従う
  const skillButton = (actor: string | 'mc', slot: number, sk: SkillSpec, ct: number, locked: boolean, before = false) => {
    const used = ct > 0 && !locked
    const here = turn.skills.some((s) => s.actor === actor && s.slot === slot)
    const move = used && !here
    const undo = used && !move && canUndo(actor, slot)
    const later = used || locked ? null : reservedAt(actor, slot)
    return (
      <button
        key={slot}
        className={`qc-skill ${used ? 'used' : ''} ${later ? 'reserved' : ''} ${here ? 'here' : ''}`}
        aria-label={sk.name}
        data-tip={sk.tip}
        disabled={locked || r.skipped || (used && !move && !undo)}
        onClick={() => (used && !move ? onUndo(actor, slot) : tapSkill(actor, slot, before))}
      >
        {sk.icon ? <img src={sk.icon} alt="" loading="lazy" /> : `S${slot + 1}`}
        {actor !== 'mc' && isSupport(actor) && <span className="tag qc-skill-sp">サポ</span>}
        {used && <span className="qc-ct">CT{ct}</span>}
        {here && <span className="qc-resv">使用</span>}
        {later && (
          <span className="qc-resv">
            {later}W
            <br />
            使用
          </span>
        )}
      </button>
    )
  }

  const info = cardInfo({ saved, codes, specOf, result: r, hitTip })
  const steps = (
    <StepList
      turn={turn}
      result={r}
      info={info}
      specOf={specOf}
      skillOf={skillOf}
      face={markedFace}
      isSupport={isSupport}
      mcIcon={mcIcon}
      autoCrit={autoCrit}
      wide={wide}
      enemyCount={enemies.length}
      enemyArea={
        <>
          {wide && (
            <small className="muted">
              Wave {turn.wave + 1}
              {count > 1 && ` - ${no} ターン目`}
            </small>
          )}
          <EnemyList enemies={enemies} result={r} showBuffs={showBuffs} face={face} manualHandlers={manualHandlers} press={press} onTarget={(i) => onChange((t) => ({ ...t, target: i }))} />
        </>
      }
      onChange={onChange}
      onMoveStep={onMoveStep}
      onEditChoice={(actor, slot, edit) => setChoosing({ actor, slot, orderChange: false, choice: true, edit })}
      onCardMenu={openCardMenu}
    />
  )
  const buffsOf = (uid: string) => <BuffList list={(r.buffs[uid] ?? []).filter((b) => showBuffs || (isDebuff(b) && !b.passive))} face={face} />

  return (
    <div className="qc-turnrow" ref={row}>
      {wide && steps}
      <div className={`qc-turn ${r.skipped ? 'skipped' : ''} ${extended ? 'ext' : ''}`}>
        <h4>
          Wave {turn.wave + 1}
          {count > 1 && ` - ${no} ターン目`}
          {(r.skipped || r.cleared) && <small className="muted">{r.skipped ? '撃破済み' : '全て撃破'}</small>}
          {/* スキルでフィールドが変わったターンだけ出す */}
          {fieldLabels(r.field).join() !== fieldLabels(quest.fieldTraits).join() && <small className="qc-field">フィールド：{fieldLabels(r.field).join('・')}</small>}
          <span className="qc-head-right">
            {count > 1 && (
              <button className="mini danger" onClick={remove}>
                このターンを削除
              </button>
            )}
            <small className="muted">★{starText(r.stars)}</small>
          </span>
        </h4>

        <div className="qc-board with-mc">
          {r.front.map((uid) => {
            const entry = saved.find((s) => s.entry.uid === uid)?.entry
            return (
              <div key={uid} className="qc-column">
                <span className="qc-owner qc-manual-target" data-tip="右クリックでバフ・デバフを手動で追加（このターンのみ）" {...manualHandlers(uid)}>
                  {markedFace(uid, 36)}
                </span>
                <span className={`qc-np oc${Math.min(3, Math.floor(r.gauges[uid] / 10000))}`} role="meter" aria-label="NP" aria-valuenow={Math.floor(r.gauges[uid] / 100)} aria-valuemax={300}>
                  <i style={{ width: `${Math.min(100, r.gauges[uid] / 100)}%` }} />
                  <b>NP {pct(r.gauges[uid])}</b>
                </span>
                {/* 誰かが減っていたら全員に出して、列の高さを揃える */}
                {r.front.some((u) => r.hp[u] < r.maxHp[u]) && (
                  <span className="qc-allyhp" style={{ '--hp': `${(r.hp[uid] / (r.maxHp[uid] || 1)) * 100}%` } as CSSProperties}>
                    HP {r.hp[uid].toLocaleString()}
                  </span>
                )}
                <span className="qc-skills">{specOf(uid)!.skills.map((sk, k) => skillButton(uid, k, sk, r.cooldowns[uid][k], entry?.skills[k] === 0))}</span>
                <CardDeck uid={uid} unit={specOf(uid)!} turn={turn} result={r} ignoreNp={ignoreNp} info={info} onChange={onChange} onCardMenu={openCardMenu} />
                {buffsOf(uid)}
              </div>
            )
          })}
          <div className="qc-column qc-mccol">
            <span className="qc-owner">
              <span className="step-mc">マスター</span>
            </span>
            {mcSkills.length > 0 && <span className="qc-skills">{mcSkills.map((sk, k) => skillButton('mc', k, sk, r.mcCooldowns[k], false))}</span>}
            <button className="qc-seal-btn" aria-label={`令呪（残り ${r.seals}）`} data-tip={`${SEAL.tip}。残り ${r.seals} 画`} disabled={r.skipped || r.seals <= 0} onClick={() => tapSkill('mc', SEAL_SLOT)}>
              <CommandSeal left={r.seals} />
            </button>
            <button
              className="qc-buff-btn"
              data-tip="このターンだけのバフ・デバフを手動で追加"
              onClick={(ev) => setManualMenu({ x: ev.clientX, y: ev.clientY, key: 'all' })}
            >
              ＋バフ
              {turn.manual && <small>（{Object.keys(turn.manual).length}）</small>}
            </button>
          </div>
          {extended &&
            subs.map((m) => {
              const entry = saved.find((s) => s.entry.uid === m.uid)?.entry
              const dead = r.dead.includes(m.uid)
              return (
                <div key={m.uid} className="qc-column qc-bench">
                  <span className="qc-owner qc-manual-target" {...manualHandlers(m.uid)}>
                    {markedFace(m.uid, 36)}
                    <small className="muted">{dead ? '戦闘不能' : '控え'}</small>
                  </span>
                  <span className="qc-np" role="meter" aria-label="NP" aria-valuenow={Math.floor(r.gauges[m.uid] / 100)} aria-valuemax={300}>
                    <i style={{ width: `${Math.min(100, r.gauges[m.uid] / 100)}%` }} />
                    <b>NP {pct(r.gauges[m.uid])}</b>
                  </span>
                  <span className="qc-skills">{specOf(m.uid)!.skills.map((sk, k) => skillButton(m.uid, k, sk, r.cooldowns[m.uid][k], dead || entry?.skills[k] === 0))}</span>
                  {buffsOf(m.uid)}
                </div>
              )
            })}
          {choosing && (
            <SkillChooser
              choosing={choosing}
              skill={skillOf(choosing.actor, choosing.slot)}
              front={r.front}
              subs={subs.filter((m) => !r.dead.includes(m.uid))}
              targets={choosing.before && choosing.actor !== 'mc' ? frontBefore(choosing.actor) : r.front}
              face={face}
              onChange={setChoosing}
              onChoice={tapChoice}
              onTarget={tapTarget}
              onUse={(s) => addSkill(s)}
              onClose={closeChooser}
            />
          )}
        </div>

        {swapped.map(({ target: out }) => {
          const entry = saved.find((s) => s.entry.uid === out)?.entry
          return (
            <div key={out} className="qc-out">
              <small className="muted">交代前</small>
              {markedFace(out!, 28)}
              <span className="qc-skills">{specOf(out!)!.skills.map((sk, k) => skillButton(out!, k, sk, r.cooldowns[out!][k], entry?.skills[k] === 0, true))}</span>
            </div>
          )
        })}

        {!wide && steps}

        {manualMenu && <ManualMenu at={manualMenu} turn={turn} no={no} count={count} enemies={enemies} byUid={byUid} front={r.front} face={face} onSelect={(key) => setManualMenu({ ...manualMenu, key })} onSet={setManual} onClose={() => setManualMenu(null)} />}

        {cardMenu && (
          <CardMenu
            at={cardMenu}
            setting={info.settingOf(cardMenu.uid, cardMenu.card, cardMenu.k)}
            codes={codes}
            face={face}
            onSet={onCardSetting}
            onFilter={(filter) => setCardMenu({ ...cardMenu, filter })}
            onClose={closeCardMenu}
          />
        )}

        {r.attacks.length > 0 && (
          <div className="qc-row">
            <small className="muted">攻撃後の NP：</small>
            {r.front.map((uid) => (
              <span key={uid} className="qc-row">
                <Face src={(r.specsAfter[uid] ?? byUid.get(uid)?.spec)?.face} size={20} />
                <small>{pct(r.gaugesAfter[uid])}</small>
              </span>
            ))}
          </div>
        )}
        {/* 下辺に重ねる。近づくと浮かび上がる */}
        <div className="qc-add-turn">
          <button className="mini" onClick={onAdd}>
            ＋このWaveにターンを追加
          </button>
        </div>
      </div>
    </div>
  )
}
