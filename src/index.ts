import { Logger } from './logger'
import { handleDeploy } from './deployer'
import { DeployRequest } from './types'

const ALLOWED_ORIGINS = ['*']

function corsHeaders(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS[0] === '*' ? '*' : origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  }
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders('*') },
  })
}

async function handleVerifyToken(req: Request): Promise<Response> {
  const body = await req.json() as { apiToken?: string }
  if (!body.apiToken) return json({ error: 'apiToken required' }, 400)

  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/tokens/verify', {
      headers: { Authorization: `Bearer ${body.apiToken}` },
    })
    const result = await res.json() as any
    if (!result.success) return json({ valid: false, error: result.errors?.[0]?.message || 'Invalid token' })

    const policies = result.result.policies || []
    const claimedPermissions = policies.map((p: any) => p.permissionGroup?.name).filter(Boolean)

    const accountsRes = await fetch('https://api.cloudflare.com/client/v4/accounts', {
      headers: { Authorization: `Bearer ${body.apiToken}` },
    })
    const accountsData = await accountsRes.json() as any
    const account = accountsData.result?.[0]

    return json({
      valid: true,
      claimedPermissions,
      accountId: account?.id || null,
      accountName: account?.name || null,
    })
  } catch (e: any) {
    return json({ valid: false, error: e.message }, 500)
  }
}

async function handleDeployRequest(req: Request): Promise<Response> {
  const deployReq = await req.json() as DeployRequest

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
    } catch (e: any) {
      logger.error(`Unexpected error: ${e.message}`)
    } finally {
      await writer.close()
    }
  })()

  return new Response(readable, {
    headers: {
      'Content-Type': 'application/x-ndjson',
      ...corsHeaders('*'),
      'Transfer-Encoding': 'chunked',
    },
  })
}

export default {
  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url)
    const origin = req.headers.get('Origin') || '*'

    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: { ...corsHeaders(origin), 'Access-Control-Max-Age': '86400' } })
    }

    if (req.method === 'POST' && url.pathname === '/api/deploy') {
      return handleDeployRequest(req)
    }

    if (req.method === 'POST' && url.pathname === '/api/verify-token') {
      return handleVerifyToken(req)
    }

    return new Response('Not Found', { status: 404, headers: corsHeaders('*') })
  },
}
