// Where uploaded logos and covers are kept (ARCHITECTURE section 7), behind one small interface.
//
//   deployed   Vercel Blob, when BLOB_READ_WRITE_TOKEN is set. Its client isn't installed, so the
//              adapter is written at deploy time; until then uploads are off, token or not.
//   tests      a folder on this machine (UPLOADS_DIR, refused by env.ts for a real address).
//
// Objects are read back through the app, never from a storage address, so the response headers
// are always ours (app/b/[slug]/media).

import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export type UploadStorage = {
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** Null when there is no such object. */
  get(key: string): Promise<Uint8Array<ArrayBuffer> | null>;
  remove(keys: string[]): Promise<void>;
  /** Every key of one tenant. */
  list(tenantId: string): Promise<string[]>;
};

/** "{tenant ID}/{logo or cover}-{random ID}.{type}": the only keys there are. */
export const UPLOAD_KEY =
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/(?:logo|cover)-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:svg|png|jpg)$/;

function checked(key: string): string {
  if (!UPLOAD_KEY.test(key)) throw new Error("Not an upload key.");
  return key;
}

export function folderStorage(dir: string): UploadStorage {
  const file = (key: string) => path.join(dir, checked(key));
  const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";
  return {
    async put(key, bytes) {
      await mkdir(path.dirname(file(key)), { recursive: true });
      await writeFile(file(key), bytes, { flag: "wx" });
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(file(key)));
      } catch (e) {
        if (missing(e)) return null;
        throw e;
      }
    },
    async remove(keys) {
      await Promise.all(keys.map((key) => rm(file(key), { force: true })));
    },
    async list(tenantId) {
      try {
        const names = await readdir(path.join(dir, tenantId));
        return names.map((n) => `${tenantId}/${n}`).filter((k) => UPLOAD_KEY.test(k));
      } catch (e) {
        if (missing(e)) return [];
        throw e;
      }
    },
  };
}

/** The configured storage, or null: uploads are off, and Settings says so. */
export function uploadStorage(env: { UPLOADS_DIR?: string | undefined }): UploadStorage | null {
  return env.UPLOADS_DIR ? folderStorage(env.UPLOADS_DIR) : null;
}
