import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createRef } from 'react'
import type { i18n as I18nInstance } from 'i18next'
import { initI18n } from '../i18n'
import {
  HistoryShareDialog,
  type HistoryShareDialogProps,
} from './HistoryShareDialog'

let i18n: I18nInstance

beforeAll(async () => {
  i18n = await initI18n('zh')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const QR_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10"/></svg>'

function setup(overrides: Partial<HistoryShareDialogProps> = {}) {
  const props: HistoryShareDialogProps = {
    subjectName: '周一晨间浓缩',
    busy: false,
    browserOpened: false,
    error: null,
    qrSvg: null,
    triggerRef: createRef<HTMLButtonElement>(),
    onOpenLocal: vi.fn(),
    onCreateQr: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  }
  const renderDialog = (p: HistoryShareDialogProps) => (
    <I18nextProvider i18n={i18n}>
      <HistoryShareDialog {...p} />
    </I18nextProvider>
  )
  const view = render(renderDialog(props))
  const rerender = (next: Partial<HistoryShareDialogProps>) => view.rerender(renderDialog({ ...props, ...next }))
  return { props, view, rerender }
}

function enterLocal() {
  fireEvent.click(screen.getByRole('button', { name: /保存分享文件到本地/ }))
}

function enterQr() {
  fireEvent.click(screen.getByRole('button', { name: /手机扫码下载/ }))
}

function backButton() {
  return screen.getByRole('button', { name: i18n.t('common.back') })
}

function backdrop() {
  const element = document.querySelector('.library-backdrop')
  expect(element).toBeTruthy()
  return element as HTMLElement
}

describe('HistoryShareDialog', () => {
  it('初始为选择模式：仅显示两个选项，不自动打开浏览器也不创建二维码', () => {
    const { props } = setup()
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '分享萃取记录' })).toBeTruthy()
    expect(screen.getByText('周一晨间浓缩')).toBeTruthy()
    expect(screen.getByRole('button', { name: /保存分享文件到本地/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /手机扫码下载/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '打开系统浏览器' })).toBeNull()
    expect(screen.queryByText('shot.shot.json')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
    expect(props.onOpenLocal).not.toHaveBeenCalled()
    expect(props.onCreateQr).not.toHaveBeenCalled()
  })

  it('关闭按钮与背景点击触发 onClose，且不自动打开浏览器', () => {
    const { props } = setup()
    fireEvent.click(screen.getByRole('button', { name: '关闭分享' }))
    expect(props.onClose).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(backdrop())
    expect(props.onClose).toHaveBeenCalledTimes(2)
    expect(props.onOpenLocal).not.toHaveBeenCalled()
    expect(props.onCreateQr).not.toHaveBeenCalled()
  })

  it('本机模式只打开系统浏览器下载页，并显示中性提示而不谎报已保存', () => {
    const { props, rerender } = setup()
    enterLocal()

    expect(screen.queryByText('shot.shot.json')).toBeNull()
    expect(screen.queryByRole('button', { name: '保存' })).toBeNull()
    const open = screen.getByRole('button', { name: '打开系统浏览器' })
    fireEvent.click(open)
    expect(props.onOpenLocal).toHaveBeenCalledTimes(1)

    rerender({ busy: true })
    expect(screen.getByRole('button', { name: '打开系统浏览器' })).toHaveProperty('disabled', true)
    rerender({ busy: false, browserOpened: true })
    expect(screen.getByRole('status').textContent).toBe('已打开系统浏览器，请在浏览器中完成下载。')
    expect(screen.queryByText('分享文件已保存。')).toBeNull()
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('error 以 role=alert 显示', () => {
    const { rerender } = setup()
    enterLocal()
    rerender({ error: '分享失败，请重试。' })
    expect(screen.getByRole('alert').textContent).toBe('分享失败，请重试。')
  })

  it('二维码仅在点击扫码选项后创建一次，busy 且无 qrSvg 时显示 creating', () => {
    const { props, rerender } = setup()
    expect(props.onCreateQr).not.toHaveBeenCalled()
    enterQr()
    expect(props.onCreateQr).toHaveBeenCalledTimes(1)
    rerender({ busy: true })
    expect(screen.getByText('正在创建分享…')).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
    expect(backButton()).toHaveProperty('disabled', true)
  })

  it('qrSvg 存在时以 role=img 展示二维码、qrReady 与有效期', () => {
    const { rerender } = setup()
    enterQr()
    rerender({ busy: false, qrSvg: QR_SVG })
    const img = screen.getByRole('img')
    expect(img.querySelector('svg')).toBeTruthy()
    expect(screen.getByText('10 分钟内可重复下载，新的分享会使旧二维码失效。')).toBeTruthy()
    expect(screen.getByText('链接 10 分钟内有效，可重复下载。')).toBeTruthy()
    expect(screen.queryByText('正在创建分享…')).toBeNull()
  })

  it('创建二维码失败显示 alert，保留扫码按钮可重试', () => {
    const { props, rerender } = setup()
    enterQr()
    expect(props.onCreateQr).toHaveBeenCalledTimes(1)
    rerender({ busy: false, error: '分享失败，请重试。' })
    expect(screen.getByRole('alert').textContent).toBe('分享失败，请重试。')
    expect(screen.queryByRole('img')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '手机扫码下载' }))
    expect(props.onCreateQr).toHaveBeenCalledTimes(2)
  })

  it('local 与 qr 的返回操作复用共享 back-button 尺寸类', () => {
    setup()
    enterLocal()
    expect(backButton().classList.contains('back-button')).toBe(true)

    fireEvent.click(backButton())
    enterQr()
    expect(backButton().classList.contains('back-button')).toBe(true)
  })

  it('local 与 qr 模式均可返回 choose，返回后不重复创建二维码', () => {
    const { props } = setup()
    enterLocal()
    fireEvent.click(backButton())
    expect(screen.getByRole('button', { name: /保存分享文件到本地/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '打开系统浏览器' })).toBeNull()

    enterQr()
    expect(props.onCreateQr).toHaveBeenCalledTimes(1)
    fireEvent.click(backButton())
    expect(screen.getByRole('button', { name: /保存分享文件到本地/ })).toBeTruthy()
    expect(props.onCreateQr).toHaveBeenCalledTimes(1)
  })

  it('busy 时背景点击与 Escape 均不关闭，非 busy 时恢复可关闭', () => {
    const { props, rerender } = setup({ busy: true })
    fireEvent.mouseDown(backdrop())
    expect(props.onClose).not.toHaveBeenCalled()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(props.onClose).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '关闭分享' })).toHaveProperty('disabled', true)

    rerender({ busy: false })
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(props.onClose).toHaveBeenCalledTimes(1)
    fireEvent.mouseDown(backdrop())
    expect(props.onClose).toHaveBeenCalledTimes(2)
  })
})
