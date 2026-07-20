import { describe, it, expect } from 'vitest'
import { validateConfig } from '../../src/parser'

describe('validateConfig', () => {
  it('返回配置当 name 有效时', () => {
    const result = validateConfig({ name: 'my-worker' })
    expect(result.name).toBe('my-worker')
  })

  it('当 name 缺失时抛出错误', () => {
    expect(() => validateConfig({})).toThrow('Missing required field: name')
  })

  it('当 name 为空字符串时抛出错误', () => {
    expect(() => validateConfig({ name: '' })).toThrow('Missing required field: name')
  })

  it('当 name 全为空格时抛出错误', () => {
    expect(() => validateConfig({ name: '   ' })).toThrow('Missing required field: name')
  })

  it('转换 vars 为 plain_text bindings', () => {
    const result = validateConfig({
      name: 'test',
      vars: { API_KEY: 'abc', DEBUG: 'true' },
    })
    const vars = result.bindings.filter(b => b.type === 'plain_text')
    expect(vars).toHaveLength(2)
    expect(vars[0]).toMatchObject({ type: 'plain_text', name: 'API_KEY', text: 'abc' })
  })

  it('转换 kv_namespaces 为 kv_namespace bindings', () => {
    const result = validateConfig({
      name: 'test',
      kv_namespaces: [{ binding: 'MY_KV', id: 'kv123' }],
    })
    const kv = result.bindings.find(b => b.type === 'kv_namespace')
    expect(kv).toMatchObject({ type: 'kv_namespace', name: 'MY_KV', namespace_id: 'kv123' })
  })

  it('转换 d1_databases 为 d1 bindings', () => {
    const result = validateConfig({
      name: 'test',
      d1_databases: [{ binding: 'DB', database_name: 'my-db', database_id: 'db456' }],
    })
    const d1 = result.bindings.find(b => b.type === 'd1')
    expect(d1).toMatchObject({ type: 'd1', name: 'DB', database_name: 'my-db', id: 'db456' })
  })

  it('转换 r2_buckets 为 r2_bucket bindings', () => {
    const result = validateConfig({
      name: 'test',
      r2_buckets: [{ binding: 'BUCKET', bucket_name: 'my-bucket' }],
    })
    const r2 = result.bindings.find(b => b.type === 'r2_bucket')
    expect(r2).toMatchObject({ type: 'r2_bucket', name: 'BUCKET', bucket_name: 'my-bucket' })
  })

  it('转换 queues 为 queue bindings', () => {
    const result = validateConfig({
      name: 'test',
      queues: [{ binding: 'QUEUE', queue_name: 'my-queue' }],
    })
    const q = result.bindings.find(b => b.type === 'queue')
    expect(q).toMatchObject({ type: 'queue', name: 'QUEUE', queue_name: 'my-queue' })
  })

  it('转换 durable_objects.bindings 为 durable_object_namespace bindings', () => {
    const result = validateConfig({
      name: 'test',
      durable_objects: { bindings: [{ binding: 'DO', class_name: 'MyDurableObject' }] },
    })
    const doB = result.bindings.find(b => b.type === 'durable_object_namespace')
    expect(doB).toMatchObject({ type: 'durable_object_namespace', name: 'DO', class_name: 'MyDurableObject' })
  })

  it('转换 services 为 service bindings', () => {
    const result = validateConfig({
      name: 'test',
      services: [{ binding: 'SVC', service: 'other-worker', environment: 'staging' }],
    })
    const svc = result.bindings.find(b => b.type === 'service')
    expect(svc).toMatchObject({ type: 'service', name: 'SVC', service: 'other-worker', environment: 'staging' })
  })

  it('转换 ai 为 ai binding', () => {
    const result = validateConfig({ name: 'test', ai: { binding: 'AI' } })
    expect(result.bindings).toContainEqual({ type: 'ai', name: 'AI' })
  })

  it('转换 analytics_engine_datasets 为 analytics_engine bindings', () => {
    const result = validateConfig({
      name: 'test',
      analytics_engine_datasets: [{ binding: 'ANALYTICS', dataset: 'my-dataset' }],
    })
    const ae = result.bindings.find(b => b.type === 'analytics_engine')
    expect(ae).toMatchObject({ type: 'analytics_engine', name: 'ANALYTICS', dataset: 'my-dataset' })
  })

  it('转换 browser_rendering 为 browser_rendering binding', () => {
    const result = validateConfig({ name: 'test', browser_rendering: { binding: 'BROWSER' } })
    expect(result.bindings).toContainEqual({ type: 'browser_rendering', name: 'BROWSER' })
  })

  it('转换 browser 为 browser_rendering binding', () => {
    const result = validateConfig({ name: 'test', browser: { binding: 'BROWSER' } })
    expect(result.bindings).toContainEqual({ type: 'browser_rendering', name: 'BROWSER' })
  })

  it('转换 workflows 为 workflows bindings', () => {
    const result = validateConfig({
      name: 'test',
      workflows: [{ binding: 'WF', name: 'my-workflow' }],
    })
    expect(result.bindings).toContainEqual({ type: 'workflows', name: 'WF', workflow_name: 'my-workflow' })
  })

  it('转换 assets 为 assets binding', () => {
    const result = validateConfig({ name: 'test', assets: { binding: 'ASSETS' } })
    expect(result.bindings).toContainEqual({ type: 'assets', name: 'ASSETS' })
  })

  it('转换 version_metadata 为 version_metadata binding', () => {
    const result = validateConfig({ name: 'test', version_metadata: { binding: 'META' } })
    expect(result.bindings).toContainEqual({ type: 'version_metadata', name: 'META' })
  })

  it('透传 triggers、placement、tags、logpush、tailConsumers', () => {
    const result = validateConfig({
      name: 'test',
      triggers: { crons: ['0 */6 * * *'] },
      placement: { mode: 'smart' },
      tags: ['production'],
      logpush: true,
      tail_consumers: [{ service: 'tailer' }],
    })
    expect(result.triggers).toEqual({ crons: ['0 */6 * * *'] })
    expect(result.placement).toEqual({ mode: 'smart' })
    expect(result.tags).toEqual(['production'])
    expect(result.logpush).toBe(true)
    expect(result.tailConsumers).toEqual([{ service: 'tailer' }])
  })

  it('处理完整配置，包含所有 binding 类型', () => {
    const result = validateConfig({
      name: 'full-worker',
      main: 'src/index.js',
      compatibility_date: '2026-07-01',
      compatibility_flags: ['nodejs_compat'],
      vars: { DEBUG: 'true' },
      kv_namespaces: [{ binding: 'KV', id: '' }],
      d1_databases: [{ binding: 'DB', database_name: 'test-db', database_id: '' }],
      r2_buckets: [{ binding: 'R2', bucket_name: 'test-bucket' }],
      queues: [{ binding: 'QUEUE', queue_name: 'my-queue' }],
      services: [{ binding: 'SVC', service: 'other' }],
      durable_objects: { bindings: [{ binding: 'DO', class_name: 'MyDO' }] },
      ai: { binding: 'AI' },
      browser_rendering: { binding: 'BROWSER' },
      analytics_engine_datasets: [{ binding: 'AE', dataset: 'test' }],
      workflows: [{ binding: 'WF', name: 'test' }],
      assets: { binding: 'ASSETS' },
      version_metadata: { binding: 'META' },
      triggers: { crons: ['0 */6 * * *'] },
      placement: { mode: 'smart' },
      tags: ['production'],
      logpush: true,
    })
    expect(result.name).toBe('full-worker')
    expect(result.main).toBe('src/index.js')
    expect(result.compatibilityDate).toBe('2026-07-01')
    expect(result.compatibilityFlags).toEqual(['nodejs_compat'])
    expect(result.bindings).toHaveLength(13)
    expect(result.triggers?.crons).toEqual(['0 */6 * * *'])
    expect(result.placement).toEqual({ mode: 'smart' })
    expect(result.tags).toEqual(['production'])
    expect(result.logpush).toBe(true)
  })
})
