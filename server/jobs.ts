import crypto from 'node:crypto';
import type { CapabilityStatus, JobItem, StudioTarget } from '../src/shared/types.ts';
import { loadDb, saveDb } from './storage.ts';

const activeControllers = new Map<string, AbortController>();

export function createJob(params: {
  title: string;
  type: JobItem['type'];
  capabilityStatus: CapabilityStatus;
  studio?: StudioTarget;
  modelUsed?: string;
  detail?: string;
}): { job: JobItem; signal: AbortSignal } {
  const db = loadDb();
  const now = new Date().toISOString();
  const job: JobItem = {
    id: `job_${crypto.randomBytes(4).toString('hex')}`,
    title: params.title,
    type: params.type,
    studio: params.studio,
    modelUsed: params.modelUsed,
    status: 'running',
    progress: 10,
    detail: params.detail || 'Memulai proses...',
    capabilityStatus: params.capabilityStatus,
    createdAt: now,
    updatedAt: now,
  };
  db.jobs.unshift(job);
  db.jobs = db.jobs.slice(0, 40);
  saveDb(db);

  const controller = new AbortController();
  activeControllers.set(job.id, controller);
  return { job, signal: controller.signal };
}

export function updateJob(id: string, patch: Partial<JobItem>): JobItem | null {
  const db = loadDb();
  const idx = db.jobs.findIndex((j) => j.id === id);
  if (idx < 0) return null;
  const current = db.jobs[idx];
  if (current.status === 'cancelled' && patch.status !== 'queued') {
    return current;
  }
  const updated: JobItem = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  db.jobs[idx] = updated;
  saveDb(db);
  if (updated.status === 'completed' || updated.status === 'failed' || updated.status === 'cancelled') {
    activeControllers.delete(id);
  }
  return updated;
}

export function cancelJob(id: string): JobItem | null {
  const ctrl = activeControllers.get(id);
  if (ctrl) {
    ctrl.abort();
    activeControllers.delete(id);
  }
  return updateJob(id, {
    status: 'cancelled',
    detail: 'Dibatalkan oleh pengguna.',
  });
}

export function markJobQueuedForRetry(id: string): JobItem | null {
  const db = loadDb();
  const found = db.jobs.find((j) => j.id === id);
  if (!found) return null;
  if (found.status === 'running') return found;
  return updateJob(id, {
    status: 'queued',
    progress: 0,
    error: undefined,
    detail: 'Disiapkan untuk dijalankan ulang dari studio terkait.',
  });
}

export function isJobCancelled(id: string): boolean {
  const db = loadDb();
  const found = db.jobs.find((j) => j.id === id);
  return found?.status === 'cancelled';
}
