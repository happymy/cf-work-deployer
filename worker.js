// src/logger.ts
var Logger = class {
  encoder = new TextEncoder();
  writer = null;
  setWriter(writer) {
    this.writer = writer;
  }
  send(entry) {
    if (this.writer) {
      this.writer.write(this.encoder.encode(JSON.stringify(entry) + "\n")).catch(() => {
      });
    }
  }
  info(message) {
    this.send({ type: "info", message });
  }
  success(message) {
    this.send({ type: "success", message });
  }
  error(message) {
    this.send({ type: "error", message });
  }
  complete(payload) {
    this.send({ type: "complete", payload });
  }
};

// src/api.ts
var API_BASE = "https://api.cloudflare.com/client/v4";
function buildMultipart(parts) {
  const form = new FormData();
  for (const p of parts) {
    if (p.filename) {
      form.append(p.name, new Blob([p.data], { type: p.contentType }), p.filename);
    } else {
      form.append(p.name, new Blob([p.data], { type: p.contentType }));
    }
  }
  return form;
}
var CFAccount = class {
  apiToken;
  accountId_ = null;
  constructor(apiToken) {
    this.apiToken = apiToken;
  }
  async cf(path, init) {
    const res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${this.apiToken}`,
        "Content-Type": "application/json",
        ...init?.headers
      }
    });
    if (!res.ok) {
      const err = new Error(`CF API error: ${res.status} for ${path}`);
      err.status = res.status;
      throw err;
    }
    const body = await res.json();
    if (!body.success) {
      const err = body.errors?.[0];
      const msg = err?.message || (typeof err === "string" ? err : JSON.stringify(err)) || "Unknown API error";
      throw new Error(`Cloudflare API error: ${msg}`);
    }
    return body;
  }
  async cfListAll(path) {
    const perPage = 100;
    let page = 1;
    let all = [];
    while (true) {
      const sep = path.includes("?") ? "&" : "?";
      const res = await this.cf(`${path}${sep}per_page=${perPage}&page=${page}`);
      const items = res.result || [];
      all = all.concat(items);
      if (items.length < perPage)
        break;
      page++;
    }
    return all;
  }
  async verifyToken() {
    const res = await fetch(`${API_BASE}/user/tokens/verify`, {
      headers: { Authorization: `Bearer ${this.apiToken}` }
    });
    if (!res.ok)
      throw new Error(`Token verify failed (${res.status})`);
    const body = await res.json();
    if (!body.success)
      throw new Error(body.errors?.[0]?.message || "Invalid token");
    return body.result;
  }
  async getAccountId() {
    if (this.accountId_)
      return this.accountId_;
    const res = await this.cf("/accounts");
    this.accountId_ = res.result?.[0]?.id;
    if (!this.accountId_)
      throw new Error("No Cloudflare account found");
    return this.accountId_;
  }
  async findKVNamespace(name) {
    const aid = await this.getAccountId();
    const all = await this.cfListAll(`/accounts/${aid}/storage/kv/namespaces`);
    const found = all.find((n) => n.title === name);
    return found ? found.id : null;
  }
  async createKVNamespace(name) {
    const aid = await this.getAccountId();
    const res = await this.cf(`/accounts/${aid}/storage/kv/namespaces`, {
      method: "POST",
      body: JSON.stringify({ title: name })
    });
    return res.result.id;
  }
  async findD1Database(name) {
    const aid = await this.getAccountId();
    const all = await this.cfListAll(`/accounts/${aid}/d1/database`);
    const found = all.find((d) => d.name === name);
    return found ? found.uuid : null;
  }
  async createD1Database(name) {
    const aid = await this.getAccountId();
    const res = await this.cf(`/accounts/${aid}/d1/database`, {
      method: "POST",
      body: JSON.stringify({ name })
    });
    return res.result.uuid;
  }
  async findR2Bucket(name) {
    const aid = await this.getAccountId();
    const all = await this.cfListAll(`/accounts/${aid}/r2/buckets`);
    const found = all.find((b) => b.name === name);
    return found ? found.id : null;
  }
  async createR2Bucket(name) {
    const aid = await this.getAccountId();
    const res = await this.cf(`/accounts/${aid}/r2/buckets`, {
      method: "POST",
      body: JSON.stringify({ name })
    });
    return res.result.id;
  }
  async findQueue(name) {
    const aid = await this.getAccountId();
    const all = await this.cfListAll(`/accounts/${aid}/queues/queues`);
    const found = all.find((q) => q.queue_name === name);
    return found ? found.queue_id : null;
  }
  async createQueue(name) {
    const aid = await this.getAccountId();
    const res = await this.cf(`/accounts/${aid}/queues/queues`, {
      method: "POST",
      body: JSON.stringify({ queue_name: name })
    });
    return res.result.queue_id;
  }
  async deployWorker(name, config, files, bindings, logger, isServiceWorker = false) {
    const aid = await this.getAccountId();
    const mainModule = config.main || "index.js";
    const metadata = {
      compatibility_date: config.compatibilityDate || "2026-07-01"
    };
    if (isServiceWorker) {
      metadata.body_part = mainModule;
    } else {
      metadata.main_module = mainModule;
    }
    if (config.compatibilityFlags?.length)
      metadata.compatibility_flags = config.compatibilityFlags;
    if (config.tags?.length)
      metadata.tags = config.tags;
    if (config.placement)
      metadata.placement = config.placement;
    if (config.logpush !== void 0)
      metadata.logpush = config.logpush;
    if (config.tailConsumers?.length)
      metadata.tail_consumers = config.tailConsumers;
    if (config.migrations?.length)
      metadata.migrations = { steps: config.migrations };
    if (bindings.length)
      metadata.bindings = bindings;
    const jsFiles = isServiceWorker ? [[mainModule, files[mainModule]]].filter(([_, c]) => c) : Object.entries(files).filter(([p]) => /\.m?js$/.test(p));
    const parts = [
      { name: "metadata", contentType: "application/json", data: JSON.stringify(metadata) }
    ];
    const seen = /* @__PURE__ */ new Set();
    const jsContentType = isServiceWorker ? "application/javascript" : "application/javascript+module";
    for (const [path, content] of jsFiles) {
      parts.push({
        name: path,
        contentType: jsContentType,
        data: content,
        filename: path
      });
      seen.add(path);
      if (!isServiceWorker) {
        const extLess = path.replace(/\.m?js$/, "");
        if (extLess && !seen.has(extLess)) {
          parts.push({
            name: extLess,
            contentType: jsContentType,
            data: content,
            filename: extLess
          });
          seen.add(extLess);
        }
      }
    }
    const form = buildMultipart(parts);
    logger.info(`Uploading ${jsFiles.length} module(s)...`);
    const res = await fetch(`${API_BASE}/accounts/${aid}/workers/scripts/${name}`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${this.apiToken}` },
      body: form
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Worker deploy failed (${res.status}): ${text}`);
    }
    const result = await res.json();
    if (!result.success)
      throw new Error(result.errors?.[0]?.message || "Worker deploy failed");
    logger.success("Worker script uploaded");
    if (config.triggers?.crons?.length) {
      await this.cf(`/accounts/${aid}/workers/scripts/${name}/schedules`, {
        method: "PUT",
        body: JSON.stringify({ schedules: config.triggers.crons.map((c) => ({ cron: c })) })
      });
      logger.info(`Cron schedules set: ${config.triggers.crons.join(", ")}`);
    }
    return name;
  }
  async listWorkerVersions(name) {
    const aid = await this.getAccountId();
    const res = await this.cf(`/accounts/${aid}/workers/scripts/${name}/versions`);
    return (res.result || []).map((v) => ({
      id: v.id,
      number: v.number ?? 0,
      createdOn: v.created_on || ""
    }));
  }
  async rollbackWorker(name, versionId) {
    const aid = await this.getAccountId();
    await this.cf(`/accounts/${aid}/workers/scripts/${name}/deployments`, {
      method: "POST",
      body: JSON.stringify({
        strategy: "percentage",
        versions: [{ percentage: 100, version_id: versionId }]
      })
    });
  }
  async listPagesDeployments(name) {
    const aid = await this.getAccountId();
    const res = await this.cf(`/accounts/${aid}/pages/projects/${encodeURIComponent(name)}/deployments`);
    return (res.result || []).map((d) => ({
      id: d.id,
      createdOn: d.created_on || "",
      url: d.url || ""
    }));
  }
  async findPagesProject(name) {
    const aid = await this.getAccountId();
    const res = await fetch(`${API_BASE}/accounts/${aid}/pages/projects/${encodeURIComponent(name)}`, {
      headers: { Authorization: `Bearer ${this.apiToken}` }
    });
    if (res.status === 404)
      return false;
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.errors?.[0]?.message || `CF API error: ${res.status}`);
    }
    return true;
  }
  async createPagesProject(name) {
    const aid = await this.getAccountId();
    await this.cf(`/accounts/${aid}/pages/projects`, {
      method: "POST",
      body: JSON.stringify({ name, production_branch: "main" })
    });
  }
  async createPagesDeployment(projectName, files, logger) {
    const aid = await this.getAccountId();
    const manifest = {};
    const fileEntries = Object.entries(files);
    for (const [path, content] of fileEntries) {
      manifest[path] = content;
    }
    const parts = [
      { name: "manifest", contentType: "application/json", data: JSON.stringify(manifest) }
    ];
    for (const [path, content] of fileEntries) {
      const ext = path.split(".").pop() || "bin";
      const mime = ext === "js" ? "application/javascript" : ext === "css" ? "text/css" : ext === "html" ? "text/html" : "application/octet-stream";
      const filename = path.split("/").pop();
      parts.push({ name: path, contentType: mime, data: content, filename });
    }
    const form = buildMultipart(parts);
    logger.info(`Uploading ${fileEntries.length} asset(s)...`);
    const res = await fetch(
      `${API_BASE}/accounts/${aid}/pages/projects/${encodeURIComponent(projectName)}/deployments`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiToken}` },
        body: form
      }
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Pages deploy failed (${res.status}): ${text}`);
    }
    const result = await res.json();
    if (!result.success)
      throw new Error(result.errors?.[0]?.message || "Pages deploy failed");
    logger.success("Pages deployment created");
    const deployment = result.result;
    const url = deployment.url || `https://${projectName}.pages.dev`;
    return url;
  }
};

