import { parse } from './smol-toml.js'

export function parseToml(content) {
  try {
    return parse(content)
  } catch (e) {
    throw new Error(`TOML parse error: ${e.message}`)
  }
}

export function parseJsonc(content) {
  try {
    const cleaned = content
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/,\s*([}\]])/g, '$1')
    return JSON.parse(cleaned)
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

export function parseEnvFile(text) {
  const result = {}
  for (let line of text.split('\n')) {
    line = line.trim()
    if (!line || line.startsWith('#') || line.startsWith('//')) continue
    if (line.startsWith('export ')) line = line.slice(7)
    const eq = line.indexOf('=')
    if (eq === -1) continue
    let key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'")))
      key = key.slice(1, -1)
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
      val = val.slice(1, -1)
    if (key) result[key] = val
  }
  return result
}

const PERM_KEYS = {
  'kv_namespaces': 'workers_kv_storage',
  'r2_buckets': 'workers_r2',
  'd1_databases': 'd1',
  'queues': 'queues',
  'ai': 'ai',
  'analytics_engine_datasets': 'account_analytics',
  'hyperdrive': 'hyperdrive',
  'vectorize': 'vectorize',
  'browser_rendering': 'browser_rendering',
  'browser': 'browser',
  'assets': 'assets',
  'workflows': 'workflows',
  'mtls_certificates': 'mtls_certificate',
  'services': 'services',
  'version_metadata': 'version_metadata',
}

export function getRequiredPermissions(config, deployType) {
  const permissions = [
    { key: 'user_details', type: 'read' },
  ]

  if (deployType === 'pages') {
    permissions.push({ key: 'page', type: 'edit' })
  } else {
    permissions.push({ key: 'workers_scripts', type: 'edit' })
  }

  for (const [configKey, permKey] of Object.entries(PERM_KEYS)) {
    if (config[configKey]) permissions.push({ key: permKey, type: 'edit' })
  }
  if (config.logpush) permissions.push({ key: 'logs', type: 'edit' })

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
