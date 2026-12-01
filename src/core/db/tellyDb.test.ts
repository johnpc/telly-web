import Dexie from 'dexie';
import { describe, expect, it } from 'vitest';
import { TellyDb } from './tellyDb';

/** A database as a build before schema v3 wrote it: no last-failure columns. */
async function seedPreV3(name: string): Promise<void> {
  const old = new Dexie(name);
  old.version(1).stores({ playlists: '++id, &url' });
  old.version(2).stores({ meta: 'key' });
  await old.open();
  await old.table('playlists').add({
    name: 'Home',
    url: 'http://p/list.m3u',
    epgUrl: 'http://p/epg.xml',
    lastUpdatedMs: 1_000,
    epgLastUpdatedMs: 2_000,
    epgFailedAtMs: 0,
  });
  old.close();
}

describe('TellyDb schema v3', () => {
  it('backfills the last-failure columns of a playlist row written before it', async () => {
    const name = `telly-upgrade-${Date.now()}`;
    await seedPreV3(name);
    const db = new TellyDb(name);
    const row = await db.playlists.get(1);
    // The stamps the older build wrote survive; the new columns read as "never failed",
    // so every consumer (settings rows, the report) sees two real values, not undefined.
    expect(row).toMatchObject({
      name: 'Home',
      epgLastUpdatedMs: 2_000,
      lastFailure: null,
      lastFailureAtMs: 0,
    });
    await db.delete();
  });
});
