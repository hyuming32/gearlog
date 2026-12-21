import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

// 讓 Node 直接載入 .ts 模組（補上相對匯入的 .ts 副檔名與 @/ 路徑別名）
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const candidate = resolve(rootDir, 'src', `${specifier.slice(2)}.ts`);
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.(mjs|cjs|js|ts|json)$/.test(specifier) &&
      context.parentURL
    ) {
      const parentPath = fileURLToPath(context.parentURL);
      const candidate = resolve(dirname(parentPath), `${specifier}.ts`);
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  BACKUP_KEEP,
  backupFileName,
  buildBackupZip,
  hasChangesSince,
  isDue,
  parseBackupZip,
  pickBackupsToTrash,
} = await import('../src/sync/backupPlan.ts');

// 1. 檔名格式（本地時間）
{
  const d = new Date(2026, 11, 21, 9, 5, 30); // 2026-12-21 09:05:30 local
  assert.equal(backupFileName(d), 'GearLog-backup-2026-12-21-0905.zip');

  const d2 = new Date(2026, 0, 2, 23, 59, 0); // 2026-01-02 23:59:00 local
  assert.equal(backupFileName(d2), 'GearLog-backup-2026-01-02-2359.zip');
}

// 2. pickBackupsToTrash（12 份留 10、亂序輸入）
{
  assert.equal(BACKUP_KEEP, 10);
  const files = [
    { id: 'f03', createdTime: '2026-12-03T00:00:00.000Z' },
    { id: 'f12', createdTime: '2026-12-12T00:00:00.000Z' },
    { id: 'f01', createdTime: '2026-12-01T00:00:00.000Z' },
    { id: 'f07', createdTime: '2026-12-07T00:00:00.000Z' },
    { id: 'f10', createdTime: '2026-12-10T00:00:00.000Z' },
    { id: 'f02', createdTime: '2026-12-02T00:00:00.000Z' },
    { id: 'f09', createdTime: '2026-12-09T00:00:00.000Z' },
    { id: 'f05', createdTime: '2026-12-05T00:00:00.000Z' },
    { id: 'f11', createdTime: '2026-12-11T00:00:00.000Z' },
    { id: 'f06', createdTime: '2026-12-06T00:00:00.000Z' },
    { id: 'f08', createdTime: '2026-12-08T00:00:00.000Z' },
    { id: 'f04', createdTime: '2026-12-04T00:00:00.000Z' },
  ];
  const toTrash = pickBackupsToTrash(files);
  assert.deepEqual(
    toTrash.map((f) => f.id),
    ['f02', 'f01'],
  );
  // 確保不改動原陣列順序
  assert.equal(files[0].id, 'f03');

  // 少於或等於 keep 數量時不刪除
  assert.deepEqual(pickBackupsToTrash(files.slice(0, 10)), []);
  assert.deepEqual(pickBackupsToTrash(files.slice(0, 3), 5), []);
}

// 3. isDue
{
  const now = new Date('2026-12-21T12:00:00.000Z');
  const dayMs = 24 * 60 * 60 * 1000;
  assert.equal(isDue(undefined, now), true);
  assert.equal(isDue('invalid-date', now), true);
  assert.equal(isDue('2026-12-20T12:00:00.000Z', now, dayMs), true);
  assert.equal(isDue('2026-12-19T12:00:00.000Z', now, dayMs), true);
  assert.equal(isDue('2026-12-20T12:00:01.000Z', now, dayMs), false);
  assert.equal(isDue('2026-12-21T11:59:59.000Z', now, dayMs), false);
}

// 4. hasChangesSince
{
  assert.equal(hasChangesSince(undefined, undefined), false);
  assert.equal(hasChangesSince(undefined, '2026-12-20T00:00:00.000Z'), false);
  assert.equal(hasChangesSince('2026-12-20T00:00:00.000Z', undefined), true);
  assert.equal(hasChangesSince('2026-12-20T01:00:00.000Z', '2026-12-20T00:00:00.000Z'), true);
  assert.equal(hasChangesSince('2026-12-20T00:00:00.000Z', '2026-12-20T00:00:00.000Z'), false);
  assert.equal(hasChangesSince('2026-12-19T23:59:59.000Z', '2026-12-20T00:00:00.000Z'), false);
}

// 5. buildBackupZip -> parseBackupZip 來回一致（含照片 bytes、有無原圖）
{
  const thumb1 = new Uint8Array([1, 2, 3, 4, 5, 250, 255]);
  const orig1 = new Uint8Array([10, 20, 30, 40, 50, 60, 70]);
  const thumb2 = new Uint8Array([9, 8, 7, 6]);

  const bundle = {
    app: 'gearlog',
    kind: 'backup',
    version: 1,
    createdAt: '2026-12-21T11:00:00.000Z',
    domains: [
      {
        id: 'camping',
        name: '露營',
        icon: '⛺',
        color: '#2f6f4e',
        categories: ['帳篷'],
        fields: [],
        order: 0,
        enabled: true,
        space: 'personal',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
        rev: 1,
      },
    ],
    items: [
      {
        id: 'i1',
        name: '帳篷',
        domains: ['camping'],
        category: { camping: '帳篷' },
        quantity: 1,
        status: 'ok',
        fields: {},
        photoIds: ['p1', 'p2'],
        space: 'personal',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
        rev: 2,
      },
    ],
    loadouts: [],
    trips: [],
    suggestions: [],
    photos: [
      {
        id: 'p1',
        ownerType: 'item',
        ownerId: 'i1',
        width: 480,
        height: 360,
        createdAt: '2026-12-20T00:00:00.000Z',
        hasOriginal: true,
      },
      {
        id: 'p2',
        ownerType: 'item',
        ownerId: 'i1',
        width: 480,
        height: 480,
        createdAt: '2026-12-20T01:00:00.000Z',
        hasOriginal: false,
      },
    ],
  };

  const zipBytes = buildBackupZip(bundle, [
    { id: 'p1', thumb: thumb1, original: orig1 },
    { id: 'p2', thumb: thumb2 },
  ]);

  const parsed = parseBackupZip(zipBytes);
  assert.deepEqual(parsed.bundle, bundle);
  assert.equal(parsed.thumbs.size, 2);
  assert.equal(parsed.originals.size, 1);
  assert.deepEqual(parsed.thumbs.get('p1'), thumb1);
  assert.deepEqual(parsed.thumbs.get('p2'), thumb2);
  assert.deepEqual(parsed.originals.get('p1'), orig1);
  assert.equal(parsed.originals.has('p2'), false);
}

// 6. 非備份 zip 會 throw
{
  // 不是 zip
  assert.throws(() => parseBackupZip(new Uint8Array([1, 2, 3])), /無法解壓縮|備份/);

  // 是 zip 但沒有 data.json
  const noDataZip = zipSync({ 'hello.txt': strToU8('hi') });
  assert.throws(() => parseBackupZip(noDataZip), /data\.json/);

  // 有 data.json 但非 GearLog 備份
  const wrongAppZip = zipSync({
    'data.json': strToU8(JSON.stringify({ app: 'other', kind: 'backup', version: 1 })),
  });
  assert.throws(() => parseBackupZip(wrongAppZip), /GearLog 備份檔/);

  // version 不符
  const wrongVerZip = zipSync({
    'data.json': strToU8(JSON.stringify({ app: 'gearlog', kind: 'backup', version: 99 })),
  });
  assert.throws(() => parseBackupZip(wrongVerZip), /GearLog 備份檔/);
}

console.log('OK: all backup tests passed');
