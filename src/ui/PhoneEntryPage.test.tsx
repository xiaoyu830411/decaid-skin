import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { initI18n } from '../i18n'
import type { ProfileRecord } from '../decaid/client'
import { buildPhoneEntrySession, parsePhoneEntrySession, type PhoneEntryDraft } from '../drinks/shareSession'
import { PhoneEntryPage } from './PhoneEntryPage'

const phoneImage = 'data:image/png;base64,iVBORw0KGgo='

vi.mock('./customDrinkIcon', () => ({
  createCustomDrinkIcon: vi.fn().mockResolvedValue({ image: 'data:image/png;base64,iVBORw0KGgo=', themeColor: '#112233', accentColor: '#445566' }),
  CustomIconError: class CustomIconError extends Error { readonly code = 'read' },
}))

function initialDraft(): PhoneEntryDraft {
  return {
    drink: {
      translations: { zh: { name: '临时饮品', description: '临时介绍。', tags: ['临时'] } },
      defaultLanguage: 'zh',
      doseGrams: 18,
      yieldGrams: 36,
      temperatureC: 93,
      recipeNotes: '原备注。',
      roastLevel: 'medium',
      recommendedExtractionSeconds: { min: 25, max: 30 },
      basket: 'standard',
      icon: 'coffee',
    },
    profileId: 'profile:0123456789abcdef0123',
  }
}

function profileRecord(overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    id: 'profile:0123456789abcdef0123',
    visibility: 'visible',
    profile: {
      version: '0.1.4',
      title: 'Classic Italian Espresso',
      author: 'Decent',
      notes: '',
      beverage_type: 'espresso',
      steps: [{ name: 'Extraction', pump: 'pressure', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 30, volume: 100, weight: 36, pressure: 9 }],
      tank_temperature: 0,
      target_weight: 36,
      target_volume: null,
      target_volume_count_start: 0,
    },
    ...overrides,
  }
}

interface SessionSlot {
  session: unknown
}

function fakeClient(slot: SessionSlot, profiles: ProfileRecord[] = [profileRecord()]) {
  return {
    getStore: vi.fn().mockImplementation(<T,>(_namespace: string, _key: string): Promise<T | null> => Promise.resolve(slot.session as T | null)),
    setStore: vi.fn().mockImplementation((_namespace: string, _key: string, _value: unknown): Promise<void> => Promise.resolve()),
    getProfiles: vi.fn().mockImplementation((): Promise<ProfileRecord[]> => Promise.resolve(profiles)),
  }
}

type FakePhoneClient = ReturnType<typeof fakeClient>

async function renderPage(client: FakePhoneClient, token = 'tok-1', language: 'zh' | 'zh-Hant' | 'en' = 'zh') {
  const i18n = await initI18n(language)
  render(
    <I18nextProvider i18n={i18n}>
      <PhoneEntryPage token={token} client={client} />
    </I18nextProvider>,
  )
}

function openSession(now = Date.now()) {
  return buildPhoneEntrySession({ token: 'tok-1', now, initial: initialDraft() })
}

