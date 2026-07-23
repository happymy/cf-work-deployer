import { Logger } from './logger'
import { handleDeploy } from './deployer'
import { CFAccount } from './api'
import { DeployRequest } from './types'

const rateLimits = new Map<string, { count: number; resetAt: number }>()
const RATE_LIMIT = 10

function checkRateLimit(ip: string): boolean {
  const now = Date.now()
  if (rateLimits.size > 10000) {
    for (const [k, v] of rateLimits) {
      if (now > v.resetAt) rateLimits.delete(k)
    }
  }
  const entry = rateLimits.get(ip)
  if (!entry || now > entry.resetAt) {
    rateLimits.set(ip, { count: 1, resetAt: now + 60000 })
    return true
  }
  if (entry.count >= RATE_LIMIT) return false
  entry.count++
  return true
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  })
}

async function handleVerifyToken(req: Request): Promise<Response> {
  let body: { apiToken?: string }
  try { body = await req.json() as any } catch { return json({ error: 'Invalid JSON body' }, 400) }
  if (!body.apiToken) return json({ error: 'apiToken required' }, 400)

  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/user/tokens/verify', {
      headers: { Authorization: `Bearer ${body.apiToken}` },
    })
    if (!res.ok) return json({ valid: false, error: `Token verify failed (${res.status})` })
    const result = await res.json() as any
    if (!result.success) return json({ valid: false, error: result.errors?.[0]?.message || 'Invalid token' })

    const policies = result.result.policies || []
    const claimedPermissions = policies.map((p: any) => p.permissionGroup?.name).filter(Boolean)

    const accountsRes = await fetch('https://api.cloudflare.com/client/v4/accounts', {
      headers: { Authorization: `Bearer ${body.apiToken}` },
    })
    let account: any = null
    if (accountsRes.ok) {
      const accountsData = await accountsRes.json() as any
      account = accountsData.result?.[0]
    }

    return json({
      valid: true,
      claimedPermissions,
      accountId: account?.id || null,
      accountName: account?.name || null,
    })
  } catch (e: unknown) {
    return json({ valid: false, error: e instanceof Error ? e.message : String(e) }, 500)
  }
}

async function handleDeployRequest(req: Request): Promise<Response> {
  let deployReq: DeployRequest
  try { deployReq = await req.json() as any } catch { return json({ error: 'Invalid JSON body' }, 400) }

  if (!deployReq.apiToken) return json({ error: 'apiToken required' }, 400)
  if (!deployReq.projectName) return json({ error: 'projectName required' }, 400)
  if (!deployReq.files || Object.keys(deployReq.files).length === 0) {
    return json({ error: 'No files provided' }, 400)
  }

  const { readable, writable } = new TransformStream()
  const writer = writable.getWriter()
  const logger = new Logger()
  logger.setWriter(writer)

  ;(async () => {
    try {
      await handleDeploy(deployReq, logger)
    } catch (e: unknown) {
      logger.error(`Unexpected error: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      try { await writer.close() } catch {}
    }
  })()

  return new Response(readable, {
    headers: {
      'Content-Type': 'application/x-ndjson',
      ...corsHeaders(),
    },
  })
}

async function handleVersions(req: Request): Promise<Response> {
  let body: { apiToken?: string; projectName?: string; type?: string }
  try { body = await req.json() as any } catch { return json({ error: 'Invalid JSON body' }, 400) }
  if (!body.apiToken) return json({ error: 'apiToken required' }, 400)
  if (!body.projectName) return json({ error: 'projectName required' }, 400)

  try {
    const account = new CFAccount(body.apiToken)
    if (body.type === 'pages') {
      const versions = await account.listPagesDeployments(body.projectName)
      return json({ versions })
    }
    const versions = await account.listWorkerVersions(body.projectName)
    return json({ versions })
  } catch (e: unknown) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
}

async function handleRollback(req: Request): Promise<Response> {
  let body: { apiToken?: string; projectName?: string; versionId?: string; type?: string }
  try { body = await req.json() as any } catch { return json({ error: 'Invalid JSON body' }, 400) }
  if (!body.apiToken) return json({ error: 'apiToken required' }, 400)
  if (!body.projectName) return json({ error: 'projectName required' }, 400)
  if (!body.versionId) return json({ error: 'versionId required' }, 400)

  if (body.type === 'pages') {
    return json({ error: 'Rollback is not supported for Pages deployments' }, 400)
  }

  try {
    const account = new CFAccount(body.apiToken)
    await account.rollbackWorker(body.projectName, body.versionId)
    return json({ success: true, message: `Rolled back to version ${body.versionId}` })
  } catch (e: unknown) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
}

export default {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown'

    if (!checkRateLimit(ip)) {
      return new Response('Rate limit exceeded. Try again in a minute.', {
        status: 429,
        headers: corsHeaders(),
      })
    }

    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: { ...corsHeaders(), 'Access-Control-Max-Age': '86400' } })
    }

    if (req.method === 'POST') {
      try {
        switch (url.pathname) {
          case '/api/deploy':
            return handleDeployRequest(req)
          case '/api/verify-token':
            return handleVerifyToken(req)
          case '/api/versions':
            return handleVersions(req)
          case '/api/rollback':
            return handleRollback(req)
        }
      } catch (e: unknown) {
        return json({ error: `Internal error: ${e instanceof Error ? e.message : String(e)}` }, 500)
      }
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { ...corsHeaders(), Allow: 'GET, HEAD, POST, OPTIONS' },
      })
    }

    return new Response('Not Found', { status: 404, headers: corsHeaders() })
  },
}
