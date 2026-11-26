'use strict';
// Pro tools for Cron & Schedule Viewer:
//   1. auditSchedules: Offline Markdown collision & burst-load audit across one file or a folder.
//   2. diffCrontabs: Two-file crontab/schedule comparator in Markdown.
//   3. exportCalendar: Non-destructive CSV + iCal (.ics) + Markdown schedule export.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const {
  parseScheduleFile,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildScheduleCsv,
  buildScheduleIcal,
  buildScheduleMarkdown,
} = require('./cron');

const CRON_FILE_RE = /(^crontab$|\.(cron|crontab|ya?ml)$)/i;
const CRON_FILTERS = { 'Cron & Schedule Files': ['cron', 'crontab', 'yaml', 'yml'] };

function uniquePath(targetPath) {
  if (!fs.existsSync(targetPath)) return targetPath;
  const dir = path.dirname(targetPath);
  const ext = path.extname(targetPath);
  const base = path.basename(targetPath, ext);
  for (let i = 1; i < 10000; i += 1) {
    const cand = path.join(dir, `${base}-${i}${ext}`);
    if (!fs.existsSync(cand)) return cand;
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`);
}

async function resolveTargetUri(uri, provider, openLabel = 'Select crontab or schedule file') {
  if (uri && uri.scheme) return uri;
  if (provider && provider.active && provider.active.uri) return provider.active.uri;
  const ed = vscode.window.activeTextEditor;
  if (ed && ed.document && CRON_FILE_RE.test(path.basename(ed.document.uri.fsPath || ed.document.uri.path))) {
    return ed.document.uri;
  }
  const picked = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: CRON_FILTERS,
    openLabel,
  });
  return picked && picked[0] ? picked[0] : null;
}

function listCronFilesInDir(dirPath, maxDepth = 4) {
  const out = [];
  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      if (e.isFile() && CRON_FILE_RE.test(e.name)) out.push(full);
      else if (e.isDirectory() && depth < maxDepth) walk(full, depth + 1);
    }
  }
  walk(dirPath, 0);
  return out.sort();
}

function createTools({ provider, pro, reach }) {
  async function auditSchedules(uri, opts = {}) {
    if (!(await pro.allowed('auditSchedules', opts))) return undefined;
    const target = await resolveTargetUri(uri, provider);
    if (!target) return undefined;

    const targetPath = target.fsPath;
    const isDir = target.scheme === 'file' && fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory();
    const files = isDir ? listCronFilesInDir(targetPath) : [targetPath];
    if (!files.length) {
      vscode.window.showInformationMessage('No crontab or schedule files were found in this folder.');
      return undefined;
    }

    const entries = [];
    for (const f of files) {
      const buf = f === targetPath && target.scheme !== 'file'
        ? Buffer.from(await vscode.workspace.fs.readFile(target))
        : fs.readFileSync(f);
      entries.push({ fileName: path.basename(f), parsed: parseScheduleFile(buf, path.basename(f)) });
    }
    const md = buildAuditMarkdown(entries);
    const doc = await vscode.workspace.openTextDocument({ content: md, language: 'markdown' });
    await vscode.window.showTextDocument(doc, { preview: false });
    await pro.produced('auditSchedules');
    if (reach) reach.refresh();
    return { files: files.length, markdown: md };
  }

  async function diffCrontabs(uri, opts = {}) {
    if (!(await pro.allowed('diffCrontabs', opts))) return undefined;
    const left = await resolveTargetUri(uri, provider, 'Select baseline crontab or schedule file');
    if (!left) return undefined;

    let right = opts.compareUri || null;
    if (!right) {
      const picked = await vscode.window.showOpenDialog({
        canSelectMany: false,
        filters: CRON_FILTERS,
        openLabel: 'Select second crontab or schedule file to compare',
      });
      right = picked && picked[0] ? picked[0] : null;
    }
    if (!right) return undefined;

    const leftBuf = Buffer.from(await vscode.workspace.fs.readFile(left));
    const rightBuf = Buffer.from(await vscode.workspace.fs.readFile(right));
    const leftName = path.basename(left.fsPath || left.path);
    const rightName = path.basename(right.fsPath || right.path);
    const md = buildDiffMarkdown(
      leftName,
      parseScheduleFile(leftBuf, leftName),
      rightName,
      parseScheduleFile(rightBuf, rightName),
    );
    const doc = await vscode.workspace.openTextDocument({ content: md, language: 'markdown' });
    await vscode.window.showTextDocument(doc, { preview: false });
    await pro.produced('diffCrontabs');
    if (reach) reach.refresh();
    return { markdown: md };
  }

  async function exportCalendar(uri, opts = {}) {
    if (!(await pro.allowed('exportCalendar', opts))) return undefined;
    const target = await resolveTargetUri(uri, provider);
    if (!target) return undefined;

    const targetPath = target.fsPath;
    const bytes = await vscode.workspace.fs.readFile(target);
    const baseName = path.basename(targetPath);
    const parsed = parseScheduleFile(Buffer.from(bytes), baseName);
    const stemRaw = baseName.replace(/\.(cron|crontab|ya?ml)$/i, '') || 'schedule';
    const defaultOut = uniquePath(path.join(path.dirname(targetPath), `${stemRaw}.schedule.csv`));
    const saveUri = opts.outPath
      ? vscode.Uri.file(uniquePath(opts.outPath))
      : await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(defaultOut),
        filters: { 'CSV Run Schedule': ['csv'] },
        saveLabel: 'Save cron run schedule',
      });
    if (!saveUri) return undefined;

    const csvPath = uniquePath(saveUri.fsPath);
    const dir = path.dirname(csvPath);
    const stem = path.basename(csvPath, '.csv').replace(/\.schedule$/i, '');
    const icsPath = uniquePath(path.join(dir, `${stem}.schedule.ics`));
    const mdPath = uniquePath(path.join(dir, `${stem}.schedule.md`));

    fs.writeFileSync(csvPath, buildScheduleCsv(parsed), 'utf8');
    fs.writeFileSync(icsPath, buildScheduleIcal(parsed, baseName), 'utf8');
    fs.writeFileSync(mdPath, buildScheduleMarkdown(parsed, baseName), 'utf8');

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(mdPath));
    await vscode.window.showTextDocument(doc, { preview: false });
    await pro.produced('exportCalendar');
    if (reach) reach.refresh();
    return { files: [csvPath, icsPath, mdPath], jobs: parsed.stats.jobCount };
  }

  return { auditSchedules, diffCrontabs, exportCalendar };
}

module.exports = { createTools, uniquePath, listCronFilesInDir };
