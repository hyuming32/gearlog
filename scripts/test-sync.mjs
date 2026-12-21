import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

const { resolve: resolveSync } = await import('../src/sync/conflict.ts');
const { itemFolderName, slug, thumbFileName, tripFolderName } = await import('../src/sync/paths.ts');
const {
  appendConflictRecord,
  drivePathInfo,
  isPersonalSpace,
  resolveConflict,
  shouldSkipRemote,
  stripDirty,
} = await import('../src/sync/plan.ts');

// 1. conflict.resolve() 四種情況（外加本機不存在）
{
  const base = {
    id: 'item-1',
    space: 'personal',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    rev: 2,
    name: '帳篷',
  };

  // (a) 本機沒有 → take_remote
  assert.deepEqual(resolveSync(undefined, base, undefined), {
    kind: 'take_remote',
    value: base,
  });

  // (b) 都沒改（dirty=0、remote.rev === syncedRev）→ keep_local
  assert.deepEqual(resolveSync({ ...base, dirty: 0 }, base, 2), {
    kind: 'keep_local',
  });

  // (c) 只有本機改（dirty=1、remote.rev === syncedRev）→ keep_local
  assert.deepEqual(resolveSync({ ...base, rev: 3, dirty: 1 }, base, 2), {
    kind: 'keep_local',
  });

  // (d) 只有遠端改（dirty=0、remote.rev > syncedRev）→ take_remote
  const newerRemote = { ...base, rev: 3, updatedAt: '2026-12-11T00:00:00.000Z' };
  assert.deepEqual(resolveSync({ ...base, dirty: 0 }, newerRemote, 2), {
    kind: 'take_remote',
    value: newerRemote,
  });

  // (e) 兩邊都改（dirty=1、remote.rev > syncedRev）→ conflict
  const localEdited = { ...base, rev: 3, dirty: 1, name: '本機帳篷' };
  const remoteEdited = { ...base, rev: 4, name: '遠端帳篷' };
  assert.deepEqual(resolveSync(localEdited, remoteEdited, 2), {
    kind: 'conflict',
    local: localEdited,
    remote: remoteEdited,
  });

  // syncedRev 為 undefined 且本機 dirty=1 → conflict
  assert.deepEqual(resolveSync(localEdited, remoteEdited, undefined), {
    kind: 'conflict',
    local: localEdited,
    remote: remoteEdited,
  });
}

// 2. LWW 判定與衝突紀錄內容
{
  const local = {
    id: 'i1',
    space: 'personal',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    rev: 5,
    dirty: 1,
    name: '相機（本機）',
  };
  const remoteOlder = {
    ...local,
    updatedAt: '2026-12-20T09:00:00.000Z',
    rev: 4,
    dirty: 0,
    name: '相機（遠端）',
  };
  const remoteNewer = {
    ...local,
    updatedAt: '2026-12-20T12:00:00.000Z',
    rev: 6,
    dirty: 0,
    name: '相機（遠端較新）',
  };

  const resLocalWins = resolveConflict('items', local, remoteOlder, '2026-12-21T00:00:00.000Z');
  assert.equal(resLocalWins.winner, 'local');
  assert.equal(resLocalWins.record.table, 'items');
  assert.equal(resLocalWins.record.id, 'i1');
  assert.equal(resLocalWins.record.name, '相機（本機）');
  assert.equal(resLocalWins.record.keptSide, 'local');
  assert.equal(resLocalWins.record.at, '2026-12-21T00:00:00.000Z');
  assert.equal(resLocalWins.record.lost.name, '相機（遠端）');
  assert.equal('dirty' in resLocalWins.record.lost, false);

  const resRemoteWins = resolveConflict('items', local, remoteNewer, '2026-12-21T01:00:00.000Z');
  assert.equal(resRemoteWins.winner, 'remote');
  assert.equal(resRemoteWins.record.keptSide, 'remote');
  assert.equal(resRemoteWins.record.name, '相機（遠端較新）');
  assert.equal(resRemoteWins.record.lost.name, '相機（本機）');
  assert.equal('dirty' in resRemoteWins.record.lost, false);

  // 時間相同時以本機優先
  const resTie = resolveConflict('items', local, { ...remoteOlder, updatedAt: local.updatedAt });
  assert.equal(resTie.winner, 'local');

  // appendConflictRecord 上限 50 筆且最新的在前面
  let list = [];
  for (let i = 1; i <= 55; i += 1) {
    list = appendConflictRecord(list, {
      table: 'items',
      id: `id-${i}`,
      name: `物品 ${i}`,
      keptSide: 'remote',
      lost: { id: `id-${i}` },
      at: '2026-12-21T00:00:00.000Z',
    });
  }
  assert.equal(list.length, 50);
  assert.equal(list[0].id, 'id-55');
  assert.equal(list[49].id, 'id-6');
}