function importSession(now = Date.now()) {
  return buildPhoneEntrySession({ token: 'tok-1', now, mode: 'import' })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('PhoneEntryPage', () => {
  it.each([
    ['zh', '珍珠奶茶'],
    ['zh-Hant', '珍珠奶茶'],
    ['en', 'Bubble Tea'],
  ] as const)('内部 leaf 图标在 %s 界面显示新饮品名称', async (language, label) => {
    const client = fakeClient({ session: openSession() })
    await renderPage(client, 'tok-1', language)

    expect(await screen.findByRole('radio', { name: label })).toBeTruthy()
  })

  it('手机页挂载时解除全局滚动锁定，卸载后恢复', async () => {
    const client = fakeClient({ session: { ...openSession(), pageBackground: '#123456' } })
    await renderPage(client)
    await screen.findByLabelText('饮品名称')
    expect(screen.getByRole('main').style.backgroundColor).toBe('rgb(18, 52, 86)')
    expect(document.documentElement.classList.contains('phone-page')).toBe(true)
    cleanup()
    expect(document.documentElement.classList.contains('phone-page')).toBe(false)
  })

  it('读取 open 会话并按 initial 预填表单与曲线', async () => {
    const profiles = [
      profileRecord(),
      profileRecord({ id: 'profile:hidden00000000000000', visibility: 'hidden' }),
      profileRecord({ id: 'profile:cleaning00000000000', profile: { ...profileRecord().profile, title: 'Clean', beverage_type: 'cleaning' } }),
    ]
    const client = fakeClient({ session: openSession() }, profiles)
    await renderPage(client)

    expect(((await screen.findByLabelText('饮品名称')) as HTMLInputElement).value).toBe('临时饮品')
    expect((screen.getByLabelText('一句话介绍') as HTMLTextAreaElement).value).toBe('临时介绍。')
    expect((screen.getByLabelText('标签') as HTMLInputElement).value).toBe('临时')
    expect((screen.getByLabelText('粉量（克）') as HTMLInputElement).value).toBe('18')
    expect((screen.getByLabelText('液重（克）') as HTMLInputElement).value).toBe('36')
    expect((screen.getByLabelText('水温（°C）') as HTMLInputElement).value).toBe('93')
    expect((screen.getByLabelText('备注') as HTMLTextAreaElement).value).toBe('原备注。')
    expect((screen.getByLabelText('推荐最短秒数') as HTMLInputElement).value).toBe('25')
    expect((screen.getByLabelText('推荐最长秒数') as HTMLInputElement).value).toBe('30')
    const profileSelect = screen.getByLabelText('萃取曲线') as HTMLSelectElement
    expect(profileSelect.value).toBe('profile:0123456789abcdef0123')
    // 隐藏与清洁曲线不出现在选项中：1 个保持项 + 1 个可选曲线。
    expect(profileSelect.options.length).toBe(2)
  })

  it('会话缺失或 token 不符时显示失效', async () => {
    const missing = fakeClient({ session: null })
    await renderPage(missing)
    expect(await screen.findByText('录入链接不存在或已失效。')).toBeTruthy()
    expect(screen.queryByLabelText('饮品名称')).toBeNull()

    cleanup()
    const mismatched = fakeClient({ session: openSession() })
    await renderPage(mismatched, 'tok-other')
    expect(await screen.findByText('录入链接不存在或已失效。')).toBeTruthy()
  })

  it('过期会话显示已过期', async () => {
    const client = fakeClient({ session: openSession(Date.now() - 3 * 60 * 60 * 1000) })
    await renderPage(client)
    expect(await screen.findByText('录入链接已过期，请在平板上重新发起。')).toBeTruthy()
    expect(screen.queryByLabelText('饮品名称')).toBeNull()
  })

  it('读取失败显示错误并可重试', async () => {
    const slot: SessionSlot = { session: openSession() }
    const client = fakeClient(slot)
    client.getStore.mockRejectedValueOnce(new Error('offline'))
    await renderPage(client)
    expect(await screen.findByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(await screen.findByLabelText('饮品名称')).toBeTruthy()
  })

  it('名称为空时不能传回', async () => {
    const client = fakeClient({ session: openSession() })
    await renderPage(client)
    fireEvent.change(await screen.findByLabelText('饮品名称'), { target: { value: '  ' } })
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))
    expect(await screen.findByText('请填写饮品名称。')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalled()
  })

  it('介绍为纯空白且标签清空时仍可传回，空介绍省略且标签保存为空数组', async () => {
    const client = fakeClient({ session: openSession() })
    await renderPage(client)
    fireEvent.change(await screen.findByLabelText('一句话介绍'), { target: { value: '  \n  ' } })
    fireEvent.change(screen.getByLabelText('标签'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))

    expect(await screen.findByText('已传回平板，请在平板上确认并保存。')).toBeTruthy()
    const written = parsePhoneEntrySession(client.setStore.mock.calls[0][2])
    expect(written).not.toBeNull()
    expect(written!.draft?.drink.translations.zh).toEqual({ name: '临时饮品', tags: [] })
  })

  it('提交写回 submitted 会话并显示成功', async () => {
    const slot: SessionSlot = { session: openSession() }
    const client = fakeClient(slot)
    await renderPage(client)
    fireEvent.change(await screen.findByLabelText('饮品名称'), { target: { value: '手机浓缩' } })
    fireEvent.change(screen.getByLabelText('粉量（克）'), { target: { value: '20' } })
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))

    expect(await screen.findByText('已传回平板，请在平板上确认并保存。')).toBeTruthy()
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything())
    const written = parsePhoneEntrySession(client.setStore.mock.calls[0][2])
    expect(written).not.toBeNull()
    expect(written!.status).toBe('submitted')
    expect(written!.token).toBe('tok-1')
    expect(written!.draft?.drink.translations.zh?.name).toBe('手机浓缩')
    expect(written!.draft?.drink.translations.zh?.description).toBe('临时介绍。')
    expect(written!.draft?.drink.doseGrams).toBe(20)
    expect(written!.draft?.drink.recipeNotes).toBe('原备注。')
    expect(written!.draft?.drink.recommendedExtractionSeconds).toEqual({ min: 25, max: 30 })
    expect(written!.draft?.drink.icon).toBe('coffee')
    expect(written!.draft?.profileId).toBe('profile:0123456789abcdef0123')
    expect(written!.draft?.image).toBeUndefined()
    expect(screen.queryByLabelText('饮品名称')).toBeNull()
  })

  it('不显示烘焙度控件，未更换素材时保留旧烘焙度、粉碗备注与手动颜色', async () => {
    const initial = initialDraft()
    initial.drink = {
      ...initial.drink,
      roastLevel: 'extra-dark',
      basket: 'standard',
      basketNote: '18g 精密粉碗（旧备注）',
      manualColors: { themeColor: '#102030', accentColor: '#405060' },
    }
    const client = fakeClient({
      session: buildPhoneEntrySession({ token: 'tok-1', now: Date.now(), initial }),
    })
    await renderPage(client)
    await screen.findByLabelText('饮品名称')

    expect(screen.queryByLabelText('烘焙度')).toBeNull()
    fireEvent.change(screen.getByLabelText('饮品名称'), { target: { value: '只修改名称' } })
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))

    await screen.findByText('已传回平板，请在平板上确认并保存。')
    const written = parsePhoneEntrySession(client.setStore.mock.calls[0][2])
    expect(written!.draft?.drink.roastLevel).toBe('extra-dark')
    expect(written!.draft?.drink.basketNote).toBe('18g 精密粉碗（旧备注）')
    expect(written!.draft?.drink.manualColors).toEqual({ themeColor: '#102030', accentColor: '#405060' })
  })

  it('手机未编辑标签时保留原数组，明确编辑后才重新解析', async () => {
    const initial = initialDraft()
    initial.drink = {
      ...initial.drink,
      translations: { zh: { name: '临时饮品', description: '临时介绍。', tags: ['柑橘, 花香', '小杯'] } },
    }
    const client = fakeClient({
      session: buildPhoneEntrySession({ token: 'tok-1', now: Date.now(), initial }),
    })
    await renderPage(client)
    fireEvent.change(await screen.findByLabelText('饮品名称'), { target: { value: '只修改名称' } })
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))

    await screen.findByText('已传回平板，请在平板上确认并保存。')
    const unchanged = parsePhoneEntrySession(client.setStore.mock.calls[0][2])
    expect(unchanged!.draft?.drink.translations.zh?.tags).toEqual(['柑橘, 花香', '小杯'])

    cleanup()
    const editedClient = fakeClient({
      session: buildPhoneEntrySession({ token: 'tok-1', now: Date.now(), initial }),
    })
    await renderPage(editedClient)
    fireEvent.change(await screen.findByLabelText('标签'), { target: { value: '明亮, 花香、小杯' } })
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))

    await screen.findByText('已传回平板，请在平板上确认并保存。')
    const edited = parsePhoneEntrySession(editedClient.setStore.mock.calls[0][2])
    expect(edited!.draft?.drink.translations.zh?.tags).toEqual(['明亮', '花香', '小杯'])
  })

  it('明确更换内置图标时不沿用旧手动颜色', async () => {
    const initial = initialDraft()
    initial.drink = {
      ...initial.drink,
      manualColors: { themeColor: '#102030', accentColor: '#405060' },
    }
    const client = fakeClient({
      session: buildPhoneEntrySession({ token: 'tok-1', now: Date.now(), initial }),
    })
    await renderPage(client)

    fireEvent.click(await screen.findByRole('radio', { name: '珍珠奶茶' }))
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))

    await screen.findByText('已传回平板，请在平板上确认并保存。')
    const written = parsePhoneEntrySession(client.setStore.mock.calls[0][2])
    expect(written!.draft?.drink.icon).toBe('leaf')
    expect(written!.draft?.drink.manualColors).toBeUndefined()
  })

  it('明确上传新图片时不沿用旧手动颜色', async () => {
    const initial = initialDraft()
    initial.drink = {
      ...initial.drink,
      manualColors: { themeColor: '#102030', accentColor: '#405060' },
    }
    const client = fakeClient({
      session: buildPhoneEntrySession({ token: 'tok-1', now: Date.now(), initial }),
    })
    await renderPage(client)

    fireEvent.change(await screen.findByLabelText('上传图片'), {
      target: { files: [new File(['png'], 'cup.png', { type: 'image/png' })] },
    })
    await screen.findByText('已选择图片')
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))

    await screen.findByText('已传回平板，请在平板上确认并保存。')
    const written = parsePhoneEntrySession(client.setStore.mock.calls[0][2])
    expect(written!.draft?.image).toBe(phoneImage)
    expect(written!.draft?.drink.manualColors).toBeUndefined()
  })

  it('提交时会话已被平板关闭则显示失效', async () => {
    const slot: SessionSlot = { session: openSession() }
    const client = fakeClient(slot)
    await renderPage(client)
    await screen.findByLabelText('饮品名称')
    slot.session = null
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))
    expect(await screen.findByText('录入链接不存在或已失效。')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalled()
  })

  it('上传图片后随草稿写回，图标保持内置', async () => {
    const slot: SessionSlot = { session: openSession() }
    const client = fakeClient(slot)
    await renderPage(client)
    const picker = await screen.findByLabelText('上传图片')
    fireEvent.change(picker, { target: { files: [new File(['png'], 'cup.png', { type: 'image/png' })] } })
    expect(await screen.findByText('已选择图片')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))
    await screen.findByText('已传回平板，请在平板上确认并保存。')
    const written = parsePhoneEntrySession(client.setStore.mock.calls[0][2])
    expect(written!.draft?.image).toBe(phoneImage)
    expect(written!.draft?.drink.icon).toBe('coffee')
  })
})

