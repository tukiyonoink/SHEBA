// ダメージ式・NP 獲得式の検証。
// 期待値は、実機と照合済みの Chaldea（FGO シミュレータ）のテストケースから移した。
// サーヴァントのステータスは Atlas Academy（JP）の値。
import { describe, expect, it } from 'vitest'
import { calcDamage, calcNpGain, DAMAGE_DEFAULTS, NP_GAIN_DEFAULTS, splitHits } from '../formula'
import type { DamageParams, NpGainParams } from '../formula'

const dmg = (p: Partial<DamageParams> & Pick<DamageParams, 'attack' | 'card'>) => calcDamage({ ...DAMAGE_DEFAULTS, ...p })
const gain = (p: Partial<NpGainParams> & Pick<NpGainParams, 'attackerNpCharge' | 'card'>) =>
  calcNpGain({ ...NP_GAIN_DEFAULTS, ...p })

describe('calcDamage', () => {
  describe('アルトリア（100100, セイバー・地）Lv90 vs 天のキャスター', () => {
    // 宝具：Buster、NP1 = 400%、NP5 = 600%。地→天は 0.9 倍
    const np = { attack: 11221, card: 'buster', isNp: true, damageRate: 4000, attributeAdvantage: 900 } as const
    const base = 12542

    it('NP1 OC1 フォウなし', () => expect(dmg(np)).toBe(base))
    it('宝具は 1st カードボーナス・カード位置の影響を受けない', () => {
      expect(dmg({ ...np, firstCard: 'buster', chainPos: 3 })).toBe(base)
    })
    it('Lv120 + 礼装 2000 + フォウ 1000', () => expect(dmg({ ...np, attack: 14418 + 3000 })).toBe(19469))
    it('NP5', () => expect(dmg({ ...np, damageRate: 6000 })).toBe(18814))
    it('カード性能アップ・耐性ダウン', () => {
      expect(dmg({ ...np, cardBuff: 1500 })).toBe(18814)
      expect(dmg({ ...np, cardBuff: 2137, cardResist: 1637 })).toBe(18814)
    })
    it('乱数', () => expect(dmg({ ...np, random: 1100 })).toBe(15330))
    it('攻撃力アップ・防御力アップ', () => {
      expect(dmg({ ...np, attackBuff: 1180 })).toBe(14800)
      expect(dmg({ ...np, attackBuff: 1540, defenseBuff: 1360 })).toBe(14800)
    })
    it('特殊耐性', () => {
      expect(dmg({ ...np, specialDefenseBuff: 400 })).toBe(7525)
      expect(dmg({ ...np, specialDefenseBuff: 2000 })).toBe(0)
    })
    it('威力アップ・宝具威力アップ・被ダメージ', () => {
      expect(dmg({ ...np, damageBuff: 400 })).toBe(17559)
      expect(dmg({ ...np, damageBuff: 200, npDamageBuff: 200 })).toBe(17559)
      expect(dmg({ ...np, damageBuff: 375, damageDefBuff: 300, npDamageBuff: 325 })).toBe(17559)
    })
    it('特殊威力アップ', () => expect(dmg({ ...np, specialDamageBuff: 400 })).toBe(17559))
    it('与ダメージプラス・被ダメージカット', () => {
      expect(dmg({ ...np, damageAdditionBuff: 400 })).toBe(base + 400)
      expect(dmg({ ...np, damageAdditionBuff: 675, damageReceiveAdditionBuff: -275 })).toBe(base + 400)
      expect(dmg({ ...np, damageReceiveAdditionBuff: -99999999 })).toBe(0)
    })
    it('フォウ 1000 + 光のコヤンスカヤ 2 人', () => {
      expect(dmg({ ...np, attack: 11221 + 1000, attackBuff: 1180, cardBuff: 2500, npDamageBuff: 300 })).toBe(52388)
    })

    // 通常カード
    const card = { attack: 11221, attributeAdvantage: 900 } as const
    it('1st カードボーナス（Buster のみ）', () => {
      expect(dmg({ ...card, card: 'arts', chainPos: 2, firstCard: 'arts' })).toBe(2508)
      expect(dmg({ ...card, card: 'arts', chainPos: 2, firstCard: 'quick' })).toBe(2508)
      expect(dmg({ ...card, card: 'arts', chainPos: 2, firstCard: 'buster' })).toBe(3553)
    })
    it('カード位置の補正', () => {
      const q = { ...card, card: 'quick', cardBuff: 1080, firstCard: 'quick' } as const
      expect(dmg({ ...q, chainPos: 1 })).toBe(1806)
      expect(dmg({ ...q, chainPos: 2 })).toBe(2167)
      expect(dmg({ ...q, chainPos: 3 })).toBe(2528)
    })
    it('クリティカル', () => {
      const c = { ...card, card: 'buster', chainPos: 2, firstCard: 'arts', critical: true } as const
      expect(dmg(c)).toBe(7525)
      expect(dmg({ ...c, criticalDamageBuff: 800 })).toBe(13546)
      expect(dmg({ ...c, criticalDamageBuff: 500, damageBuff: 300 })).toBe(13546)
    })
    it('Buster 1 枚目', () => expect(dmg({ ...card, card: 'buster', firstCard: 'buster' })).toBe(4180))
  })

  describe('アルトリア・オルタ（301900, ランサー・天）Lv80 + フォウ 1000、Buster 1 枚目', () => {
    const p = { attack: 9968 + 1000, card: 'buster', firstCard: 'buster', classAttackRate: 1050 } as const
    it('vs 天のランサー', () => expect(dmg(p)).toBe(4767))
    it('vs 地のルーラー（クラス 0.5 倍・天→地 1.1 倍）', () => {
      expect(dmg({ ...p, classAdvantage: 500, attributeAdvantage: 1100 })).toBe(2622)
    })
  })

  describe('楊貴妃（2500400, フォーリナー・人）Lv90 + フォウ 1000 vs 天のキャスター', () => {
    // 宝具：Arts、NP5 = 1500%、特攻倍率は OC で 150%〜200%。パッシブで与ダメージ +175
    const p = {
      attack: 12342 + 1000,
      card: 'arts',
      isNp: true,
      damageRate: 15000,
      attributeAdvantage: 1100,
      damageAdditionBuff: 175,
    } as const
    it('特攻なし', () => expect(dmg(p)).toBe(45744))
    it('特攻 OC1〜5', () => {
      expect(dmg({ ...p, npSpecificAttackRate: 1500 })).toBe(68529)
      expect(dmg({ ...p, npSpecificAttackRate: 1750 })).toBe(79921)
      expect(dmg({ ...p, npSpecificAttackRate: 1875 })).toBe(85617)
      expect(dmg({ ...p, npSpecificAttackRate: 2000 })).toBe(91314)
    })
  })
})

