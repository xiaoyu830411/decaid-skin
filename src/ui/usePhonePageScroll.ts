import { useEffect } from 'react'

/**
 * 手机扫码页（分享下载/手机录入/手机导入）是竖屏文档流页面：
 * 平板全局 html/body/#root overflow:hidden 会裁掉超出一屏的内容（iPhone 无法滚动），
 * 挂载期间给根元素打 phone-page 标记解除锁定，卸载时恢复平板行为。
 */
export function usePhonePageScroll(): void {
  useEffect(() => {
    document.documentElement.classList.add('phone-page')
    return () => document.documentElement.classList.remove('phone-page')
  }, [])
}
