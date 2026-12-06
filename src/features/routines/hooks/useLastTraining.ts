import { useEffect, useState } from 'react';
import type { AppServices } from '../../../app/providers/createAppServices';
import type { SessionHistoryRecord } from '../../../domain/statistics/history';

/**
 * The most recent *finished* training record, for the Home quick-start card
 * (2026-12-06).
 *
 * Reads one row from the local history (newest end time first). The card starts
 * a fresh session of that routine — a finished session cannot be resumed, and
 * an unfinished one is already surfaced by the "进行中的流程" banner.
 *
 * A missing or unreadable history simply hides the card; it must never block
 * Home.
 */
export function useLastTraining(services: AppServices): SessionHistoryRecord | null {
  const [record, setRecord] = useState<SessionHistoryRecord | null>(null);

  useEffect(() => {
    let cancelled = false;
    services.history
      .getRecent(1)
      .then((rows) => {
        if (!cancelled) {
          setRecord(rows[0] ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRecord(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [services]);

  return record;
}
