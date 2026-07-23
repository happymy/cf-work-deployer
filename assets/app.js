import { parseRepoUrl, fetchFileTree, downloadAllFiles, fetchConfig, fetchDefaultBranch } from './github.js'
import { parseToml, parseJsonc, scanSecrets, parseEnvFile, getRequiredPermissions, buildTokenUrl, detectType, getBindingSummary } from './parser.js'

const $ = s => document.querySelector(s)
const repoUrl = $('#repo-url')
const apiToken = $('#api-token')
const projectName = $('#project-name')
const branch = $('#branch')
const deployType = $('#deploy-type')
const envSelect = $('#env-select')
const previewContent = $('#preview-content')
const secretsSection = $('#secrets-section')
const secretsInputs = $('#secrets-inputs')
const logSection = $('#log-section')
const logOutput = $('#log-output')
const versionsSection = $('#versions-section')
const versionsList = $('#versions-list')
const tokenStatus = $('#token-status')
const verifyBtn = $('#verify-token-btn')
const envFileInput = $('#env-file-input')
const envFileName = $('#env-file-name')
const envFileClear = $('#env-file-clear')
const parseBtn = $('#parse-btn')
const deployBtn = $('#deploy-btn')
const versionsBtn = $('#versions-btn')
const createTokenBtn = $('#create-token-btn')
const toStep3Btn = $('#to-step3-btn')
const toStep4Btn = $('#to-step4-btn')

let parsedConfig = null
let allFiles = {}
let detectedSecrets = []
let stateRepo = null
let tokenVerified = false
let detectedType = null

/* Step navigation */
window.goToStep = function(n) {
  document.querySelectorAll('.step-content').forEach(el => el.classList.remove('active'))
  document.getElementById(`step-${n}`).classList.add('active')

  document.querySelectorAll('.step').forEach(el => {
    const s = parseInt(el.dataset.step)
    el.classList.remove('active')
    el.classList.toggle('completed', s < n)
    if (s === n) el.classList.add('active')
  })

  document.querySelectorAll('.step-connector').forEach((el, i) => {
    el.classList.toggle('completed', i < n - 1)
  })

  if (n === 4) {
    deployBtn.disabled = !(parsedConfig && tokenVerified)
    versionsBtn.disabled = !(parsedConfig && tokenVerified)
  }
}

window.nextStep = function() {
  const active = document.querySelector('.step.active')
  const n = parseInt(active.dataset.step)
  if (n < 4) goToStep(n + 1)
}

window.prevStep = function() {
  const active = document.querySelector('.step.active')
  const n = parseInt(active.dataset.step)
  if (n > 1) goToStep(n - 1)
}

function log(msg, type = 'info') {
  logSection.style.display = 'block'
  const line = document.createElement('div')
  line.className = `log-${type}`
  line.textContent = msg
  logOutput.appendChild(line)

  if (type === 'error') {
    const hint = getHint(msg)
    if (hint) {
      const hintEl = document.createElement('div')
      hintEl.className = 'log-hint'
      hintEl.textContent = '→ ' + hint
      logOutput.appendChild(hintEl)
    }
  }

  logOutput.scrollTop = logOutput.scrollHeight
}

function clearLog() {
  logOutput.innerHTML = ''
  logSection.style.display = 'none'
}

const ERROR_HINTS = [
  { pattern: /Token invalid|verify failed/i, hint: 'Your API token is invalid. Click "Create Token" to generate a new one.' },
  { pattern: /GitHub API.*(?:403|rate limit)/i, hint: 'GitHub API rate limit reached (60 req/h). Wait a minute and try again.' },
  { pattern: /Repository or branch not found/i, hint: 'Check the repository URL and branch name.' },
  { pattern: /No wrangler\.toml/i, hint: 'No wrangler.toml found on this branch. Ensure the file exists in the repo root.' },
  { pattern: /Worker deploy failed \(412\)/i, hint: 'Worker deploy rejected (412). Check your Cloudflare plan, or try a different script name.' },
  { pattern: /Worker deploy failed \(409\)/i, hint: 'A worker with this name already exists. Use a different project name or environment.' },
  { pattern: /Worker deploy failed \((\d+)\)/i, hint: 'Worker deploy failed with HTTP $1. See the response for details.' },
  { pattern: /no registered event handlers/i, hint: 'This repo uses Service Worker format (addEventListener). Make sure the entry file contains addEventListener("fetch", ...).' },
  { pattern: /No such module/i, hint: 'A module import failed. Check that all imported files exist and paths are correct.' },
  { pattern: /No files to deploy|no files/i, hint: 'No files were downloaded. Check the repo and branch.' },
  { pattern: /TypeScript/i, hint: 'Cloudflare Workers cannot compile TypeScript. Pre-compile to JS first.' },
  { pattern: /Network error/i, hint: 'Network connection lost. Check your internet and try again.' },
  { pattern: /No Cloudflare account/i, hint: 'No Cloudflare account found. Check your API token permissions.' },
  { pattern: /CF API error: 403/i, hint: 'Your token lacks the required permissions. Click "Create Token" to regenerate.' },
]

