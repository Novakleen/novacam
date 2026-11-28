import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Briefcase,
  Calendar,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Link2,
  Loader2,
  Mail,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/lib/customSupabaseClient';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import ContactAssignmentDialog from '@/components/projects/ContactAssignmentDialog';
import { normalizeHubSpotDate, resolveInvoiceAmountHt } from '@/lib/hubspotInvoiceAmount';
import {
  addProjectInvoice,
  fetchProjectInvoices,
  refreshProjectInvoicesHt,
  removeAllProjectInvoices,
  removeProjectInvoice,
  sumProjectInvoicesHt,
} from '@/lib/projectInvoices';
import {
  fetchHubSpotContactDeals,
  fetchHubSpotInvoiceById,
  fetchHubSpotQuoteLineItems,
  fetchHubSpotQuotesForContactOrDeal,
  HUBSPOT_DEAL_READ_SCOPES,
  HUBSPOT_LINE_ITEM_READ_SCOPES,
  HUBSPOT_QUOTE_READ_SCOPES,
  fetchHubSpotDealJobInfo,
  formatHubSpotTypeOfServiceShort,
} from '@/lib/hubspotService';
import {
  DEFAULT_GOOGLE_CALENDAR_ID,
  formatGoogleCalendarAttendees,
  formatGoogleCalendarStart,
  getGoogleCalendarEvent,
  listUpcomingGoogleCalendarEvents,
} from '@/lib/googleCalendarService';

const HUBSPOT_PORTAL_ID = '144564857';
const HUBSPOT_APP_BASE = `https://app-eu1.hubspot.com/contacts/${HUBSPOT_PORTAL_ID}`;
const INVOICE_OBJECT_TYPE = '0-53';
const DEAL_OBJECT_TYPE = '0-3';
const QUOTE_OBJECT_TYPE = '0-14';
const INVOICE_READ_SCOPES = ['crm.objects.invoices.read', 'crm.schemas.invoices.read'];
const INVOICE_PROPERTIES = [
  'hs_number',
  'hs_invoice_number',
  'hs_amount_billed',
  'hs_amount_billed_pre_tax',
  'hs_taxes_total',
  'hs_currency',
  'hs_invoice_status',
  'hs_title',
  'hs_balance_due',
  'hs_invoice_date',
];

const PROJECT_HS_FIELDS = `
  id,
  name,
  address,
  full_address,
  companycam_project_id,
  hubspot_contact_id,
  hubspot_contact_name,
  hubspot_contact_email,
  hubspot_invoice_id,
  hubspot_invoice_number,
  hubspot_invoice_amount,
  hubspot_invoice_currency,
  hubspot_invoice_status,
  hubspot_deal_id,
  hubspot_deal_name,
  hubspot_deal_amount,
  hubspot_deal_stage,
  hubspot_deal_closedate,
  hubspot_deal_surface_m2,
  hubspot_deal_type_of_service,
  hubspot_deal_expected_month,
  hubspot_deal_expected_season,
  hubspot_deal_expected_year,
  hubspot_quote_id,
  hubspot_quote_title,
  hubspot_quote_status,
  hubspot_quote_amount,
  hubspot_quote_line_items,
  google_calendar_event_id,
  google_calendar_title,
  google_calendar_start,
  google_calendar_end,
  google_calendar_attendees,
  google_calendar_html_link,
  google_calendar_id
`;

const isUuid = (value) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));

class HubSpotMissingScopesError extends Error {
  constructor(scopes = INVOICE_READ_SCOPES, message) {
    super(message || 'MISSING_SCOPES');
    this.name = 'HubSpotMissingScopesError';
    this.category = 'MISSING_SCOPES';
    this.requiredGranularScopes = scopes.length ? scopes : INVOICE_READ_SCOPES;
  }
}

const collectScopes = (payload) => {
  if (!payload || typeof payload !== 'object') return [];
  const raw =
    payload.requiredGranularScopes ||
    payload.context?.requiredGranularScopes ||
    payload.error?.requiredGranularScopes ||
    payload.error?.context?.requiredGranularScopes ||
    [];
  return Array.isArray(raw) ? raw.map(String).filter(Boolean) : [];
};

const detectMissingScopes = (payload) => {
  if (!payload || typeof payload !== 'object') return null;
  const category =
    payload.category ||
    payload.error?.category ||
    (typeof payload.error === 'object' ? payload.error?.category : null);
  const scopes = collectScopes(payload);
  const blob = typeof payload.error === 'string'
    ? payload.error
    : JSON.stringify(payload);
  if (
    category === 'MISSING_SCOPES' ||
    /MISSING_SCOPES/i.test(blob) ||
    /requiredGranularScopes/i.test(blob)
  ) {
    return scopes.length ? scopes : INVOICE_READ_SCOPES;
  }
  return null;
};

const invokeHubSpotProxy = async (path, method = 'GET', body = null) => {
  const { data, error } = await supabase.functions.invoke('hubspot-proxy', {
    body: { path, method, body },
  });

  // Edge function may surface HubSpot JSON in data even on non-2xx
  const missingFromData = detectMissingScopes(data);
  if (missingFromData) {
    throw new HubSpotMissingScopesError(
      missingFromData,
      'Scopes HubSpot manquants pour les factures (crm.objects.invoices.read, crm.schemas.invoices.read).'
    );
  }

  if (error) {
    let ctx = null;
    try {
      if (error.context && typeof error.context.clone === 'function') {
        ctx = await error.context.clone().json();
      } else if (error.context && typeof error.context.json === 'function') {
        ctx = await error.context.json();
      } else if (error.context && typeof error.context === 'object') {
        ctx = error.context;
      }
    } catch {
      ctx = null;
    }
    const missingFromErr =
      detectMissingScopes(ctx) ||
      detectMissingScopes(data) ||
      detectMissingScopes({ message: error.message });
    if (missingFromErr) {
      throw new HubSpotMissingScopesError(
        missingFromErr,
        'Scopes HubSpot manquants pour les factures (crm.objects.invoices.read, crm.schemas.invoices.read).'
      );
    }
    // Prefer HubSpot message from body when available
    const hsMsg = ctx?.message || (typeof ctx?.error === 'string' ? ctx.error : null);
    throw new Error(hsMsg || error.message);
  }

  if (data?.error) {
    const missing = detectMissingScopes(typeof data.error === 'object' ? data.error : data);
    if (missing) {
      throw new HubSpotMissingScopesError(
        missing,
        'Scopes HubSpot manquants pour les factures (crm.objects.invoices.read, crm.schemas.invoices.read).'
      );
    }
    throw new Error(typeof data.error === 'string' ? data.error : JSON.stringify(data.error));
  }
  if (data?.status === 'error' || data?.message === 'An error occurred.') {
    const missing = detectMissingScopes(data);
    if (missing) {
      throw new HubSpotMissingScopesError(
        missing,
        'Scopes HubSpot manquants pour les factures (crm.objects.invoices.read, crm.schemas.invoices.read).'
      );
    }
    throw new Error(data?.message || 'HubSpot API error');
  }
  return data;
};

