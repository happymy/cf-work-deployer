import { parse } from 'smol-toml'

export function parseToml(content) {
  try {
    return parse(content)
  } catch (e) {
    throw new Error(`TOML parse error: ${e.message}`)
  }
}

export function parseJsonc(content) {
  try {
    return JSON.parse(content)
  } catch (e) {
    throw new Error(`JSONC parse error: ${e.message}`)
  }
}

export function scanSecrets(config, files) {
  const secrets = new Set()

  if (config.secrets?.required) {
    for (const s of config.secrets.required) secrets.add(s)
  }

  const envPattern = /env\.(\w+)|context\.env\.(\w+)/g
  for (const [path, content] of Object.entries(files)) {
    if (!/\.([cm]?[jt]s|[jt]sx?)$/.test(path)) continue
    let m
    while ((m = envPattern.exec(content)) !== null) {
      secrets.add(m[1] || m[2])
    }
  }

  if (config.vars) {
    for (const key of Object.keys(config.vars)) secrets.delete(key)
  }

  return [...secrets]
}

export function getRequiredPermissions(config, deployType) {
  const permissions = [
    { key: 'user_details', type: 'read' },
  ]

  if (deployType === 'pages') {
    permissions.push({ key: 'pages', type: 'edit' })
  } else {
    permissions.push({ key: 'workers_scripts', type: 'edit' })
  }

  const checks = [
    { key: 'kv_namespaces', perm: 'workers_kv_storage' },
    { key: 'r2_buckets', perm: 'r2' },
    { key: 'd1_databases', perm: 'd1' },
    { key: 'queues', perm: 'queues' },
    { key: 'durable_objects', perm: 'durable_objects' },
    { key: 'ai', perm: 'ai' },
    { key: 'analytics_engine_datasets', perm: 'analytics' },
    { key: 'hyperdrive', perm: 'hyperdrive' },
    { key: 'vectorize', perm: 'vectorize' },
    { key: 'browser_rendering', perm: 'browser_rendering' },
    { key: 'browser', perm: 'browser_rendering' },
  ]

  for (const { key, perm } of checks) {
    if (config[key]) permissions.push({ key: perm, type: 'edit' })
  }
  if (config.triggers?.crons?.length) permissions.push({ key: 'workers_schedules', type: 'edit' })
  if (config.logpush) permissions.push({ key: 'logpush', type: 'edit' })
  if (config.tail_consumers?.length) permissions.push({ key: 'workers_tail', type: 'edit' })

  return permissions
}

export function buildTokenUrl(permissions, projectName) {
  const pkey = encodeURIComponent(JSON.stringify(permissions.map(p => ({ key: p.key, type: p.type }))))
  const name = projectName || `cf-deploy-${Math.random().toString(36).slice(2, 8)}`
  return `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${pkey}&accountId=*&zoneId=all&name=${encodeURIComponent(name)}`
}

export function detectType(config, files) {
  if (config.main) return 'worker'
  const hasHtml = Object.keys(files).some(f => f.endsWith('.html'))
  if (hasHtml) return 'pages'
  return 'worker'
}

export function getBindingSummary(config) {
  const counts = {}
  const types = ['kv_namespaces', 'r2_buckets', 'd1_databases', 'queues', 'durable_objects', 'services', 'analytics_engine_datasets', 'hyperdrive', 'vectorize', 'workflows']
  for (const t of types) {
    if (Array.isArray(config[t]) && config[t].length) counts[t] = config[t].length
  }
  if (config.ai) counts.ai = 1
  if (config.browser_rendering) counts.browser_rendering = 1
  if (config.browser) counts.browser = 1
  if (config.triggers?.crons?.length) counts.triggers = config.triggers.crons.length
  return counts
}
