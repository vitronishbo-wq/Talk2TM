/**
 * Talk2TM — Verificador determinístico de governação AEG (GOV-L2-AUTO).
 * Zero dependências externas; zero leitura/exposição de secrets.
 *
 * Códigos de saída:
 *   0 — PASS (todas as invariantes determinísticas passaram; avisa se .git estiver AUSENTE)
 *   1 — FAIL (violação de invariante ou alteração fora de --whitelist com .git presente)
 *   2 — INCONCLUSIVO / HOLD (ambiente incompleto ou --strict-git/--whitelist sem .git)
 */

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

function parseArgs(argv) {
  const opts = {
    root: process.cwd(),
    strictGit: false,
    whitelist: null,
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
      const next = argv[i + 1];
      if (!next) {
        throw new Error('Flag --whitelist requer lista separada por vírgulas');
      }
      opts.whitelist = next
        .split(',')
        .map((s) => s.trim().replace(/^\.\/+/, ''))
        .filter(Boolean);
      i += 1;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(
        'Uso: node scripts/check-governance.mjs [--root <dir>] [--strict-git] [--whitelist <p1,p2>] [--json]\n'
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

export function runGovernanceCheck(opts) {
  const rootDir = opts.root;
  const results = [];
  const failures = [];
  const envIssues = [];
  const warnings = [];

  const record = (id, status, detail) => {
    results.push({ id, status, detail });
    if (status === 'FAIL') failures.push(`[GOV-FAIL ${id}] ${detail}`);
    if (status === 'INCONCLUSIVO') envIssues.push(`[GOV-HOLD ${id}] ${detail}`);
  };

  if (!fs.existsSync(rootDir) || !fs.statSync(rootDir).isDirectory()) {
    record('ENV-ROOT', 'INCONCLUSIVO', `${rootDir}: diretório raiz ausente ou ilegível`);
    return { exitCode: 2, results, failures, envIssues, warnings };
  }

  const docRoot = path.join(rootDir, 'doc');
  if (!fs.existsSync(docRoot) || !fs.statSync(docRoot).isDirectory()) {
    record('ENV-DOC-ROOT', 'INCONCLUSIVO', 'doc/: diretório obrigatório ausente ou ilegível');
    return { exitCode: 2, results, failures, envIssues, warnings };
  }

  const gitignorePath = path.join(rootDir, '.gitignore');
  if (!fs.existsSync(gitignorePath) || !fs.statSync(gitignorePath).isFile()) {
    record('ENV-GITIGNORE', 'INCONCLUSIVO', '.gitignore: ficheiro ausente ou ilegível');
    return { exitCode: 2, results, failures, envIssues, warnings };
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

  let exitCode = 0;
  if (failures.length > 0) {
    exitCode = 1;
  } else if (envIssues.length > 0) {
    exitCode = 2;
  }

  return { exitCode, results, failures, envIssues, warnings };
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
    } else if (report.exitCode === 1) {
      for (const f of report.failures) process.stderr.write(`${f}\n`);
    } else {
      for (const e of report.envIssues) process.stderr.write(`${e}\n`);
    }
  }

  process.exit(report.exitCode);
}
