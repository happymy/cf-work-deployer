import { Binding, DeployConfig } from './types'

const API_BASE = 'https://api.cloudflare.com/client/v4'

export function buildMultipart(parts: Array<{ name: string; contentType: string; data: string; filename?: string }>) {
  const form = new FormData()
  for (const p of parts) {
    if (p.filename) {
      form.append(p.name, new Blob([p.data], { type: p.contentType }), p.filename)
    } else {
      form.append(p.name, new Blob([p.data], { type: p.contentType }))
    }
  }
  return form
}

export class CFAccount {
  private apiToken: string
  private accountId_: string | null = null

  constructor(apiToken: string) {
    this.apiToken = apiToken
  }

  private async cf(path: string, init?: RequestInit): Promise<any> {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.apiToken}`,
        'Content-Type': 'application/json',
        ...init?.headers as Record<string, string>,
      },
    })
    if (!res.ok) {
      const err = new Error(`CF API error: ${res.status} for ${path}`) as any
      err.status = res.status
      throw err
    }
    const body = await res.json() as any
    if (!body.success) {
      const err = body.errors?.[0]
      const msg = err?.message || (typeof err === 'string' ? err : JSON.stringify(err)) || 'Unknown API error'
      throw new Error(`Cloudflare API error: ${msg}`)
    }
    return body
  }

  private async cfListAll(path: string): Promise<any[]> {
    const perPage = 100
    let page = 1
    let all: any[] = []
    while (true) {
      const sep = path.includes('?') ? '&' : '?'
      const res = await this.cf(`${path}${sep}per_page=${perPage}&page=${page}`)
      const items = res.result || []
      all = all.concat(items)
      if (items.length < perPage) break
      page++
    }
    return all
  }

  async verifyToken(): Promise<{ id: string; status: string; policies: { permissionGroup: { name: string } }[] }> {
    const res = await fetch(`${API_BASE}/user/tokens/verify`, {
      headers: { Authorization: `Bearer ${this.apiToken}` },
    })
    if (!res.ok) throw new Error(`Token verify failed (${res.status})`)
    const body = await res.json() as any
    if (!body.success) throw new Error(body.errors?.[0]?.message || 'Invalid token')
    return body.result
  }

  async getAccountId(): Promise<string> {
    if (this.accountId_) return this.accountId_
    const res = await this.cf('/accounts')
    this.accountId_ = res.result?.[0]?.id
    if (!this.accountId_) throw new Error('No Cloudflare account found')
    return this.accountId_
  }

  async findKVNamespace(name: string): Promise<string | null> {
    const aid = await this.getAccountId()
    const all = await this.cfListAll(`/accounts/${aid}/storage/kv/namespaces`)
    const found = all.find((n: any) => n.title === name)
    return found ? found.id : null
  }

  async createKVNamespace(name: string): Promise<string> {
    const aid = await this.getAccountId()
    const res = await this.cf(`/accounts/${aid}/storage/kv/namespaces`, {
      method: 'POST',
      body: JSON.stringify({ title: name }),
    })
    return res.result.id
  }

  async findD1Database(name: string): Promise<string | null> {
    const aid = await this.getAccountId()
    const all = await this.cfListAll(`/accounts/${aid}/d1/database`)
    const found = all.find((d: any) => d.name === name)
    return found ? found.uuid : null
  }

  async createD1Database(name: string): Promise<string> {
    const aid = await this.getAccountId()
    const res = await this.cf(`/accounts/${aid}/d1/database`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
    return res.result.uuid
  }

  async findR2Bucket(name: string): Promise<string | null> {
    const aid = await this.getAccountId()
    const all = await this.cfListAll(`/accounts/${aid}/r2/buckets`)
    const found = all.find((b: any) => b.name === name)
    return found ? found.id : null
  }

  async createR2Bucket(name: string): Promise<string> {
    const aid = await this.getAccountId()
    const res = await this.cf(`/accounts/${aid}/r2/buckets`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    })
    return res.result.id
  }

  async findQueue(name: string): Promise<string | null> {
    const aid = await this.getAccountId()
    const all = await this.cfListAll(`/accounts/${aid}/queues/queues`)
    const found = all.find((q: any) => q.queue_name === name)
    return found ? found.queue_id : null
  }

  async createQueue(name: string): Promise<string> {
    const aid = await this.getAccountId()
    const res = await this.cf(`/accounts/${aid}/queues/queues`, {
      method: 'POST',
      body: JSON.stringify({ queue_name: name }),
    })
    return res.result.queue_id
  }

  async deployWorker(
    name: string,
    config: DeployConfig,
    files: Record<string, string>,
    bindings: Binding[],
    logger: { info: (m: string) => void; success: (m: string) => void },
    isServiceWorker = false
  ): Promise<string> {
    const aid = await this.getAccountId()

    const mainModule = config.main || 'index.js'
    const metadata: Record<string, any> = {
      compatibility_date: config.compatibilityDate || '2026-07-01',
    }
    if (isServiceWorker) {
      metadata.body_part = mainModule
    } else {
      metadata.main_module = mainModule
    }
    if (config.compatibilityFlags?.length) metadata.compatibility_flags = config.compatibilityFlags
    if (config.tags?.length) metadata.tags = config.tags
    if (config.placement) metadata.placement = config.placement
    if (config.logpush !== undefined) metadata.logpush = config.logpush
    if (config.tailConsumers?.length) metadata.tail_consumers = config.tailConsumers
    if (config.migrations?.length) metadata.migrations = { steps: config.migrations }
    if (bindings.length) metadata.bindings = bindings

    const jsFiles = isServiceWorker
      ? ([[mainModule, files[mainModule]]] as const).filter(([_, c]) => c)
      : Object.entries(files).filter(([p]) => /\.m?js$/.test(p))

    const parts: Array<{ name: string; contentType: string; data: string; filename?: string }> = [
      { name: 'metadata', contentType: 'application/json', data: JSON.stringify(metadata) },
    ]
    const seen = new Set<string>()
    const jsContentType = isServiceWorker ? 'application/javascript' : 'application/javascript+module'
    for (const [path, content] of jsFiles) {
      parts.push({
        name: path,
        contentType: jsContentType,
        data: content,
        filename: path,
      })
      seen.add(path)
      if (!isServiceWorker) {
        const extLess = path.replace(/\.m?js$/, '')
        if (extLess && !seen.has(extLess)) {
          parts.push({
            name: extLess,
            contentType: jsContentType,
            data: content,
            filename: extLess,
          })
          seen.add(extLess)
        }
      }
    }

    const form = buildMultipart(parts)
    logger.info(`Uploading ${jsFiles.length} module(s)...`)
    const res = await fetch(`${API_BASE}/accounts/${aid}/workers/scripts/${name}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${this.apiToken}` },
      body: form,
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Worker deploy failed (${res.status}): ${text}`)
    }
    const result = await res.json() as any
    if (!result.success) throw new Error(result.errors?.[0]?.message || 'Worker deploy failed')
    logger.success('Worker script uploaded')

    if (config.triggers?.crons?.length) {
      await this.cf(`/accounts/${aid}/workers/scripts/${name}/schedules`, {
        method: 'PUT',
        body: JSON.stringify({ schedules: config.triggers.crons.map((c: string) => ({ cron: c })) }),
      })
      logger.info(`Cron schedules set: ${config.triggers.crons.join(', ')}`)
    }

    return name
  }

  async listWorkerVersions(name: string): Promise<Array<{ id: string; number: number; createdOn: string }>> {
    const aid = await this.getAccountId()
    const res = await this.cf(`/accounts/${aid}/workers/scripts/${name}/versions`)
    return (res.result || []).map((v: any) => ({
      id: v.id,
      number: v.number ?? 0,
      createdOn: v.created_on || '',
    }))
  }

  async rollbackWorker(name: string, versionId: string): Promise<void> {
    const aid = await this.getAccountId()
    await this.cf(`/accounts/${aid}/workers/scripts/${name}/deployments`, {
      method: 'POST',
      body: JSON.stringify({
        strategy: 'percentage',
        versions: [{ percentage: 100, version_id: versionId }],
      }),
    })
  }

  async listPagesDeployments(name: string): Promise<Array<{ id: string; createdOn: string; url: string }>> {
    const aid = await this.getAccountId()
    const res = await this.cf(`/accounts/${aid}/pages/projects/${encodeURIComponent(name)}/deployments`)
    return (res.result || []).map((d: any) => ({
      id: d.id,
      createdOn: d.created_on || '',
      url: d.url || '',
    }))
  }

  async findPagesProject(name: string): Promise<boolean> {
    const aid = await this.getAccountId()
    const res = await fetch(`${API_BASE}/accounts/${aid}/pages/projects/${encodeURIComponent(name)}`, {
      headers: { Authorization: `Bearer ${this.apiToken}` },
    })
    if (res.status === 404) return false
    if (!res.ok) {
      const body = await res.json().catch(() => ({})) as any
      throw new Error(body.errors?.[0]?.message || `CF API error: ${res.status}`)
    }
    return true
  }

  async createPagesProject(name: string): Promise<void> {
    const aid = await this.getAccountId()
    await this.cf(`/accounts/${aid}/pages/projects`, {
      method: 'POST',
      body: JSON.stringify({ name, production_branch: 'main' }),
    })
  }

  async createPagesDeployment(
    projectName: string,
    files: Record<string, string>,
    logger: { info: (m: string) => void; success: (m: string) => void }
  ): Promise<string> {
    const aid = await this.getAccountId()
    const manifest: Record<string, string> = {}
    const fileEntries = Object.entries(files)

    for (const [path, content] of fileEntries) {
      manifest[path] = content
    }

    const parts: Array<{ name: string; contentType: string; data: string; filename?: string }> = [
      { name: 'manifest', contentType: 'application/json', data: JSON.stringify(manifest) },
    ]
    for (const [path, content] of fileEntries) {
      const ext = path.split('.').pop() || 'bin'
      const mime = ext === 'js' ? 'application/javascript' :
        ext === 'css' ? 'text/css' :
        ext === 'html' ? 'text/html' : 'application/octet-stream'
      const filename = path.split('/').pop()!
      parts.push({ name: path, contentType: mime, data: content, filename })
    }

    const form = buildMultipart(parts)
    logger.info(`Uploading ${fileEntries.length} asset(s)...`)
    const res = await fetch(
      `${API_BASE}/accounts/${aid}/pages/projects/${encodeURIComponent(projectName)}/deployments`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiToken}` },
        body: form,
      }
    )
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`Pages deploy failed (${res.status}): ${text}`)
    }
    const result = await res.json() as any
    if (!result.success) throw new Error(result.errors?.[0]?.message || 'Pages deploy failed')
    logger.success('Pages deployment created')

    const deployment = result.result
    const url = deployment.url || `https://${projectName}.pages.dev`
    return url
  }
}
