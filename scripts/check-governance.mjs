/**
 * Talk2TM — Verificador determinístico de governação AEG (GOV-L2-AUTO).
 * Zero dependências externas; zero leitura/exposição de secrets.
 *
 * Códigos de saída:
 *   0 — PASS (todas as invariantes determinísticas passaram; avisa se .git estiver AUSENTE)
 *   1 — FAIL (violação de invariante ou alteração fora de --whitelist com .git presente)
 *   2 — INCONCLUSIVO / HOLD (ambiente incompleto ou --strict-git/--whitelist sem .git)
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ALLOWED_ROOT_MD = new Set(['AGENTS.md', 'README.md']);

const CANONICAL_DOC_ANCHORS = [
  'doc/governance/AEG-CONSTITUTION.md',
  'doc/governance/OPERATING-PROTOCOL.md',
  'doc/governance/CONTROL-TRACEABILITY.md',
  'doc/governance/DECISIONS.md',
  'doc/planning/MASTER-PLAN.md',
  'doc/planning/TASKS.md',
  'doc/architecture/ARCHITECTURE.md',
  'doc/architecture/DEPENDENCY-MAP.md',
  'doc/architecture/TREE.md',
  'doc/audits/VALIDATION.md',
  'doc/execution/CHANGELOG.md',
];

const PERMANENT_LOCKED_DOCS = [
  'doc/governance/AEG-CONSTITUTION.md',
  'doc/governance/OPERATING-PROTOCOL.md',
  'doc/governance/CONTROL-TRACEABILITY.md',
];

const PROTECTED_AEG_PATHS = [
  'AGENTS.md',
  'README.md',
  'doc/governance/AEG-CONSTITUTION.md',
  'scripts/check-governance.mjs',
  '.github/workflows/ci.yml',
];

function normalizeSafePath(rawValue, label) {
  const cleaned = String(rawValue ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\/+/, '');
  if (!cleaned) {
    throw new Error(`${label}: caminho vazio não permitido`);
  }
  if (cleaned.startsWith('/') || /^[A-Za-z]:\//.test(cleaned)) {
    throw new Error(`${label}: caminho absoluto não permitido (${cleaned})`);
  }
  const normalized = cleaned.replace(/\/+$/, '');
  if (!normalized || normalized === '.' || normalized === '..') {
    throw new Error(`${label}: padrão demasiado amplo ou inválido (${rawValue})`);
  }
  const segments = normalized.split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) {
    throw new Error(`${label}: travessia de diretório não permitida (${cleaned})`);
  }
  if (/[*?[\]]/.test(cleaned)) {
    throw new Error(`${label}: curingas não permitidos (${cleaned})`);
  }
  return cleaned.endsWith('/') ? `${normalized}/` : normalized;
}

function parsePathList(rawList, label) {
  const parts = String(rawList ?? '')
    .split(',')
    .map((s) => s.trim());
  if (parts.length === 0 || parts.every((p) => !p)) {
    throw new Error(`${label}: lista vazia não permitida`);
  }
  return parts.map((p) => normalizeSafePath(p, label));
}

function parseArgs(argv) {
  const opts = {
    root: process.cwd(),
    strictGit: false,
    whitelist: null,
    mandates: null,
    writeManifest: null,
    compareManifest: null,
    json: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root') {
      const next = argv[i + 1];
      if (!next) {
        throw new Error('Flag --root requer um caminho');
      }
      opts.root = path.resolve(next);
      i += 1;
    } else if (arg === '--strict-git') {
      opts.strictGit = true;
    } else if (arg === '--whitelist') {
      if (opts.whitelist !== null) {
        throw new Error('Flag --whitelist não pode ser repetida (forneça uma única lista)');
      }
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Flag --whitelist requer lista separada por vírgulas');
      }
      opts.whitelist = parsePathList(next, '--whitelist');
      i += 1;
    } else if (arg === '--mandates') {
      if (opts.mandates !== null) {
        throw new Error('Flag --mandates não pode ser repetida (forneça uma única lista)');
      }
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Flag --mandates requer caminhos JSON separados por vírgulas');
      }
      const files = next
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (files.length === 0) {
        throw new Error('Flag --mandates requer pelo menos um ficheiro JSON');
      }
      opts.mandates = files.map((f) => path.resolve(f));
      i += 1;
    } else if (arg === '--write-manifest') {
      if (opts.writeManifest !== null) {
        throw new Error('Flag --write-manifest não pode ser repetida');
      }
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Flag --write-manifest requer um caminho de ficheiro JSON');
      }
      opts.writeManifest = path.resolve(next);
      i += 1;
    } else if (arg === '--compare-manifest') {
      if (opts.compareManifest !== null) {
        throw new Error('Flag --compare-manifest não pode ser repetida');
      }
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Flag --compare-manifest requer um caminho de ficheiro JSON');
      }
      opts.compareManifest = path.resolve(next);
      i += 1;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(
        'Uso: node scripts/check-governance.mjs [--root <dir>] [--strict-git] [--whitelist <p1,p2>] [--mandates <m1.json,m2.json>] [--write-manifest <file.json>] [--compare-manifest <file.json>] [--json]\n'
      );
      process.exit(0);
    } else {
      throw new Error(`Argumento desconhecido: ${arg}`);
    }
  }
  return opts;
}

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

function walkDir(dirPath, rootDir, outFiles, outEmptyDirs) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  if (entries.length === 0) {
    outEmptyDirs.push(toPosix(path.relative(rootDir, dirPath)));
    return;
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walkDir(full, rootDir, outFiles, outEmptyDirs);
    } else if (entry.isFile()) {
      outFiles.push(toPosix(path.relative(rootDir, full)));
    }
  }
}

function isRealBuildChunkHash(hashPart) {
  if (!hashPart || hashPart.includes('*') || hashPart === 'XXXXXX') {
    return false;
  }
  if (/^(hash|chunk|placeholder|example)$/i.test(hashPart)) {
    return false;
  }
  return /[0-9]/.test(hashPart) || (/[A-Z]/.test(hashPart) && /[a-z]/.test(hashPart));
}

function findVolatileChunkRefs(content) {
  const matches = [];
  const regex = /\b(?:dist\/assets\/)?[A-Za-z0-9_.-]+-([A-Za-z0-9_-]{6,})\.(?:js|css)\b/g;
  let m;
  while ((m = regex.exec(content)) !== null) {
    const fullMatch = m[0];
    const hashPart = m[1];
    // Apenas flagrar se parecer chunk Vite (prefixo dist/assets/ ou index-<hash> / vendor-<hash>)
    if (
      (fullMatch.startsWith('dist/assets/') || /^(?:index|vendor|app|main|chunk)-/i.test(fullMatch)) &&
      isRealBuildChunkHash(hashPart)
    ) {
      matches.push(fullMatch);
    }
  }
  return matches;
}

function parseTreeMdEntries(treeContent) {
  const blockMatch = treeContent.match(/```(?:text)?\s*\n([\s\S]*?)\n```/);
  if (!blockMatch) {
    return null;
  }
  const lines = blockMatch[1].split(/\r?\n/);
  const stack = [];
  const paths = [];

  for (const rawLine of lines) {
    const branchIdx = Math.max(rawLine.indexOf('├── '), rawLine.indexOf('└── '));
    if (branchIdx === -1) {
      continue;
    }
    const depth = Math.floor(branchIdx / 4);
    let label = rawLine.slice(branchIdx + 4).trim();
    // Remover anotações descritivas em parênteses após o nome
    label = label.replace(/\s+\([^)]*\)\s*$/, '').trim();
    if (!label) continue;

    const isDir = label.endsWith('/');
    const cleanName = isDir ? label.slice(0, -1) : label;
    stack.length = depth;
    stack[depth] = cleanName;
    const relPath = stack.join('/') + (isDir ? '/' : '');
    paths.push(relPath);
  }

  return paths;
}

function parseGitignoreRules(content) {
  const rules = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const negated = line.startsWith('!');
    const pattern = (negated ? line.slice(1) : line).trim();
    if (!pattern) continue;
    rules.push({ raw: line, negated, pattern });
  }
  return rules;
}

function patternMatchesProtected(pattern, protectedPath) {
  const clean = pattern.replace(/^\//, '').replace(/\/+$/, '');
  if (!clean) return false;
  if (clean === '*' || clean === '**' || clean === '*.md' || clean === '**/*.md') {
    if (clean.endsWith('.md')) {
      return protectedPath.endsWith('.md');
    }
    return true;
  }
  if (clean === protectedPath) return true;
  if (protectedPath.startsWith(`${clean}/`)) return true;
  if (clean.endsWith('/*') || clean.endsWith('/**')) {
    const base = clean.replace(/\/\*+$/, '');
    return protectedPath === base || protectedPath.startsWith(`${base}/`);
  }
  return false;
}