// src/parser.ts
function validateConfig(config) {
  if (!config.name || typeof config.name !== "string" || !config.name.trim()) {
    throw new Error("Missing required field: name");
  }
  const bindings = [];
  if (config.vars && typeof config.vars === "object") {
    for (const [key, val] of Object.entries(config.vars)) {
      bindings.push({ type: "plain_text", name: key, text: String(val) });
    }
  }
  if (Array.isArray(config.kv_namespaces)) {
    for (const kv of config.kv_namespaces) {
      const b = { type: "kv_namespace", name: kv.binding };
      if (kv.id)
        b.namespace_id = kv.id;
      bindings.push(b);
    }
  }
  if (Array.isArray(config.r2_buckets)) {
    for (const r2 of config.r2_buckets) {
      bindings.push({ type: "r2_bucket", name: r2.binding, bucket_name: r2.bucket_name });
    }
  }
  if (Array.isArray(config.d1_databases)) {
    for (const d1 of config.d1_databases) {
      const b = { type: "d1", name: d1.binding, database_name: d1.database_name };
      if (d1.database_id)
        b.id = d1.database_id;
      bindings.push(b);
    }
  }
  if (Array.isArray(config.queues)) {
    for (const q of config.queues) {
      bindings.push({ type: "queue", name: q.binding, queue_name: q.queue_name });
    }
  }
  if (Array.isArray(config.durable_objects?.bindings)) {
    for (const doBinding of config.durable_objects.bindings) {
      const b = { type: "durable_object_namespace", name: doBinding.name || doBinding.binding, class_name: doBinding.class_name };
      if (doBinding.script_name)
        b.script_name = doBinding.script_name;
      bindings.push(b);
    }
  }
  if (Array.isArray(config.services)) {
    for (const svc of config.services) {
      const b = { type: "service", name: svc.binding, service: svc.service, environment: svc.environment || "production" };
      if (svc.entrypoint)
        b.entrypoint = svc.entrypoint;
      bindings.push(b);
    }
  }
  if (config.vpc_service) {
    bindings.push({ type: "vpc_service", name: config.vpc_service.binding, service_id: config.vpc_service.service_id });
  }
  if (Array.isArray(config.vpc_services)) {
    for (const vpc of config.vpc_services) {
      bindings.push({ type: "vpc_service", name: vpc.binding, service_id: vpc.service_id });
    }
  }
  if (config.ai) {
    bindings.push({ type: "ai", name: config.ai.binding || "AI" });
  }
  if (Array.isArray(config.analytics_engine_datasets)) {
    for (const ae of config.analytics_engine_datasets) {
      bindings.push({ type: "analytics_engine", name: ae.binding, dataset: ae.dataset });
    }
  }
  if (config.browser_rendering) {
    bindings.push({ type: "browser_rendering", name: config.browser_rendering.binding || "BROWSER" });
  }
  if (config.browser) {
    bindings.push({ type: "browser_rendering", name: config.browser.binding || "BROWSER" });
  }
  if (Array.isArray(config.workflows)) {
    for (const wf of config.workflows) {
      bindings.push({ type: "workflows", name: wf.binding, workflow_name: wf.name });
    }
  }
  if (Array.isArray(config.hyperdrive)) {
    for (const hd of config.hyperdrive) {
      bindings.push({ type: "hyperdrive", name: hd.binding, id: hd.id });
    }
  }
  if (Array.isArray(config.vectorize)) {
    for (const vz of config.vectorize) {
      bindings.push({ type: "vectorize", name: vz.binding, index_name: vz.index_name });
    }
  }
  if (Array.isArray(config.mtls_certificates)) {
    for (const mtls of config.mtls_certificates) {
      bindings.push({ type: "mtls_certificate", name: mtls.binding, certificate_id: mtls.certificate_id });
    }
  }
  if (config.assets) {
    bindings.push({ type: "assets", name: config.assets.binding || "ASSETS" });
  }
  if (config.version_metadata) {
    bindings.push({ type: "version_metadata", name: config.version_metadata.binding || "CF_VERSION_METADATA" });
  }
  return {
    name: config.name,
    main: config.main,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    bindings,
    triggers: config.triggers,
    placement: config.placement,
    tags: config.tags,
    logpush: config.logpush,
    tailConsumers: config.tail_consumers,
    migrations: Array.isArray(config.migrations) ? config.migrations : void 0
  };
}

