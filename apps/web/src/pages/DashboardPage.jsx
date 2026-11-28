import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import {
  Plus,
  Search,
  FilterX,
  Loader2,
  Archive,
  RefreshCw,
  LayoutList,
} from 'lucide-react';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { supabase } from '@/lib/customSupabaseClient';
import { useToast } from '@/components/ui/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import DashboardLayout from '@/components/layout/DashboardLayout';
import ProjectListRow from '@/components/projects/ProjectListRow';
import CreateProjectDialog from '@/components/projects/CreateProjectDialog';
import EditProjectDialog from '@/components/projects/EditProjectDialog';
import ArchivedProjectsSection from '@/components/projects/ArchivedProjectsSection';
import * as ccApi from '@/lib/companycamService';
import { collectVisibleCompanyCamProjects } from '@/lib/companycamProjects';
import {
  filterDashboardProjects,
  resetDashboardFilters,
} from '@/lib/dashboardProjectFilters';
import { enrichEntry } from '@/lib/timeTracking';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'dashboardFilters_v2';
const CC_PAGE_SIZE = 25;

const normalizeCcList = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.projects)) return payload.projects;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
};

const extractCcPhotoUrl = (photo) => {
  if (!photo) return null;
  if (typeof photo.uri === 'string') return photo.uri;
  if (Array.isArray(photo.uris) && photo.uris.length) {
    const preferred =
      photo.uris.find((u) => u.type === 'thumbnail' || u.type === 'web') || photo.uris[0];
    return preferred?.url || preferred?.uri || null;
  }
  return photo.url || photo.thumbnail_url || photo.file_url || null;
};

const extractFeatureImage = (project) => {
  const fi = project.feature_image || project.featured_image;
  if (!fi) return null;
  if (typeof fi === 'string') return fi;
  if (Array.isArray(fi)) return extractCcPhotoUrl(fi[0]) || fi[0]?.url;
  return extractCcPhotoUrl(fi) || fi.url || null;
};