describe('PhoneEntryPage 手机导入', () => {
  it('import 会话显示文件选择与传回，不显示录入表单，也不读取曲线列表', async () => {
    const client = fakeClient({ session: importSession() })
    await renderPage(client)

    expect(await screen.findByRole('heading', { name: '导入饮品到平板' })).toBeTruthy()
    expect(screen.getByLabelText('选择分享文件')).toBeTruthy()
    expect(screen.getByRole('button', { name: '传回平板' })).toBeTruthy()
    expect(screen.queryByLabelText('饮品名称')).toBeNull()
    expect(client.getProfiles).not.toHaveBeenCalled()
  })

  it('importKind=profile 的会话显示曲线导入文案', async () => {
    const client = fakeClient({ session: buildPhoneEntrySession({ token: 'tok-1', now: Date.now(), mode: 'import', importKind: 'profile' }) })
    await renderPage(client)

    expect(await screen.findByRole('heading', { name: '导入曲线到平板' })).toBeTruthy()
    expect(screen.getByText(/选择官方单条曲线 \.json 文件/)).toBeTruthy()
    expect(screen.getByLabelText('选择分享文件')).toBeTruthy()
    expect(client.getProfiles).not.toHaveBeenCalled()
  })

  it('选择文件后显示文件名，传回写回 submitted 与分享文件原文', async () => {
    const slot: SessionSlot = { session: importSession() }
    const client = fakeClient(slot)
    await renderPage(client)
    const payload = '{"format":"easy-mode-drink","schemaVersion":1,"drink":{"x":1},"profile":{"y":2}}'
    fireEvent.change(await screen.findByLabelText('选择分享文件'), { target: { files: [new File([payload], 'friend.easymode-drink.json', { type: 'application/json' })] } })
    expect(await screen.findByText('friend.easymode-drink.json')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))
    expect(await screen.findByText('已传回平板，请在平板上确认并导入。')).toBeTruthy()
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'phoneEntry', expect.anything())
    const written = parsePhoneEntrySession(client.setStore.mock.calls[0][2])
    expect(written).not.toBeNull()
    expect(written!.status).toBe('submitted')
    expect(written!.mode).toBe('import')
    expect(written!.sharePayload).toBe(payload)
    expect(written!.draft).toBeUndefined()
    expect(screen.queryByLabelText('选择分享文件')).toBeNull()
  })

  it('未选择文件不能传回；超过 600KB 直接拒绝且不写会话', async () => {
    const slot: SessionSlot = { session: importSession() }
    const client = fakeClient(slot)
    await renderPage(client)

    fireEvent.click(await screen.findByRole('button', { name: '传回平板' }))
    expect(await screen.findByText('请先选择分享文件。')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalled()

    const oversized = 'x'.repeat(600_001)
    fireEvent.change(screen.getByLabelText('选择分享文件'), { target: { files: [new File([oversized], 'big.easymode-drink.json', { type: 'application/json' })] } })
    expect(await screen.findByText('文件超过 600KB，无法传回。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))
    expect(client.setStore).not.toHaveBeenCalled()
  })

  it('传回时导入会话已被平板关闭则显示失效', async () => {
    const slot: SessionSlot = { session: importSession() }
    const client = fakeClient(slot)
    await renderPage(client)
    fireEvent.change(await screen.findByLabelText('选择分享文件'), { target: { files: [new File(['{}'], 'a.easymode-drink.json', { type: 'application/json' })] } })
    await screen.findByText('a.easymode-drink.json')

    slot.session = null
    fireEvent.click(screen.getByRole('button', { name: '传回平板' }))
    expect(await screen.findByText('录入链接不存在或已失效。')).toBeTruthy()
    expect(client.setStore).not.toHaveBeenCalled()
  })
})
