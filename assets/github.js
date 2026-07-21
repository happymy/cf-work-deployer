export function parseRepoUrl(url) {
  url = url.trim().replace(/\.git$/, '')
  const m = url.match(/github\.com\/([^/]+)\/([^/]+)/)
  if (!m) throw new Error('Invalid GitHub URL. Use: https://github.com/user/repo')
  return { owner: m[1], repo: m[2] }
}

export async function fetchFileTree(owner, repo, branch) {
  const url = `https://api.github.com/repos/${owner}/${repo}/git/trees/${branch}?recursive=1`
  const res = await fetch(url, { headers: { 'User-Agent': 'cf-work-deployer' } })
  if (!res.ok) {
    if (res.status === 404) throw new Error(`Repository or branch not found: ${owner}/${repo} @ ${branch}`)
    if (res.status === 403) throw new Error('GitHub API rate limit exceeded (60 req/h unauthenticated)')
    throw new Error(`GitHub API error: ${res.status}`)
  }
  const data = await res.json()
  return data.tree || []
}

export async function downloadFile(owner, repo, branch, path) {
  const url = `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Failed to download ${path}: ${res.status}`)
  return res.text()
}

export async function downloadAllFiles(owner, repo, branch, tree) {
  const files = {}
  const blobs = tree.filter(e => e.type === 'blob' && e.mode !== '160000')
  await Promise.all(blobs.map(async (entry) => {
    try {
      files[entry.path] = await downloadFile(owner, repo, branch, entry.path)
    } catch { }
  }))
  return files
}

export async function fetchDefaultBranch(owner, repo) {
  const url = `https://api.github.com/repos/${owner}/${repo}`
  const res = await fetch(url, { headers: { 'User-Agent': 'cf-work-deployer' } })
  if (!res.ok) throw new Error(`Failed to get repo info: ${res.status}`)
  const data = await res.json()
  return data.default_branch
}

export async function fetchConfig(owner, repo, branch) {
  let lastErr
  for (const name of ['wrangler.toml', 'wrangler.jsonc']) {
    try {
      const content = await downloadFile(owner, repo, branch, name)
      const isJsonc = name.endsWith('.jsonc')
      return { name, content, isJsonc }
    } catch (e) {
      lastErr = e
    }
  }
  const detail = lastErr ? (lastErr.message.match(/\d+/)?.[0] || lastErr.message) : ''
  throw new Error(`No wrangler.toml on branch '${branch}' in ${owner}/${repo} (${detail})`)
}