// src/deployer.ts
function detectServiceWorker(entryContent) {
  const clean = entryContent.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
  return clean.includes("addEventListener(");
}
function detectType(config, files) {
  if (config.main)
    return "worker";
  const hasHtml = Object.keys(files).some((f) => f.endsWith(".html"));
  if (hasHtml)
    return "pages";
  return "worker";
}
async function handleDeploy(req, logger) {
  logger.info("Verifying API Token...");
  const account = new CFAccount(req.apiToken);
  let tokenInfo;
  try {
    tokenInfo = await account.verifyToken();
  } catch (e) {
    logger.error(`Token invalid: ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  logger.success(`Token valid, status: ${tokenInfo.status}`);
  const deployType = req.type || detectType(req.config, req.files);
  logger.info(`Deploy type: ${deployType}`);
  if (!req.files || Object.keys(req.files).length === 0) {
    logger.error("No files to deploy");
    return;
  }
  logger.info(`Loaded ${Object.keys(req.files).length} file(s)`);
  const mainFile = req.entryPoint || req.config?.main;
  if (mainFile?.match(/\.tsx?$/)) {
    logger.error(`Entry file "${mainFile}" is TypeScript. Cloudflare Workers cannot compile TS. Please provide a pre-compiled JS entry.`);
    return;
  }
  if (deployType === "worker") {
    await deployWorker(account, req, logger);
  } else {
    await deployPages(account, req, logger);
  }
}
async function deployWorker(account, req, logger) {
  const config = validateConfig(req.config);
  const bindings = await Promise.all((config.bindings || []).map(async (b) => {
    const nb = { ...b };
    if (nb.type === "kv_namespace" && !nb.namespace_id) {
      const bindingName = nb.name;
      const namespaceName = `${config.name}-${bindingName.toLowerCase()}`;
      logger.info(`Creating KV namespace: ${namespaceName}...`);
      let id = await account.findKVNamespace(namespaceName);
      if (!id)
        id = await account.createKVNamespace(namespaceName);
      nb.namespace_id = id;
      logger.success(`KV namespace ready: ${bindingName}`);
    }
    if (nb.type === "d1" && !nb.id) {
      const dbName = nb.database_name;
      logger.info(`Creating D1 database: ${dbName}...`);
      let dbId = await account.findD1Database(dbName);
      if (!dbId)
        dbId = await account.createD1Database(dbName);
      nb.id = dbId;
      logger.success(`D1 database ready: ${dbName}`);
    }
    if (nb.type === "r2_bucket" && !nb.namespace_id) {
      const bucketName = nb.bucket_name;
      logger.info(`Looking up R2 bucket: ${bucketName}...`);
      let id = await account.findR2Bucket(bucketName);
      if (!id) {
        id = await account.createR2Bucket(bucketName);
        logger.success(`R2 bucket created: ${bucketName}`);
      } else {
        logger.success(`R2 bucket found: ${bucketName}`);
      }
      nb.namespace_id = id;
    }
    if (nb.type === "queue" && !nb.namespace_id) {
      const queueName = nb.queue_name;
      logger.info(`Looking up Queue: ${queueName}...`);
      let id = await account.findQueue(queueName);
      if (!id) {
        id = await account.createQueue(queueName);
        logger.success(`Queue created: ${queueName}`);
      } else {
        logger.success(`Queue found: ${queueName}`);
      }
      nb.namespace_id = id;
    }
    return nb;
  }));
  if (req.secrets) {
    for (const [key, val] of Object.entries(req.secrets)) {
      bindings.push({ type: "secret_text", name: key, text: val });
    }
  }
  const envSuffix = req.env && req.env !== "production" ? `-${req.env}` : "";
  const workerName = `${req.projectName}${envSuffix}`;
  const mainFile = req.entryPoint || req.config?.main || "index.js";
  const entryContent = req.files[mainFile] || "";
  const isServiceWorker = detectServiceWorker(entryContent);
  try {
    await account.deployWorker(workerName, config, req.files, bindings, logger, isServiceWorker);
    logger.complete({
      name: workerName,
      env: req.env || "production"
    });
  } catch (e) {
    logger.error(`Deploy failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}
async function deployPages(account, req, logger) {
  const projectName = req.projectName;
  try {
    const exists = await account.findPagesProject(projectName);
    if (!exists) {
      logger.info(`Creating Pages project: ${projectName}...`);
      await account.createPagesProject(projectName);
      logger.success("Pages project created");
    } else {
      logger.info("Pages project found, deploying new version...");
    }
    const url = await account.createPagesDeployment(projectName, req.files, logger);
    logger.complete({
      url,
      env: "production",
      name: projectName
    });
  } catch (e) {
    logger.error(`Pages deploy failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// src/index.ts
var rateLimits = /* @__PURE__ */ new Map();
var RATE_LIMIT = 10;
function checkRateLimit(ip) {
  const now = Date.now();
  if (rateLimits.size > 1e4) {
    for (const [k, v] of rateLimits) {
      if (now > v.resetAt)
        rateLimits.delete(k);
    }
  }
  const entry = rateLimits.get(ip);
  if (!entry || now > entry.resetAt) {
    rateLimits.set(ip, { count: 1, resetAt: now + 6e4 });
    return true;
  }
  if (entry.count >= RATE_LIMIT)
    return false;
  entry.count++;
  return true;
}
function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization"
  };
}
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders() }
  });
}
async function handleVerifyToken(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!body.apiToken)
    return json({ error: "apiToken required" }, 400);
  try {
    const res = await fetch("https://api.cloudflare.com/client/v4/user/tokens/verify", {
      headers: { Authorization: `Bearer ${body.apiToken}` }
    });
    if (!res.ok)
      return json({ valid: false, error: `Token verify failed (${res.status})` });
    const result = await res.json();
    if (!result.success)
      return json({ valid: false, error: result.errors?.[0]?.message || "Invalid token" });
    const policies = result.result.policies || [];
    const claimedPermissions = policies.map((p) => p.permissionGroup?.name).filter(Boolean);
    const accountsRes = await fetch("https://api.cloudflare.com/client/v4/accounts", {
      headers: { Authorization: `Bearer ${body.apiToken}` }
    });
    let account = null;
    if (accountsRes.ok) {
      const accountsData = await accountsRes.json();
      account = accountsData.result?.[0];
    }
    return json({
      valid: true,
      claimedPermissions,
      accountId: account?.id || null,
      accountName: account?.name || null
    });
  } catch (e) {
    return json({ valid: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
async function handleDeployRequest(req) {
  let deployReq;
  try {
    deployReq = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!deployReq.apiToken)
    return json({ error: "apiToken required" }, 400);
  if (!deployReq.projectName)
    return json({ error: "projectName required" }, 400);
  if (!deployReq.files || Object.keys(deployReq.files).length === 0) {
    return json({ error: "No files provided" }, 400);
  }
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const logger = new Logger();
  logger.setWriter(writer);
  (async () => {
    try {
      await handleDeploy(deployReq, logger);
    } catch (e) {
      logger.error(`Unexpected error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      await writer.close();
    }
  })();
  return new Response(readable, {
    headers: {
      "Content-Type": "application/x-ndjson",
      ...corsHeaders()
    }
  });
}
async function handleVersions(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!body.apiToken)
    return json({ error: "apiToken required" }, 400);
  if (!body.projectName)
    return json({ error: "projectName required" }, 400);
  try {
    const account = new CFAccount(body.apiToken);
    if (body.type === "pages") {
      const versions2 = await account.listPagesDeployments(body.projectName);
      return json({ versions: versions2 });
    }
    const versions = await account.listWorkerVersions(body.projectName);
    return json({ versions });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
async function handleRollback(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!body.apiToken)
    return json({ error: "apiToken required" }, 400);
  if (!body.projectName)
    return json({ error: "projectName required" }, 400);
  if (!body.versionId)
    return json({ error: "versionId required" }, 400);
  if (body.type === "pages") {
    return json({ error: "Rollback is not supported for Pages deployments" }, 400);
  }
  try {
    const account = new CFAccount(body.apiToken);
    await account.rollbackWorker(body.projectName, body.versionId);
    return json({ success: true, message: `Rolled back to version ${body.versionId}` });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}
var src_default = {
  async fetch(req) {
    const url = new URL(req.url);
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    if (!checkRateLimit(ip)) {
      return new Response("Rate limit exceeded. Try again in a minute.", {
        status: 429,
        headers: corsHeaders()
      });
    }
    if (req.method === "OPTIONS") {
      return new Response(null, { headers: { ...corsHeaders(), "Access-Control-Max-Age": "86400" } });
    }
    if (req.method === "POST") {
      try {
        switch (url.pathname) {
          case "/api/deploy":
            return handleDeployRequest(req);
          case "/api/verify-token":
            return handleVerifyToken(req);
          case "/api/versions":
            return handleVersions(req);
          case "/api/rollback":
            return handleRollback(req);
        }
      } catch (e) {
        return json({ error: `Internal error: ${e instanceof Error ? e.message : String(e)}` }, 500);
      }
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { ...corsHeaders(), Allow: "GET, HEAD, POST, OPTIONS" }
      });
    }
    return new Response("Not Found", { status: 404, headers: corsHeaders() });
  }
};
export {
  src_default as default
};
