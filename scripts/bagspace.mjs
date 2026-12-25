// Menyalin progres SNOUTY ke proyek "Project Snouty" di Bagspace.
//
//   node scripts/bagspace.mjs show             lihat papannya
//   node scripts/bagspace.mjs apply <file>     buat atau perbarui kartu dari berkas JSON
//
// Berkasnya: { description?, columns?: [{ id, title }], tasks?: [{ id, column, title, description,
// labels, priority, log?: [{ id, text, progress }] }] }. Kartu dikenali dari `id`: yang sudah ada
// hanya berubah di ruas yang disebut, dan kartu, kolom, atau komentar buatan orang tidak disentuh.
//
// Akunnya dibaca dari `.env.bagspace` (diabaikan git): BAGSPACE_URL, _EMAIL, _PASSWORD.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PROJECT = 'Project Snouty';

const env = Object.fromEntries(
  readFileSync(fileURLToPath(new URL('../.env.bagspace', import.meta.url)), 'utf8')
    .split(/\r?\n/)
    .filter((line) => line.includes('='))
    .map((line) => [line.slice(0, line.indexOf('=')).trim(), line.slice(line.indexOf('=') + 1)]),
);

let token = '';
async function call(method, path, body) {
  const response = await fetch(`${env.BAGSPACE_URL}/api${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  if (!response.ok) {
    const error = new Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`);
    error.status = response.status;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Papan lama + berkas progres = papan baru. Hanya menambah dan memperbarui, tidak pernah menghapus. */
function merge(current, change, author) {
  const now = new Date().toISOString();
  const columns = structuredClone(current ?? []).map((c) => ({ ...c, tasks: c.tasks ?? [] }));
  for (const column of change.columns ?? []) {
    if (!columns.some((c) => c.id === column.id)) columns.push({ ...column, tasks: [] });
  }
  for (const { column, log = [], ...fields } of change.tasks ?? []) {
    const from = columns.find((c) => c.tasks.some((t) => t.id === fields.id));
    const old = from?.tasks.find((t) => t.id === fields.id);
    const target = column ? columns.find((c) => c.id === column) : from;
    if (!target) throw new Error(`Kolom untuk kartu ${fields.id} tidak ada: ${column}`);
    const known = new Set((old?.updates ?? []).map((u) => u.id));
    const task = {
      ...(old ?? { labels: [], members: [], due: '', createdBy: author, createdAt: now }),
      ...fields,
      updatedAt: now,
      updates: [...(old?.updates ?? []), ...log.filter((u) => !known.has(u.id))],
    };
    if (from === target) target.tasks[target.tasks.indexOf(old)] = task;
    else {
      if (from) from.tasks.splice(from.tasks.indexOf(old), 1);
      target.tasks.push(task);
    }
  }
  return columns;
}

async function apply(file) {
  const change = JSON.parse(readFileSync(file, 'utf8'));
  let project = await find();
  if (!project) {
    project = await call('POST', '/projects', {
      name: PROJECT,
      description: change.description ?? '',
      visibility: 'private',
    });
    console.log(`Proyek dibuat: ${project.id}`);
  } else if (change.description) {
    await call('POST', '/projects/update', {
      projectId: project.id,
      description: change.description,
    });
  }
  // Orang lain bisa menyimpan papan di sela baca dan tulis; server menolak versi lama dengan 409.
  for (let attempt = 1; ; attempt++) {
    const board = await call('GET', `/projects/detail?id=${project.id}`);
    try {
      await call('POST', '/projects/kanban', {
        projectId: project.id,
        version: board.version,
        columns: merge(board.columns, change, env.BAGSPACE_EMAIL),
      });
      break;
    } catch (error) {
      if (error.status !== 409 || attempt === 3) throw error;
    }
  }
  return project.id;
}

async function find() {
  const list = (await call('GET', '/projects')) ?? [];
  const matches = list.filter((p) => p.name.trim().toLowerCase() === PROJECT.toLowerCase());
  if (matches.length > 1) throw new Error(`Ada ${matches.length} proyek bernama "${PROJECT}".`);
  return matches[0];
}

async function show(id) {
  const project = id ?? (await find())?.id;
  if (!project) return console.log(`Belum ada proyek "${PROJECT}".`);
  const board = await call('GET', `/projects/detail?id=${project}`);
  console.log(`${board.name} · ${board.visibility} · ${env.BAGSPACE_URL}/projects/${board.id}`);
  for (const column of board.columns ?? []) {
    console.log(`\n${column.title} (${(column.tasks ?? []).length})`);
    for (const t of column.tasks ?? []) {
      console.log(`  ${t.id} — ${t.title} [${(t.updates ?? []).length} catatan]`);
    }
  }
}

const [command, file] = process.argv.slice(2);
if (command !== 'show' && !(command === 'apply' && file)) {
  console.error('Pakai: node scripts/bagspace.mjs show | apply <file.json>');
  process.exit(1);
}
({ token } = await call('POST', '/auth/login', {
  email: env.BAGSPACE_EMAIL,
  password: env.BAGSPACE_PASSWORD,
  device: { id: 'snouty-progress-script', kind: 'desktop', name: 'Skrip progres SNOUTY' },
}));
try {
  await show(command === 'apply' ? await apply(file) : undefined);
} finally {
  // Tanpa logout, sesi skrip memakan jatah perangkat pemilik akun.
  await call('POST', '/auth/logout').catch((error) => console.error(error.message));
}
