import { parseRepoUrl, fetchFileTree, downloadAllFiles, fetchConfig } from './github.js'
import { parseToml, parseJsonc, scanSecrets, getRequiredPermissions, buildTokenUrl, detectType, getBindingSummary } from './parser.js'

const $ = s => document.querySelector(s)
const repoUrl = $('#repo-url')
const apiToken = $('#api-token')
const projectName = $('#project-name')
const branch = $('#branch')
const deployType = $('#deploy-type')
const previewSection = $('#preview-section')
const previewContent = $('#preview-content')
const secretsSection = $('#secrets-section')
const secretsInputs = $('#secrets-inputs')
const logSection = $('#log-section')
const logOutput = $('#log-output')
const verifyBtn = $('#verify-token-btn')
const parseBtn = $('#parse-btn')
const deployBtn = $('#deploy-btn')
const rollbackBtn = $('#rollback-btn')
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

deployBtn.addEventListener('click', async () => {
  const token = apiToken.value.trim()
  const name = projectName.value.trim()
  if (!token) { log('Please enter an API token', 'error'); return }
  if (!name) { log('Please enter a project name', 'error'); return }
  if (!parsedConfig) { log('Parse config first', 'error'); return }

  deployBtn.disabled = true
  deployBtn.textContent = 'Deploying...'
  clearLog()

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

function renderPreview(config, type, bindingSummary, secrets) {
  let html = ''
  html += `<div class="form-row"><strong>Project:</strong> ${config.name || 'N/A'}`
  if (config.main) html += ` &nbsp;|&nbsp; <strong>Entry:</strong> ${config.main}`
  if (config.compatibility_date) html += ` &nbsp;|&nbsp; <strong>Compat:</strong> ${config.compatibility_date}`
  html += ` &nbsp;|&nbsp; <span class="badge badge-${type}">${type}</span></div>`

  if (config.main?.match(/\.tsx?$/)) {
    html += `<div class="warning">⚠ Entry file is TypeScript. Must provide pre-compiled JS.</div>`
  }

  const bindingKeys = Object.keys(bindingSummary)
  if (bindingKeys.length) {
    html += `<h3>Bindings</h3><div>`
    for (const [key, count] of Object.entries(bindingSummary)) {
      html += `<span class="badge badge-worker">${key}: ${count}</span> `
    }
    html += `</div>`
  }

  const perms = getRequiredPermissions(config, type)
  html += `<h3>Required Token Permissions</h3>`
  for (const p of perms) {
    html += `<div class="permission">• ${p.key}:${p.type}</div>`
  }

  previewContent.innerHTML = html

  if (secrets.length) {
    secretsSection.style.display = 'block'
    secretsInputs.innerHTML = secrets.map(key =>
      `<div class="secret-row">
        <label>${key}</label>
        <input type="password" data-key="${key}" placeholder="Enter ${key} value">
      </div>`
    ).join('')
  } else {
    secretsSection.style.display = 'none'
  }
}