function getHint(msg) {
  for (const { pattern, hint } of ERROR_HINTS) {
    if (pattern.test(msg)) return hint
  }
  return null
}

function escapeHtml(str) {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function toast(msg, type = 'info') {
  const existing = document.querySelector('.toast')
  if (existing) existing.remove()

  const el = document.createElement('div')
  el.className = `toast toast-${type}`

  const span = document.createElement('span')
  span.className = 'toast-msg'
  span.textContent = msg
  el.appendChild(span)

  const close = document.createElement('button')
  close.className = 'toast-close'
  close.innerHTML = '&times;'
  close.setAttribute('aria-label', 'Close')
  close.onclick = () => el.remove()
  el.appendChild(close)

  document.body.appendChild(el)
  requestAnimationFrame(() => el.classList.add('show'))
}

/* Step 1 — Parse */
parseBtn.addEventListener('click', async () => {
  const url = repoUrl.value.trim()
  let br = branch.value.trim()
  if (!url) { toast('Please enter a GitHub repository URL', 'error'); return }

  parseBtn.disabled = true
  parseBtn.textContent = 'Parsing...'
  previewContent.innerHTML = '<div class="empty-state">Parsing configuration...</div>'

  try {
    const { owner, repo } = parseRepoUrl(url)

    if (!br) {
      try {
        br = await fetchDefaultBranch(owner, repo)
        branch.value = br
      } catch {
        br = 'main'
        toast(`Branch auto-detection failed, using "main" as default`, 'warning')
      }
    }

    stateRepo = { owner, repo, branch: br }

    const cfg = await fetchConfig(owner, repo, br)
    let parsed
    if (cfg.isJsonc) {
      parsed = parseJsonc(cfg.content)
    } else {
      parsed = parseToml(cfg.content)
    }

    const tree = await fetchFileTree(owner, repo, br)
    allFiles = await downloadAllFiles(owner, repo, br, tree)
    parsedConfig = parsed

    detectedType = deployType.value === 'auto' ? detectType(parsed, allFiles) : deployType.value
    if (!projectName.value.trim() && parsed.name) {
      projectName.value = parsed.name
    }

    const bindingSummary = getBindingSummary(parsed)
    detectedSecrets = scanSecrets(parsed, allFiles)

    renderPreview(parsed, detectedType, bindingSummary, detectedSecrets)
    toStep3Btn.disabled = false

    goToStep(2)
  } catch (e) {
    previewContent.innerHTML = `<div class="empty-state" style="color:var(--danger)">✗ ${escapeHtml(e.message)}</div>`
    toast(e.message, 'error')
    goToStep(2)
  }
  parseBtn.disabled = false
  parseBtn.textContent = 'Parse Config'
})

function renderPreview(config, type, bindingSummary, secrets) {
  let html = '<div class="preview-header">'
  html += `<span class="badge badge-${type}">${type}</span>`
  html += `<span class="preview-value">${escapeHtml(config.name || 'N/A')}</span>`
  if (config.main) html += `<span class="preview-label">entry</span><span class="preview-value">${escapeHtml(config.main)}</span>`
  if (config.compatibility_date) html += `<span class="preview-label">compat</span><span class="preview-value">${escapeHtml(config.compatibility_date)}</span>`
  html += '</div>'

  if (config.main?.match(/\.tsx?$/)) {
    html += `<div class="warning">⚠ Entry file is TypeScript — must provide pre-compiled JS</div>`
  }

  const bindingKeys = Object.keys(bindingSummary)
  if (bindingKeys.length) {
    html += '<div class="preview-section"><div class="preview-section-title">Bindings</div>'
    for (const [key, count] of Object.entries(bindingSummary)) {
      html += `<span class="badge badge-worker">${escapeHtml(key)}: ${count}</span> `
    }
    html += '</div>'
  }

  const perms = getRequiredPermissions(config, type)
  html += '<div class="preview-section"><div class="preview-section-title">Required Permissions</div>'
  for (const p of perms) {
    html += `<div class="permission">${escapeHtml(p.key)}:${escapeHtml(p.type)}</div>`
  }
  html += '</div>'

  previewContent.innerHTML = html

  if (secrets.length) {
    secretsSection.style.display = 'block'
    secretsInputs.innerHTML = secrets.map(key =>
      `<div class="secret-row">
        <label>${escapeHtml(key)}</label>
        <input type="password" data-key="${escapeHtml(key)}" placeholder="Enter ${escapeHtml(key)} value">
      </div>`
    ).join('')
    envFileInput.value = ''; envFileName.textContent = ''; envFileClear.style.display = 'none'
  } else {
    secretsSection.style.display = 'none'
  }
}

/* .env file upload */
envFileInput.addEventListener('change', () => {
  const file = envFileInput.files[0]
  if (!file) return
  envFileName.textContent = file.name
  envFileClear.style.display = 'inline'
  const reader = new FileReader()
  reader.onload = () => {
    const parsed = parseEnvFile(reader.result)
    const count = Object.keys(parsed).length
    if (!count) { toast('.env file is empty or invalid', 'warning'); return }
    const inputs = secretsInputs.querySelectorAll('input[data-key]')
    let filled = 0
    inputs.forEach(inp => {
      if (parsed[inp.dataset.key] !== undefined) {
        inp.value = parsed[inp.dataset.key]
        filled++
      }
    })
    toast(`Imported ${filled}/${count} values from .env`, 'success')
  }
  reader.readAsText(file)
})
envFileClear.addEventListener('click', () => {
  envFileInput.value = ''
  envFileName.textContent = ''
  envFileClear.style.display = 'none'
  secretsInputs.querySelectorAll('input').forEach(inp => inp.value = '')
  toast('.env values cleared', 'info')
})

/* Step 3 — Token */
createTokenBtn.addEventListener('click', () => {
  const cfg = parsedConfig
  if (!cfg) { toast('Parse config first', 'error'); return }
  const type = deployType.value === 'auto' ? detectType(cfg, allFiles) : deployType.value
  const perms = getRequiredPermissions(cfg, type)
  const name = projectName.value.trim() || 'cf-work-deploy'
  const url = buildTokenUrl(perms, name)
  window.open(url, '_blank')
  tokenStatus.innerHTML = '<div class="token-valid">✓ Token page opened. Create and paste the token above.</div>'
})

verifyBtn.addEventListener('click', async () => {
  const token = apiToken.value.trim()
  if (!token) { toast('Please enter an API token', 'error'); return }
  verifyBtn.disabled = true
  verifyBtn.textContent = 'Verifying...'
  tokenStatus.innerHTML = ''

  try {
    const res = await fetch('/api/verify-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiToken: token }),
    })
    const data = await res.json()
    if (data.valid) {
      let msg = `<div class="token-valid">✓ Token valid — ${escapeHtml(data.accountName || data.accountId || 'N/A')}`
      if (data.claimedPermissions?.length) {
        msg += '<br><small>Permissions: ' + data.claimedPermissions.map(p => escapeHtml(p)).join(', ') + '</small>'
      }
      msg += '</div>'
      tokenStatus.innerHTML = msg
      tokenVerified = true
      toStep4Btn.disabled = false
    } else {
      tokenStatus.innerHTML = `<div class="token-invalid">✗ Invalid token: ${escapeHtml(data.error || 'Unknown error')}</div>`
      tokenVerified = false
    }
  } catch (e) {
    tokenStatus.innerHTML = `<div class="token-invalid">✗ ${escapeHtml(e.message)}</div>`
  }
  verifyBtn.disabled = false
  verifyBtn.textContent = 'Verify Token'
})

