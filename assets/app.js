import { parseRepoUrl, fetchFileTree, downloadAllFiles, fetchConfig } from './github.js'
import { parseToml, parseJsonc, scanSecrets, getRequiredPermissions, buildTokenUrl, detectType, getBindingSummary } from './parser.js'

const $ = s => document.querySelector(s)
const repoUrl = $('#repo-url')
const apiToken = $('#api-token')
const projectName = $('#project-name')
const branch = $('#branch')
const deployType = $('#deploy-type')
const envSelect = $('#env-select')
const previewSection = $('#preview-section')
const previewContent = $('#preview-content')
const secretsSection = $('#secrets-section')
const secretsInputs = $('#secrets-inputs')
const logSection = $('#log-section')
const logOutput = $('#log-output')
const versionsSection = $('#versions-section')
const versionsList = $('#versions-list')
const verifyBtn = $('#verify-token-btn')
const parseBtn = $('#parse-btn')
const deployBtn = $('#deploy-btn')
const versionsBtn = $('#versions-btn')
const createTokenBtn = $('#create-token-btn')

let parsedConfig = null
let allFiles = {}
let detectedSecrets = []
let stateRepo = null

function log(msg, type = 'info') {
  logSection.style.display = 'block'
  const line = document.createElement('div')
  line.className = `log-${type}`
  line.textContent = msg
  logOutput.appendChild(line)
  logOutput.scrollTop = logOutput.scrollHeight
}

function clearLog() {
  logOutput.innerHTML = ''
  logSection.style.display = 'none'
}

verifyBtn.addEventListener('click', async () => {
  const token = apiToken.value.trim()
  if (!token) { log('Please enter an API token', 'error'); return }
  verifyBtn.disabled = true
  verifyBtn.textContent = 'Verifying...'
  clearLog()
  log('Verifying token...')
  try {
    const res = await fetch('/api/verify-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiToken: token }),
    })
    const data = await res.json()
    if (data.valid) {
      log(`Token valid — Account: ${data.accountName || data.accountId || 'N/A'}`, 'success')
      if (data.claimedPermissions?.length) {
        log('Claimed permissions:', 'info')
        for (const p of data.claimedPermissions) log(`  • ${p}`, 'info')
      }
    } else {
      log(`Invalid token: ${data.error || 'Unknown error'}`, 'error')
    }
  } catch (e) {
    log(`Verification failed: ${e.message}`, 'error')
  }
  verifyBtn.disabled = false
  verifyBtn.textContent = 'Verify Token'
})

parseBtn.addEventListener('click', async () => {
  const url = repoUrl.value.trim()
  const br = branch.value.trim() || 'main'
  if (!url) { log('Please enter a GitHub repository URL', 'error'); return }
  parseBtn.disabled = true
  parseBtn.textContent = 'Parsing...'
  clearLog()
  previewSection.style.display = 'none'
  secretsSection.style.display = 'none'

  try {
    const { owner, repo } = parseRepoUrl(url)
    stateRepo = { owner, repo, branch: br }
    log(`Fetching repository: ${owner}/${repo} @ ${br}`)

    const cfg = await fetchConfig(owner, repo, br)
    log(`Found config: ${cfg.name}`)

    let parsed
    if (cfg.isJsonc) {
      parsed = parseJsonc(cfg.content)
    } else {
      parsed = parseToml(cfg.content)
    }
    log(`Parsed ${cfg.name} successfully`, 'success')

    const tree = await fetchFileTree(owner, repo, br)
    log(`File tree: ${tree.length} entries`)

    allFiles = await downloadAllFiles(owner, repo, br, tree)
    log(`Downloaded ${Object.keys(allFiles).length} file(s)`, 'success')

    parsedConfig = parsed

    const type = deployType.value === 'auto' ? detectType(parsed, allFiles) : deployType.value
    if (!projectName.value.trim() && parsed.name) {
      projectName.value = parsed.name
    }

    const bindingSummary = getBindingSummary(parsed)
    detectedSecrets = scanSecrets(parsed, allFiles)

    renderPreview(parsed, type, bindingSummary, detectedSecrets)
    previewSection.style.display = 'block'

    deployBtn.disabled = false
    versionsBtn.disabled = false
    log(`Ready to deploy as ${type}`, 'success')
  } catch (e) {
    log(`Parse failed: ${e.message}`, 'error')
  }
  parseBtn.disabled = false
  parseBtn.textContent = 'Parse Config'
})

createTokenBtn.addEventListener('click', () => {
  const cfg = parsedConfig
  if (!cfg) { log('Parse config first', 'error'); return }
  const type = deployType.value === 'auto' ? detectType(cfg, allFiles) : deployType.value
  const perms = getRequiredPermissions(cfg, type)
  const name = projectName.value.trim() || 'cf-work-deploy'
  const url = buildTokenUrl(perms, name)
  window.open(url, '_blank')
  log('Token creation page opened in new tab', 'info')
})

