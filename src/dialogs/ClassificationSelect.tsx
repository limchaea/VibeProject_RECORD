import { useRef, useState } from 'react';
import { DropdownOverlay } from '../components/RecordSelect';

export function ClassificationSelect({ name, label, value, onChange, options, error }: {
    name: string; label: string; value: string; onChange: (value: string) => void;
    options: string[]; error?: string;
}) {
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [added, setAdded] = useState<string[]>([]);
    const [active, setActive] = useState(0);
    const input = useRef<HTMLInputElement>(null);
    const anchor = useRef<HTMLDivElement>(null);
    const normalize = (s: string) => s.trim().toLocaleLowerCase();
    const unique = [...new Map([...options, ...added, value].filter(s => s.trim())
        .map(s => [normalize(s), s.trim()] as const)).values()];
    const filtered = unique.filter(s => normalize(s).includes(normalize(query)));
    const canAdd = !!query.trim() && !unique.some(s => normalize(s) === normalize(query));
    const choices = ['', ...filtered, ...(canAdd ? [query.trim()] : [])];
    function choose(s: string) {
        if (canAdd && s === query.trim()) setAdded(old => [...old, s]);
        onChange(s);
        setOpen(false);
        setQuery('');
    }
    return (
        <div className='modalField classificationSelect' onBlur={e => {
            if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
        }}>
            <label htmlFor={`${name}-search`}>{label}</label>
            <input type='hidden' name={name} value={value} />
            <div className='classificationInput' ref={anchor}>
                <input id={`${name}-search`} ref={input} role='combobox' aria-expanded={open}
                    aria-controls={`${name}-options`} aria-autocomplete='list'
                    aria-activedescendant={open ? `${name}-option-${Math.min(active, choices.length - 1)}` : undefined}
                    value={open ? query : value} placeholder='Select or search' maxLength={100}
                    onFocus={() => { setOpen(true); setQuery(''); setActive(0); }}
                    onClick={() => { if (!open) { setOpen(true); setQuery(''); setActive(0); } }}
                    onChange={e => { setQuery(e.target.value); setOpen(true); setActive(0); }}
                    onKeyDown={e => {
                        if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
                        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                            e.preventDefault(); setOpen(true);
                            setActive(i => Math.max(0, Math.min(choices.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
                        }
                        if (e.key === 'Enter' && open) { e.preventDefault(); choose(choices[active] ?? ''); }
                    }} />
                <button type='button' aria-label={`Toggle ${label}`} onClick={() => {
                    if (open) setOpen(false);
                    else { input.current?.focus(); setQuery(''); setActive(0); setOpen(true); }
                }}>▾</button>
            </div>
            {open && <DropdownOverlay anchor={anchor} close={() => setOpen(false)} id={`${name}-options`}>
                {choices.map((s, i) => <button type='button' key={`${i}-${s}`} role='option'
                    id={`${name}-option-${i}`} aria-selected={value === s} tabIndex={-1}
                    className={active === i ? 'is-active' : ''}
                    onMouseDown={e => e.preventDefault()} onClick={() => choose(s)}>
                    {i === 0 ? '선택 해제' : canAdd && i === choices.length - 1 ? `+ ${s} 추가` : s}
                </button>)}
            </DropdownOverlay>}
            {error && <small className='modalFieldError'>{error}</small>}
        </div>
    );
}
