import React from 'react';
import { money } from '@/lib/crm/quotes';

/**
 * Devis imprimable A4 (écran 10) à partir d'un rendu (renderQuote) ou d'un instantané figé.
 * Les textes viennent tous du modèle ; seuls les intitulés de tableau sont propres à l'écran.
 */
const HEAD = {
  fr: { quote: 'Devis', line: 'Ligne', qty: 'Qté', pu: 'PU HTVA', total: 'Total HTVA', ht: 'HTVA', vat: 'TVA', ttc: 'TVAC', rec: 'Recommandée', m2: '/m²', page: 'Page', discount: 'remise', draft: 'BROUILLON', photo: 'photo' },
  nl: { quote: 'Offerte', line: 'Lijn', qty: 'Aantal', pu: 'EP excl. btw', total: 'Totaal excl. btw', ht: 'excl. btw', vat: 'btw', ttc: 'incl. btw', rec: 'Aanbevolen', m2: '/m²', page: 'Pagina', discount: 'korting', draft: 'ONTWERP', photo: 'foto' },
  en: { quote: 'Quote', line: 'Line', qty: 'Qty', pu: 'Unit price excl. VAT', total: 'Total excl. VAT', ht: 'excl. VAT', vat: 'VAT', ttc: 'incl. VAT', rec: 'Recommended', m2: '/m²', page: 'Page', discount: 'discount', draft: 'DRAFT', photo: 'photo' },
};

const block = (doc, key) => doc.blocks.find((b) => b.key === key);
const item = (doc, key, itemKey) => block(doc, key)?.items.find((i) => i.key === itemKey)?.text || '';
const has = (doc, key) => !!block(doc, key);

const Page = ({ children, logo, number, page, pages, lang, draft }) => (
  <section className="quote-page relative mx-auto flex min-h-[1123px] w-[794px] flex-col bg-white p-12 text-[13px] leading-snug text-slate-800 shadow print:shadow-none">
    {draft && (
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden" aria-hidden>
        <span className="rotate-[-30deg] text-[120px] font-black tracking-widest text-red-500/15">{HEAD[lang].draft}</span>
      </div>
    )}
    <header className="mb-6 flex items-center justify-between border-b pb-3">
      {logo ? <img src={logo} alt="Novakleen" className="h-7" /> : <span className="font-bold">NOVAKLEEN</span>}
      <span className="text-xs uppercase tracking-wide text-slate-500">{HEAD[lang].quote} {number}</span>
    </header>
    <div className="flex-1 space-y-4">{children}</div>
    <footer className="mt-6 flex justify-between border-t pt-2 text-xs text-slate-500">
      <span>Novakleen</span><span>{HEAD[lang].page} {page} / {pages}</span>
    </footer>
  </section>
);

const ValidityBox = ({ text }) => (text ? <div className="rounded bg-blue-700 px-4 py-2 font-semibold text-white">{text}</div> : null);