const formatMoney = (amount, currency, locale) => {
  if (amount == null || amount === '') return null;
  const num = Number(amount);
  if (Number.isNaN(num)) return String(amount);
  try {
    return new Intl.NumberFormat(locale || 'fr-BE', {
      style: 'currency',
      currency: currency || 'EUR',
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${num} ${currency || ''}`.trim();
  }
};

const invoiceHubSpotUrl = (invoiceId) =>
  `${HUBSPOT_APP_BASE}/record/${INVOICE_OBJECT_TYPE}/${invoiceId}`;

const dealHubSpotUrl = (dealId) =>
  `${HUBSPOT_APP_BASE}/record/${DEAL_OBJECT_TYPE}/${dealId}`;

const quoteHubSpotUrl = (quoteId) =>
  `${HUBSPOT_APP_BASE}/record/${QUOTE_OBJECT_TYPE}/${quoteId}`;

const contactHubSpotUrl = (contactId) =>
  `${HUBSPOT_APP_BASE}/contact/${contactId}`;

const normalizeInvoice = (raw) => {
  if (!raw) return null;
  const props = raw.properties || raw;
  const id = String(raw.id || props.hs_object_id || props.id || '');
  if (!id) return null;
  // Margin CA must use HTVA (excl. VAT). Prefer hs_amount_billed_pre_tax.
  const resolved = resolveInvoiceAmountHt(props);
  return {
    id,
    number:
      props.hs_number ||
      props.hs_invoice_number ||
      props.hs_invoice_status_label ||
      props.hs_title ||
      id,
    /** Amount excl. VAT (HT) — stored as hubspot_invoice_amount / margin ca_ht */
    amount: resolved.amountHt,
    amountHt: resolved.amountHt,
    amountTtc: resolved.amountTtc,
    taxesTotal: resolved.taxesTotal,
    amountSource: resolved.source,
    currency: props.hs_currency || props.hs_invoice_currency_code || props.currency || 'EUR',
    status: props.hs_invoice_status || props.hs_status || props.status || null,
    invoiceDate: normalizeHubSpotDate(props.hs_invoice_date),
  };
};

const formatInvoiceDate = (value, locale) => {
  if (!value) return null;
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return String(value);
  try {
    return d.toLocaleDateString(locale || 'fr-BE', { dateStyle: 'short' });
  } catch {
    return String(value).slice(0, 10);
  }
};

/**
 * HubSpot contact, deal, quote, invoice and calendar linking for a project.
 * `isAdmin` is the link permission: callers pass canManageMargins (Admin or Manager).
 * Renders null when that flag is false — members must not see contact/invoice data.
 */
const ProjectHubSpotAdminPanel = ({
  companycamProjectId,
  projectId,
  projectName,
  projectAddress,
  isAdmin,
  compact = false,
  showContact = true,
  showInvoice = true,
  onLinkedProjectChange,
}) => {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [linked, setLinked] = useState(null);
  const [invoiceRows, setInvoiceRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showContactDialog, setShowContactDialog] = useState(false);
  const [showInvoiceDialog, setShowInvoiceDialog] = useState(false);
  const [showDealDialog, setShowDealDialog] = useState(false);
  const [showQuoteDialog, setShowQuoteDialog] = useState(false);
  const [showCalendarDialog, setShowCalendarDialog] = useState(false);

  const locale = (i18n.resolvedLanguage || i18n.language || 'fr').slice(0, 2);

  const loadLinked = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      let query = supabase.from('projects').select(PROJECT_HS_FIELDS);
      if (projectId && isUuid(projectId)) {
        query = query.eq('id', projectId);
      } else if (companycamProjectId) {
        query = query.eq('companycam_project_id', String(companycamProjectId));
      } else {
        setLinked(null);
        return;
      }
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      const row = data || null;
      // Paint linked snapshot first; refresh HT in background (avoid blocking Source panel).
      setLinked(row);
      onLinkedProjectChange?.(row);
      const rows = row ? await fetchProjectInvoices(supabase, row, { backfill: true }) : [];
      setInvoiceRows(rows);
      if (rows.length) {
        refreshProjectInvoicesHt(supabase, row, rows)
          .then((refreshed) => {
            if (Array.isArray(refreshed)) setInvoiceRows(refreshed);
          })
          .catch((refreshErr) => {
            console.warn(
              '[ProjectHubSpotAdminPanel] invoice HT refresh failed:',
              refreshErr?.message || refreshErr
            );
          });
      }
    } catch (err) {
      console.warn('[ProjectHubSpotAdminPanel] load failed:', err?.message || err);
      setLinked(null);
      setInvoiceRows([]);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, projectId, companycamProjectId, onLinkedProjectChange]);

  useEffect(() => {
    loadLinked();
  }, [loadLinked]);

  const projectForDialog = useMemo(() => {
    const ccId = companycamProjectId || linked?.companycam_project_id || null;
    const id = linked?.id || (isUuid(projectId) ? projectId : ccId);
    return {
      id,
      companycam_project_id: ccId ? String(ccId) : null,
      name: linked?.name || projectName || (ccId ? `CompanyCam #${ccId}` : ''),
      address: linked?.address || linked?.full_address || projectAddress || null,
      full_address: linked?.full_address || linked?.address || projectAddress || null,
      hubspot_contact_id: linked?.hubspot_contact_id || null,
      hubspot_contact_name: linked?.hubspot_contact_name || null,
      hubspot_contact_email: linked?.hubspot_contact_email || null,
    };
  }, [linked, companycamProjectId, projectId, projectName, projectAddress]);

  const ensureLinkedRow = useCallback(async () => {
    if (linked?.id) return linked;
    const ccId = companycamProjectId ? String(companycamProjectId) : null;
    if (projectId && isUuid(projectId)) {
      const { data } = await supabase
        .from('projects')
        .select(PROJECT_HS_FIELDS)
        .eq('id', projectId)
        .maybeSingle();
      if (data) {
        setLinked(data);
        return data;
      }
    }
    if (!ccId) throw new Error(t('hubspotAdmin.noProjectRow'));

    const { data: existing } = await supabase
      .from('projects')
      .select(PROJECT_HS_FIELDS)
      .eq('companycam_project_id', ccId)
      .maybeSingle();
    if (existing) {
      setLinked(existing);
      return existing;
    }

    const address =
      typeof projectAddress === 'string'
        ? projectAddress
        : linked?.address || null;
    const { data: inserted, error } = await supabase
      .from('projects')
      .insert([
        {
          companycam_project_id: ccId,
          name: projectName || `CompanyCam #${ccId}`,
          address,
          full_address: address,
        },
      ])
      .select(PROJECT_HS_FIELDS)
      .single();
    if (error) throw error;
    setLinked(inserted);
    return inserted;
  }, [linked, companycamProjectId, projectId, projectName, projectAddress, t]);

  const updateHubSpotFields = useCallback(
    async (fields) => {
      setSaving(true);
      try {
        const row = await ensureLinkedRow();
        const { data, error } = await supabase
          .from('projects')
          .update(fields)
          .eq('id', row.id)
          .select(PROJECT_HS_FIELDS)
          .single();
        if (error) throw error;
        setLinked(data);
        onLinkedProjectChange?.(data);
        return data;
      } finally {
        setSaving(false);
      }
    },
    [ensureLinkedRow, onLinkedProjectChange]
  );

  const handleClearContact = async () => {
    try {
      if (linked?.id) {
        await removeAllProjectInvoices(supabase, linked.id);
        setInvoiceRows([]);
      }
      await updateHubSpotFields({
        hubspot_contact_id: null,
        hubspot_contact_name: null,
        hubspot_contact_email: null,
        hubspot_invoice_id: null,
        hubspot_invoice_number: null,
        hubspot_invoice_amount: null,
        hubspot_invoice_currency: null,
        hubspot_invoice_status: null,
        hubspot_deal_id: null,
        hubspot_deal_name: null,
        hubspot_deal_amount: null,
        hubspot_deal_stage: null,
        hubspot_deal_closedate: null,
        hubspot_deal_surface_m2: null,
        hubspot_deal_type_of_service: null,
        hubspot_deal_expected_month: null,
        hubspot_deal_expected_season: null,
        hubspot_deal_expected_year: null,
        hubspot_quote_id: null,
        hubspot_quote_title: null,
        hubspot_quote_status: null,
        hubspot_quote_amount: null,
        hubspot_quote_line_items: null,
      });
      toast({
        title: t('hubspotAdmin.contactClearedTitle'),
        description: t('hubspotAdmin.contactClearedDesc'),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('hubspotAdmin.saveError'),
      });
    }
  };

  /** Re-read project row + linked invoices after a change (legacy columns mirrored by trigger). */
  const reloadInvoices = useCallback(
    async (projectRow) => {
      if (!projectRow?.id) return;
      const [{ data: fresh }, rows] = await Promise.all([
        supabase.from('projects').select(PROJECT_HS_FIELDS).eq('id', projectRow.id).maybeSingle(),
        fetchProjectInvoices(supabase, projectRow),
      ]);
      if (fresh) {
        setLinked(fresh);
        onLinkedProjectChange?.(fresh);
      }
      setInvoiceRows(rows);
    },
    [onLinkedProjectChange]
  );

  const handleRemoveInvoice = async (invoiceRow) => {
    if (!invoiceRow) return;
    setSaving(true);
    try {
      await removeProjectInvoice(supabase, linked?.id, invoiceRow);
      await reloadInvoices(linked);
      toast({
        title: t('hubspotAdmin.invoiceRemovedTitle'),
        description: t('hubspotAdmin.invoiceRemovedDesc', {
          number: invoiceRow.invoice_number || invoiceRow.hubspot_invoice_id,
        }),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('hubspotAdmin.saveError'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSelectInvoice = async (invoice) => {
    setSaving(true);
    try {
      const row = await ensureLinkedRow();
      // Pre-1.6.20 single link not yet in project_invoices → persist it first so it is kept
      if (invoiceRows.some((r) => r.legacy)) {
        await fetchProjectInvoices(supabase, row, { backfill: true });
      }
      await addProjectInvoice(supabase, row.id, invoice);
      await reloadInvoices(row);
      setShowInvoiceDialog(false);
      toast({
        title: t('hubspotAdmin.invoiceLinkedTitle'),
        description: t('hubspotAdmin.invoiceLinkedDesc', {
          number: invoice.number || invoice.id,
        }),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('hubspotAdmin.saveError'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClearDeal = async () => {
    try {
      await updateHubSpotFields({
        hubspot_deal_id: null,
        hubspot_deal_name: null,
        hubspot_deal_amount: null,
        hubspot_deal_stage: null,
        hubspot_deal_closedate: null,
        hubspot_deal_surface_m2: null,
        hubspot_deal_type_of_service: null,
        hubspot_deal_expected_month: null,
        hubspot_deal_expected_season: null,
        hubspot_deal_expected_year: null,
      });
      toast({
        title: t('hubspotAdmin.dealClearedTitle'),
        description: t('hubspotAdmin.dealClearedDesc'),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('hubspotAdmin.saveError'),
      });
    }
  };

  const handleSelectDeal = async (deal) => {
    try {
      // Prefer live deal properties so surface / type_of_service / expected* are filled at link time.
      let job = {
        surfaceM2: deal.surfaceM2 ?? null,
        typeOfService: deal.typeOfService ?? null,
        expectedMonth: deal.expectedMonth ?? null,
        expectedSeason: deal.expectedSeason ?? null,
        expectedYear: deal.expectedYear ?? null,
        amount: deal.amount,
        stage: deal.stage,
        closedate: deal.closedate,
        name: deal.name,
      };
      try {
        const live = await fetchHubSpotDealJobInfo(deal.id);
        if (live?.dealId) {
          job = {
            surfaceM2: live.surfaceM2,
            typeOfService: live.typeOfService,
            expectedMonth: live.expectedMonth,
            expectedSeason: live.expectedSeason,
            expectedYear: live.expectedYear,
            amount: live.amount ?? deal.amount,
            stage: live.stage || deal.stage,
            closedate: live.closedate || deal.closedate,
            name: live.dealName || deal.name,
          };
        }
      } catch (jobErr) {
        console.warn(
          '[ProjectHubSpotAdminPanel] deal job info fetch failed:',
          jobErr?.message || jobErr
        );
      }

      await updateHubSpotFields({
        hubspot_deal_id: String(deal.id),
        hubspot_deal_name: job.name ? String(job.name) : null,
        hubspot_deal_amount:
          job.amount != null && job.amount !== '' ? Number(job.amount) : null,
        hubspot_deal_stage: job.stage || null,
        hubspot_deal_closedate: job.closedate || null,
        hubspot_deal_surface_m2:
          job.surfaceM2 != null && Number.isFinite(Number(job.surfaceM2))
            ? Number(job.surfaceM2)
            : null,
        hubspot_deal_type_of_service: job.typeOfService || null,
        hubspot_deal_expected_month: job.expectedMonth || null,
        hubspot_deal_expected_season: job.expectedSeason || null,
        hubspot_deal_expected_year: job.expectedYear || null,
      });
      setShowDealDialog(false);
      toast({
        title: t('hubspotAdmin.dealLinkedTitle'),
        description: t('hubspotAdmin.dealLinkedDesc', {
          name: job.name || deal.name || deal.id,
        }),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('hubspotAdmin.saveError'),
      });
    }
  };

  const handleClearQuote = async () => {
    try {
      await updateHubSpotFields({
        hubspot_quote_id: null,
        hubspot_quote_title: null,
        hubspot_quote_status: null,
        hubspot_quote_amount: null,
        hubspot_quote_line_items: null,
      });
      toast({
        title: t('hubspotAdmin.quoteClearedTitle'),
        description: t('hubspotAdmin.quoteClearedDesc'),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('hubspotAdmin.saveError'),
      });
    }
  };

  const handleSelectQuote = async (quote) => {
    try {
      let lineItems = [];
      try {
        const fetched = await fetchHubSpotQuoteLineItems(quote.id);
        if (fetched.missingScopes) {
          toast({
            variant: 'destructive',
            title: t('hubspotAdmin.missingScopesTitle'),
            description: t('hubspotAdmin.quoteLineItemsMissingScopes'),
          });
        }
        lineItems = fetched.lineItems || [];
      } catch (lineErr) {
        console.warn(
          '[ProjectHubSpotAdminPanel] quote line items fetch failed:',
          lineErr?.message || lineErr
        );
      }
      await updateHubSpotFields({
        hubspot_quote_id: String(quote.id),
        hubspot_quote_title: quote.title ? String(quote.title) : null,
        hubspot_quote_status: quote.status || null,
        hubspot_quote_amount:
          quote.amount != null && quote.amount !== '' ? Number(quote.amount) : null,
        hubspot_quote_line_items: lineItems.length ? lineItems : [],
      });
      setShowQuoteDialog(false);
      toast({
        title: t('hubspotAdmin.quoteLinkedTitle'),
        description: t('hubspotAdmin.quoteLinkedDesc', {
          title: quote.title || quote.id,
          count: lineItems.length,
        }),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('hubspotAdmin.saveError'),
      });
    }
  };


  const toTimestamptz = (value) => {
    if (!value) return null;
    const s = String(value);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s}T00:00:00Z`;
    return s;
  };

  const handleClearCalendarEvent = async () => {
    try {
      await updateHubSpotFields({
        google_calendar_event_id: null,
        google_calendar_title: null,
        google_calendar_start: null,
        google_calendar_end: null,
        google_calendar_attendees: null,
        google_calendar_html_link: null,
        google_calendar_id: null,
      });
      toast({
        title: t('googleCalendar.clearedTitle'),
        description: t('googleCalendar.clearedDesc'),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('googleCalendar.saveError'),
      });
    }
  };

  const handleSelectCalendarEvent = async (event) => {
    try {
      let ev = event;
      try {
        const live = await getGoogleCalendarEvent(
          event.id,
          event.calendarId || DEFAULT_GOOGLE_CALENDAR_ID
        );
        if (live?.id) ev = live;
      } catch (liveErr) {
        console.warn(
          '[ProjectHubSpotAdminPanel] calendar event refresh failed:',
          liveErr?.message || liveErr
        );
      }
      await updateHubSpotFields({
        google_calendar_event_id: String(ev.id),
        google_calendar_title: ev.title ? String(ev.title) : null,
        google_calendar_start: toTimestamptz(ev.start),
        google_calendar_end: toTimestamptz(ev.end),
        google_calendar_attendees: Array.isArray(ev.attendees) ? ev.attendees : [],
        google_calendar_html_link: ev.htmlLink || null,
        google_calendar_id: ev.calendarId || DEFAULT_GOOGLE_CALENDAR_ID,
      });
      setShowCalendarDialog(false);
      toast({
        title: t('googleCalendar.linkedTitle'),
        description: t('googleCalendar.linkedDesc', {
          title: ev.title || ev.id,
        }),
      });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('googleCalendar.saveError'),
      });
    }
  };

  if (!isAdmin) return null;

  const contactName = linked?.hubspot_contact_name;
  const contactEmail = linked?.hubspot_contact_email;
  const hasContact = !!linked?.hubspot_contact_id;
  const hasInvoice = invoiceRows.length > 0;
  const invoicesTotalHt = sumProjectInvoicesHt(invoiceRows);
  const hasDeal = !!linked?.hubspot_deal_id;
  const hasQuote = !!linked?.hubspot_quote_id;
  const hasCalendar = !!linked?.google_calendar_event_id;
  const moneyLocale = locale === 'nl' ? 'nl-BE' : locale === 'en' ? 'en-GB' : 'fr-BE';
  const calendarAttendeeLabels = formatGoogleCalendarAttendees(
    linked?.google_calendar_attendees
  );
  const calendarStartLabel = formatGoogleCalendarStart(
    linked?.google_calendar_start,
    moneyLocale
  );
  const invoicesTotalLabel = formatMoney(
    invoicesTotalHt,
    invoiceRows[0]?.currency || 'EUR',
    moneyLocale
  );
  const dealAmountLabel = formatMoney(linked?.hubspot_deal_amount, 'EUR', moneyLocale);
  const dealServiceShort = formatHubSpotTypeOfServiceShort(
    linked?.hubspot_deal_type_of_service
  );
  const dealExpectedLabel = [
    linked?.hubspot_deal_expected_month,
    linked?.hubspot_deal_expected_season
      ? t(`hubspotAdmin.season.${String(linked.hubspot_deal_expected_season).toUpperCase()}`, {
          defaultValue: linked.hubspot_deal_expected_season,
        })
      : null,
    linked?.hubspot_deal_expected_year,
  ]
    .filter(Boolean)
    .join(' · ');
  const quoteAmountLabel = formatMoney(linked?.hubspot_quote_amount, 'EUR', moneyLocale);

  return (
    <div className={compact ? 'space-y-3' : 'mt-4 pt-4 border-t border-gray-100 dark:border-gray-800 space-y-4'}>
      {loading ? (
        <div className="flex items-center gap-2 text-xs text-gray-400 py-1">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {t('common.loading')}
        </div>
      ) : (
        <>
          {/* Contact */}
          {showContact && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                {t('hubspotAdmin.contactLabel')}
              </p>
              <div className="flex items-center gap-1">
                {hasContact && (
                  <Button variant="plain" size="auto"
                    type="button"
                    onClick={handleClearContact}
                    disabled={saving}
                    className="h-7 w-7 rounded-full flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                    title={t('hubspotAdmin.clearContact')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button variant="plain" size="auto"
                  type="button"
                  onClick={() => setShowContactDialog(true)}
                  className="h-7 w-7 rounded-full flex items-center justify-center text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                  title={hasContact ? t('hubspotAdmin.changeContact') : t('hubspotAdmin.assignContact')}
                >
                  {hasContact ? <Pencil className="h-3.5 w-3.5" /> : <Plus className="h-4 w-4" />}
                </Button>
              </div>
            </div>
            {hasContact ? (
              <div className="space-y-1">
                <p className="text-sm font-medium text-gray-900 dark:text-white">
                  {contactName || t('hubspotAdmin.contactIdOnly', { id: linked.hubspot_contact_id })}
                </p>
                {contactEmail && (
                  <p className="flex items-center gap-1.5 text-xs text-gray-500 truncate">
                    <Mail className="h-3 w-3 shrink-0" />
                    {contactEmail}
                  </p>
                )}
                <a
                  href={contactHubSpotUrl(linked.hubspot_contact_id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-orange-600 hover:underline"
                >
                  <ExternalLink className="h-3 w-3" />
                  {t('hubspotAdmin.openInHubSpot')}
                </a>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-gray-400">{t('hubspotAdmin.contactUnassigned')}</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs rounded-lg"
                  onClick={() => setShowContactDialog(true)}
                >
                  <UserPlus className="h-3.5 w-3.5 mr-1" />
                  {t('hubspotAdmin.assignContact')}
                </Button>
              </div>
            )}
          </div>
          )}

          {/* Transaction (deal) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                {t('hubspotAdmin.dealLabel')}
              </p>
              <div className="flex items-center gap-1">
                {hasDeal && (
                  <Button variant="plain" size="auto"
                    type="button"
                    onClick={handleClearDeal}
                    disabled={saving}
                    className="h-7 w-7 rounded-full flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                    title={t('hubspotAdmin.clearDeal')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button variant="plain" size="auto"
                  type="button"
                  onClick={() => setShowDealDialog(true)}
                  disabled={!hasContact}
                  className="h-7 w-7 rounded-full flex items-center justify-center text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-40"
                  title={t('hubspotAdmin.linkDeal')}
                >
                  <Link2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            {hasDeal ? (
              <div className="space-y-1">
                <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-1.5">
                  <Briefcase className="h-3.5 w-3.5 text-gray-400" />
                  {linked.hubspot_deal_name || `#${linked.hubspot_deal_id}`}
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
                  {dealAmountLabel && <span>{dealAmountLabel}</span>}
                  {linked.hubspot_deal_stage && (
                    <span className="capitalize">{linked.hubspot_deal_stage}</span>
                  )}
                  {linked.hubspot_deal_closedate && (
                    <span>
                      {t('hubspotAdmin.dealCloseDate')}:{' '}
                      {String(linked.hubspot_deal_closedate).slice(0, 10)}
                    </span>
                  )}
                </div>
                {(dealServiceShort.length > 0 ||
                  linked.hubspot_deal_surface_m2 != null ||
                  dealExpectedLabel) && (
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
                    {linked.hubspot_deal_surface_m2 != null &&
                      Number.isFinite(Number(linked.hubspot_deal_surface_m2)) && (
                        <span>
                          {t('hubspotAdmin.dealSurface')}:{' '}
                          {Number(linked.hubspot_deal_surface_m2).toLocaleString('fr-BE')} m²
                        </span>
                      )}
                    {dealServiceShort.length > 0 && (
                      <span title={linked.hubspot_deal_type_of_service || undefined}>
                        {t('hubspotAdmin.dealTypeOfService')}: {dealServiceShort.join(', ')}
                      </span>
                    )}
                    {dealExpectedLabel && (
                      <span>
                        {t('hubspotAdmin.dealExpected')}: {dealExpectedLabel}
                      </span>
                    )}
                  </div>
                )}
                <a
                  href={dealHubSpotUrl(linked.hubspot_deal_id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-orange-600 hover:underline"
                >
                  <ExternalLink className="h-3 w-3" />
                  {t('hubspotAdmin.openInHubSpot')}
                </a>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-gray-400">
                  {hasContact
                    ? t('hubspotAdmin.noDeal')
                    : t('hubspotAdmin.needContactFirst')}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs rounded-lg"
                  disabled={!hasContact}
                  onClick={() => setShowDealDialog(true)}
                >
                  <Link2 className="h-3.5 w-3.5 mr-1" />
                  {t('hubspotAdmin.linkDeal')}
                </Button>
              </div>
            )}
          </div>

          {/* Devis (quote) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                {t('hubspotAdmin.quoteLabel')}
              </p>
              <div className="flex items-center gap-1">
                {hasQuote && (
                  <Button variant="plain" size="auto"
                    type="button"
                    onClick={handleClearQuote}
                    disabled={saving}
                    className="h-7 w-7 rounded-full flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                    title={t('hubspotAdmin.clearQuote')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button variant="plain" size="auto"
                  type="button"
                  onClick={() => setShowQuoteDialog(true)}
                  disabled={!hasContact}
                  className="h-7 w-7 rounded-full flex items-center justify-center text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-40"
                  title={t('hubspotAdmin.linkQuote')}
                >
                  <Link2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            {hasQuote ? (
              <div className="space-y-1">
                <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-1.5">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-gray-400" />
                  {linked.hubspot_quote_title || `#${linked.hubspot_quote_id}`}
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
                  {quoteAmountLabel && <span>{quoteAmountLabel}</span>}
                  {linked.hubspot_quote_status && (
                    <span className="capitalize">{linked.hubspot_quote_status}</span>
                  )}
                </div>
                <a
                  href={quoteHubSpotUrl(linked.hubspot_quote_id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-orange-600 hover:underline"
                >
                  <ExternalLink className="h-3 w-3" />
                  {t('hubspotAdmin.openInHubSpot')}
                </a>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-gray-400">
                  {hasContact
                    ? t('hubspotAdmin.noQuote')
                    : t('hubspotAdmin.needContactFirst')}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs rounded-lg"
                  disabled={!hasContact}
                  onClick={() => setShowQuoteDialog(true)}
                >
                  <Link2 className="h-3.5 w-3.5 mr-1" />
                  {t('hubspotAdmin.linkQuote')}
                </Button>
              </div>
            )}
          </div>

          {/* Intervention Google Calendar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                {t('googleCalendar.label')}
              </p>
              <div className="flex items-center gap-1">
                {hasCalendar && (
                  <Button variant="plain" size="auto"
                    type="button"
                    onClick={handleClearCalendarEvent}
                    disabled={saving}
                    className="h-7 w-7 rounded-full flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                    title={t('googleCalendar.clear')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                )}
                <Button variant="plain" size="auto"
                  type="button"
                  onClick={() => setShowCalendarDialog(true)}
                  disabled={!contactEmail}
                  className="h-7 w-7 rounded-full flex items-center justify-center text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-40 disabled:pointer-events-none"
                  title={t('googleCalendar.link')}
                >
                  <Link2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            {hasCalendar ? (
              <div className="space-y-1">
                <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-gray-400" />
                  {linked.google_calendar_title || `#${linked.google_calendar_event_id}`}
                </p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
                  {calendarStartLabel && <span>{calendarStartLabel}</span>}
                </div>
                {calendarAttendeeLabels.length > 0 && (
                  <p className="text-xs text-gray-500 flex items-start gap-1.5">
                    <Users className="h-3.5 w-3.5 mt-0.5 shrink-0 text-gray-400" />
                    <span>
                      {t('googleCalendar.attendees')}: {calendarAttendeeLabels.join(', ')}
                    </span>
                  </p>
                )}
                {linked.google_calendar_html_link && (
                  <a
                    href={linked.google_calendar_html_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-orange-600 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    {t('googleCalendar.openInCalendar')}
                  </a>
                )}
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-gray-400">
                  {contactEmail
                    ? t('googleCalendar.none')
                    : t('hubspotAdmin.needContactFirst')}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs rounded-lg"
                  disabled={!contactEmail}
                  onClick={() => setShowCalendarDialog(true)}
                >
                  <Link2 className="h-3.5 w-3.5 mr-1" />
                  {t('googleCalendar.link')}
                </Button>
              </div>
            )}
          </div>

          {/* Invoice */}
          {showInvoice && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
                {t('hubspotAdmin.invoiceLabel')}
                {invoiceRows.length > 1 ? ` (${invoiceRows.length})` : ''}
              </p>
              <Button variant="plain" size="auto"
                type="button"
                onClick={() => setShowInvoiceDialog(true)}
                disabled={saving}
                className="h-7 w-7 rounded-full flex items-center justify-center text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                title={hasInvoice ? t('hubspotAdmin.addInvoice') : t('hubspotAdmin.linkInvoice')}
                aria-label={hasInvoice ? t('hubspotAdmin.addInvoice') : t('hubspotAdmin.linkInvoice')}
              >
                {hasInvoice ? <Plus className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
              </Button>
            </div>
            {hasInvoice ? (
              <div className="space-y-1.5">
                <ul className="space-y-1.5">
                  {invoiceRows.map((inv) => {
                    const invAmount = formatMoney(inv.amount_ht, inv.currency, moneyLocale);
                    const invDate = formatInvoiceDate(inv.invoice_date, moneyLocale);
                    return (
                      <li
                        key={inv.id || `legacy-${inv.hubspot_invoice_id}`}
                        className="flex items-start justify-between gap-2 rounded-lg border border-gray-100 dark:border-gray-800 px-2.5 py-2"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-sm font-medium text-gray-900 dark:text-white flex items-center gap-1.5 min-w-0">
                            <FileText className="h-3.5 w-3.5 text-gray-400 shrink-0" />
                            <span className="truncate">
                              {inv.invoice_number || `#${inv.hubspot_invoice_id}`}
                            </span>
                          </p>
                          <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
                            {invDate && <span>{invDate}</span>}
                            {invAmount ? (
                              <span className="tabular-nums">
                                {invAmount}{' '}
                                <span className="text-gray-400">{t('hubspotAdmin.amountHtSuffix')}</span>
                              </span>
                            ) : (
                              <span className="text-amber-600">{t('hubspotAdmin.invoiceNoHt')}</span>
                            )}
                            {inv.status && <span className="capitalize">{inv.status}</span>}
                          </div>
                          <a
                            href={invoiceHubSpotUrl(inv.hubspot_invoice_id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-orange-600 hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            {t('hubspotAdmin.openInHubSpot')}
                          </a>
                        </div>
                        <Button variant="plain" size="auto"
                          type="button"
                          onClick={() => handleRemoveInvoice(inv)}
                          disabled={saving}
                          className="h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                          title={t('hubspotAdmin.removeInvoice')}
                          aria-label={t('hubspotAdmin.removeInvoice')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
                {invoiceRows.length > 1 && invoicesTotalLabel && (
                  <div className="flex items-center justify-between text-xs px-1 pt-0.5">
                    <span className="text-gray-500">
                      {t('hubspotAdmin.invoicesTotalHt', { count: invoiceRows.length })}
                    </span>
                    <span className="font-semibold tabular-nums text-gray-900 dark:text-white">
                      {invoicesTotalLabel}
                    </span>
                  </div>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 w-full sm:w-auto text-xs rounded-lg"
                  onClick={() => setShowInvoiceDialog(true)}
                  disabled={saving}
                >
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  {t('hubspotAdmin.addInvoice')}
                </Button>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm text-gray-400">{t('hubspotAdmin.noInvoice')}</p>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs rounded-lg"
                  onClick={() => setShowInvoiceDialog(true)}
                >
                  <Link2 className="h-3.5 w-3.5 mr-1" />
                  {t('hubspotAdmin.linkInvoice')}
                </Button>
              </div>
            )}
          </div>
          )}

        </>
      )}

      {showContact && (
        <ContactAssignmentDialog
          project={projectForDialog}
          open={showContactDialog}
          onOpenChange={setShowContactDialog}
          onSuccess={loadLinked}
        />
      )}

      <InvoiceLinkDialog
        open={showInvoiceDialog}
        onOpenChange={setShowInvoiceDialog}
        contactId={linked?.hubspot_contact_id}
        onSelect={handleSelectInvoice}
        saving={saving}
        linkedInvoiceIds={invoiceRows.map((r) => String(r.hubspot_invoice_id))}
      />

      <DealLinkDialog
        open={showDealDialog}
        onOpenChange={setShowDealDialog}
        contactId={linked?.hubspot_contact_id}
        onSelect={handleSelectDeal}
        saving={saving}
      />

      <QuoteLinkDialog
        open={showQuoteDialog}
        onOpenChange={setShowQuoteDialog}
        contactId={linked?.hubspot_contact_id}
        dealId={linked?.hubspot_deal_id}
        onSelect={handleSelectQuote}
        saving={saving}
      />

      <CalendarLinkDialog
        open={showCalendarDialog}
        onOpenChange={setShowCalendarDialog}
        clientEmail={contactEmail}
        onSelect={handleSelectCalendarEvent}
        saving={saving}
      />
    </div>
  );
};

const InvoiceLinkDialog = ({
  open,
  onOpenChange,
  contactId,
  onSelect,
  saving,
  linkedInvoiceIds = [],
}) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchingNumber, setSearchingNumber] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [missingScopes, setMissingScopes] = useState(null);
  const [manualId, setManualId] = useState('');
  const [manualNumber, setManualNumber] = useState('');
  const [numberQuery, setNumberQuery] = useState('');

  const fetchAssociatedInvoices = useCallback(async () => {
    if (!contactId) return;
    setLoading(true);
    setSearchError(null);
    setMissingScopes(null);
    setInvoices([]);
    try {
      let invoiceIds = [];
      let sawMissingScopes = null;

      const assocPaths = [
        `/crm/v4/objects/contacts/${contactId}/associations/${INVOICE_OBJECT_TYPE}`,
        `/crm/v4/objects/contacts/${contactId}/associations/invoices`,
      ];

      for (const assocPath of assocPaths) {
        if (invoiceIds.length) break;
        try {
          const assoc = await invokeHubSpotProxy(assocPath);
          const results = Array.isArray(assoc?.results) ? assoc.results : [];
          invoiceIds = results
            .map((r) => String(r.toObjectId || r.id || r.to?.id || ''))
            .filter(Boolean);
        } catch (assocErr) {
          if (assocErr instanceof HubSpotMissingScopesError) {
            sawMissingScopes = assocErr.requiredGranularScopes;
          } else {
            console.warn('[InvoiceLink] associations failed:', assocPath, assocErr?.message);
          }
        }
      }

      if (!invoiceIds.length && !sawMissingScopes) {
        const searchBody = {
          filterGroups: [
            {
              filters: [
                {
                  propertyName: 'associations.contact',
                  operator: 'EQ',
                  value: String(contactId),
                },
              ],
            },
          ],
          properties: INVOICE_PROPERTIES,
          limit: 50,
        };
        try {
          const search = await invokeHubSpotProxy(
            '/crm/v3/objects/invoices/search',
            'POST',
            searchBody
          );
          const results = Array.isArray(search?.results) ? search.results : [];
          setInvoices(results.map(normalizeInvoice).filter(Boolean));
          return;
        } catch (searchErr) {
          if (searchErr instanceof HubSpotMissingScopesError) {
            sawMissingScopes = searchErr.requiredGranularScopes;
          } else {
            throw searchErr;
          }
        }
      }

      if (sawMissingScopes && !invoiceIds.length) {
        setMissingScopes(sawMissingScopes);
        setSearchError(t('hubspotAdmin.missingScopesShort'));
        setInvoices([]);
        return;
      }

      if (!invoiceIds.length) {
        setInvoices([]);
        return;
      }

      try {
        const batch = await invokeHubSpotProxy('/crm/v3/objects/invoices/batch/read', 'POST', {
          properties: INVOICE_PROPERTIES,
          inputs: invoiceIds.slice(0, 50).map((id) => ({ id })),
        });
        const results = Array.isArray(batch?.results) ? batch.results : [];
        setInvoices(results.map(normalizeInvoice).filter(Boolean));
      } catch (batchErr) {
        if (batchErr instanceof HubSpotMissingScopesError) {
          setMissingScopes(batchErr.requiredGranularScopes);
          setSearchError(t('hubspotAdmin.missingScopesShort'));
          setInvoices([]);
          return;
        }
        throw batchErr;
      }
    } catch (err) {
      console.warn('[InvoiceLink] invoice fetch failed:', err?.message || err);
      if (err instanceof HubSpotMissingScopesError) {
        setMissingScopes(err.requiredGranularScopes);
        setSearchError(t('hubspotAdmin.missingScopesShort'));
        setInvoices([]);
        // Calm inline panel only — no destructive toast on open
        return;
      }
      setSearchError(err?.message || t('hubspotAdmin.invoiceSearchFailed'));
      setInvoices([]);
      toast({
        variant: 'destructive',
        title: t('hubspotAdmin.invoiceSearchFailedTitle'),
        description: t('hubspotAdmin.invoiceSearchFailedDesc'),
      });
    } finally {
      setLoading(false);
    }
  }, [contactId, t, toast]);

  const searchByInvoiceNumber = useCallback(async () => {
    const q = numberQuery.trim();
    if (!q) return;
    setSearchingNumber(true);
    setSearchError(null);
    try {
      const searchBody = {
        filterGroups: [
          {
            filters: [
              {
                propertyName: 'hs_number',
                operator: 'EQ',
                value: q,
              },
            ],
          },
          {
            filters: [
              {
                propertyName: 'hs_number',
                operator: 'CONTAINS_TOKEN',
                value: q,
              },
            ],
          },
        ],
        properties: INVOICE_PROPERTIES,
        limit: 25,
      };
      const search = await invokeHubSpotProxy(
        '/crm/v3/objects/invoices/search',
        'POST',
        searchBody
      );
      const results = Array.isArray(search?.results) ? search.results : [];
      const normalized = results.map(normalizeInvoice).filter(Boolean);
      setInvoices(normalized);
      setMissingScopes(null);
      if (!normalized.length) {
        setSearchError(t('hubspotAdmin.noInvoicesFound'));
      }
    } catch (err) {
      console.warn('[InvoiceLink] number search failed:', err?.message || err);
      if (err instanceof HubSpotMissingScopesError) {
        setMissingScopes(err.requiredGranularScopes);
        setSearchError(t('hubspotAdmin.missingScopesShort'));
        setInvoices([]);
        return;
      }
      setSearchError(err?.message || t('hubspotAdmin.invoiceSearchFailed'));
      toast({
        variant: 'destructive',
        title: t('hubspotAdmin.invoiceSearchFailedTitle'),
        description: err?.message || t('hubspotAdmin.invoiceSearchFailedDesc'),
      });
    } finally {
      setSearchingNumber(false);
    }
  }, [numberQuery, t, toast]);

  useEffect(() => {
    if (open) {
      setManualId('');
      setManualNumber('');
      setNumberQuery('');
      setMissingScopes(null);
      setSearchError(null);
      setInvoices([]);
      if (contactId) {
        fetchAssociatedInvoices();
      }
    }
  }, [open, contactId, fetchAssociatedInvoices]);

  const handleManualSave = async () => {
    const id = manualId.trim();
    if (!id) return;
    let amount = null;
    let currency = 'EUR';
    let status = null;
    let invoiceDate = null;
    let number = manualNumber.trim() || id;
    try {
      const inv = await fetchHubSpotInvoiceById(id);
      if (inv) {
        amount = inv.amountHt;
        currency = inv.currency || 'EUR';
        status = inv.status || null;
        invoiceDate = inv.invoiceDate || null;
        if (!manualNumber.trim() && inv.number) number = inv.number;
      }
    } catch (err) {
      console.warn('[InvoiceLink] manual id HT fetch failed:', err?.message || err);
    }
    onSelect({
      id,
      number,
      amount,
      currency,
      status,
      invoiceDate,
    });
  };

  const scopesToShow = missingScopes?.length ? missingScopes : INVOICE_READ_SCOPES;
  const linkedSet = new Set((linkedInvoiceIds || []).map(String));
  const manualAlreadyLinked = linkedSet.has(manualId.trim());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-orange-500" />
            {t('hubspotAdmin.linkInvoiceTitle')}
          </DialogTitle>
          <DialogDescription>{t('hubspotAdmin.linkInvoiceDesc')}</DialogDescription>
        </DialogHeader>

        {missingScopes && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 px-3 py-3 text-sm text-amber-900 dark:text-amber-100 space-y-2">
            <p className="font-medium">{t('hubspotAdmin.missingScopesTitle')}</p>
            <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200/90">
              {t('hubspotAdmin.missingScopesBody')}
            </p>
            <ul className="text-xs font-mono list-disc pl-4 space-y-0.5 text-amber-900 dark:text-amber-100">
              {scopesToShow.map((scope) => (
                <li key={scope}>{scope}</li>
              ))}
            </ul>
            <p className="text-xs text-amber-700 dark:text-amber-300/80">
              {t('hubspotAdmin.missingScopesHint')}
            </p>
          </div>
        )}

        <div className="border rounded-xl p-3 space-y-2 bg-gray-50/80 dark:bg-gray-900/40">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
            {t('hubspotAdmin.searchByInvoiceNumber')}
          </p>
          <div className="flex gap-2">
            <Input
              value={numberQuery}
              onChange={(e) => setNumberQuery(e.target.value)}
              placeholder={t('hubspotAdmin.searchByInvoiceNumberPlaceholder')}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  searchByInvoiceNumber();
                }
              }}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={searchByInvoiceNumber}
              disabled={!numberQuery.trim() || searchingNumber || saving}
            >
              {searchingNumber ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                t('hubspotAdmin.searchInvoiceButton')
              )}
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto space-y-2 min-h-[140px] p-1">
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : invoices.length > 0 ? (
            invoices.map((inv) => {
              const alreadyLinked = linkedSet.has(String(inv.id));
              return (
              <Button variant="plain" size="auto"
                key={inv.id}
                type="button"
                onClick={() => onSelect(inv)}
                disabled={saving || alreadyLinked}
                className="w-full text-left p-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-orange-300 dark:hover:border-orange-700 transition-colors disabled:opacity-60 disabled:hover:border-gray-200"
              >
                <p className="font-semibold text-sm text-gray-900 dark:text-gray-100 flex items-center justify-between gap-2">
                  <span className="truncate">{inv.number || inv.id}</span>
                  {alreadyLinked && (
                    <span className="shrink-0 text-[10px] font-medium uppercase tracking-wide rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 px-2 py-0.5">
                      {t('hubspotAdmin.invoiceAlreadyLinked')}
                    </span>
                  )}
                </p>
                <p className="text-xs text-gray-500 mt-1 flex flex-wrap gap-x-3">
                  {inv.amount != null && (
                    <span>
                      {formatMoney(inv.amount, inv.currency, 'fr-BE')}{' '}
                      {t('hubspotAdmin.amountHtSuffix')}
                    </span>
                  )}
                  {inv.amount == null && inv.amountTtc != null && (
                    <span className="text-amber-600">
                      {formatMoney(inv.amountTtc, inv.currency, 'fr-BE')}{' '}
                      {t('hubspotAdmin.amountTtcOnlyWarning')}
                    </span>
                  )}
                  {inv.invoiceDate && <span>{formatInvoiceDate(inv.invoiceDate, 'fr-BE')}</span>}
                  {inv.status && <span className="capitalize">{inv.status}</span>}
                  <span className="font-mono text-gray-400">#{inv.id}</span>
                </p>
              </Button>
              );
            })
          ) : (
            <div className="text-center py-6 text-sm text-gray-500 space-y-1">
              {!missingScopes && (
                <p>
                  {searchError
                    ? searchError
                    : contactId
                      ? t('hubspotAdmin.noInvoicesFound')
                      : t('hubspotAdmin.pasteInvoiceHint')}
                </p>
              )}
              <p className="text-xs text-gray-400">{t('hubspotAdmin.pasteInvoiceHint')}</p>
            </div>
          )}
        </div>

        <div className="border-t pt-4 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">
            {t('hubspotAdmin.manualInvoice')}
          </p>
          <div className="space-y-2">
            <div>
              <Label htmlFor="hs-invoice-id">{t('hubspotAdmin.invoiceId')}</Label>
              <Input
                id="hs-invoice-id"
                value={manualId}
                onChange={(e) => setManualId(e.target.value)}
                placeholder="1234567890"
                className="mt-1"
              />
            </div>
            <div>
              <Label htmlFor="hs-invoice-number">{t('hubspotAdmin.invoiceNumberOptional')}</Label>
              <Input
                id="hs-invoice-number"
                value={manualNumber}
                onChange={(e) => setManualNumber(e.target.value)}
                placeholder="INV-2026-001"
                className="mt-1"
              />
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={handleManualSave}
            disabled={!manualId.trim() || saving || manualAlreadyLinked}
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {t('hubspotAdmin.saveInvoice')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const DealLinkDialog = ({ open, onOpenChange, contactId, onSelect, saving }) => {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [deals, setDeals] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [missingScopes, setMissingScopes] = useState(null);
  const locale = (i18n.resolvedLanguage || i18n.language || 'fr').slice(0, 2);
  const moneyLocale = locale === 'nl' ? 'nl-BE' : locale === 'en' ? 'en-GB' : 'fr-BE';

  const loadDeals = useCallback(async () => {
    if (!contactId) return;
    setLoading(true);
    setSearchError(null);
    setMissingScopes(null);
    setDeals([]);
    try {
      const { deals: list, missingScopes: scopes } = await fetchHubSpotContactDeals(contactId);
      if (scopes?.length) {
        setMissingScopes(scopes);
        setSearchError(t('hubspotAdmin.dealMissingScopesShort'));
        setDeals([]);
        return;
      }
      setDeals(list || []);
      if (!(list || []).length) {
        setSearchError(t('hubspotAdmin.noDealsFound'));
      }
    } catch (err) {
      console.warn('[DealLink] fetch failed:', err?.message || err);
      setSearchError(err?.message || t('hubspotAdmin.dealSearchFailed'));
      toast({
        variant: 'destructive',
        title: t('hubspotAdmin.dealSearchFailedTitle'),
        description: err?.message || t('hubspotAdmin.dealSearchFailedDesc'),
      });
    } finally {
      setLoading(false);
    }
  }, [contactId, t, toast]);

  useEffect(() => {
    if (open) {
      setMissingScopes(null);
      setSearchError(null);
      setDeals([]);
      if (contactId) loadDeals();
    }
  }, [open, contactId, loadDeals]);

  const scopesToShow = missingScopes?.length ? missingScopes : HUBSPOT_DEAL_READ_SCOPES;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Briefcase className="h-5 w-5 text-orange-500" />
            {t('hubspotAdmin.linkDealTitle')}
          </DialogTitle>
          <DialogDescription>{t('hubspotAdmin.linkDealDesc')}</DialogDescription>
        </DialogHeader>

        {missingScopes && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 px-3 py-3 text-sm text-amber-900 dark:text-amber-100 space-y-2">
            <p className="font-medium">{t('hubspotAdmin.missingScopesTitle')}</p>
            <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200/90">
              {t('hubspotAdmin.dealMissingScopesBody')}
            </p>
            <ul className="text-xs font-mono list-disc pl-4 space-y-0.5 text-amber-900 dark:text-amber-100">
              {scopesToShow.map((scope) => (
                <li key={scope}>{scope}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-2 min-h-[140px] p-1">
          {!contactId ? (
            <p className="text-center py-6 text-sm text-gray-500">
              {t('hubspotAdmin.needContactFirst')}
            </p>
          ) : loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : deals.length > 0 ? (
            deals.map((deal) => (
              <Button variant="plain" size="auto"
                key={deal.id}
                type="button"
                onClick={() => onSelect(deal)}
                disabled={saving}
                className="w-full text-left p-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
              >
                <p className="font-semibold text-sm text-gray-900 dark:text-gray-100">
                  {deal.name || deal.id}
                </p>
                <p className="text-xs text-gray-500 mt-1 flex flex-wrap gap-x-3">
                  {deal.amount != null && (
                    <span>{formatMoney(deal.amount, 'EUR', moneyLocale)}</span>
                  )}
                  {deal.surfaceM2 != null && (
                    <span>{Number(deal.surfaceM2).toLocaleString('fr-BE')} m²</span>
                  )}
                  {deal.typeOfServiceLabels?.length > 0 && (
                    <span>
                      {formatHubSpotTypeOfServiceShort(deal.typeOfServiceLabels).join(', ')}
                    </span>
                  )}
                  {deal.stage && <span className="capitalize">{deal.stage}</span>}
                  {deal.closedate && (
                    <span>{String(deal.closedate).slice(0, 10)}</span>
                  )}
                  <span className="font-mono text-gray-400">#{deal.id}</span>
                </p>
              </Button>
            ))
          ) : (
            !missingScopes && (
              <div className="text-center py-6 text-sm text-gray-500">
                <p>{searchError || t('hubspotAdmin.noDealsFound')}</p>
              </div>
            )
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const QuoteLinkDialog = ({ open, onOpenChange, contactId, dealId, onSelect, saving }) => {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [quotes, setQuotes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [missingScopes, setMissingScopes] = useState(null);
  const locale = (i18n.resolvedLanguage || i18n.language || 'fr').slice(0, 2);
  const moneyLocale = locale === 'nl' ? 'nl-BE' : locale === 'en' ? 'en-GB' : 'fr-BE';

  const loadQuotes = useCallback(async () => {
    if (!contactId && !dealId) return;
    setLoading(true);
    setSearchError(null);
    setMissingScopes(null);
    setQuotes([]);
    try {
      const { quotes: list, missingScopes: scopes } =
        await fetchHubSpotQuotesForContactOrDeal(contactId, { dealId });
      if (scopes?.length) {
        setMissingScopes(scopes);
        setSearchError(t('hubspotAdmin.quoteMissingScopesShort'));
        setQuotes([]);
        return;
      }
      setQuotes(list || []);
      if (!(list || []).length) {
        setSearchError(t('hubspotAdmin.noQuotesFound'));
      }
    } catch (err) {
      console.warn('[QuoteLink] fetch failed:', err?.message || err);
      if (err?.isMissingScopes || err?.category === 'MISSING_SCOPES') {
        setMissingScopes(err.requiredScopes?.length ? err.requiredScopes : HUBSPOT_QUOTE_READ_SCOPES);
        setSearchError(t('hubspotAdmin.quoteMissingScopesShort'));
        setQuotes([]);
        return;
      }
      setSearchError(err?.message || t('hubspotAdmin.quoteSearchFailed'));
      toast({
        variant: 'destructive',
        title: t('hubspotAdmin.quoteSearchFailedTitle'),
        description: err?.message || t('hubspotAdmin.quoteSearchFailedDesc'),
      });
    } finally {
      setLoading(false);
    }
  }, [contactId, dealId, t, toast]);

  useEffect(() => {
    if (open) {
      setMissingScopes(null);
      setSearchError(null);
      setQuotes([]);
      if (contactId || dealId) loadQuotes();
    }
  }, [open, contactId, dealId, loadQuotes]);

  const scopesToShow = missingScopes?.length
    ? missingScopes
    : [...HUBSPOT_QUOTE_READ_SCOPES, ...HUBSPOT_LINE_ITEM_READ_SCOPES];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-orange-500" />
            {t('hubspotAdmin.linkQuoteTitle')}
          </DialogTitle>
          <DialogDescription>{t('hubspotAdmin.linkQuoteDesc')}</DialogDescription>
        </DialogHeader>

        {missingScopes && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 px-3 py-3 text-sm text-amber-900 dark:text-amber-100 space-y-2">
            <p className="font-medium">{t('hubspotAdmin.missingScopesTitle')}</p>
            <p className="text-xs leading-relaxed text-amber-800 dark:text-amber-200/90">
              {t('hubspotAdmin.quoteMissingScopesBody')}
            </p>
            <ul className="text-xs font-mono list-disc pl-4 space-y-0.5 text-amber-900 dark:text-amber-100">
              {scopesToShow.map((scope) => (
                <li key={scope}>{scope}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-2 min-h-[140px] p-1">
          {!contactId && !dealId ? (
            <p className="text-center py-6 text-sm text-gray-500">
              {t('hubspotAdmin.needContactFirst')}
            </p>
          ) : loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : quotes.length > 0 ? (
            quotes.map((quote) => (
              <Button variant="plain" size="auto"
                key={quote.id}
                type="button"
                onClick={() => onSelect(quote)}
                disabled={saving}
                className="w-full text-left p-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
              >
                <p className="font-semibold text-sm text-gray-900 dark:text-gray-100">
                  {quote.title || quote.id}
                </p>
                <p className="text-xs text-gray-500 mt-1 flex flex-wrap gap-x-3">
                  {quote.amount != null && (
                    <span>{formatMoney(quote.amount, quote.currency || 'EUR', moneyLocale)}</span>
                  )}
                  {quote.status && <span className="capitalize">{quote.status}</span>}
                  {quote.number && <span>{quote.number}</span>}
                  <span className="font-mono text-gray-400">#{quote.id}</span>
                </p>
              </Button>
            ))
          ) : (
            !missingScopes && (
              <div className="text-center py-6 text-sm text-gray-500">
                <p>{searchError || t('hubspotAdmin.noQuotesFound')}</p>
              </div>
            )
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};


const CalendarLinkDialog = ({ open, onOpenChange, clientEmail, onSelect, saving }) => {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [query, setQuery] = useState('');
  const locale = (i18n.resolvedLanguage || i18n.language || 'fr').slice(0, 2);
  const dateLocale = locale === 'nl' ? 'nl-BE' : locale === 'en' ? 'en-GB' : 'fr-BE';

  const normalizedClientEmail = (clientEmail || '').trim();

  const loadEvents = useCallback(async () => {
    if (!normalizedClientEmail) return;
    setLoading(true);
    setSearchError(null);
    setEvents([]);
    try {
      // List upcoming window (~90d / max 50) then filter where client is invited.
      // Calendar API cannot filter by attendee natively — client-side filter is expected.
      const list = await listUpcomingGoogleCalendarEvents({
        maxResults: 50,
        calendarId: DEFAULT_GOOGLE_CALENDAR_ID,
        attendeeEmail: normalizedClientEmail,
      });
      setEvents(list || []);
      if (!(list || []).length) {
        setSearchError(
          t('googleCalendar.noEventsForClient', { email: normalizedClientEmail })
        );
      }
    } catch (err) {
      console.warn('[CalendarLink] fetch failed:', err?.message || err);
      setSearchError(err?.message || t('googleCalendar.searchFailed'));
      toast({
        variant: 'destructive',
        title: t('googleCalendar.searchFailedTitle'),
        description: err?.message || t('googleCalendar.searchFailedDesc'),
      });
    } finally {
      setLoading(false);
    }
  }, [normalizedClientEmail, t, toast]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSearchError(null);
      setEvents([]);
      if (normalizedClientEmail) {
        loadEvents();
      }
    }
  }, [open, normalizedClientEmail, loadEvents]);

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter((ev) => {
      const title = (ev.title || '').toLowerCase();
      const id = (ev.id || '').toLowerCase();
      const attendeeBlob = formatGoogleCalendarAttendees(ev.attendees)
        .join(' ')
        .toLowerCase();
      return title.includes(q) || id.includes(q) || attendeeBlob.includes(q);
    });
  }, [events, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Calendar className="h-5 w-5 text-orange-500" />
            {t('googleCalendar.linkTitle')}
          </DialogTitle>
          <DialogDescription>
            {normalizedClientEmail
              ? t('googleCalendar.linkDesc', { email: normalizedClientEmail })
              : t('hubspotAdmin.needContactFirst')}
          </DialogDescription>
        </DialogHeader>

        {!normalizedClientEmail ? (
          <p className="text-center py-6 text-sm text-gray-500">
            {t('hubspotAdmin.needContactFirst')}
          </p>
        ) : (
          <>
            <p className="text-xs text-gray-500">
              {t('googleCalendar.clientFilterHint', { email: normalizedClientEmail })}
            </p>
            <p className="text-xs text-gray-400">
              {t('googleCalendar.calendarIdHint', { id: DEFAULT_GOOGLE_CALENDAR_ID })}
            </p>

            <div className="flex gap-2">
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('googleCalendar.searchPlaceholder')}
                className="flex-1"
                disabled={loading || !events.length}
              />
            </div>

            <div className="flex-1 overflow-y-auto space-y-2 min-h-[140px] p-1">
              {loading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
                </div>
              ) : filteredEvents.length > 0 ? (
                filteredEvents.map((ev) => {
                  const startLabel = formatGoogleCalendarStart(ev.start, dateLocale);
                  const attendees = formatGoogleCalendarAttendees(ev.attendees);
                  const attendeeCount = attendees.length;
                  return (
                    <Button variant="plain" size="auto"
                      key={ev.id}
                      type="button"
                      onClick={() => onSelect(ev)}
                      disabled={saving}
                      className="w-full text-left p-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-orange-300 dark:hover:border-orange-700 transition-colors"
                    >
                      <p className="font-semibold text-sm text-gray-900 dark:text-gray-100">
                        {ev.title || ev.id}
                      </p>
                      <p className="text-xs text-gray-500 mt-1 flex flex-wrap gap-x-3">
                        {startLabel && <span>{startLabel}</span>}
                        {attendeeCount > 0 && (
                          <span>
                            {t('googleCalendar.attendeeCount', { count: attendeeCount })}
                            {': '}
                            {attendees.slice(0, 4).join(', ')}
                            {attendeeCount > 4 ? '…' : ''}
                          </span>
                        )}
                      </p>
                    </Button>
                  );
                })
              ) : (
                <div className="text-center py-6 text-sm text-gray-500">
                  <p>
                    {query.trim()
                      ? t('googleCalendar.noEventsMatchFilter')
                      : searchError ||
                        t('googleCalendar.noEventsForClient', {
                          email: normalizedClientEmail,
                        })}
                  </p>
                </div>
              )}
            </div>
          </>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ProjectHubSpotAdminPanel;
