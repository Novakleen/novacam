import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createSupabaseRecords } from '@/lib/crm/records';
import { crmRoleFor } from '@/lib/crm/settings';

const CrmContext = createContext(null);
let supabaseRecords = null;

/** Fournit l'accès aux données, les listes de valeurs, les owners et le rôle CRM. */
export const CrmProvider = ({ records = null, base = '/crm', children }) => {
  const api = useMemo(() => {
    if (records) return records;
    if (!supabaseRecords) supabaseRecords = createSupabaseRecords();
    return supabaseRecords;
  }, [records]);
  const [state, setState] = useState({ loading: true, error: null, lists: [], profiles: [], userId: null, settings: {} });

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.getLists(), api.getProfiles(), api.currentUserId(), api.getSettings().catch(() => ({}))])
      .then(([lists, profiles, userId, settings]) => {
        if (!cancelled) setState({ loading: false, error: null, lists: lists || [], profiles: profiles || [], userId, settings: settings || {} });
      })
      .catch((error) => {
        console.error(error);
        if (!cancelled) setState((s) => ({ ...s, loading: false, error }));
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  const value = useMemo(() => {
    const byList = {};
    for (const row of state.lists) (byList[row.list] ||= []).push(row);
    for (const rows of Object.values(byList)) rows.sort((a, b) => a.sort - b.sort);
    const me = state.profiles.find((p) => p.id === state.userId);
    const role = crmRoleFor(me?.role);
    return {
      ...state,
      records: api,
      base,
      path: (suffix = '') => `${base}${suffix}`,
      role,
      isAdmin: role === 'admin',
      /** Valeurs actives d'une liste fermée, pour un sélecteur. */
      options: (list) => (byList[list] || []).filter((r) => r.active && !r.meta?.import_only).map((r) => ({ value: r.code, label: r.label })),
      /** Codes autorisés (validation), y compris inactifs déjà saisis. */
      rows: (list) => (byList[list] || []).filter((r) => r.active && !r.meta?.import_only),
      row: (list, code) => (byList[list] || []).find((r) => r.code === code) || null,
      codes: (list) => (byList[list] || []).map((r) => r.code),
      label: (list, code) => (byList[list] || []).find((r) => r.code === code)?.label ?? code ?? '',
      stageFamily: (code) => (byList.stage || []).find((r) => r.code === code)?.meta?.family ?? 'open',
      owners: state.profiles.filter((p) => crmRoleFor(p.role)).map((p) => ({ value: p.id, label: p.full_name || p.email })),
      profileName: (id) => {
        const p = state.profiles.find((x) => x.id === id);
        return p ? p.full_name || p.email : '';
      },
    };
  }, [state, api, base]);

  return <CrmContext.Provider value={value}>{children}</CrmContext.Provider>;
};

export function useCrm() {
  const ctx = useContext(CrmContext);
  if (!ctx) throw new Error('useCrm must be used inside CrmProvider');
  return ctx;
}

/** Validation : listes fermées sous la forme attendue par validateContact. */
export function closedLists(crm) {
  return Object.fromEntries(['language', 'client_type', 'contact_status', 'source', 'company_type'].map((l) => [l, crm.codes(l)]));
}
