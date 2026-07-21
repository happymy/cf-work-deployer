import { describe, it, expect } from 'vitest'
import { detectType, detectServiceWorker } from '../../src/deployer'

describe('detectType', () => {
  it('当 config 有 main 时返回 worker', () => {
    expect(detectType({ main: 'src/index.js' }, {})).toBe('worker')
  })

  it('当没有 main 但有 HTML 文件时返回 pages', () => {
    expect(detectType({}, { 'index.html': '<html>' })).toBe('pages')
  })

  it('当没有 main 也没有 HTML 时默认返回 worker', () => {
    expect(detectType({}, { 'data.json': '{}' })).toBe('worker')
  })

  it('当 main 和 HTML 都存在时返回 worker', () => {
    expect(detectType({ main: 'index.js' }, { 'index.html': '<html>' })).toBe('worker')
  })
})

describe('detectServiceWorker', () => {
  it('检测 addEventListener(fetch) 返回 true', () => {
    expect(detectServiceWorker('addEventListener("fetch", e => {})')).toBe(true)
  })

  it('检测 export default { fetch } 返回 false', () => {
    expect(detectServiceWorker('export default { fetch }')).toBe(false)
  })

  it('注释中的 addEventListener 不触发假阳性', () => {
    expect(detectServiceWorker('// addEventListener("fetch", e => {})\nexport default { fetch }')).toBe(false)
  })

  it('空内容返回 false', () => {
    expect(detectServiceWorker('')).toBe(false)
  })
})