function runGit(rootDir, args) {
  return spawnSync('git', args, {
    cwd: rootDir,
    encoding: 'utf8',
    timeout: 5000,
  });
}

function matchesWhitelist(filePath, whitelist) {
  const normalized = filePath.replace(/^\.\//, '');
  return whitelist.some((allowed) => {
    if (allowed.endsWith('/')) {
      return normalized.startsWith(allowed) || normalized === allowed.slice(0, -1);
    }
    return normalized === allowed || normalized.startsWith(`${allowed}/`);
  });
}

function pathsOverlap(rawA, rawB) {
  const a = rawA.replace(/\/+$/, '');
  const b = rawB.replace(/\/+$/, '');
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
}

function loadMandateFile(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return { envError: `${filePath}: ficheiro de mandato ausente ou ilegível` };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    return { envError: `${filePath}: JSON de mandato inválido (${err.message})` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { envError: `${filePath}: contrato de mandato deve ser um objeto JSON` };
  }
  const id = typeof parsed.id === 'string' ? parsed.id.trim() : '';
  const state = typeof parsed.state === 'string' ? parsed.state.trim().toUpperCase() : '';
  if (!id) {
    return { envError: `${filePath}: campo obrigatório "id" ausente` };
  }
  if (!['OPEN', 'LOCKED', 'INTERRUPTED'].includes(state)) {
    return { envError: `${filePath}: campo "state" inválido (${state || 'vazio'})` };
  }
  if (!Array.isArray(parsed.allow) || parsed.allow.length === 0) {
    return { envError: `${filePath}: campo "allow" deve ser lista não vazia` };
  }
  if (parsed.forbid !== undefined && !Array.isArray(parsed.forbid)) {
    return { envError: `${filePath}: campo "forbid" deve ser uma lista` };
  }
  try {
    const allow = parsed.allow.map((p) => normalizeSafePath(p, `mandato ${id} allow`));
    const forbid = (parsed.forbid || []).map((p) => normalizeSafePath(p, `mandato ${id} forbid`));
    return { mandate: { id, state, allow, forbid, filePath } };
  } catch (err) {
    return { envError: `${filePath}: ${err.message}` };
  }
}

const LEDGER_SCHEMA = 'talk2tm-aeg-manifest/v1';
const LEDGER_IGNORED_DIRS = new Set(['.git', 'node_modules', 'dist']);

function collectWorkspaceSha256(rootDir, excludedAbsPaths = new Set()) {
  const files = {};
  const visit = (dirPath) => {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        if (LEDGER_IGNORED_DIRS.has(entry.name)) continue;
        visit(full);
      } else if (entry.isFile()) {
        if (excludedAbsPaths.has(path.resolve(full))) continue;
        const rel = toPosix(path.relative(rootDir, full));
        const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        files[rel] = hash;
      }
    }
  };
  visit(rootDir);
  const sorted = {};
  for (const key of Object.keys(files).sort()) {
    sorted[key] = files[key];
  }
  return sorted;
}

