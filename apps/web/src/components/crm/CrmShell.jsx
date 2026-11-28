import React, { useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet';
import { NavLink, useNavigate } from 'react-router-dom';
import { Building2, FileText, Search, User } from 'lucide-react';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { useCrm } from '@/components/crm/CrmContext';
import { Input } from '@/components/ui/input';
import { contactDisplayName } from '@/lib/crm/contacts';

const GlobalSearch = () => {
  const { records, path } = useCrm();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [open, setOpen] = useState(false);
  const box = useRef(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setResults(null);
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      records.globalSearch(q).then((r) => !cancelled && setResults(r)).catch(() => !cancelled && setResults(null));
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, records]);

  useEffect(() => {
    const close = (event) => box.current && !box.current.contains(event.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const go = (to) => {
    setOpen(false);
    setQ('');
    navigate(to);
  };
  const empty = results && !results.contacts.length && !results.companies.length && !results.quotes.length;

  return (
    <div ref={box} className="relative w-full max-w-sm">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        aria-label="Recherche globale"
        className="pl-9"
        placeholder="Nom, e-mail, téléphone, adresse, n° de devis"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQ(event.target.value);
          setOpen(true);
        }}
      />
      {open && results && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover p-1 text-sm shadow-md">
          {empty && <p className="px-3 py-2 text-muted-foreground">Aucun résultat</p>}
          {results.contacts.map((c) => (
            <button key={c.id} type="button" className="flex w-full items-center gap-2 rounded px-3 py-2 text-left hover:bg-accent" onClick={() => go(path(`/contacts/${c.id}`))}>
              <User className="h-4 w-4 text-muted-foreground" /> {contactDisplayName(c)}
              <span className="ml-auto truncate text-xs text-muted-foreground">{c.email || c.city}</span>
            </button>
          ))}
          {results.companies.map((c) => (
            <button key={c.id} type="button" className="flex w-full items-center gap-2 rounded px-3 py-2 text-left hover:bg-accent" onClick={() => go(path(`/entreprises/${c.id}`))}>
              <Building2 className="h-4 w-4 text-muted-foreground" /> {c.name}
              <span className="ml-auto text-xs text-muted-foreground">{c.city}</span>
            </button>
          ))}
          {results.quotes.map((x) => (
            <button key={x.id} type="button" className="flex w-full items-center gap-2 rounded px-3 py-2 text-left hover:bg-accent"
              onClick={() => go(path(`/devis/${x.id}`))}>
              <FileText className="h-4 w-4 text-muted-foreground" /> {x.number}
              <span className="ml-auto truncate text-xs text-muted-foreground">{x.title}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const tabClass = ({ isActive }) => `rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap ${
  isActive ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
}`;

/** Cadre commun des écrans CRM : sous-navigation, recherche globale, titre. */
const CrmShell = ({ title, breadcrumb, actions, children }) => {
  const { path, isAdmin, loading, error } = useCrm();
  return (
    <DashboardLayout>
      <Helmet><title>{`${title} | CRM Novacam`}</title></Helmet>
      <div className="mx-auto max-w-7xl space-y-4 p-4 md:p-6">
        <div className="flex flex-wrap items-center gap-3 border-b pb-3">
          <nav className="flex flex-wrap gap-1" aria-label="CRM">
            <NavLink to={path('/contacts')} className={tabClass}>Contacts</NavLink>
            <NavLink to={path('/entreprises')} className={tabClass}>Entreprises</NavLink>
            <NavLink to={path('/transactions')} className={tabClass}>Transactions</NavLink>
            <NavLink to={path('/devis')} className={tabClass}>Devis</NavLink>
            <NavLink to={path('/relances')} className={tabClass}>Relances</NavLink>
            <NavLink to={path('/tableau-de-bord')} className={tabClass}>Tableau de bord</NavLink>
            <NavLink to={path('/modeles')} className={tabClass}>Modèles</NavLink>
            {isAdmin && <NavLink to={path('/parametres')} className={tabClass}>Paramètres</NavLink>}
          </nav>
          <div className="ml-auto w-full max-w-sm"><GlobalSearch /></div>
        </div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            {breadcrumb && <p className="text-xs text-muted-foreground">{breadcrumb}</p>}
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
        {error && <p className="text-sm text-destructive">Impossible de charger le CRM.</p>}
        {loading ? <p className="text-sm text-muted-foreground">Chargement…</p> : children}
      </div>
    </DashboardLayout>
  );
};

export default CrmShell;
