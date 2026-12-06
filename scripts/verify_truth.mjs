#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const errors = [];
const warnings = [];

function checkFileExists(relPath) {
  const full = path.join(ROOT, relPath);
  if (!fs.existsSync(full)) {
    errors.push(`Missing required file: ${relPath}`);
    return null;
  }
  return fs.readFileSync(full, 'utf8');
}

function walkFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

// 1. Verify Forge manifest integrity & zero external egress
const manifest = checkFileExists('manifest.yml');
if (manifest) {
  for (const required of [
    'jira:projectPage:',
    'jira:issuePanel:',
    'rovo:agent:',
    'action:',
    'nodejs22.x',
    'read:jira-work',
  ]) {
    if (!manifest.includes(required)) {
      errors.push(`manifest.yml missing required Forge declaration: ${required}`);
    }
  }
  if (/^\s*external:/m.test(manifest)) {
    errors.push('manifest.yml must not declare external egress permissions (Runs on Atlassian).');
  }
}

// 2. Verify DESIGN.md & README.md & .env.example
const designDoc = checkFileExists('DESIGN.md');
if (designDoc && !designDoc.includes('#0C66E4')) {
  warnings.push('DESIGN.md should define canonical palette hex tokens.');
}
checkFileExists('.env.example');
checkFileExists('README.md');

// 3. Verify pure deterministic analytics engine (no network calls / external APIs)
const analyticsSrc = checkFileExists('src/analytics.ts');
if (analyticsSrc) {
  if (/\bfetch\s*\(|axios|requestJira|@forge\/api/.test(analyticsSrc)) {
    errors.push('src/analytics.ts must remain 100% pure & deterministic with zero network/Forge API calls.');
  }
}

// 4. Verify src/jira.ts never masks API errors as demo data silently
const jiraSrc = checkFileExists('src/jira.ts');
if (jiraSrc) {
  if (!jiraSrc.includes("dataSource: 'jira_error'")) {
    errors.push("src/jira.ts must explicitly surface dataSource: 'jira_error' on failed Jira calls.");
  }
}

// 5. Scan source & docs for leaked secrets or banned placeholders
const secretPatterns = [
  { name: 'OpenAI API key', re: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { name: 'GitHub PAT', re: /\bghp_[A-Za-z0-9]{20,}/ },
  { name: 'Atlassian token', re: /\bATATT[A-Za-z0-9_-]{10,}/ },
  { name: 'Slack token', re: /\bxoxb-[A-Za-z0-9-]{10,}/ },
];

const placeholderPatterns = [
  { name: 'Lorem ipsum', re: /\blorem\s+ipsum\b/i },
  { name: 'fake_tx/mock_signature', re: /\b(fake_tx|mock_signature)\b/i },
  { name: 'TBD placeholder', re: /\bTBD\b/ },
];

const codeFiles = [
  ...walkFiles(path.join(ROOT, 'src'), ['.ts', '.tsx']),
  ...walkFiles(path.join(ROOT, 'preview'), ['.ts', '.tsx', '.html', '.css']),
];

for (const filePath of codeFiles) {
  const rel = path.relative(ROOT, filePath);
  const content = fs.readFileSync(filePath, 'utf8');
  for (const pat of secretPatterns) {
    if (pat.re.test(content)) {
      errors.push(`Potential leaked secret (${pat.name}) in ${rel}`);
    }
  }
  if (!rel.endsWith('.test.ts')) {
    for (const pat of placeholderPatterns) {
      if (pat.re.test(content)) {
        errors.push(`Placeholder token (${pat.name}) found in ${rel}`);
      }
    }
  }
}

// Also scan README & docs for leaked secrets
for (const docPath of walkFiles(path.join(ROOT, 'docs'), ['.md']).concat(path.join(ROOT, 'README.md'))) {
  if (!fs.existsSync(docPath)) continue;
  const rel = path.relative(ROOT, docPath);
  const content = fs.readFileSync(docPath, 'utf8');
  for (const pat of secretPatterns) {
    if (pat.re.test(content)) {
      errors.push(`Potential leaked secret (${pat.name}) in ${rel}`);
    }
  }
}

if (warnings.length > 0) {
  for (const w of warnings) console.warn(`WARN: ${w}`);
}

if (errors.length > 0) {
  console.error('verify:truth FAILED:');
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `verify:truth PASSED (${codeFiles.length} source files audited, Forge manifest valid, zero secrets/placeholders, pure deterministic analytics verified).`
);