versionsBtn.addEventListener('click', async () => {
  const token = apiToken.value.trim()
  const name = projectName.value.trim()
  if (!token) { log('Please enter an API token', 'error'); return }
  if (!name) { log('Please enter a project name', 'error'); return }
  versionsBtn.disabled = true
  versionsBtn.textContent = 'Loading...'
  clearLog()
  log('Fetching versions...')

  try {
    const type = deployType.value === 'auto' || deployType.value === 'worker' ? 'worker' : 'pages'
    const res = await fetch('/api/versions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiToken: token, projectName: name, type }),
    })
    const data = await res.json()
    if (data.error) { log(`Error: ${data.error}`, 'error'); return }
    if (!data.versions?.length) { log('No versions found', 'info'); versionsSection.style.display = 'none'; return }

    versionsSection.style.display = 'block'
    versionsList.innerHTML = data.versions.map(v =>
      `<div class="version-row">
        <span>#${v.number || v.id?.slice(0, 8)}</span>
        <span class="text-dim">${v.createdOn?.slice(0, 10) || ''}</span>
        <button class="btn btn-small rollback-btn" data-version-id="${v.id}" data-name="${name}">Rollback</button>
      </div>`
    ).join('')

    log(`Found ${data.versions.length} version(s)`, 'success')

    versionsList.querySelectorAll('.rollback-btn').forEach(btn => {
      btn.addEventListener('click', async () => {
        const versionId = btn.dataset.versionId
        btn.disabled = true
        btn.textContent = 'Rolling back...'
        try {
          const r = await fetch('/api/rollback', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ apiToken: token, projectName: name, versionId, type }),
          })
          const result = await r.json()
          if (result.success) {
            log(`Rolled back to version ${versionId.slice(0, 8)}`, 'success')
          } else {
            log(`Rollback failed: ${result.error}`, 'error')
          }
        } catch (e) {
          log(`Rollback error: ${e.message}`, 'error')
        }
        btn.disabled = false
        btn.textContent = 'Rollback'
      })
    })
  } catch (e) {
    log(`Failed to fetch versions: ${e.message}`, 'error')
  }
  versionsBtn.disabled = false
  versionsBtn.textContent = 'List Versions'
})

deployBtn.addEventListener('click', async () => {
  const token = apiToken.value.trim()
  const name = projectName.value.trim()
  if (!token) { log('Please enter an API token', 'error'); return }
  if (!name) { log('Please enter a project name', 'error'); return }
  if (!parsedConfig) { log('Parse config first', 'error'); return }

  deployBtn.disabled = true
  deployBtn.textContent = 'Deploying...'
  clearLog()
  versionsSection.style.display = 'none'

  const type = deployType.value === 'auto' ? detectType(parsedConfig, allFiles) : deployType.value

  const secrets = {}
  const secretInputs = secretsInputs.querySelectorAll('input')
  secretInputs.forEach(inp => {
    if (inp.value.trim()) secrets[inp.dataset.key] = inp.value.trim()
  })

  const body = {
    apiToken: token,
    projectName: name,
    config: parsedConfig,
    files: allFiles,
    entryPoint: parsedConfig.main,
    secrets: Object.keys(secrets).length ? secrets : undefined,
    type,
    env: envSelect.value === 'production' ? undefined : envSelect.value,
  }

  try {
    const res = await fetch('/api/deploy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }))
      log(`Deploy failed: ${err.error || res.statusText}`, 'error')
      deployBtn.disabled = false
      deployBtn.textContent = 'Deploy'
      return
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const entry = JSON.parse(line)
          log(entry.message || JSON.stringify(entry.payload || ''), entry.type)
        } catch { }
      }
    }
  } catch (e) {
    log(`Network error: ${e.message}`, 'error')
  }
  deployBtn.disabled = false
  deployBtn.textContent = 'Deploy'
})

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function renderPreview(config, type, bindingSummary, secrets) {
  let html = ''
  html += `<div class="form-row"><strong>Project:</strong> ${escapeHtml(config.name || 'N/A')}`
  if (config.main) html += ` &nbsp;|&nbsp; <strong>Entry:</strong> ${escapeHtml(config.main)}`
  if (config.compatibility_date) html += ` &nbsp;|&nbsp; <strong>Compat:</strong> ${escapeHtml(config.compatibility_date)}`
  html += ` &nbsp;|&nbsp; <span class="badge badge-${type}">${type}</span></div>`

  if (config.main?.match(/\.tsx?$/)) {
    html += `<div class="warning">⚠ Entry file is TypeScript. Must provide pre-compiled JS.</div>`
  }

  const bindingKeys = Object.keys(bindingSummary)
  if (bindingKeys.length) {
    html += `<h3>Bindings</h3><div>`
    for (const [key, count] of Object.entries(bindingSummary)) {
      html += `<span class="badge badge-worker">${escapeHtml(key)}: ${count}</span> `
    }
    html += `</div>`
  }

  const perms = getRequiredPermissions(config, type)
  html += `<h3>Required Token Permissions</h3>`
  for (const p of perms) {
    html += `<div class="permission">• ${escapeHtml(p.key)}:${escapeHtml(p.type)}</div>`
  }

  previewContent.innerHTML = html

  if (secrets.length) {
    secretsSection.style.display = 'block'
    secretsInputs.innerHTML = secrets.map(key =>
      `<div class="secret-row">
        <label>${escapeHtml(key)}</label>
        <input type="password" data-key="${escapeHtml(key)}" placeholder="Enter ${escapeHtml(key)} value">
      </div>`
    ).join('')
  } else {
    secretsSection.style.display = 'none'
  }
}
