import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../lib/api';
import { type ApiDirectoryRow, type ApiOrgLevel, type ApiOrgUnit, type ApiPeopleAccess, orgApi } from '../lib/orgApi';
import { useStore } from './store';

export interface OrgStructure {
  /** The org levels top-down and every unit (CD-226). */
  levels: ApiOrgLevel[];
  units: ApiOrgUnit[];
  /** Active employees of the directory, by last name. */
  employees: ApiDirectoryRow[];
  access: ApiPeopleAccess;
}

/** Admins only (CD-225): may change levels, units and reporting lines (spec 9.3). */
export const canManageOrg = (access: ApiPeopleAccess | null | undefined): boolean => !!access && access.roles.includes('admin');

/** The API's message (and the first field problem), for the panel's error lines. */
export function orgError(err: unknown): string {
  if (err instanceof ApiError) {
    const issue = (err.body as { issues?: { message?: string }[] } | null)?.issues?.[0];
    return issue?.message ? `${err.message}: ${issue.message}` : err.message;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * Levels, units, the directory and the caller's access (CD-138, CD-226), read when `enabled` turns
 * on and again shortly after any employee, level or unit change (`s.orgRev`, raised by live
 * hints, this tab's own included), so the panel shows what other viewers change without a reload.
 * `reload()` reads it at once (after this tab saves). The last data stays on screen while it loads.
 */
export interface TeamDirectory {
  units: ApiOrgUnit[];
  levels: ApiOrgLevel[];
  /** Everyone the directory lists, the people who left included. */
  employees: ApiDirectoryRow[];
}

/**
 * The people directory (who left included), the units and the levels for Employees → Team and Invite
 * people (CD-590), read like `useOrgStructure`: when `enabled` turns on and again after an org change.
 */
export function useTeamDirectory(enabled: boolean): { data: TeamDirectory | null; error: string | null; reload: () => Promise<void> } {
  const { s } = useStore();
  const rev = s.orgRev;
  const [data, setData] = useState<TeamDirectory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [units, levels, employees] = await Promise.all([orgApi.units(), orgApi.levels(), orgApi.directory(true)]);
      if (mine !== seq.current) return;
      setData({ units, levels, employees });
      setError(null);
    } catch (err) {
      if (mine === seq.current) setError(orgError(err));
    }
  }, []);
  const loaded = useRef(false);
  useEffect(() => {
    if (!enabled) {
      loaded.current = false;
      return;
    }
    const timer = setTimeout(() => void load(), loaded.current ? 300 : 0);
    loaded.current = true;
    return () => clearTimeout(timer);
  }, [enabled, rev, load]);
  return { data: enabled ? data : null, error, reload: load };
}

export function useOrgStructure(enabled: boolean): { data: OrgStructure | null; error: string | null; reload: () => Promise<void> } {
  const { s } = useStore();
  const rev = s.orgRev;
  const [data, setData] = useState<OrgStructure | null>(null);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [levels, units, employees, access] = await Promise.all([orgApi.levels(), orgApi.units(), orgApi.directory(), orgApi.access()]);
      if (mine !== seq.current) return;
      setData({ levels, units, employees: employees.filter((e) => e.status !== 'inactive'), access });
      setError(null);
    } catch (err) {
      if (mine === seq.current) setError(orgError(err));
    }
  }, []);

  const loaded = useRef(false);
  useEffect(() => {
    if (!enabled) {
      loaded.current = false;
      return;
    }
    // The first load at once; a change waits a moment (hints come in bursts).
    const timer = setTimeout(() => void load(), loaded.current ? 300 : 0);
    loaded.current = true;
    return () => clearTimeout(timer);
  }, [enabled, rev, load]);

  return { data: enabled ? data : null, error, reload: load };
}