const DashboardPage = ({ preview = null }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { toast } = useToast();
  const { t } = useTranslation();

  const savedFilters = (() => {
    if (preview) return {};
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    } catch {
      return {};
    }
  })();

  const [novacamProjects, setNovacamProjects] = useState(preview?.novacamProjects || []);
  const [ccProjects, setCcProjects] = useState(preview?.ccProjects || []);
  const [availableTags, setAvailableTags] = useState(preview?.tags || []);
  const [loading, setLoading] = useState(!preview);
  const [ccLoading, setCcLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [ccNextPage, setCcNextPage] = useState(1);
  const [ccHasMore, setCcHasMore] = useState(!preview);
  const [marginByProject, setMarginByProject] = useState({});
  const [marginByCc, setMarginByCc] = useState({});

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState(preview?.sourceFilter || savedFilters.sourceFilter || 'all');
  const [selectedTags, setSelectedTags] = useState(savedFilters.selectedTags || []);
  const [withMargin, setWithMargin] = useState(preview?.withMargin ?? Boolean(savedFilters.withMargin));
  const [mainViewTab, setMainViewTab] = useState(preview?.tab || 'active');

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingProject, setEditingProject] = useState(null);

  const statsRef = useRef({ timeByProject: {}, timeByCc: {}, sprayByProject: {}, sprayByCc: {} });
  const searchTimer = useRef(null);
  const debouncedSearchRef = useRef('');

  useEffect(() => {
    if (preview) return;
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ sourceFilter, selectedTags, withMargin })
    );
  }, [preview, sourceFilter, selectedTags, withMargin]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      const q = searchQuery.trim();
      debouncedSearchRef.current = q;
      setDebouncedSearch(q);
    }, 350);
    return () => clearTimeout(searchTimer.current);
  }, [searchQuery]);

  const loadTrackerStats = useCallback(async () => {
    // Parallel: time + spray + margins (avoid waterfall)
    const [timeRes, sprayRes, marginsRes] = await Promise.all([
      supabase
        .from('time_entries')
        .select('project_id, companycam_project_id, start_time, end_time, break_minutes'),
      supabase
        .from('spray_entries')
        .select('project_id, companycam_project_id, product_quantity, surface_m2, spray_hours'),
      supabase
        .from('margin_dossiers')
        .select('project_id, companycam_project_id, ma, mb, ma_pct, generated_at'),
    ]);

    const timeByProject = {};
    const timeByCc = {};
    (timeRes.data || []).forEach((row) => {
      const enriched = enrichEntry(row);
      const h = enriched._hoursWorked || 0;
      if (row.project_id) {
        timeByProject[row.project_id] = (timeByProject[row.project_id] || 0) + h;
      }
      if (row.companycam_project_id) {
        const key = String(row.companycam_project_id);
        timeByCc[key] = (timeByCc[key] || 0) + h;
      }
    });

    const sprayByProject = {};
    const sprayByCc = {};
    const sprayHoursByProject = {};
    const sprayHoursByCc = {};
    (sprayRes.data || []).forEach((row) => {
      const qty = Number(row.product_quantity) || 0;
      const m2 = Number(row.surface_m2) || 0;
      const sprayH = Number(row.spray_hours) || 0;
      if (row.project_id) {
        const cur = sprayByProject[row.project_id] || { product_qty: 0, surface_m2: 0 };
        cur.product_qty += qty;
        cur.surface_m2 += m2;
        sprayByProject[row.project_id] = cur;
        sprayHoursByProject[row.project_id] =
          (sprayHoursByProject[row.project_id] || 0) + sprayH;
      }
      if (row.companycam_project_id) {
        const key = String(row.companycam_project_id);
        const cur = sprayByCc[key] || { product_qty: 0, surface_m2: 0 };
        cur.product_qty += qty;
        cur.surface_m2 += m2;
        sprayByCc[key] = cur;
        sprayHoursByCc[key] = (sprayHoursByCc[key] || 0) + sprayH;
      }
    });

    const marginByProject = {};
    const marginByCc = {};
    if (marginsRes.error) {
      console.warn('margin snapshots load failed', marginsRes.error);
    } else {
      for (const row of marginsRes.data || []) {
        if (row.project_id) marginByProject[row.project_id] = row;
        if (row.companycam_project_id) marginByCc[String(row.companycam_project_id)] = row;
      }
    }

    statsRef.current = {
      timeByProject,
      timeByCc,
      sprayByProject,
      sprayByCc,
      sprayHoursByProject,
      sprayHoursByCc,
      marginByProject,
      marginByCc,
    };
    setMarginByProject(marginByProject);
    setMarginByCc(marginByCc);
    return statsRef.current;
  }, []);

  const enrichNovacam = useCallback((rows, stats) => {
    const s = stats || statsRef.current;
    return (rows || []).map((p) => {
      const media = [...(p.media || [])].sort(
        (a, b) => new Date(b.created_at) - new Date(a.created_at)
      );
      const photos = media.filter((m) => m.file_type !== 'video');
      const spray = { ...(s.sprayByProject[p.id] || { product_qty: 0, surface_m2: 0 }) };
      let hours = (s.timeByProject[p.id] || 0) + (s.sprayHoursByProject?.[p.id] || 0);
      if (p.companycam_project_id) {
        const cc = String(p.companycam_project_id);
        hours += (s.timeByCc[cc] || 0) + (s.sprayHoursByCc?.[cc] || 0);
        const sprayCc = s.sprayByCc[cc] || { product_qty: 0, surface_m2: 0 };
        spray.product_qty += sprayCc.product_qty;
        spray.surface_m2 += sprayCc.surface_m2;
      }
      const margin =
        s.marginByProject?.[p.id] ||
        (p.companycam_project_id
          ? s.marginByCc?.[String(p.companycam_project_id)]
          : null) ||
        null;
      return {
        ...p,
        source: 'novacam',
        list_key: `nova-${p.id}`,
        thumbnail_url: photos[0]?.file_url || media[0]?.file_url || null,
        recent_photos: photos.slice(0, 4).map((m) => ({
          id: m.id,
          url: m.file_url,
          file_url: m.file_url,
        })),
        stats: {
          photos: photos.length,
          hours,
          product_qty: spray.product_qty,
          surface_m2: spray.surface_m2,
          ma_pct: margin?.ma_pct ?? null,
          ma: margin?.ma ?? null,
        },
      };
    });
  }, []);

  const enrichCc = useCallback((rows, stats) => {
    const s = stats || statsRef.current;
    return (rows || []).map((p) => {
      const idStr = String(p.id);
      const spray = s.sprayByCc[idStr] || { product_qty: 0, surface_m2: 0 };
      const hours = (s.timeByCc[idStr] || 0) + (s.sprayHoursByCc?.[idStr] || 0);
      const margin = s.marginByCc?.[idStr] || null;
      const feature = extractFeatureImage(p);
      const photoCount = p.photo_count ?? p.photos_count ?? p.image_count ?? 0;
      const existingRecent = p.recent_photos || [];
      return {
        ...p,
        source: 'companycam',
        list_key: `cc-${p.id}`,
        updated_at:
          p.updated_at ||
          (p.last_activity_at
            ? new Date(p.last_activity_at * 1000).toISOString()
            : null) ||
          (p.created_at
            ? typeof p.created_at === 'number'
              ? new Date(p.created_at * 1000).toISOString()
              : p.created_at
            : null),
        thumbnail_url: feature || existingRecent[0]?.url || null,
        recent_photos: existingRecent,
        stats: {
          photos: photoCount || existingRecent.length,
          hours,
          product_qty: spray.product_qty,
          surface_m2: spray.surface_m2,
          ma_pct: margin?.ma_pct ?? null,
          ma: margin?.ma ?? null,
        },
      };
    });
  }, []);

  /** Hydrate CC photos + labels in one parallel pass (avoid photo→label waterfall). */
  const hydrateCcExtras = useCallback(async (projects) => {
    const slice = projects.slice(0, 25);
    const results = await Promise.all(
      slice.map(async (p) => {
        const needPhotos = !(p.recent_photos?.length);
        const existingTags = Array.isArray(p.tags) ? p.tags : [];
        const needLabels = existingTags.length === 0;
        if (!needPhotos && !needLabels) return p;

        const [photoRes, labelRes] = await Promise.all([
          needPhotos
            ? ccApi.listProjectPhotos(p.id, { per_page: 4, page: 1 }).catch(() => null)
            : Promise.resolve(null),
          needLabels
            ? ccApi.listProjectLabels(p.id, { per_page: 50, page: 1 }).catch(() => null)
            : Promise.resolve(null),
        ]);

        let next = p;
        if (photoRes?.success) {
          const photos = normalizeCcList(photoRes.data);
          const mapped = photos.slice(0, 4).map((ph) => ({
            id: ph.id,
            url: extractCcPhotoUrl(ph),
          }));
          next = {
            ...next,
            recent_photos: mapped,
            thumbnail_url: next.thumbnail_url || mapped[0]?.url || null,
            stats: {
              ...next.stats,
              photos: next.stats?.photos || photos.length || mapped.length,
            },
          };
        }
        if (labelRes?.success) {
          next = { ...next, tags: ccApi.normalizeCcTagNames(labelRes.data) };
        } else if (needLabels) {
          next = { ...next, tags: existingTags };
        }
        return next;
      })
    );
    const byId = Object.fromEntries(results.map((p) => [String(p.id), p]));
    return projects.map((p) => byId[String(p.id)] || p);
  }, []);

  const fetchNovacam = useCallback(async (stats) => {
    // Lean select: list UI only needs id/name/address/tags/media thumbs + contact names
    const { data, error: qErr } = await supabase
      .from('projects')
      .select(
        `
          id, name, address, full_address, updated_at, created_at, is_starred,
          companycam_project_id, hubspot_contact_id, is_archived,
          created_by_profile:profiles!created_by(full_name, initials),
          media(id, created_at, file_url, file_type),
          project_tags(tag_id, tags(name)),
          project_contacts(
            contact_id,
            contacts(id, first_name, last_name, hubspot_contact_id)
          )
        `
      )
      .eq('is_archived', false)
      .order('updated_at', { ascending: false });

    if (qErr) throw qErr;
    return enrichNovacam(data || [], stats);
  }, [enrichNovacam]);

  const fetchCcPage = useCallback(
    async (startPage, query, stats, append) => {
      // status=active still includes CompanyCam-archived projects (archived: true).
      const collected = await collectVisibleCompanyCamProjects({
        startPage,
        perPage: CC_PAGE_SIZE,
        targetCount: CC_PAGE_SIZE,
        fetchPage: async (page) => {
          const params = {
            page,
            per_page: CC_PAGE_SIZE,
            status: 'active',
          };
          if (query) params.query = query;
          const res = await ccApi.listProjects(params);
          if (!res.success) throw new Error(res.error || t('dashboard.ccLoadError'));
          return normalizeCcList(res.data);
        },
      });

      let list = enrichCc(collected.projects, stats);

      // Map linked Supabase projects (lean fields only)
      try {
        const ids = list.map((p) => String(p.id));
        if (ids.length) {
          const { data: linked } = await supabase
            .from('projects')
            .select('id, companycam_project_id, hubspot_contact_id')
            .in('companycam_project_id', ids);
          if (linked?.length) {
            const map = Object.fromEntries(
              linked.map((r) => [String(r.companycam_project_id), r])
            );
            list = list.map((p) => {
              const sb = map[String(p.id)];
              if (!sb) return p;
              const margin =
                statsRef.current?.marginByProject?.[sb.id] ||
                statsRef.current?.marginByCc?.[String(p.id)] ||
                null;
              return {
                ...p,
                supabase_id: sb.id,
                hubspot_contact_id: sb.hubspot_contact_id || p.hubspot_contact_id,
                stats: {
                  ...p.stats,
                  ma_pct: margin?.ma_pct ?? p.stats?.ma_pct ?? null,
                  ma: margin?.ma ?? p.stats?.ma ?? null,
                },
              };
            });
          }
        }
      } catch (e) {
        console.warn('CC→Supabase map failed', e);
      }

      // Paint list immediately — hydrate thumbs/labels in background (non-blocking)
      setCcHasMore(collected.nextPage != null);
      setCcNextPage(collected.nextPage);
      setCcProjects((prev) => {
        if (!append) return list;
        const seen = new Set(prev.map((p) => String(p.id)));
        return [...prev, ...list.filter((p) => !seen.has(String(p.id)))];
      });

      hydrateCcExtras(list).then((hydrated) => {
        setCcProjects((prev) => {
          const byId = Object.fromEntries(hydrated.map((p) => [String(p.id), p]));
          return prev.map((p) => byId[String(p.id)] || p);
        });
      });

      return list;
    },
    [enrichCc, hydrateCcExtras, t]
  );

  const fetchAll = useCallback(async () => {
    if (preview || !user) return;
    setLoading(true);
    setError(null);
    try {
      const stats = await loadTrackerStats();
      const tagsPromise = supabase.from('tags').select('*').order('name');

      const needNova = sourceFilter === 'all' || sourceFilter === 'novacam';
      const needCc = sourceFilter === 'all' || sourceFilter === 'companycam';

      const novaPromise = needNova ? fetchNovacam(stats) : Promise.resolve([]);
      const ccPromise = needCc
        ? fetchCcPage(1, debouncedSearchRef.current, stats, false)
        : Promise.resolve([]);

      const [nova, tagsRes] = await Promise.all([novaPromise, tagsPromise, ccPromise]);

      if (needNova) setNovacamProjects(nova);
      else setNovacamProjects([]);

      if (!needCc) {
        setCcProjects([]);
        setCcHasMore(false);
      }

      if (!tagsRes.error) setAvailableTags(tagsRes.data || []);
    } catch (err) {
      console.error(err);
      setError(err.message || t('dashboard.loadFailed'));
      toast({
        variant: 'destructive',
        title: t('common.error'),
        description: err.message || t('dashboard.loadErrorToast'),
      });
    } finally {
      setLoading(false);
    }
  }, [preview, user, sourceFilter, loadTrackerStats, fetchNovacam, fetchCcPage, toast, t]);

  // Initial + source filter changes
  useEffect(() => {
    if (preview) return;
    fetchAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, sourceFilter, preview]);

  // CompanyCam server-side search only (debounced). Initial load is fetchAll.
  const lastSearchRef = useRef(debouncedSearch);
  useEffect(() => {
    if (preview) return;
    if (lastSearchRef.current === debouncedSearch) return;
    lastSearchRef.current = debouncedSearch;
    if (sourceFilter === 'novacam') return;
    let cancelled = false;
    (async () => {
      setCcLoading(true);
      try {
        await fetchCcPage(1, debouncedSearch, statsRef.current, false);
      } catch (err) {
        if (!cancelled) {
          toast({
            variant: 'destructive',
            title: 'CompanyCam',
            description: err.message,
          });
        }
      } finally {
        if (!cancelled) setCcLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, fetchCcPage, toast, sourceFilter, preview]);

  const handleLoadMore = async () => {
    if (loadingMore || !ccHasMore || ccNextPage == null) return;
    if (sourceFilter === 'novacam') return;
    setLoadingMore(true);
    try {
      await fetchCcPage(ccNextPage, debouncedSearch, statsRef.current, true);
    } catch (err) {
      toast({ variant: 'destructive', title: t('common.error'), description: err.message });
    } finally {
      setLoadingMore(false);
    }
  };

  const handleTagToggle = (tagName) => {
    setSelectedTags((prev) =>
      prev.includes(tagName) ? prev.filter((t) => t !== tagName) : [...prev, tagName]
    );
  };

  const resetFilters = () => {
    const cleared = resetDashboardFilters();
    setSourceFilter(cleared.sourceFilter);
    setSelectedTags(cleared.selectedTags);
    setSearchQuery(cleared.searchQuery);
    setDebouncedSearch('');
    debouncedSearchRef.current = '';
    setWithMargin(cleared.withMargin);
    if (!preview) localStorage.removeItem(STORAGE_KEY);
  };

  const unifiedList = useMemo(() => {
    // Shadow Novacam rows (HubSpot/link stubs with companycam_project_id) are metadata only —
    // keep showing the real CompanyCam project with photos instead.
    let nova = novacamProjects.filter((p) => !p.companycam_project_id);
    let cc = [...ccProjects];

    let list = [];
    if (sourceFilter === 'novacam') list = nova;
    else if (sourceFilter === 'companycam') list = cc;
    else list = [...nova, ...cc];

    const q = debouncedSearch.toLowerCase();
    if (q) {
      list = list.filter((p) => {
        const name = (p.name || '').toLowerCase();
        const addr =
          typeof p.address === 'string'
            ? p.address.toLowerCase()
            : [
                p.address?.street_address_1,
                p.address?.city,
                p.full_address,
              ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();
        const tags =
          p.source === 'companycam'
            ? (p.tags || [])
                .map((t) => (typeof t === 'string' ? t : t.display_value || t.name || ''))
                .join(' ')
                .toLowerCase()
            : (p.project_tags || [])
                .map((pt) => pt.tags?.name || '')
                .join(' ')
                .toLowerCase();
        return name.includes(q) || addr.includes(q) || tags.includes(q);
      });
    }

    if (selectedTags.length > 0) {
      list = list.filter((p) => {
        const names =
          p.source === 'companycam'
            ? (p.tags || []).map((t) =>
                typeof t === 'string' ? t : t.display_value || t.name || ''
              )
            : (p.project_tags || []).map((pt) => pt.tags?.name).filter(Boolean);
        return selectedTags.every((t) => names.includes(t));
      });
    }

    list = filterDashboardProjects(list, {
      source: sourceFilter,
      tab: 'active',
      withMargin,
    });

    list.sort((a, b) => {
      const da = new Date(a.updated_at || a.created_at || 0).getTime();
      const db = new Date(b.updated_at || b.created_at || 0).getTime();
      return db - da;
    });

    return list;
  }, [
    novacamProjects,
    ccProjects,
    sourceFilter,
    debouncedSearch,
    selectedTags,
    withMargin,
  ]);

  const handleProjectClick = (project) => {
    // CompanyCam rows always open the CC detail route — never route via supabase_id
    // (HubSpot link stubs upsert empty Novacam projects with 0 photos).
    if (project.source === 'companycam') {
      navigate(`/project-cc/${project.id}`);
      return;
    }
    navigate(`/project/${project.id}`);
  };

  const sourceTabs = [
    { value: 'all', label: t('dashboard.sourceAll') },
    { value: 'novacam', label: t('dashboard.sourceNovacam') },
    { value: 'companycam', label: t('dashboard.sourceCompanyCam') },
  ];

  return (
    <DashboardLayout>
      <Helmet>
        <title>{t('dashboard.pageTitle')}</title>
        <meta name="description" content={t('dashboard.pageDesc')} />
      </Helmet>

      <Tabs value={mainViewTab} onValueChange={setMainViewTab} className="space-y-5">
        <div className="flex flex-col space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 justify-between items-start sm:items-center">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white hidden sm:block">
                {t('dashboard.title')}
              </h1>
              <TabsList className="bg-gray-100 dark:bg-gray-800 p-1 border border-gray-200 dark:border-gray-700 rounded-xl h-11 shadow-sm">
                <TabsTrigger value="active" className="rounded-lg px-4">
                  {t('dashboard.active')}
                </TabsTrigger>
                <TabsTrigger value="archived" className="rounded-lg px-4 gap-2">
                  <Archive className="h-3.5 w-3.5" /> {t('dashboard.archived')}
                </TabsTrigger>
              </TabsList>
            </div>

            <div className="flex w-full sm:w-auto gap-3">
              {mainViewTab === 'active' && (
                <div className="relative flex-1 sm:w-72">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 h-4 w-4" />
                  <Input
                    placeholder={t('dashboard.searchPlaceholder')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-10 h-11 bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 shadow-sm rounded-xl"
                  />
                </div>
              )}
              <Button
                type="button"
                variant="outline"
                size="icon"
                className="h-11 w-11 rounded-xl shrink-0"
                onClick={fetchAll}
                title={t('dashboard.refresh')}
              >
                <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              </Button>
              <Button
                onClick={() => setShowCreateDialog(true)}
                className="h-11 bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/20 rounded-xl px-4 shrink-0"
              >
                <Plus className="mr-2 h-5 w-5" />
                <span className="hidden sm:inline">{t('dashboard.create')}</span>
                <span className="sm:hidden">{t('dashboard.createNew')}</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
            <div className="inline-flex items-center gap-1 p-1 bg-gray-100 dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
              {sourceTabs.map((tab) => (
                <Button variant="plain" size="auto"
                  key={tab.value}
                  type="button"
                  onClick={() => setSourceFilter(tab.value)}
                  className={cn(
                    'px-4 h-9 rounded-lg text-sm font-medium transition-all',
                    sourceFilter === tab.value
                      ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-sm'
                      : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-200'
                  )}
                >
                  {tab.label}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
              {(selectedTags.length > 0 || sourceFilter !== 'all' || searchQuery || withMargin) && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetFilters}
                  className="h-8 px-2 text-red-500 hover:text-red-600 hover:bg-red-50 text-xs shrink-0"
                >
                  <FilterX className="mr-1 h-3 w-3" /> {t('dashboard.resetFilters')}
                </Button>
              )}
              <Button variant="plain" size="auto"
                type="button"
                onClick={() => setWithMargin((on) => !on)}
                aria-pressed={withMargin}
                className={cn(
                  'cursor-pointer px-3 py-1.5 rounded-full text-xs font-medium border transition-all whitespace-nowrap',
                  withMargin
                    ? 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-800'
                    : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700'
                )}
              >
                {t('dashboard.withMargin')}
              </Button>
              {mainViewTab === 'active' && availableTags.map((tag) => (
                <Button variant="plain" size="auto"
                  key={tag.id}
                  type="button"
                  onClick={() => handleTagToggle(tag.name)}
                  className={cn(
                    'cursor-pointer px-3 py-1.5 rounded-full text-xs font-medium border transition-all whitespace-nowrap',
                    selectedTags.includes(tag.name)
                      ? 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-800'
                      : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700'
                  )}
                >
                  {tag.name}
                </Button>
              ))}
            </div>
          </div>
        </div>

        <TabsContent value="active" className="mt-0 space-y-4">
          <div className="bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm overflow-hidden">
            {/* Header */}
            <div className="hidden lg:grid grid-cols-[minmax(0,1.6fr)_minmax(140px,0.7fr)_minmax(180px,0.9fr)_minmax(160px,0.8fr)] gap-6 px-4 py-3 border-b border-gray-100 dark:border-gray-800 text-xs font-semibold uppercase tracking-wide text-gray-500">
              <div className="flex items-center gap-2">
                <LayoutList className="h-3.5 w-3.5" /> {t('dashboard.colName')}
              </div>
              <div>{t('dashboard.colUpdated')}</div>
              <div>{t('dashboard.colStats')}</div>
              <div className="text-right">{t('dashboard.colRecentPhotos')}</div>
            </div>

            {loading && !unifiedList.length ? (
              <div className="flex flex-col items-center justify-center py-24 gap-3">
                <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
                <p className="text-sm text-gray-500">{t('dashboard.loading')}</p>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
                <FilterX className="h-8 w-8 text-red-500 mb-3" />
                <h3 className="text-lg font-semibold text-red-900 dark:text-red-200 mb-2">
                  {t('dashboard.loadFailed')}
                </h3>
                <p className="text-red-600 dark:text-red-300 max-w-sm mb-4">{error}</p>
                <Button onClick={fetchAll} variant="outline">
                  <RefreshCw className="mr-2 h-4 w-4" /> {t('dashboard.retry')}
                </Button>
              </div>
            ) : unifiedList.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 px-4 text-center">
                <div className="w-14 h-14 rounded-full bg-gray-100 dark:bg-gray-800 flex items-center justify-center mb-3">
                  <FilterX className="h-6 w-6 text-gray-400" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                  {t('dashboard.emptyTitle')}
                </h3>
                <p className="text-sm text-gray-500 max-w-sm mb-4">
                  {searchQuery || selectedTags.length || withMargin
                    ? t('dashboard.emptyFiltered')
                    : t('dashboard.emptyHint')}
                </p>
                {searchQuery || selectedTags.length || sourceFilter !== 'all' || withMargin ? (
                  <Button variant="outline" onClick={resetFilters}>
                    {t('dashboard.clearFilters')}
                  </Button>
                ) : (
                  <Button onClick={() => setShowCreateDialog(true)}>{t('dashboard.createProject')}</Button>
                )}
              </div>
            ) : (
              <div>
                {unifiedList.map((project) => (
                  <ProjectListRow
                    key={project.list_key}
                    project={project}
                    onClick={() => handleProjectClick(project)}
                  />
                ))}
              </div>
            )}
          </div>

          {!loading && sourceFilter !== 'novacam' && ccHasMore && (
            <div className="flex justify-center pt-2 pb-6">
              <Button
                variant="outline"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="rounded-xl h-11 px-6"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {t('common.loading')}
                  </>
                ) : (
                  t('dashboard.loadMoreCc')
                )}
              </Button>
            </div>
          )}
        </TabsContent>

        <TabsContent value="archived" className="mt-0">
          <ArchivedProjectsSection
            sourceFilter={sourceFilter}
            withMargin={withMargin}
            marginByProject={marginByProject}
            marginByCc={marginByCc}
            previewProjects={preview?.archivedProjects}
          />
        </TabsContent>
      </Tabs>

      <CreateProjectDialog
        open={showCreateDialog}
        onOpenChange={setShowCreateDialog}
        onSuccess={fetchAll}
      />

      {editingProject && (
        <EditProjectDialog
          project={editingProject}
          open={!!editingProject}
          onOpenChange={(open) => !open && setEditingProject(null)}
          onSuccess={fetchAll}
        />
      )}
    </DashboardLayout>
  );
};

export default DashboardPage;
