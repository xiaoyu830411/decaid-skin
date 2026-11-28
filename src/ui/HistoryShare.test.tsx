import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createRef } from 'react'
import type { i18n as I18nInstance } from 'i18next'
import { initI18n } from '../i18n'
import { parseShotRecord, type ShotDetail } from '../decaid/shots'
import { HistoryShare, type HistoryShareClient } from './HistoryShare'

const qrToString = vi.hoisted(() => vi.fn())
vi.mock('qrcode', () => ({ default: { toString: qrToString } }))

let i18n: I18nInstance
const profile = {
  version: '2', title: '记录时曲线', author: 'Decent', notes: '', beverage_type: 'espresso',
  steps: [{ name: 'Extraction', pump: 'flow', transition: 'smooth', sensor: 'coffee', temperature: 93, seconds: 30, volume: 100, weight: 0, flow: 1.5, pressure: 3 }],
  tank_temperature: 0, target_weight: 36, target_volume: 36, target_volume_count_start: 0,
}

function nativeShot({ samples = true } = {}) {
  return {
    id: 'shot-1', timestamp: '2026-11-26T08:09:40', stopReason: 'weight',
    annotations: { actualYield: 36.2 }, nativeExtension: { untouched: ['完整', 42] },
    workflow: { profile },
    measurements: samples ? [{
      machine: {
        state: { state: 'espresso', substate: 'pouring' }, timestamp: '2026-11-26T08:09:10',
        pressure: 8.8, flow: 2, targetPressure: 9, targetFlow: 2, mixTemperature: 93, profileFrame: 0,
      },
      scale: { timestamp: '2026-11-26T08:09:10', weight: 1.2, weightFlow: 0.4 }, volume: null,
    }] : [],
  }
}

function systemInfo(localIp: string) {
  return { version: '1.0.0', buildNumber: '1', commitShort: 'test', branch: 'test', fullVersion: '1.0.0-test', localIp }
}

function fakeClient() {
  return {
    getSystemInfo: vi.fn().mockResolvedValue(systemInfo('192.168.1.20')),
    getSkinServerStatus: vi.fn().mockResolvedValue({ serving: true, port: 8888 }),
    setStore: vi.fn().mockResolvedValue(undefined),
    openExternal: vi.fn(),
  } satisfies HistoryShareClient
}

function setup({ client = fakeClient(), source = nativeShot(), sourceAvailable = true }: { client?: HistoryShareClient; source?: Record<string, unknown>; sourceAvailable?: boolean } = {}) {
  const parsed = parseShotRecord(source) as ShotDetail
  const detail = sourceAvailable ? parsed : { ...parsed, source: undefined }
  const props = {
    client,
    detail,
    subjectName: '晨间浓缩',
    triggerRef: createRef<HTMLButtonElement>(),
    onClose: vi.fn(),
  }
  render(<I18nextProvider i18n={i18n}><HistoryShare {...props} /></I18nextProvider>)
  return { ...props }
}

beforeAll(async () => { i18n = await initI18n('zh') })
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  qrToString.mockReset()
  qrToString.mockResolvedValue('<svg data-testid="qr"/>')
})
qrToString.mockResolvedValue('<svg data-testid="qr"/>')

describe('历史记录分享', () => {
  it('本机保存只写小型历史引用并打开 127.0.0.1 系统浏览器下载页', async () => {
    const { client } = setup()
    fireEvent.click(screen.getByRole('button', { name: /保存分享文件到本地/ }))
    fireEvent.click(screen.getByRole('button', { name: '打开系统浏览器' }))

    expect(await screen.findByRole('status')).toHaveProperty('textContent', '已打开系统浏览器，请在浏览器中完成下载。')
    expect(client.setStore).toHaveBeenCalledTimes(1)
    const [namespace, key, reference] = vi.mocked(client.setStore).mock.calls[0]
    expect(namespace).toBe('easy-mode')
    expect(key).toBe('historyShare')
    expect(reference).toEqual(expect.objectContaining({ shotId: 'shot-1', hasMeasurements: true }))
    expect(reference).not.toHaveProperty('payload')
    const token = (reference as { token: string }).token
    expect(client.openExternal).toHaveBeenCalledWith(`http://127.0.0.1:8888/?historyShare=${token}`)
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('原始 Shot 未通过平板校验时本机仍可打开逐项尝试，二维码则拒绝创建', async () => {
    const { client } = setup({ source: nativeShot({ samples: false }), sourceAvailable: false })
    fireEvent.click(screen.getByRole('button', { name: /保存分享文件到本地/ }))
    fireEvent.click(screen.getByRole('button', { name: '打开系统浏览器' }))
    expect(await screen.findByRole('status')).toBeTruthy()
    expect(client.setStore).toHaveBeenCalledWith('easy-mode', 'historyShare', expect.objectContaining({
      shotId: 'shot-1', hasMeasurements: false,
    }))

    fireEvent.click(screen.getByRole('button', { name: '返回' }))
    fireEvent.click(screen.getByRole('button', { name: /手机扫码下载/ }))
    await screen.findByRole('alert')
    expect(screen.getByRole('alert').textContent).toBe('这条记录缺少可校验的完整原始萃取数据，无法分享萃取数据文件或生成二维码。')
    expect(client.setStore).toHaveBeenCalledTimes(1)
    expect(qrToString).not.toHaveBeenCalled()
  })

  it('二维码只保存小型 Shot 引用并指向局域网下载页，不上传文件或预生成 PNG', async () => {
    const { client, onClose } = setup()
    fireEvent.click(screen.getByRole('button', { name: /手机扫码下载/ }))
    await screen.findByRole('img')

    expect(client.setStore).toHaveBeenCalledTimes(1)
    const reference = vi.mocked(client.setStore).mock.calls[0][2] as { token: string; shotId: string }
    expect(reference.shotId).toBe('shot-1')
    expect(reference).not.toHaveProperty('payload')
    expect(qrToString).toHaveBeenCalledWith(
      `http://192.168.1.20:8888/?historyShare=${reference.token}`,
      { type: 'svg', margin: 1, width: 280 },
    )
    expect(client.getSystemInfo).toHaveBeenCalledTimes(1)
    expect(client.getSkinServerStatus).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '关闭分享' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(client.setStore).toHaveBeenCalledTimes(1)
  })

  it('局域网地址不可用时不得写入历史引用，地址恢复后可重试', async () => {
    const { client } = setup()
    vi.mocked(client.getSystemInfo)
      .mockResolvedValueOnce(systemInfo('0.0.0.0'))
      .mockResolvedValueOnce(systemInfo('192.168.1.20'))
    fireEvent.click(screen.getByRole('button', { name: /手机扫码下载/ }))
    await screen.findByRole('alert')
    expect(client.setStore).not.toHaveBeenCalled()
    expect(screen.queryByRole('img')).toBeNull()
    expect(qrToString).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: '手机扫码下载' }))
    await screen.findByRole('img')
    expect(client.setStore).toHaveBeenCalledTimes(1)
    expect(qrToString).toHaveBeenCalledTimes(1)
  })
})
