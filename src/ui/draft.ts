// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 Tsung-Han Yang

/**
 * The figure being worked on, kept in this browser so that it can be restored after the page was left by accident
 * (the back button, a closed tab, a reload): the user's request of 2026-11-30.
 *
 * One draft only: the open structure file and every choice made for it, as a project (project.ts). It is kept in
 * the browser's own storage (IndexedDB, on this computer; nothing is sent anywhere), replaced as the figure changes,
 * and removed when the structure is closed or the offer to restore it is declined. When the page opens with no
 * structure and a draft is found, the page asks whether to restore it.
 */

import type { Project } from "./project";

export interface Draft {
  readonly project: Project;
  /** When it was kept, in ms since 1970. */
  readonly savedAt: number;
}

const DB = "motif";
const STORE = "draft";
const KEY = "current";

function open(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === "undefined") return resolve(null);
      const request = indexedDB.open(DB, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null); // storage off (a private window in some browsers): no drafts, nothing else changes
    }
  });
}

async function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await open();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, mode);
      const request = act(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(request.result ?? null);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

/** Keep this project as the draft (replacing the one before). Failures (storage full or off) are silent. */
export async function keepDraft(project: Project): Promise<void> {
  const draft: Draft = { project, savedAt: Date.now() };
  await run("readwrite", (s) => s.put(draft, KEY));
}

/** The draft kept, if any and of the right shape. */
export async function findDraft(): Promise<Draft | null> {
  const draft = (await run("readonly", (s) => s.get(KEY))) as Draft | null;
  if (!draft || typeof draft.savedAt !== "number" || typeof draft.project?.file?.text !== "string" || typeof draft.project.file.name !== "string") return null;
  return draft;
}

/** Remove the draft. */
export async function dropDraft(): Promise<void> {
  await run("readwrite", (s) => s.delete(KEY));
}

/** "2 min ago", "3 h ago", or the date, for the question. */
export function draftAge(savedAt: number, now: number = Date.now()): string {
  const min = Math.round((now - savedAt) / 60000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.round(min / 60)} h ago`;
  return new Date(savedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
