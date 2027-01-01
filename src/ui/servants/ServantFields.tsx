import type { ReactNode } from 'react'
import type { BasicServant, NiceSkill } from '../../data/atlasTypes'
import { ATK_FOU_IMAGE } from '../../data/assets'
import { getServant } from '../../data/atlas'
import { formOf } from '../../data/skillForms'
import { latestSkills } from '../../engine/parse/skills'
import { chosenNp } from '../../engine/parse/unit'
import { skillTip } from '../../engine/describe'
import { GRAND_ATK, SPACE_ERESH_ID, type ServantEntry } from '../../state/store'
import { FouInput } from '../shared/FouInput'
import { npSecondsNote, npSecondsOf } from '../../data/npSeconds'
import { Face, NumberInput, AssetImg } from '../shared/common'
import { useAsync } from '../shared/hooks'
import { CLASS_LABEL } from '../shared/constants'
import { appmediaSearchUrl } from '../shared/links'
import { RandomSelect } from './RandomSelect'
import { VariantSelect } from './VariantSelect'
import { WheelNumber } from '../shared/WheelNumber'
import { StepperInput } from '../shared/StepperInput'
import { ClassIcon } from './ServantGrid'

/** レアリティごとの最終再臨時のレベル上限 */
const NATURAL_MAX_LEVEL: Record<number, number> = { 5: 90, 4: 80, 3: 70, 2: 65, 1: 60, 0: 65 }

/** ATK フォウの画像（日輪のフォウくん） */

/** 0（未開放）は「-」で表す */
const skillText = (v: number) => (v === 0 ? '-' : String(v))

/**
 * 1 騎分の育成状況の入力欄。詳細パネルと登録済み一覧で共用する。
 * 1 行目：名前・クラス・レアリティ・レベル、2 行目：スキルと宝具、3 行目：アペンド、4 行目：フォウなど
 */
