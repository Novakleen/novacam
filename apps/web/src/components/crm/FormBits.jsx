import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

const ALL = '__all';
const NONE = '__none';

/** Sélecteur de liste fermée ; `allLabel` ajoute une option « tous » (filtres), `noneLabel` une option vide. */
export const ListSelect = ({ id, value, options, onChange, allLabel, noneLabel, placeholder = 'Choisir', className, ariaLabel }) => {
  const special = allLabel ? ALL : noneLabel ? NONE : null;
  return (
    <Select value={value || special || undefined} onValueChange={(v) => onChange(v === ALL || v === NONE ? '' : v)}>
      <SelectTrigger id={id} className={className} aria-label={ariaLabel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {allLabel && <SelectItem value={ALL}>{allLabel}</SelectItem>}
        {noneLabel && <SelectItem value={NONE}>{noneLabel}</SelectItem>}
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
};

export const FormField = ({ id, label, required, error, children, className }) => (
  <div className={`space-y-1.5 ${className || ''}`}>
    <Label htmlFor={id} className="text-xs font-medium text-muted-foreground">
      {label}{required && <span className="text-destructive"> *</span>}
    </Label>
    {children}
    {error && <p className="text-xs text-destructive">{error}</p>}
  </div>
);

export const TextField = ({ id, label, value, onChange, required, error, className, ...rest }) => (
  <FormField id={id} label={label} required={required} error={error} className={className}>
    <Input id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />
  </FormField>
);