// 3. Drive 路徑與資料夾名稱（slug、itemFolderName、tripFolderName、thumbFileName）
{
  assert.equal(slug('  Sony A7C / 機身: 2026  '), 'Sony-A7C-機身-2026');
  assert.equal(slug('***???'), 'untitled');
  assert.equal(slug('a'.repeat(60)).length, 40);

  assert.equal(itemFolderName('abc123', 'Snow Peak 帳篷'), 'abc123_Snow-Peak-帳篷');
  assert.equal(tripFolderName('t1', '合歡山 兩天一夜'), 't1_合歡山-兩天一夜');
  assert.equal(thumbFileName('p9'), 'thumb_p9.webp');

  assert.deepEqual(drivePathInfo('domains', { id: 'camping', name: '露營' }), {
    collectionFolder: 'domains',
    fileName: 'camping.json',
  });
  assert.deepEqual(drivePathInfo('suggestions', { id: 's1', name: '營釘' }), {
    collectionFolder: 'suggestions',
    fileName: 's1.json',
  });
  assert.deepEqual(drivePathInfo('loadouts', { id: 'l1', name: '輕裝' }), {
    collectionFolder: 'loadouts',
    fileName: 'l1.json',
  });
  assert.deepEqual(drivePathInfo('items', { id: 'i1', name: '睡袋 600g' }), {
    collectionFolder: 'items',
    itemFolder: 'i1_睡袋-600g',
    fileName: 'item.json',
  });
  assert.deepEqual(drivePathInfo('trips', { id: 't1', name: '採買/週末' }), {
    collectionFolder: 'logs',
    itemFolder: 't1_採買-週末',
    fileName: 'trip.json',
  });
}

// 4. 序列化去掉 dirty（且不修改原物件）與個人空間過濾
{
  const original = { id: 'i1', name: '燈籠', rev: 2, dirty: 1 };
  const cleaned = stripDirty(original);
  assert.equal('dirty' in cleaned, false);
  assert.equal(cleaned.id, 'i1');
  assert.equal(original.dirty, 1);

  assert.equal(isPersonalSpace({}), true);
  assert.equal(isPersonalSpace({ space: 'personal' }), true);
  assert.equal(isPersonalSpace({ space: 'shared' }), false);
}

// 5. shouldSkipRemote 略過與本機上次同步完全相同的遠端檔案
{
  const rec = { driveFileId: 'file-1', remoteModifiedTime: '2026-12-21T08:00:00.000Z' };
  assert.equal(shouldSkipRemote(rec, { id: 'file-1', modifiedTime: '2026-12-21T08:00:00.000Z' }), true);
  assert.equal(shouldSkipRemote(rec, { id: 'file-1', modifiedTime: '2026-12-21T08:05:00.000Z' }), false);
  assert.equal(shouldSkipRemote(rec, { id: 'file-2', modifiedTime: '2026-12-21T08:00:00.000Z' }), false);
  assert.equal(shouldSkipRemote(undefined, { id: 'file-1', modifiedTime: '2026-12-21T08:00:00.000Z' }), false);
  assert.equal(shouldSkipRemote(rec, { id: 'file-1', modifiedTime: '' }), false);
}

console.log('OK: all sync tests passed');