function loadManifestFile(filePath) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    return { envError: `${filePath}: manifesto SHA-256 ausente ou ilegível` };
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    return { envError: `${filePath}: JSON de manifesto inválido (${err.message})` };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { envError: `${filePath}: manifesto SHA-256 deve ser um objeto JSON` };
  }
  if (parsed.schema !== LEDGER_SCHEMA) {
    return { envError: `${filePath}: schema inválido (esperado ${LEDGER_SCHEMA})` };
  }
  if (!parsed.files || typeof parsed.files !== 'object' || Array.isArray(parsed.files)) {
    return { envError: `${filePath}: campo "files" deve ser um objeto mapa caminho->sha256` };
  }
  for (const [k, v] of Object.entries(parsed.files)) {
    if (typeof k !== 'string' || !k.trim() || typeof v !== 'string' || !/^[a-f0-9]{64}$/i.test(v)) {
      return { envError: `${filePath}: entrada SHA-256 inválida para "${k}"` };
    }
  }
  return { manifest: parsed };
}

function diffSha256Maps(baseFiles, currentFiles) {
  const added = [];
  const removed = [];
  const modified = [];

  for (const key of Object.keys(currentFiles)) {
    if (!(key in baseFiles)) {
      added.push(key);
    } else if (baseFiles[key].toLowerCase() !== currentFiles[key].toLowerCase()) {
      modified.push(key);
    }
  }
  for (const key of Object.keys(baseFiles)) {
    if (!(key in currentFiles)) {
      removed.push(key);
    }
  }
  added.sort();
  removed.sort();
  modified.sort();
  return { added, removed, modified };
}