const QuoteDocument = ({ doc, number, logo }) => {
  const lang = doc.lang || 'fr';
  const h = HEAD[lang] || HEAD.fr;
  const formulas = doc.formulas || [];
  const measure = item(doc, 'measure', 'measure');
  const photos = item(doc, 'before_after', 'photos');
  const steps = ['step1', 'step2', 'step3', 'step4'].map((k) => item(doc, 'next_steps', k)).filter(Boolean);
  const included = formulas.find((f) => f.recommended) || formulas[0];
  const props = { logo, number, pages: 2, lang, draft: doc.draft };

  return (
    <div className="quote-print space-y-6">
      <Page {...props} page={1}>
        {has(doc, 'result') && (
          <div className="space-y-2" data-block="1">
            <h2 className="text-3xl font-black uppercase leading-tight">{item(doc, 'result', 'offer_name')}<br />{item(doc, 'result', 'promise')}</h2>
            <p>{item(doc, 'result', 'result_phrase')}</p>
            <ValidityBox text={item(doc, 'result', 'banner')} />
            <p className="text-xs text-slate-600">{item(doc, 'result', 'payment')}</p>
          </div>
        )}
        {(has(doc, 'measure') || has(doc, 'before_after')) && (
          <div className="grid grid-cols-3 gap-3" data-block="2-3">
            {has(doc, 'measure') && <div className="flex h-24 items-center justify-center rounded border border-dashed bg-slate-50 p-2 text-center text-xs text-slate-500">{measure}</div>}
            {has(doc, 'before_after') && [1, 2].map((n) => (
              <div key={n} className="flex h-24 items-center justify-center rounded border border-dashed bg-slate-50 text-xs text-slate-500">{photos} ({h.photo} {n})</div>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {has(doc, 'included') && (
            <div className="rounded border p-3" data-block="4">
              <p className="mb-1 font-semibold uppercase">{item(doc, 'included', 'title')}</p>
              <ol className="list-decimal space-y-0.5 pl-5">{(included?.lines || []).map((l, i) => <li key={i}>{l.label}</li>)}</ol>
            </div>
          )}
          {has(doc, 'guarantee') && (
            <div className="rounded border p-3" data-block="5">
              {block(doc, 'guarantee').items.map((i) => <p key={i.key} className={i.key === 'g24' ? 'font-semibold' : ''}>{i.text}</p>)}
            </div>
          )}
        </div>
        {has(doc, 'formulas') && (
          <div data-block="7">
            <p className="mb-1 font-semibold uppercase">{item(doc, 'formulas', 'title')}</p>
            <div className={`grid gap-3 ${formulas.length > 2 ? 'grid-cols-3' : formulas.length === 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {formulas.map((f, i) => (
                <div key={i} className={`rounded border p-3 ${f.recommended ? 'border-2 border-blue-700' : ''}`}>
                  <p className="text-xs uppercase text-slate-500">{f.name}{f.recommended ? ` · ${h.rec}` : ''}</p>
                  <p className="text-2xl font-bold">{money(f.totals.ht, lang)}</p>
                  <p className="text-xs text-slate-600">
                    {h.ht}{f.totals.per_m2 !== null ? ` · ${money(f.totals.per_m2, lang)}${h.m2}` : ''} · {h.vat} {money(f.totals.tva, lang)} · {h.ttc} {money(f.totals.ttc, lang)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
        {has(doc, 'bonus') && <div className="rounded border border-dashed p-2 text-sm" data-block="6">{item(doc, 'bonus', 'bonus')}</div>}
        <div className="grid grid-cols-[auto,1fr] items-center gap-3">
          {has(doc, 'validity') && <ValidityBox text={item(doc, 'validity', 'validity')} />}
          {has(doc, 'next_steps') && <p className="text-sm">{item(doc, 'next_steps', 'acceptance')}</p>}
        </div>
        {has(doc, 'next_steps') && <p className="text-xs text-slate-600" data-block="11">{steps.map((s, i) => `${i + 1}. ${s}`).join('  ·  ')}</p>}
      </Page>

      <Page {...props} page={2}>
        {has(doc, 'detail') && (
          <div data-block="12">
            <h3 className="mb-2 text-xl font-black uppercase">{item(doc, 'detail', 'title')}</h3>
            <table className="w-full text-xs">
              <thead className="bg-slate-100 text-left">
                <tr><th className="p-1.5">{h.line}</th><th className="p-1.5 text-right">{h.qty}</th><th className="p-1.5 text-right">{h.pu}</th><th className="p-1.5 text-right">{h.total}</th></tr>
              </thead>
              <tbody>
                {formulas.map((f, fi) => (
                  <React.Fragment key={fi}>
                    {f.lines.map((l, li) => (
                      <tr key={li} className="border-b">
                        <td className="p-1.5">{l.code ? `${l.code} · ` : ''}{l.label}{l.discount?.pct ? ` (${h.discount} ${l.discount.pct} %)` : ''}</td>
                        <td className="p-1.5 text-right">{l.qty}</td>
                        <td className="p-1.5 text-right">{l.unit_price !== null ? money(l.unit_price, lang) : '—'}</td>
                        <td className="p-1.5 text-right">{money(l.ht, lang)}</td>
                      </tr>
                    ))}
                    <tr className="border-b font-semibold"><td className="p-1.5" colSpan={3}>{f.name} · {h.ht}{f.discount?.pct ? ` (${h.discount} ${f.discount.pct} %)` : ''}</td><td className="p-1.5 text-right">{money(f.totals.ht, lang)}</td></tr>
                    <tr className="border-b"><td className="p-1.5" colSpan={3}>{h.vat} {doc.vars?.taux_tva}</td><td className="p-1.5 text-right">{money(f.totals.tva, lang)}</td></tr>
                    <tr className="border-b-2 font-semibold"><td className="p-1.5" colSpan={3}>{f.name} · {h.ttc}</td><td className="p-1.5 text-right">{money(f.totals.ttc, lang)}</td></tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {has(doc, 'conditions') && (
          <div className="space-y-1 text-xs" data-block="14">
            {block(doc, 'conditions').items.map((i) => <p key={i.key}>{i.key === 'payment' ? doc.vars?.['conditions.paiement'] : i.text}</p>)}
          </div>
        )}
        {has(doc, 'faq') && (
          <div className="space-y-2 text-xs" data-block="15">
            {block(doc, 'faq').items.map((i) => <div key={i.key}><p className="font-semibold">{i.title}</p><p>{i.text}</p></div>)}
          </div>
        )}
        {has(doc, 'proofs') && <div className="space-y-1 text-xs" data-block="9">{block(doc, 'proofs').items.map((i) => <p key={i.key}>{i.text}</p>)}</div>}
      </Page>
    </div>
  );
};

export default QuoteDocument;