apiToken.addEventListener('input', () => {
  tokenVerified = false
  toStep4Btn.disabled = true
  tokenStatus.innerHTML = ''
})

/* Step 4 — Deploy */
deployBtn.addEventListener('click', async () => {
  const token = apiToken.value.trim()
  const name = projectName.value.trim()
  if (!token) { toast('Please enter an API token', 'error'); return }
  if (!name) { toast('Please enter a project name', 'error'); return }
  if (!parsedConfig) { toast('Parse config first', 'error'); return }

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
          if (entry.type === 'complete') toast('Deploy Successful!', 'success')
        } catch (e) { console.warn('Log parse:', e) }
      }
    }
  } catch (e) {
    log(`Network error: ${e.message}`, 'error')
  }
  deployBtn.disabled = false
  deployBtn.textContent = 'Deploy'
})

versionsBtn.addEventListener('click', async () => {
  const token = apiToken.value.trim()
  const name = projectName.value.trim()
  if (!token) { toast('Please enter an API token', 'error'); return }
  if (!name) { toast('Please enter a project name', 'error'); return }
  versionsBtn.disabled = true
  versionsBtn.textContent = 'Loading...'

  try {
    const type = deployType.value === 'auto' ? (detectedType || 'worker') : deployType.value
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
        <span class="version-number">#${v.number || v.id?.slice(0, 8)}</span>
        <span class="version-date">${v.createdOn?.slice(0, 10) || ''}</span>
        <button class="btn btn-small btn-ghost rollback-btn" data-version-id="${v.id}">Rollback</button>
      </div>`
    ).join('')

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
            log(`Rolled back to ${versionId.slice(0, 8)}`, 'success')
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