function finalizeReport(opts, results, failures, envIssues, warnings, ledger = null) {
  const strictEnvHold = Boolean(opts.strictGit || opts.whitelist !== null) && envIssues.length > 0;
  let exitCode = 0;
  let codes = ['PASS'];

  if (failures.length > 0 && envIssues.length > 0) {
    codes = strictEnvHold ? ['HOLD', 'FAIL'] : ['FAIL', 'HOLD'];
    exitCode = strictEnvHold ? 2 : 1;
  } else if (envIssues.length > 0) {
    codes = ['HOLD'];
    exitCode = 2;
  } else if (failures.length > 0) {
    codes = ['FAIL'];
    exitCode = 1;
  }

  const report = { exitCode, outcome: codes[0], codes, results, failures, envIssues, warnings };
  if (ledger) {
    report.ledger = ledger;
  }
  return report;
}

export function runGovernanceCheck(opts) {
  const rootDir = opts.root;
  const results = [];
  const failures = [];
  const envIssues = [];
  const warnings = [];
  let ledger = null;

  const record = (id, status, detail) => {
    results.push({ id, status, detail });
    if (status === 'FAIL') failures.push(`[GOV-FAIL ${id}] ${detail}`);
    if (status === 'INCONCLUSIVO') envIssues.push(`[GOV-HOLD ${id}] ${detail}`);
  };

  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    record('ENV-ROOT', 'INCONCLUSIVO', `${rootDir}: diretório raiz ausente ou ilegível`);
    return finalizeReport(opts, results, failures, envIssues, warnings);
  }

  const docRoot = path.join(rootDir, 'doc');
  if (!fs.existsSync(docRoot) || !fs.statSync(docRoot).isDirectory()) {
    record('ENV-DOC-ROOT', 'INCONCLUSIVO', 'doc/: diretório obrigatório ausente ou ilegível');
    return finalizeReport(opts, results, failures, envIssues, warnings);
  }

  const gitignorePath = path.join(rootDir, '.gitignore');
  if (!fs.existsSync(gitignorePath) || !fs.statSync(gitignorePath).isFile()) {
    record('ENV-GITIGNORE', 'INCONCLUSIVO', '.gitignore: ficheiro ausente ou ilegível');
    return finalizeReport(opts, results, failures, envIssues, warnings);
  }

  // 1. INV-ROOT-MD
  const rootEntries = fs.readdirSync(rootDir, { withFileTypes: true });
  const extraRootMd = rootEntries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md') && !ALLOWED_ROOT_MD.has(e.name))
    .map((e) => e.name);
  if (extraRootMd.length > 0) {
    record('INV-ROOT-MD', 'FAIL', `${extraRootMd.join(', ')}: .md não permitido na raiz`);
  } else {
    record('INV-ROOT-MD', 'PASS', 'raiz *.md restrita a AGENTS.md e README.md');
  }

  // 2. INV-DOC-NO-EMPTY
  const diskDocFiles = [];
  const emptyDocDirs = [];
  walkDir(docRoot, rootDir, diskDocFiles, emptyDocDirs);
  if (emptyDocDirs.length > 0) {
    record('INV-DOC-NO-EMPTY', 'FAIL', `${emptyDocDirs.join(', ')}: diretório vazio sob doc/`);
  } else {
    record('INV-DOC-NO-EMPTY', 'PASS', `${diskDocFiles.length} ficheiros em doc/, 0 pastas vazias`);
  }

  // 3. INV-DOC-ANCHORS
  const missingAnchors = CANONICAL_DOC_ANCHORS.filter((rel) => !fs.existsSync(path.join(rootDir, rel)));
  if (missingAnchors.length > 0) {
    record('INV-DOC-ANCHORS', 'FAIL', `${missingAnchors.join(', ')}: documento canónico ausente`);
  } else {
    record('INV-DOC-ANCHORS', 'PASS', `${CANONICAL_DOC_ANCHORS.length} âncoras canónicas presentes`);
  }

  // 4. INV-NO-VOLATILE-DIST
  const volatileFindings = [];
  for (const relDoc of diskDocFiles) {
    if (!relDoc.endsWith('.md')) continue;
    const text = fs.readFileSync(path.join(rootDir, relDoc), 'utf8');
    const found = findVolatileChunkRefs(text);
    if (found.length > 0) {
      volatileFindings.push(`${relDoc} (${found.join(', ')})`);
    }
  }
  if (volatileFindings.length > 0) {
    record('INV-NO-VOLATILE-DIST', 'FAIL', `${volatileFindings.join('; ')}: referência a chunk volátil dist/`);
  } else {
    record('INV-NO-VOLATILE-DIST', 'PASS', 'zero referências a chunks voláteis em doc/**/*.md');
  }

  // 5. INV-TREE-ROBUST
  const treePath = path.join(rootDir, 'doc/architecture/TREE.md');
  if (!fs.existsSync(treePath)) {
    record('INV-TREE-ROBUST', 'FAIL', 'doc/architecture/TREE.md: ausente');
  } else {
    const treeContent = fs.readFileSync(treePath, 'utf8');
    const parsedPaths = parseTreeMdEntries(treeContent);
    if (!parsedPaths) {
      record('INV-TREE-ROBUST', 'FAIL', 'doc/architecture/TREE.md: bloco de árvore não encontrado');
    } else {
      const treeDocMdSet = new Set(
        parsedPaths.filter((p) => p.startsWith('doc/') && !p.endsWith('/') && p.endsWith('.md'))
      );
      const diskDocMdSet = new Set(diskDocFiles.filter((p) => p.endsWith('.md')));
      const missingInTree = [...diskDocMdSet].filter((p) => !treeDocMdSet.has(p));
      const extraInTree = [...treeDocMdSet].filter((p) => !diskDocMdSet.has(p));

      const staleNonDist = parsedPaths.filter((p) => {
        if (p.startsWith('dist/')) return false;
        const clean = p.endsWith('/') ? p.slice(0, -1) : p;
        return !fs.existsSync(path.join(rootDir, clean));
      });

      const volatileInTree = findVolatileChunkRefs(treeContent);
      const treeErrors = [];
      if (missingInTree.length > 0) treeErrors.push(`ausente em TREE.md: ${missingInTree.join(', ')}`);
      if (extraInTree.length > 0) treeErrors.push(`inexistente em disco (doc/): ${extraInTree.join(', ')}`);
      if (staleNonDist.length > 0) treeErrors.push(`caminho obsoleto em TREE.md: ${staleNonDist.join(', ')}`);
      if (volatileInTree.length > 0) treeErrors.push(`chunk volátil em TREE.md: ${volatileInTree.join(', ')}`);

      if (treeErrors.length > 0) {
        record('INV-TREE-ROBUST', 'FAIL', `doc/architecture/TREE.md: ${treeErrors.join(' | ')}`);
      } else {
        record(
          'INV-TREE-ROBUST',
          'PASS',
          `paridade estrutural TREE.md ↔ doc/ (${diskDocMdSet.size} ficheiros) e âncoras válidas`
        );
      }
    }
  }

  // 6. INV-LINKS-GATES
  const linkCheckFiles = [
    ...(fs.existsSync(path.join(rootDir, 'AGENTS.md')) ? ['AGENTS.md'] : []),
    ...diskDocFiles.filter((p) => p.endsWith('.md')),
  ];
  const brokenLinks = [];
  for (const relFile of linkCheckFiles) {
    const content = fs.readFileSync(path.join(rootDir, relFile), 'utf8');
    // Ignorar placeholders como doc/<subdir>/<ficheiro>.md ou doc/reference/
    const linkRegex = /\b(doc\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\.md)\b/g;
    let m;
    while ((m = linkRegex.exec(content)) !== null) {
      const refPath = m[1];
      if (!fs.existsSync(path.join(rootDir, refPath))) {
        brokenLinks.push(`${relFile} -> ${refPath}`);
      }
    }
  }

  const gateViolations = [];
  for (const permDoc of PERMANENT_LOCKED_DOCS) {
    const full = path.join(rootDir, permDoc);
    if (!fs.existsSync(full)) continue;
    const headLines = fs.readFileSync(full, 'utf8').split(/\r?\n/).slice(0, 12).join('\n');
    if (/\*\*Implementação:\*\*\s*`?OPEN`?/i.test(headLines)) {
      gateViolations.push(`${permDoc}: cabeçalho declara Implementação: OPEN`);
    }
  }

  if (brokenLinks.length > 0 || gateViolations.length > 0) {
    record('INV-LINKS-GATES', 'FAIL', [...brokenLinks, ...gateViolations].join(' | '));
  } else {
    record('INV-LINKS-GATES', 'PASS', 'referências doc/ e cabeçalhos LOCKED consistentes');
  }

  // 7. INV-GITIGNORE-GUARD (estático + git check-ignore quando .git presente)
  const gitignoreRaw = fs.readFileSync(gitignorePath, 'utf8');
  const rules = parseGitignoreRules(gitignoreRaw);
  const activePatterns = rules.filter((r) => !r.negated).map((r) => r.pattern);
  const hasDistIgnore = activePatterns.some((p) => /^\/?dist\/?$/.test(p));
  const hasEnvIgnore = activePatterns.some((p) => /^\/?\.env\*?$/.test(p));
  const hasNodeModulesIgnore = activePatterns.some((p) => /^\/?node_modules\/?$/.test(p));

  const ignoredCritical = [];
  for (const target of PROTECTED_AEG_PATHS) {
    let currentlyIgnored = false;
    for (const rule of rules) {
      if (patternMatchesProtected(rule.pattern, target)) {
        currentlyIgnored = !rule.negated;
      }
    }
    if (currentlyIgnored) {
      ignoredCritical.push(target);
    }
  }

  const staticGitignoreErrors = [];
  if (!hasDistIgnore) staticGitignoreErrors.push('regra dist/ ausente');
  if (!hasEnvIgnore) staticGitignoreErrors.push('regra .env* ausente');
  if (!hasNodeModulesIgnore) staticGitignoreErrors.push('regra node_modules/ ausente');
  if (ignoredCritical.length > 0) {
    staticGitignoreErrors.push(`caminhos AEG ignorados em .gitignore: ${ignoredCritical.join(', ')}`);
  }

  const hasGitDir = fs.existsSync(path.join(rootDir, '.git'));
  let gitIgnoreRuntimeFailed = false;

  if (staticGitignoreErrors.length > 0) {
    record('INV-GITIGNORE-GUARD', 'FAIL', `.gitignore: ${staticGitignoreErrors.join(' | ')}`);
  } else if (hasGitDir) {
    const workTree = runGit(rootDir, ['rev-parse', '--is-inside-work-tree']);
    if (workTree.status !== 0) {
      record('INV-GITIGNORE-GUARD', 'INCONCLUSIVO', '.git presente mas git rev-parse falhou');
    } else {
      const runtimeErrors = [];
      for (const target of PROTECTED_AEG_PATHS) {
        if (!fs.existsSync(path.join(rootDir, target))) continue;
        const chk = runGit(rootDir, ['check-ignore', '--no-index', '-q', target]);
        if (chk.status === 0) {
          runtimeErrors.push(`${target} ignorado pelo Git`);
        } else if (chk.status !== 1) {
          runtimeErrors.push(`git check-ignore falhou para ${target}`);
          gitIgnoreRuntimeFailed = true;
        }
      }
      for (const mustIgnore of ['dist/index.html', '.env']) {
        const chk = runGit(rootDir, ['check-ignore', '--no-index', '-q', mustIgnore]);
        if (chk.status !== 0) {
          runtimeErrors.push(`${mustIgnore} NÃO ignorado pelo Git`);
        }
      }
      if (gitIgnoreRuntimeFailed) {
        record('INV-GITIGNORE-GUARD', 'INCONCLUSIVO', runtimeErrors.join(' | '));
      } else if (runtimeErrors.length > 0) {
        record('INV-GITIGNORE-GUARD', 'FAIL', runtimeErrors.join(' | '));
      } else {
        record(
          'INV-GITIGNORE-GUARD',
          'PASS',
          '.gitignore estático + git check-ignore válidos (AEG rastreado, dist/ e .env ignorados)'
        );
      }
    }
  } else {
    record(
      'INV-GITIGNORE-GUARD',
      'PASS',
      '.gitignore estático válido (dist/ e .env* protegidos; git check-ignore NÃO EXECUTADO sem .git)'
    );
  }

  // 8. ENV-GIT-CHECK
  if (!hasGitDir) {
    warnings.push('[GOV-WARN ENV] .git AUSENTE — diff/whitelist e git check-ignore NÃO EXECUTADOS');
    if (opts.strictGit || opts.whitelist) {
      record(
        'ENV-GIT-CHECK',
        'INCONCLUSIVO',
        '.git AUSENTE — verificação --strict-git/--whitelist bloqueada (NÃO EXECUTADO)'
      );
    } else {
      record('ENV-GIT-CHECK', 'NÃO EXECUTADO', '.git AUSENTE (ausência de .git não equivale a 0 alterações)');
    }
  } else {
    const wt = runGit(rootDir, ['rev-parse', '--is-inside-work-tree']);
    if (wt.status !== 0) {
      record('ENV-GIT-CHECK', 'INCONCLUSIVO', 'git rev-parse falhou mesmo com .git presente');
    } else if (opts.whitelist) {
      const st = runGit(rootDir, ['status', '--porcelain', '--untracked-files=all']);
      if (st.status !== 0) {
        record('ENV-GIT-CHECK', 'INCONCLUSIVO', 'git status --porcelain falhou');
      } else {
        const dirty = st.stdout
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => line.slice(3).trim().replace(/^"(.*)"$/, '$1'))
          .flatMap((entry) => (entry.includes(' -> ') ? entry.split(' -> ') : [entry]));
        const outside = dirty.filter((f) => !matchesWhitelist(f, opts.whitelist));
        if (outside.length > 0) {
          record('ENV-GIT-CHECK', 'FAIL', `fora da whitelist: ${outside.join(', ')}`);
        } else {
          record('ENV-GIT-CHECK', 'PASS', `${dirty.length} ficheiro(s) alterado(s), todos na whitelist`);
        }
      }
    } else {
      record('ENV-GIT-CHECK', 'PASS', '.git válido presente');
    }
  }

  // 9. INV-MANDATE-CONFLICT (apenas quando --mandates é fornecido explicitamente)
  if (opts.mandates && opts.mandates.length > 0) {
    const loaded = [];
    const loadErrors = [];
    for (const filePath of opts.mandates) {
      const res = loadMandateFile(filePath);
      if (res.envError) {
        loadErrors.push(res.envError);
      } else {
        loaded.push(res.mandate);
      }
    }
    if (loadErrors.length > 0) {
      record('INV-MANDATE-CONFLICT', 'INCONCLUSIVO', loadErrors.join(' | '));
    } else {
      const conflicts = [];
      const seenIds = new Set();
      for (const m of loaded) {
        if (seenIds.has(m.id)) {
          conflicts.push(`id duplicado: ${m.id}`);
        }
        seenIds.add(m.id);
        for (const a of m.allow) {
          for (const f of m.forbid) {
            if (pathsOverlap(a, f)) {
              conflicts.push(`${m.id}: ALLOW "${a}" colide com FORBID "${f}"`);
            }
          }
        }
      }
      for (let i = 0; i < loaded.length; i += 1) {
        for (let j = i + 1; j < loaded.length; j += 1) {
          const mA = loaded[i];
          const mB = loaded[j];
          for (const a of mA.allow) {
            for (const f of mB.forbid) {
              if (pathsOverlap(a, f)) {
                conflicts.push(`${mA.id}:ALLOW "${a}" vs ${mB.id}:FORBID "${f}"`);
              }
            }
          }
          for (const b of mB.allow) {
            for (const f of mA.forbid) {
              if (pathsOverlap(b, f)) {
                conflicts.push(`${mB.id}:ALLOW "${b}" vs ${mA.id}:FORBID "${f}"`);
              }
            }
          }
          if (mA.state === 'OPEN' && mB.state === 'OPEN') {
            for (const a of mA.allow) {
              for (const b of mB.allow) {
                if (pathsOverlap(a, b)) {
                  conflicts.push(`OPEN sobreposto: ${mA.id} "${a}" ↔ ${mB.id} "${b}"`);
                }
              }
            }
          }
        }
      }
      if (conflicts.length > 0) {
        record('INV-MANDATE-CONFLICT', 'FAIL', conflicts.join(' | '));
      } else {
        record('INV-MANDATE-CONFLICT', 'PASS', `${loaded.length} mandato(s) explícito(s) sem conflitos (sem continuidade implícita)`);
      }
    }
  }

  // 10. LEDGER-MANIFEST (consultivo pré/pós SHA-256 para sessões sem .git; NUNCA substitui .git nem concede autoridade)
  if (opts.compareManifest || opts.writeManifest) {
    const excludedAbs = new Set();
    if (opts.compareManifest) excludedAbs.add(path.resolve(opts.compareManifest));
    if (opts.writeManifest) excludedAbs.add(path.resolve(opts.writeManifest));

    if (opts.compareManifest) {
      const loadedManifest = loadManifestFile(opts.compareManifest);
      if (loadedManifest.envError) {
        record('LEDGER-MANIFEST', 'INCONCLUSIVO', loadedManifest.envError);
      } else {
        const currentFiles = collectWorkspaceSha256(rootDir, excludedAbs);
        const { added, removed, modified } = diffSha256Maps(loadedManifest.manifest.files, currentFiles);
        const changedAll = [...added, ...removed, ...modified].sort();
        const outsideWhitelist = opts.whitelist
          ? changedAll.filter((f) => !matchesWhitelist(f, opts.whitelist))
          : [];

        ledger = {
          mode: 'compare',
          advisoryOnly: true,
          replacesGit: false,
          grantsAuthority: false,
          manifestPath: opts.compareManifest,
          totalTracked: Object.keys(currentFiles).length,
          added,
          removed,
          modified,
          outsideWhitelist,
        };

        warnings.push(
          '[GOV-WARN LEDGER] Manifesto SHA-256 é estritamente consultivo (não substitui .git nem concede autoridade)'
        );

        if (opts.whitelist && outsideWhitelist.length > 0) {
          record(
            'LEDGER-MANIFEST',
            'FAIL',
            `ledger consultivo detetou alteração fora da whitelist: ${outsideWhitelist.join(', ')} (não substitui .git)`
          );
        } else if (changedAll.length === 0) {
          record(
            'LEDGER-MANIFEST',
            'PASS',
            `0 alterações vs manifesto pré-sessão (${ledger.totalTracked} ficheiros; consultivo — não substitui .git nem concede autoridade)`
          );
        } else {
          record(
            'LEDGER-MANIFEST',
            'PASS',
            `${changedAll.length} alteração(ões) vs manifesto pré-sessão (+${added.length}/~${modified.length}/-${removed.length}; consultivo — não substitui .git nem concede autoridade)`
          );
        }
      }
    }

    if (opts.writeManifest) {
      try {
        const snapshotFiles = collectWorkspaceSha256(rootDir, excludedAbs);
        const payload = {
          schema: LEDGER_SCHEMA,
          advisoryOnly: true,
          replacesGit: false,
          grantsAuthority: false,
          generatedAt: new Date().toISOString(),
          gitPresent: hasGitDir,
          fileCount: Object.keys(snapshotFiles).length,
          files: snapshotFiles,
        };
        fs.mkdirSync(path.dirname(opts.writeManifest), { recursive: true });
        fs.writeFileSync(opts.writeManifest, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
        if (!ledger) {
          ledger = {
            mode: 'write',
            advisoryOnly: true,
            replacesGit: false,
            grantsAuthority: false,
            manifestPath: opts.writeManifest,
            totalTracked: payload.fileCount,
            added: [],
            removed: [],
            modified: [],
            outsideWhitelist: [],
          };
          warnings.push(
            '[GOV-WARN LEDGER] Manifesto SHA-256 é estritamente consultivo (não substitui .git nem concede autoridade)'
          );
        }
        record(
          'LEDGER-MANIFEST-WRITE',
          'PASS',
          `manifesto SHA-256 gravado (${payload.fileCount} ficheiros; consultivo — não substitui .git nem concede autoridade)`
        );
      } catch (err) {
        record('LEDGER-MANIFEST-WRITE', 'INCONCLUSIVO', `falha ao gravar manifesto: ${err.message}`);
      }
    }
  }

  return finalizeReport(opts, results, failures, envIssues, warnings, ledger);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isMain) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`[GOV-HOLD ENV] ${err.message}\n`);
    process.exit(2);
  }

  const report = runGovernanceCheck(opts);

  if (opts.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    for (const r of report.results) {
      process.stdout.write(`[${r.status}] ${r.id}: ${r.detail}\n`);
    }
    for (const w of report.warnings) {
      process.stdout.write(`${w}\n`);
    }
    if (report.exitCode === 0) {
      process.stdout.write('[GOV-PASS] Invariantes doc/ conformes\n');
    } else {
      for (const e of report.envIssues) process.stderr.write(`${e}\n`);
      for (const f of report.failures) process.stderr.write(`${f}\n`);
    }
  }

  process.exit(report.exitCode);
}
