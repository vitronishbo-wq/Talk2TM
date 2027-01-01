/**
 * Talk2TM — Testes isolados do verificador AEG (scripts/check-governance.mjs).
 * Localização justificada: scripts/ (diretório tests/ proibido pelo mandato GOV-L4-R-FIX).
 * Zero dependências externas; executa apenas em os.tmpdir() e remove os artefactos no fecho.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const REPO_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CHECKER = path.join(REPO_ROOT, 'scripts/check-governance.mjs');
const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'talk2tm-gov-fix-test-'));

function runCmd(cmd, args, cwd = REPO_ROOT) {
  const res = spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout: 15000 });
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

function runChecker(args) {
  return runCmd('node', [CHECKER, ...args]);
}

function createCleanFixture(name, withGit = false) {
  const dir = path.join(TMP_ROOT, name);
  for (const sub of ['doc', 'scripts', '.github', 'src', 'tests', 'public', 'supabase']) {
    fs.cpSync(path.join(REPO_ROOT, sub), path.join(dir, sub), { recursive: true });
  }
  for (const file of [
    'AGENTS.md',
    'README.md',
    '.gitignore',
    'package.json',
    'firestore.rules',
    'index.html',
    'metadata.json',
    'tsconfig.json',
    'vite.config.ts',
    '.env.example',
    '.firebaserc',
    'firebase-applet-config.json',
    'firebase-blueprint.json',
    'firebase.json',
    'firestore.indexes.json',
    'playwright.config.ts',
    'render.yaml',
    'storage.rules',
    'app.ts',
    'eliminar.tsx',
    'bun.lock',
  ]) {
    const src = path.join(REPO_ROOT, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(dir, file));
    }
  }
  if (withGit) {
    runCmd('git', ['init', '-q'], dir);
    runCmd('git', ['config', 'user.email', 'gov-test@local.invalid'], dir);
    runCmd('git', ['config', 'user.name', 'GOV Test'], dir);
    runCmd('git', ['add', '-A'], dir);
    runCmd('git', ['commit', '-q', '-m', 'baseline'], dir);
  }
  return dir;
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
  return filePath;
}

const results = [];

function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (err) {
    results.push({ name, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
}

try {
  // 1. Positive: clean fixture with .git and --strict-git -> exit 0
  test('positivo: fixture limpa com .git (--strict-git) retorna exit 0 PASS', () => {
    const d = createCleanFixture('pos-git', true);
    const r = runChecker(['--root', d, '--strict-git', '--json']);
    assert.equal(r.status, 0, r.stderr);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.outcome, 'PASS');
    assert.deepEqual(parsed.codes, ['PASS']);
    assert.equal(parsed.failures.length, 0);
    assert.equal(parsed.envIssues.length, 0);
  });

  // 2. Positive: clean fixture without .git (non-strict) -> exit 0 with explicit warning
  test('positivo: fixture limpa sem .git (local) retorna exit 0 com aviso explícito', () => {
    const d = createCleanFixture('pos-nogit', false);
    const r = runChecker(['--root', d]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /GOV-WARN ENV.*\.git AUSENTE/);
    assert.match(r.stdout, /NÃO EXECUTADO.*ENV-GIT-CHECK/);
  });

  // 3. Repeated --whitelist -> exit 2
  test('negativo: --whitelist repetida retorna exit 2', () => {
    const d = createCleanFixture('rep-wl', false);
    const r = runChecker(['--root', d, '--whitelist', 'doc/planning/TASKS.md', '--whitelist', 'src/config.ts']);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /--whitelist não pode ser repetida/);
  });

  // 4. Broad wildcards / bypass patterns -> exit 2
  for (const [label, pattern] of [
    ['asterisco global', '*'],
    ['glob recursivo', 'src/**'],
    ['raiz ponto', '.'],
    ['travessia parent', '../src/config.ts'],
    ['caminho absoluto', '/etc/passwd'],
    ['lista vazia', ' , '],
    ['padrão parcial glob', 'doc/*.md'],
  ]) {
    test(`negativo: whitelist inválida (${label}: ${pattern}) retorna exit 2`, () => {
      const d = createCleanFixture(`bad-wl-${results.length}`, false);
      const r = runChecker(['--root', d, '--whitelist', pattern]);
      assert.equal(r.status, 2);
      assert.match(r.stderr, /GOV-HOLD ENV/);
    });
  }

  // 5. Invalid CLI args -> exit 2
  test('negativo: argumento desconhecido ou --whitelist sem valor retorna exit 2', () => {
    const d = createCleanFixture('bad-arg', false);
    const r1 = runChecker(['--root', d, '--unknown-flag']);
    assert.equal(r1.status, 2);
    const r2 = runChecker(['--root', d, '--whitelist']);
    assert.equal(r2.status, 2);
    const r3 = runChecker(['--root', d, '--mandates']);
    assert.equal(r3.status, 2);
    const r4 = runChecker(['--root', d, '--whitelist', 'doc/', '--mandates', 'a.json', '--mandates', 'b.json']);
    assert.equal(r4.status, 2);
  });

  // 6. Conflicting ALLOW/FORBID mandates -> exit 1
  test('negativo: mandatos com ALLOW/FORBID incompatíveis retornam exit 1', () => {
    const d = createCleanFixture('mandate-conflict', true);
    const mA = writeJson(path.join(TMP_ROOT, 'mA.json'), {
      id: 'M-A',
      state: 'OPEN',
      allow: ['doc/planning/TASKS.md'],
      forbid: ['src/config.ts'],
    });
    const mB = writeJson(path.join(TMP_ROOT, 'mB.json'), {
      id: 'M-B',
      state: 'LOCKED',
      allow: ['src/config.ts'],
      forbid: ['doc/'],
    });
    const r = runChecker(['--root', d, '--strict-git', '--mandates', `${mA},${mB}`, '--json']);
    assert.equal(r.status, 1);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.outcome, 'FAIL');
    assert.match(parsed.failures.join('\n'), /INV-MANDATE-CONFLICT/);
    assert.match(parsed.failures.join('\n'), /M-A:ALLOW.*M-B:FORBID/);
    assert.match(parsed.failures.join('\n'), /M-B:ALLOW.*M-A:FORBID/);
  });

  // 7. Two OPEN mandates with overlapping ALLOW -> exit 1
  test('negativo: dois mandatos OPEN com sobreposição retornam exit 1', () => {
    const d = createCleanFixture('mandate-open-overlap', true);
    const m1 = writeJson(path.join(TMP_ROOT, 'm1-open.json'), {
      id: 'M-1',
      state: 'OPEN',
      allow: ['doc/execution/'],
      forbid: ['firestore.rules'],
    });
    const m2 = writeJson(path.join(TMP_ROOT, 'm2-open.json'), {
      id: 'M-2',
      state: 'OPEN',
      allow: ['doc/execution/CHANGELOG.md'],
      forbid: ['src/config.ts'],
    });
    const r = runChecker(['--root', d, '--strict-git', '--mandates', `${m1},${m2}`]);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /INV-MANDATE-CONFLICT/);
    assert.match(r.stderr, /OPEN sobreposto/);
  });

  // 8. Positive: compatible explicit mandates (disjoint OPEN or LOCKED) -> exit 0
  test('positivo: mandatos explícitos compatíveis retornam exit 0', () => {
    const d = createCleanFixture('mandate-ok', true);
    const m1 = writeJson(path.join(TMP_ROOT, 'm1-ok.json'), {
      id: 'M-OK-1',
      state: 'OPEN',
      allow: ['doc/execution/CHANGELOG.md'],
      forbid: ['src/'],
    });
    const m2 = writeJson(path.join(TMP_ROOT, 'm2-ok.json'), {
      id: 'M-OK-2',
      state: 'LOCKED',
      allow: ['doc/planning/TASKS.md'],
      forbid: ['firestore.rules'],
    });
    const r = runChecker(['--root', d, '--strict-git', '--mandates', `${m1},${m2}`, '--json']);
    assert.equal(r.status, 0, r.stderr);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.outcome, 'PASS');
  });

  // 9. Malformed/missing mandate file -> exit 2 (INCONCLUSIVO, never PASS)
  test('negativo: ficheiro de mandato ausente ou inválido retorna exit 2 HOLD', () => {
    const d = createCleanFixture('mandate-bad', true);
    const bad = path.join(TMP_ROOT, 'bad.json');
    fs.writeFileSync(bad, '{not-json');
    const r = runChecker(['--root', d, '--strict-git', '--mandates', bad, '--json']);
    assert.equal(r.status, 2);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.outcome, 'HOLD');
    assert.ok(parsed.envIssues.length > 0);
  });

  // 10. CRITICAL: --strict-git without .git + structural failure -> exit 2 showing BOTH evidences
  test('crítico: --strict-git sem .git + falha estrutural retorna exit 2 exibindo ambas as evidências', () => {
    const d = createCleanFixture('hold-and-fail', false);
    // Inject structural failure: extra markdown file at root AND stale TREE entry
    fs.writeFileSync(path.join(d, 'EXTRA.md'), '# unauthorized\n');
    const rText = runChecker(['--root', d, '--strict-git']);
    assert.equal(rText.status, 2);
    assert.match(rText.stderr, /\[GOV-HOLD ENV-GIT-CHECK\]/);
    assert.match(rText.stderr, /\[GOV-FAIL INV-ROOT-MD\]/);

    const rJson = runChecker(['--root', d, '--strict-git', '--json']);
    assert.equal(rJson.status, 2);
    const parsed = JSON.parse(rJson.stdout);
    assert.equal(parsed.outcome, 'HOLD');
    assert.deepEqual(parsed.codes, ['HOLD', 'FAIL']);
    assert.ok(parsed.envIssues.some((e) => e.includes('ENV-GIT-CHECK')));
    assert.ok(parsed.failures.some((f) => f.includes('INV-ROOT-MD')));
  });

  // 11. Prohibited mutation outside whitelist -> exit 1
  test('negativo: mutação proibida fora da whitelist retorna exit 1', () => {
    const d = createCleanFixture('mut-outside', true);
    fs.appendFileSync(path.join(d, 'firestore.rules'), '\n// unauthorized\n');
    const r = runChecker(['--root', d, '--strict-git', '--whitelist', 'doc/planning/TASKS.md', '--json']);
    assert.equal(r.status, 1);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.outcome, 'FAIL');
    assert.match(parsed.failures.join('\n'), /fora da whitelist: firestore\.rules/);
  });

  // 12. Anti-promotion: HOLD/INCONCLUSIVO never returns PASS (exit 0)
  test('anti-promoção: --strict-git sem .git nunca retorna PASS', () => {
    const d = createCleanFixture('no-promo', false);
    const r = runChecker(['--root', d, '--strict-git', '--json']);
    assert.equal(r.status, 2);
    const parsed = JSON.parse(r.stdout);
    assert.notEqual(parsed.outcome, 'PASS');
    assert.equal(parsed.outcome, 'HOLD');
    assert.deepEqual(parsed.codes, ['HOLD']);
  });

  // 13. Ledger SHA-256: write & compare unchanged fixture without .git (advisory only)
  test('ledger: --write-manifest e --compare-manifest (sem alterações, sem .git) registam manifesto consultivo', () => {
    const d = createCleanFixture('ledger-clean', false);
    const manifestPath = path.join(d, '.gov-manifest-pre.json');
    const rw = runChecker(['--root', d, '--write-manifest', manifestPath, '--json']);
    assert.equal(rw.status, 0, rw.stderr);
    const wParsed = JSON.parse(rw.stdout);
    assert.equal(wParsed.ledger.mode, 'write');
    assert.equal(wParsed.ledger.advisoryOnly, true);
    assert.equal(wParsed.ledger.replacesGit, false);
    assert.equal(wParsed.ledger.grantsAuthority, false);
    assert.ok(fs.existsSync(manifestPath));
    const manifestJson = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.equal(manifestJson.schema, 'talk2tm-aeg-manifest/v1');
    assert.equal(manifestJson.advisoryOnly, true);
    assert.equal(manifestJson.replacesGit, false);
    assert.equal(manifestJson.grantsAuthority, false);
    assert.equal(manifestJson.gitPresent, false);
    assert.ok(!('.gov-manifest-pre.json' in manifestJson.files));

    // Anti-promotion: clean manifest + --strict-git without .git MUST remain HOLD (exit 2)
    const rcStrict = runChecker(['--root', d, '--strict-git', '--compare-manifest', manifestPath, '--json']);
    assert.equal(rcStrict.status, 2);
    const sParsed = JSON.parse(rcStrict.stdout);
    assert.equal(sParsed.outcome, 'HOLD');
    assert.deepEqual(sParsed.codes, ['HOLD']);
    assert.equal(sParsed.ledger.added.length, 0);
    assert.equal(sParsed.ledger.modified.length, 0);
    assert.equal(sParsed.ledger.removed.length, 0);
    assert.ok(sParsed.warnings.some((w) => w.includes('consultivo')));
  });

  // 14. Ledger SHA-256: detects added/modified/removed and reports outsideWhitelist alongside HOLD without .git
  test('ledger: --compare-manifest deteta added/modified/removed e sinaliza fora da whitelist sem substituir .git', () => {
    const d = createCleanFixture('ledger-diff', false);
    fs.writeFileSync(path.join(d, 'OLD_TEMP.txt'), 'old\n');
    const manifestPath = path.join(TMP_ROOT, 'ledger-diff-pre.json');
    const rw = runChecker(['--root', d, '--write-manifest', manifestPath, '--json']);
    assert.equal(rw.status, 0, rw.stderr);

    fs.writeFileSync(path.join(d, 'NEW_TEMP.txt'), 'temp\n');
    fs.appendFileSync(path.join(d, 'firestore.rules'), '\n// drift\n');
    fs.rmSync(path.join(d, 'OLD_TEMP.txt'));

    // Without --whitelist: consultative PASS (exit 0) reporting exact diff counts
    const rcDiff = runChecker(['--root', d, '--compare-manifest', manifestPath, '--json']);
    assert.equal(rcDiff.status, 0, rcDiff.stderr);
    const dParsed = JSON.parse(rcDiff.stdout);
    assert.deepEqual(dParsed.ledger.added, ['NEW_TEMP.txt']);
    assert.deepEqual(dParsed.ledger.modified, ['firestore.rules']);
    assert.deepEqual(dParsed.ledger.removed, ['OLD_TEMP.txt']);

    // With --whitelist without .git: HOLD + FAIL (exit 2) preserving both evidences
    const rcWl = runChecker(['--root', d, '--compare-manifest', manifestPath, '--whitelist', 'OLD_TEMP.txt', '--json']);
    assert.equal(rcWl.status, 2);
    const wlParsed = JSON.parse(rcWl.stdout);
    assert.equal(wlParsed.outcome, 'HOLD');
    assert.deepEqual(wlParsed.codes, ['HOLD', 'FAIL']);
    assert.deepEqual(wlParsed.ledger.outsideWhitelist, ['NEW_TEMP.txt', 'firestore.rules']);
    assert.ok(wlParsed.failures.some((f) => f.includes('LEDGER-MANIFEST')));
    assert.ok(wlParsed.envIssues.some((e) => e.includes('ENV-GIT-CHECK')));
  });

  // 15. Ledger SHA-256: malformed/missing manifest and repeated flags -> exit 2
  test('negativo: manifesto SHA-256 ausente/inválido ou flags repetidas retornam exit 2', () => {
    const d = createCleanFixture('ledger-bad', false);
    const badPath = path.join(TMP_ROOT, 'bad-manifest.json');
    fs.writeFileSync(badPath, JSON.stringify({ schema: 'invalid', files: {} }));

    const rBad = runChecker(['--root', d, '--compare-manifest', badPath, '--json']);
    assert.equal(rBad.status, 2);
    const bParsed = JSON.parse(rBad.stdout);
    assert.equal(bParsed.outcome, 'HOLD');
    assert.ok(bParsed.envIssues.some((e) => e.includes('LEDGER-MANIFEST')));

    const rMiss = runChecker(['--root', d, '--compare-manifest', path.join(TMP_ROOT, 'missing.json')]);
    assert.equal(rMiss.status, 2);

    const rRepW = runChecker(['--root', d, '--write-manifest', 'a.json', '--write-manifest', 'b.json']);
    assert.equal(rRepW.status, 2);
    const rRepC = runChecker(['--root', d, '--compare-manifest', 'a.json', '--compare-manifest', 'b.json']);
    assert.equal(rRepC.status, 2);
  });
} finally {
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
for (const r of results) {
  if (r.ok) {
    console.log(`[PASS] ${r.name}`);
  } else {
    console.error(`[FAIL] ${r.name}: ${r.error}`);
  }
}
console.log(`TOTAL: ${results.length - failed.length}/${results.length} aprovados | TMP_CLEANED=${!fs.existsSync(TMP_ROOT)}`);
process.exit(failed.length === 0 ? 0 : 1);