export function ServantFields({
  entry: e,
  servant: b,
  defaultNpSeconds,
  onPatch,
  onDelete,
  label,
  otherGrand,
  showVariants,
  ceRow,
  icons,
  onFaceClick,
  underFace,
  moreExtra,
  support,
}: {
  entry: ServantEntry
  servant?: BasicServant
  defaultNpSeconds: number
  onPatch: (p: Partial<ServantEntry>) => void
  onDelete: () => void
  /** 名前の後ろに付ける見出し（「2 騎目」など） */
  label?: ReactNode
  /** 別にグランドに指定されているサーヴァントの名前（あれば警告する） */
  otherGrand?: string
  /** 宝具・スキルの選択（形態変化・宝具タイプ変更）を出す。詳細パネルだけ（一覧では出さない） */
  showVariants?: boolean
  /** 概念礼装を選ぶ行（枠の中の最後に出す） */
  ceRow?: ReactNode
  /** スキル・アペンドの入力欄の横にアイコンを出す */
  icons?: boolean
  /** 顔画像を押したとき（サーヴァントの入れ替え） */
  onFaceClick?: () => void
  /** 顔画像の下に置くもの（概念礼装） */
  underFace?: ReactNode
  /** 「その他」の中の最後に置くもの（情報欄だけ） */
  moreExtra?: ReactNode
  /** サポートの指定（クエスト計算の情報欄だけ） */
  support?: { checked: boolean; onChange: (on: boolean) => void }
}) {
  const svt = useAsync(async () => (icons ? getServant(e.svtId) : undefined), [icons, e.svtId])
  const loaded = svt.data?.id === e.svtId ? svt.data : undefined
  const skills = loaded ? latestSkills(loaded.skills, loaded.id, e.skillIds) : []
  const appends = loaded ? [...loaded.appendPassive].sort((x, y) => x.num - y.num) : []
  /** 宝具倍率（%。攻撃宝具だけ。効果が 2 つに分かれている宝具は足す） */
  const damage = loaded ? chosenNp(loaded, formOf(e.svtId, e.skillIds)?.np ?? e.npId)?.functions.filter((f) => f.funcType.startsWith('damageNp') && f.funcTargetTeam !== 'player') : undefined
  const npRate = damage?.reduce((sum, f) => sum + Number(f.svals[Math.min(Math.max(e.npLevel, 1), f.svals.length) - 1]?.Value ?? 0), 0)
  const icon = (s?: NiceSkill) =>
    s?.icon && <img className="field-icon" src={s.icon} alt={s.name} width={24} height={24} loading="lazy" />
  /** アイコンを出すときは、アイコンと入力欄を 1 組にする */
  const withIcon = (key: number, s: NiceSkill | undefined, level: number, input: ReactNode, onIcon?: () => void) =>
    icons ? (
      <span key={key} className="icon-field">
        <span className="icon-tip" data-tip={s ? skillTip(s, level) : undefined}>
          {onIcon && s ? (
            <button type="button" className="icon-btn" aria-label={`${s.name}のレベルを10と未開放で切り替える`} onClick={onIcon}>
              {icon(s)}
            </button>
          ) : (
            icon(s)
          )}
        </span>
        {input}
      </span>
    ) : (
      input
    )
  // 情報欄（icons）は、クラス・レベル・ATK を 1 行にし、グランド・霊基・宝具タイプ・絆などを「その他」にまとめる
  const setAppend = (i: number, v: number) => {
    const appends = [...e.appends] as ServantEntry['appends']
    appends[i] = v
    onPatch({ appends })
  }
  const natural = b === undefined ? undefined : NATURAL_MAX_LEVEL[b.rarity]
  /** いまのレベル・フォウ・グランドでの ATK（礼装は含まない） */
  const baseAtk = loaded?.atkGrowth[Math.min(Math.max(e.level, 1), loaded.atkGrowth.length) - 1]
  const atk = baseAtk === undefined ? undefined : baseAtk + e.fou + (e.grand ? GRAND_ATK : 0)
  const levelPresets = [...new Set([natural, 100, 110, 120].filter((v): v is number => v !== undefined))].map((lv) => [lv === natural ? '上限' : String(lv), lv] as const)
  const levelInput = (
    <span className="field">
      Lv
      {icons ? (
        <StepperInput value={e.level} min={1} max={120} label="レベル" presets={levelPresets} steps={[10, 1]} onChange={(v) => onPatch({ level: v })} />
      ) : (
        <NumberInput value={e.level} min={1} max={120} width={52} onChange={(v) => onPatch({ level: v })} />
      )}
      {!icons &&
        levelPresets.map(([text, lv]) => (
          <button key={lv} className={`mini ${e.level === lv ? 'active' : ''}`} title={lv === natural ? '最終再臨時の上限' : undefined} onClick={() => onPatch({ level: lv })}>
            {text}
          </button>
        ))}
    </span>
  )
  const face = <Face src={formOf(e.svtId, e.skillIds)?.face ?? b?.face} size={52} />
  /** 絆レベル（スペース・エレシュキガルだけ）とグランドの指定 */
  const special = (
    <>
      {(e.svtId === SPACE_ERESH_ID || loaded?.extraPassive?.some((p) => p.extraPassive.some((x) => x.condFriendshipRank))) && (
        <label title={e.svtId === SPACE_ERESH_ID ? '絆レベル。5 以上で、戦闘開始時のマスター好感度が +5 される（宝具の威力に効く。スターティングメンバーなら更に +5）' : '絆レベル。絆が条件のイベント特攻（絆の力・流星の絆）の段階が決まる'}>
          絆
          <NumberInput value={e.bond ?? 0} min={0} max={15} width={44} onChange={(v) => onPatch({ bond: v })} />
        </label>
      )}
      <label title={icons ? 'グランドサーヴァントに指定している（ATK +1000。自分の騎はクラス枠ごとに 1 騎）' : 'グランドサーヴァントに指定している（ATK +1000。同時に 1 騎だけ）'}>
        <input type="checkbox" checked={!!e.grand} onChange={(ev) => onPatch({ grand: ev.target.checked })} />
        グランド
      </label>
    </>
  )
  return (
    <div className="svt-card">
      <div className="svt-card-head">
        {onFaceClick || underFace ? (
          <span className="svt-face-col">
            <span className="face-wrap">
              {onFaceClick ? (
                <button className="face-btn" aria-label="サーヴァントを入れ替える" data-tip="サーヴァント入れ替え" onClick={onFaceClick}>
                  {face}
                </button>
              ) : (
                face
              )}
              {icons && (
                <button type="button" className="face-x" aria-label="編成から外す" data-tip="編成から外す" onClick={onDelete}>
                  ×
                </button>
              )}
            </span>
            {underFace}
          </span>
        ) : (
          <Face src={formOf(e.svtId, e.skillIds)?.face ?? b?.face} size={40} />
        )}
        <div className="svt-card-title">
          <div className="svt-card-name">
            {b ? (
              <a href={appmediaSearchUrl(b.name)} target="_blank" rel="noopener noreferrer" title="AppMedia で検索（別タブ）">
                {b.name}
              </a>
            ) : (
              e.svtId
            )}
            {label && <small className="muted"> {label}</small>}
          </div>
          <div className="svt-card-sub">
            {icons ? (
              b && (
                <span className="class-mark" title={CLASS_LABEL[b.className] ?? b.className}>
                  <ClassIcon className={b.className} size={22} />
                </span>
              )
            ) : (
              <small className="muted">{b ? `${CLASS_LABEL[b.className] ?? b.className} ★${b.rarity}` : ''}</small>
            )}
            {levelInput}
            {icons && atk !== undefined && <span className="qc-atk">ATK {atk.toLocaleString()}</span>}
          </div>
          {icons && ceRow}
        </div>
      </div>
      <div className={`svt-card-row ${icons ? 'with-icons' : ''}`}>
        <span className="field" title={icons ? undefined : 'スキルレベル（- = 未開放）。数字を上下にドラッグして変えます'}>
          {!icons && <span className="field-label">スキル</span>}
          {e.skills.map((lv, i) => withIcon(i, skills[i], lv, (
            <WheelNumber
              key={i}
              value={lv}
              min={0}
              max={10}
              format={skillText}
              loopFrom={1}
              title={`スキル${i + 1}`}
              stepper={icons}
              onChange={(v) => {
                const skills = [...e.skills] as ServantEntry['skills']
                skills[i] = v
                onPatch({ skills })
              }}
            />
          )))}
        </span>
        <span className="field np-field" title={icons ? undefined : '宝具レベル。数字を上下にドラッグして変えます'}>
          宝具
          <span className={icons ? 'icon-field' : undefined}>
            <WheelNumber value={e.npLevel} min={1} max={5} title="宝具レベル" stepper={icons} onChange={(v) => onPatch({ npLevel: v })} />
          </span>
          {!!npRate && <small className="np-rate">倍率 {npRate / 10}%</small>}
        </span>
      </div>
      {showVariants && !icons && <VariantSelect entry={e} onPatch={onPatch} />}
      <div className={`svt-card-row ${icons ? 'with-icons' : ''}`}>
        <span className="field" title={icons ? undefined : 'アペンドスキル 1〜5 のレベル（- = 未開放）。2 番目が開始時 NP チャージ。数字を上下にドラッグして変えます'}>
          {!icons && <span className="field-label">アペンド</span>}
          {e.appends.map((lv, i) => withIcon(i, appends[i]?.skill, lv, (
            <WheelNumber
              key={i}
              value={lv}
              min={0}
              max={10}
              format={skillText}
              title={`アペンド${i + 1}`}
              stepper={icons}
              onChange={(v) => setAppend(i, v)}
            />
          ), () => setAppend(i, lv === 10 ? 0 : 10)))}
        </span>
      </div>
      {e.grand && otherGrand && <p className="error">グランドはクラス枠ごとに 1 騎です（{otherGrand} も指定されています）。</p>}
      <div className="svt-card-row">
        <span className={`field ${icons ? 'fou-box' : ''}`}>
          {icons ? <AssetImg className="fou-img" src={ATK_FOU_IMAGE} alt="ATKフォウ" title="ATKフォウ" width={30} height={30} loading="lazy" /> : 'ATKフォウ'}
          {icons ? <FouInput value={e.fou} onChange={(v) => onPatch({ fou: v })} /> : <NumberInput value={e.fou} min={0} max={3000} width={64} onChange={(v) => onPatch({ fou: v })} />}
        </span>
        {!icons && special}
        <label
          title={`宝具演出の秒数。空欄なら表の値（無ければ設定の既定値）を使います。${
            npSecondsNote(b?.collectionNo) ? `条件つきで ${npSecondsNote(b?.collectionNo)} に変わります。` : ''
          }`}
        >
          宝具秒数
          <input
            type="number"
            style={{ width: 56 }}
            value={e.npSeconds ?? ''}
            placeholder={String(npSecondsOf(b?.collectionNo) ?? defaultNpSeconds)}
            onChange={(ev) => onPatch({ npSeconds: ev.target.value === '' ? undefined : Number(ev.target.value) })}
          />
        </label>
        {!icons && (
          <button className="danger mini" onClick={onDelete}>
            削除
          </button>
        )}
      </div>
      {icons && (
        <>
          <details className="svt-more">
            <summary>その他</summary>
            <div className="svt-card-row">
              {support && (
                <label title="サポート（フレンド）の騎にする。何騎でも指定できます">
                  <input type="checkbox" checked={support.checked} onChange={(ev) => support.onChange(ev.target.checked)} />
                  サポート
                </label>
              )}
              {special}
            </div>
            {showVariants && <VariantSelect entry={e} onPatch={onPatch} />}
            {loaded && <RandomSelect entry={e} servant={loaded} onPatch={onPatch} />}
            {moreExtra}
          </details>
        </>
      )}
      {!icons && loaded && <RandomSelect entry={e} servant={loaded} onPatch={onPatch} />}
      {!icons && ceRow}
    </div>
  )
}
