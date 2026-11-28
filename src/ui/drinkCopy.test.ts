import { describe, expect, it } from 'vitest'
import { buildCopyName, normalizedDrinkName } from './drinkCopy'

const zhSuffix = '（副本）'
const zhNumbered = (n: number) => `（副本 ${n}）`
const enSuffix = ' (Copy)'
const enNumbered = (n: number) => ` (Copy ${n})`

function takenOf(...names: string[]): Set<string> {
  return new Set(names.map(normalizedDrinkName))
}

describe('副本名称生成', () => {
  it('无冲突时直接追加本地化后缀', () => {
    expect(buildCopyName({ base: '浓缩', suffix: zhSuffix, numberedSuffix: zhNumbered, taken: takenOf('浓缩') })).toBe('浓缩（副本）')
    expect(buildCopyName({ base: 'Espresso', suffix: enSuffix, numberedSuffix: enNumbered, taken: takenOf('espresso') })).toBe('Espresso (Copy)')
  })

  it('后缀冲突时依次编号', () => {
    const taken = takenOf('浓缩（副本）')
    expect(buildCopyName({ base: '浓缩', suffix: zhSuffix, numberedSuffix: zhNumbered, taken })).toBe('浓缩（副本 2）')
    taken.add(normalizedDrinkName('浓缩（副本 2）'))
    expect(buildCopyName({ base: '浓缩', suffix: zhSuffix, numberedSuffix: zhNumbered, taken })).toBe('浓缩（副本 3）')
  })

  it('基础名过长时截断到 40 字上限', () => {
    const base = '这是一段特别特别长的饮品名称用来测试截断逻辑是否生效啊'
    expect(base).toHaveLength(27)
    const name = buildCopyName({ base: `${base}${base}`, suffix: zhSuffix, numberedSuffix: zhNumbered, taken: takenOf() })
    expect(name).toHaveLength(40)
    expect(name.endsWith('（副本）')).toBe(true)
  })

  it('编号后缀同样遵守 40 字上限', () => {
    const base = 'A'.repeat(40)
    const taken = takenOf(`${'A'.repeat(33)} (Copy)`)
    const name = buildCopyName({ base, suffix: enSuffix, numberedSuffix: enNumbered, taken })
    expect(name).toHaveLength(40)
    expect(name.endsWith(' (Copy 2)')).toBe(true)
  })

  it('冲突比较使用归一化名称，忽略大小写与全半角差异', () => {
    expect(buildCopyName({ base: 'ESPRESSO', suffix: enSuffix, numberedSuffix: enNumbered, taken: takenOf('espresso (copy)') })).toBe('ESPRESSO (Copy 2)')
    expect(buildCopyName({ base: '浓缩', suffix: zhSuffix, numberedSuffix: zhNumbered, taken: takenOf('浓缩（副本）') })).toBe('浓缩（副本 2）')  })

  it('空白基础名返回空串，由调用方跳过', () => {
    expect(buildCopyName({ base: '   ', suffix: zhSuffix, numberedSuffix: zhNumbered, taken: takenOf() })).toBe('')
  })

  it('基础名首尾空白不参与拼接', () => {
    expect(buildCopyName({ base: '  浓缩  ', suffix: zhSuffix, numberedSuffix: zhNumbered, taken: takenOf() })).toBe('浓缩（副本）')
  })
})
