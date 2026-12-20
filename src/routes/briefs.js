const express = require('express');
const db = require('../db');
const { requireAuth } = require('../auth');
const { analyzeMessage } = require('../analyzer');
const { validate, createBriefBody, updateBriefBody } = require('../validate');

const router = express.Router();
router.use(requireAuth);

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const toBrief = r => ({
  id: r.id,
  title: r.title,
  message: r.message,
  overview: r.overview,
  requirements: r.requirements,
  openPoints: r.open_points,
  exclusions: r.exclusions,
  analysis: JSON.parse(r.analysis),
  tasks: JSON.parse(r.tasks),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toSummary = r => {
  const a = JSON.parse(r.analysis);
  return {
    id: r.id, title: r.title, updatedAt: r.updated_at, createdAt: r.created_at,
    counts: { confirmed: (a.confirmed || []).length, unclear: (a.unclear || []).length, missing: (a.missing || []).length },
  };
};

const makeTitle = msg => {
  const t = msg.replace(/\s+/g, ' ').trim();
  return t.length > 60 ? t.slice(0, 57).trimEnd() + '…' : t;
};

const parseId = (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) { res.status(400).json({ error: 'Invalid brief id.' }); return null; }
  return id;
};

const findOwned = (id, userId) => db.prepare('SELECT * FROM briefs WHERE id = ? AND user_id = ?').get(id, userId);

// List (newest first) with optional search and pagination
router.get('/', (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 100);
  const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);
  const q = String(req.query.q || '').trim();
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const where = q ? "user_id = ? AND (title LIKE ? ESCAPE '\\' OR message LIKE ? ESCAPE '\\')" : 'user_id = ?';
  const args = q ? [req.user.id, like, like] : [req.user.id];
  const total = db.prepare(`SELECT COUNT(*) c FROM briefs WHERE ${where}`).get(...args).c;
  const rows = db.prepare(`SELECT * FROM briefs WHERE ${where} ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  res.json({ total, limit, offset, briefs: rows.map(toSummary) });
});

// Create. Fields not supplied are generated from the message by the server-side analyzer.
router.post('/', validate(createBriefBody), (req, res) => {
  const b = req.body;
  const gen = analyzeMessage(b.message);
  const info = db.prepare(`
    INSERT INTO briefs (user_id, title, message, overview, requirements, open_points, exclusions, analysis, tasks)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    req.user.id,
    b.title ?? makeTitle(b.message),
    b.message,
    b.overview ?? gen.brief.overview,
    b.requirements ?? gen.brief.requirements,
    b.openPoints ?? gen.brief.openPoints,
    b.exclusions ?? gen.brief.exclusions,
    JSON.stringify(b.analysis ?? gen.analysis),
    JSON.stringify(b.tasks ?? gen.brief.tasks),
  );
  res.status(201).json({ brief: toBrief(findOwned(info.lastInsertRowid, req.user.id)) });
});

router.get('/:id', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const row = findOwned(id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Brief not found.' });
  res.json({ brief: toBrief(row) });
});

// Partial update (edit text blocks, tick checklist items, rename, ...)
const update = (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const row = findOwned(id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Brief not found.' });
  const b = req.body;
  const col = { title: 'title', message: 'message', overview: 'overview', requirements: 'requirements', openPoints: 'open_points', exclusions: 'exclusions' };
  const sets = [], args = [];
  for (const [key, column] of Object.entries(col)) if (b[key] !== undefined) { sets.push(`${column} = ?`); args.push(b[key]); }
  if (b.tasks !== undefined) { sets.push('tasks = ?'); args.push(JSON.stringify(b.tasks)); }
  if (b.analysis !== undefined) { sets.push('analysis = ?'); args.push(JSON.stringify(b.analysis)); }
  db.prepare(`UPDATE briefs SET ${sets.join(', ')}, updated_at = ${NOW} WHERE id = ? AND user_id = ?`).run(...args, id, req.user.id);
  res.json({ brief: toBrief(findOwned(id, req.user.id)) });
};
router.patch('/:id', validate(updateBriefBody), update);
router.put('/:id', validate(updateBriefBody), update);

router.delete('/:id', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const info = db.prepare('DELETE FROM briefs WHERE id = ? AND user_id = ?').run(id, req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'Brief not found.' });
  res.status(204).end();
});

// Export as Markdown (default), plain text, or JSON. Use ?format=md|txt|json
router.get('/:id/export', (req, res) => {
  const id = parseId(req, res); if (!id) return;
  const row = findOwned(id, req.user.id);
  if (!row) return res.status(404).json({ error: 'Brief not found.' });
  const b = toBrief(row);
  const format = ['md', 'txt', 'json'].includes(req.query.format) ? req.query.format : 'md';
  const safeName = (b.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 50) || 'brief') + '.' + format;
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);

  if (format === 'json') return res.json(b);
  const checklist = b.tasks.map(t => `${t.done ? '[x]' : '[ ]'} ${t.text}`).join('\n') || 'No checklist items.';
  const body = format === 'md'
    ? `# Project Brief: ${b.title}\n\n## Overview\n${b.overview}\n\n## Confirmed requirements\n${b.requirements}\n\n## Open points\n${b.openPoints}\n\n## Excluded items\n${b.exclusions}\n\n## Checklist\n${b.tasks.map(t => `- [${t.done ? 'x' : ' '}] ${t.text}`).join('\n') || '_No checklist items._'}\n`
    : `PROJECT BRIEF\n\nOVERVIEW\n${b.overview}\n\nCONFIRMED REQUIREMENTS\n${b.requirements}\n\nOPEN POINTS\n${b.openPoints}\n\nEXCLUSIONS\n${b.exclusions}\n\nPROJECT CHECKLIST\n${checklist}\n`;
  res.type(format === 'md' ? 'text/markdown; charset=utf-8' : 'text/plain; charset=utf-8').send(body);
});

module.exports = router;
