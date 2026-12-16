import { Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject, SelectHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';

export function DropdownOverlay({ anchor, close, children, id }: {
    anchor: RefObject<HTMLElement>; close: () => void; children: ReactNode; id: string;
}) {
    const menu = useRef<HTMLDivElement>(null);
    const closeRef = useRef(close);
    closeRef.current = close;
    useLayoutEffect(() => {
        const el = menu.current, target = anchor.current;
        if (!el || !target) return;
        el.setAttribute('popover', 'manual');
        el.showPopover();
        const place = () => {
            const r = (target.closest('.selectWrap') ?? target).getBoundingClientRect();
            const width = Math.min(r.width, window.innerWidth - 16);
            el.style.width = `${width}px`;
            const below = window.innerHeight - r.bottom - 8, above = r.top - 8;
            const up = below < Math.min(el.scrollHeight, 240) && above > below;
            const max = Math.max(40, Math.min(240, up ? above : below));
            Object.assign(el.style, { left: `${Math.max(8, Math.min(r.left, window.innerWidth - width - 8))}px`, maxHeight: `${max}px`,
                top: up ? `${r.top - 4 - Math.min(el.scrollHeight, max)}px` : `${r.bottom + 4}px` });
        };
        place();
        const outside = (e: PointerEvent) => {
            if (!target.contains(e.target as Node) && !el.contains(e.target as Node)) closeRef.current();
        };
        const escape = (e: KeyboardEvent) => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRef.current(); }
        };
        document.addEventListener('pointerdown', outside, true);
        document.addEventListener('keydown', escape, true);
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);
        return () => {
            document.removeEventListener('pointerdown', outside, true);
            document.removeEventListener('keydown', escape, true);
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
            if (el.matches(':popover-open')) el.hidePopover();
        };
    }, [anchor]);
    const host = anchor.current?.closest('dialog') ?? document.body;
    return createPortal(<div ref={menu} id={id} role='listbox' className='recordDropdownMenu'>{children}</div>, host);
}

export function RecordSelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
    const { children, value, defaultValue, onChange, disabled, id, ...rest } = props;
    const native = useRef<HTMLSelectElement>(null);
    const anchor = useRef<HTMLButtonElement>(null);
    const [local, setLocal] = useState(String(defaultValue ?? ''));
    const [open, setOpen] = useState(false);
    const [active, setActive] = useState(0);
    const options = Children.toArray(children).filter(isValidElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>);
    const selected = String(value ?? local);
    const selectedIndex = Math.max(0, options.findIndex(o => String(o.props.value ?? '') === selected));
    const instanceId = useId();
    const menuId = `${id ?? props.name ?? 'select'}-menu-${instanceId}`;
    function choose(index: number) {
        const option = options[index];
        if (!option || option.props.disabled || disabled) return;
        const next = String(option.props.value ?? '');
        if (native.current) {
            native.current.value = next;
            native.current.dispatchEvent(new Event('change', { bubbles: true }));
        }
        setLocal(next); setOpen(false); anchor.current?.focus();
    }
    function show() { setActive(selectedIndex); setOpen(true); }
    useEffect(() => {
        if (!open) return;
        const item = document.getElementById(`${menuId}-${active}`);
        const list = item?.parentElement;
        if (item && list) {
            if (item.offsetTop < list.scrollTop) list.scrollTop = item.offsetTop;
            else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight)
                list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight;
        }
    }, [open, active, menuId]);
    return <span className='recordSelect'>
        <select {...rest} ref={native} id={id ? `${id}-native` : undefined} hidden tabIndex={-1}
            value={value} defaultValue={value === undefined ? defaultValue : undefined} disabled={disabled}
            onChange={e => { setLocal(e.target.value); onChange?.(e); }}>{children}</select>
        <button type='button' ref={anchor} id={id} className='recordSelectTrigger' disabled={disabled}
            aria-label={props['aria-label']} aria-haspopup='listbox' aria-expanded={open} aria-controls={open ? menuId : undefined}
            aria-activedescendant={open ? `${menuId}-${active}` : undefined}
            onClick={() => open ? setOpen(false) : show()} onBlur={() => setOpen(false)}
            onKeyDown={e => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    if (!open) show();
                    else setActive(i => Math.max(0, Math.min(options.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
                }
                if ((e.key === 'Enter' || e.key === ' ') && open) { e.preventDefault(); choose(active); }
            }}>
            <span>{options[selectedIndex]?.props.children}</span><span className='recordSelectArrow' aria-hidden='true'>▾</span>
        </button>
        {open && <DropdownOverlay anchor={anchor} close={() => setOpen(false)} id={menuId}>
            {options.map((o, i) => <button type='button' role='option' tabIndex={-1} key={i} id={`${menuId}-${i}`}
                aria-selected={i === selectedIndex} disabled={o.props.disabled} className={active === i ? 'is-active' : ''}
                onMouseDown={e => e.preventDefault()} onClick={() => choose(i)}>{o.props.children}</button>)}
        </DropdownOverlay>}
    </span>;
}

