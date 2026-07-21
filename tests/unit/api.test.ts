import { describe, it, expect } from 'vitest'
import { buildMultipart } from '../../src/api'

function serializeForm(form: FormData): Promise<string> {
  return new Response(form).text()
}

describe('buildMultipart', () => {
  it('构建 multipart body 含 metadata 和脚本', async () => {
    const form = buildMultipart([
      { name: 'metadata', contentType: 'application/json', data: '{"main_module":"worker.js"}' },
      { name: 'script', contentType: 'application/javascript+module', data: 'export default {}', filename: 'worker.js' },
    ])
    const body = await serializeForm(form)

    expect(body).toContain('Content-Disposition: form-data; name="metadata"')
    expect(body).toContain('Content-Type: application/json')
    expect(body).toContain('{"main_module":"worker.js"}')
    expect(body).toContain('Content-Disposition: form-data; name="script"; filename="worker.js"')
    expect(body).toContain('Content-Type: application/javascript+module')
    expect(body).toContain('export default {}')
  })

  it('构建 Pages 部署格式', async () => {
    const form = buildMultipart([
      { name: 'manifest', contentType: 'application/json', data: '{"index.html":"<html>"}' },
      { name: 'index.html', contentType: 'text/html', data: '<html>', filename: 'index.html' },
    ])
    const body = await serializeForm(form)

    expect(body).toContain('Content-Disposition: form-data; name="manifest"')
    expect(body).toContain('{"index.html":"<html>"}')
    expect(body).toContain('Content-Disposition: form-data; name="index.html"; filename="index.html"')
    expect(body).toContain('<html>')
  })

  it('不指定 filename 时仅 metadata', async () => {
    const form = buildMultipart([
      { name: 'metadata', contentType: 'application/json', data: '{}' },
    ])
    const body = await serializeForm(form)

    expect(body).toContain('Content-Disposition: form-data; name="metadata"')
    expect(body).toContain('Content-Type: application/json')
    expect(body).toContain('{}')
  })
})
