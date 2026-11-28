import { useCallback, useEffect, useState } from 'react';
import { useCrm } from '@/components/crm/CrmContext';
import { quoteAmount, quoteSnapshot, renderQuote } from '@/lib/crm/quotes';

/** Charge un devis avec sa transaction, son contact, son modèle et le logo. */
export function useQuoteData(id) {
  const crm = useCrm();
  const [state, setState] = useState({ loading: true, quote: null, templates: [], products: [], logo: null, error: null });
  const reload = useCallback(async () => {
    try {
      const [quote, templates, products, logo] = await Promise.all([
        crm.records.getQuote(id), crm.records.listQuoteTemplates(), crm.records.listProducts(), crm.records.companyLogo().catch(() => null),
      ]);
      setState({ loading: false, quote, templates, products, logo, error: null });
    } catch (error) {
      console.error(error);
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, [crm.records, id]);
  useEffect(() => {
    reload();
  }, [reload]);
  return { ...state, reload };
}

/** Contexte de rendu commun (éditeur, aperçu, envoi). */
export function quoteContext(crm, quote, templates, overrides = {}) {
  const q = { ...quote, ...overrides };
  const template = templates.find((t) => t.id === q.template_id) || null;
  const owner = crm.profiles.find((p) => p.id === q.owner_id) || null;
  return { quote: q, template, settings: crm.settings, deal: q.deal || {}, contact: q.contact || {}, company: q.company || null, owner };
}

/** Patch d'envoi (CA-DEV-5/8/10) : refusé tant qu'un bloqueur existe ; sinon instantané figé. */
export function sendPatch(ctx) {
  const rendered = renderQuote(ctx);
  if (rendered.blockers.length) return { blockers: rendered.blockers };
  const frozen = renderQuote({ ...ctx, keepValidity: true });
  return {
    blockers: [],
    patch: {
      status: 'envoye',
      snapshot: quoteSnapshot(frozen, { template: ctx.template }),
      template_version: ctx.template?.version ?? null,
      amount_ht: quoteAmount(ctx.quote.formulas, ctx.quote.vat_rate, ctx.deal?.surface_m2),
    },
  };
}