describe('calcNpGain', () => {
  it('32bit 浮動小数で計算する（Atlas の検証例）', () => {
    // 倍精度で計算すると 767 になる
    expect(
      gain({
        attackerNpCharge: 25,
        card: 'arts',
        chainPos: 3,
        firstCard: 'arts', // マイティチェイン扱い
        cardBuff: 2600,
        cardResist: 1800,
        npGainBuff: 1300,
        critical: true,
      }),
    ).toBe(766)
  })

  describe('楊貴妃（2500400）vs キャスター（敵補正 1.2）', () => {
    const np = { attackerNpCharge: 51, card: 'arts', isNp: true, defenderNpRate: 1200 } as const
    it('宝具 1 hit', () => expect(gain(np)).toBe(183))
    it('宝具は 1st カードボーナス・カード位置の影響を受けない', () => {
      expect(gain({ ...np, firstCard: 'arts', chainPos: 3 })).toBe(183)
    })
    it('カード性能アップ・耐性', () => {
      expect(gain({ ...np, cardBuff: 1500 })).toBe(275)
      expect(gain({ ...np, cardBuff: 1800, cardResist: 1300 })).toBe(275)
      expect(gain({ ...np, cardResist: 50000 })).toBe(0)
    })
    it('NP 獲得量アップ', () => expect(gain({ ...np, npGainBuff: 1300 })).toBe(238))
    it('オーバーキル', () => expect(gain({ ...np, isOverkill: true })).toBe(274))
    it('キャストリア 2 人 + オーバーキル', () => {
      expect(gain({ ...np, cardBuff: 2000, npGainBuff: 1600, isOverkill: true })).toBe(880)
    })

    const card = { attackerNpCharge: 51, defenderNpRate: 1200 } as const
    it('1st カードボーナス（Arts のみ）', () => {
      expect(gain({ ...card, card: 'arts', chainPos: 2, firstCard: 'quick' })).toBe(275)
      expect(gain({ ...card, card: 'arts', chainPos: 2, firstCard: 'buster' })).toBe(275)
      expect(gain({ ...card, card: 'arts', chainPos: 2, firstCard: 'arts' })).toBe(336)
    })
    it('カード位置の補正', () => {
      expect(gain({ ...card, card: 'quick', chainPos: 1, firstCard: 'quick' })).toBe(61)
      expect(gain({ ...card, card: 'quick', chainPos: 2, firstCard: 'quick' })).toBe(91)
      expect(gain({ ...card, card: 'quick', chainPos: 3, firstCard: 'quick' })).toBe(122)
      expect(gain({ ...card, card: 'buster', chainPos: 2, firstCard: 'quick' })).toBe(0)
      expect(gain({ ...card, card: 'buster', chainPos: 2, firstCard: 'arts' })).toBe(61)
    })
    it('クリティカル', () => {
      expect(gain({ ...card, card: 'arts', chainPos: 2, firstCard: 'arts', critical: true })).toBe(673)
    })
  })

  it('ギルガメッシュ〔キャスター〕（501800）宝具 vs バーサーカー（敵補正 0.8）', () => {
    expect(gain({ attackerNpCharge: 16, card: 'arts', isNp: true, defenderNpRate: 800, cardBuff: 1100 })).toBe(42)
  })

  it('源頼光〔バーサーカー〕（702300）Arts クリティカル + オーバーキル', () => {
    const p = { attackerNpCharge: 46, card: 'arts', firstCard: 'buster', critical: true, npGainBuff: 1450, isOverkill: true } as const
    expect(gain({ ...p, chainPos: 2 })).toBe(900)
    expect(gain({ ...p, chainPos: 3 })).toBe(1200)
  })

  it('アビゲイル（2500100）・ヴラド三世〔バーサーカー〕（700700）Arts 3 枚目', () => {
    const p = {
      card: 'arts',
      firstCard: 'arts',
      critical: true,
      cardBuff: 1800,
      npGainBuff: 1300,
      chainPos: 3,
      isOverkill: true,
    } as const
    expect(gain({ ...p, attackerNpCharge: 25 })).toBe(1149)
    expect(gain({ ...p, attackerNpCharge: 50 })).toBe(2299)
  })
})

describe('splitHits', () => {
  it('端数は最後の hit にまとめ、合計は総ダメージと一致する', () => {
    expect(splitHits(12345, [10, 20, 30, 40])).toEqual([1234, 2469, 3703, 4939])
    expect(splitHits(12345, [16, 12, 12, 8, 16, 12, 24]).reduce((a, b) => a + b)).toBe(12345)
  })
})
