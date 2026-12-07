import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';

export interface CursorPoint {
  x: number;
  y: number;
}

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  selected?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

let activePopoverCloser: (() => void) | null = null;

export function closeAllOverlays() {
  if (activePopoverCloser) {
    const fn = activePopoverCloser;
    activePopoverCloser = null;
    fn();
  }
}

function getPortalTarget(): HTMLElement {
  return document.getElementById('continuum-overlay-root') ?? document.getElementById('c2-overlay-root') ?? document.body;
}

export interface OverlayPopoverProps {
  open: boolean;
  onClose: () => void;
  id?: string;
  anchorRef?: RefObject<HTMLElement | null>;
  anchorIdentity?: string | number;
  cursorPoint?: CursorPoint | null;
  align?: 'start' | 'end';
  preferredSide?: 'bottom' | 'top';
  minWidth?: number;
  maxWidth?: number;
  role?: 'menu' | 'dialog' | 'listbox';
  ariaLabel: string;
  restoreFocusOnClose?: boolean;
  className?: string;
  children: ReactNode;
}

export function OverlayPopover({
  open,
  onClose,
  id,
  anchorRef,
  anchorIdentity,
  cursorPoint,
  align = 'start',
  preferredSide = 'bottom',
  minWidth = 200,
  maxWidth = 360,
  role = 'menu',
  ariaLabel,
  restoreFocusOnClose = true,
  className = '',
  children,
}: OverlayPopoverProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; maxHeight: number; side: 'bottom' | 'top' } | null>(null);

  const computePosition = useCallback(() => {
    const box = boxRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = cursorPoint ? 2 : 6;

    let rect: { top: number; bottom: number; left: number; right: number };
    if (cursorPoint) {
      rect = {
        top: cursorPoint.y,
        bottom: cursorPoint.y,
        left: cursorPoint.x,
        right: cursorPoint.x,
      };
    } else if (anchorRef?.current && anchorRef.current.isConnected) {
      rect = anchorRef.current.getBoundingClientRect();
    } else {
      onCloseRef.current();
      return;
    }

    const measuredW = Math.min(
      Math.max(box?.getBoundingClientRect().width ?? minWidth, minWidth),
      Math.min(maxWidth, vw - margin * 2),
    );
    const measuredH = box?.scrollHeight || box?.getBoundingClientRect().height || 220;

    const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin);
    const spaceAbove = Math.max(0, rect.top - gap - margin);

    let side = preferredSide;
    if (preferredSide === 'bottom' && measuredH > spaceBelow && spaceAbove > spaceBelow) {
      side = 'top';
    } else if (preferredSide === 'top' && measuredH > spaceAbove && spaceBelow > spaceAbove) {
      side = 'bottom';
    }

    const availableVertical = side === 'bottom' ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(120, availableVertical);
    const renderedH = Math.min(measuredH, maxHeight);

    let top = side === 'bottom' ? rect.bottom + gap : rect.top - gap - renderedH;
    if (top < margin) top = margin;
    if (top + renderedH > vh - margin) top = Math.max(margin, vh - margin - renderedH);

    let left = align === 'end' && !cursorPoint ? rect.right - measuredW : rect.left;
    if (left + measuredW > vw - margin) left = vw - margin - measuredW;
    if (left < margin) left = margin;

    setCoords({ top, left, maxHeight, side });
  }, [anchorRef, cursorPoint, align, preferredSide, minWidth, maxWidth]);

  useEffect(() => {
    if (!open) {
      if (restoreFocusOnClose && previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus({ preventScroll: true });
      }
      previousFocusRef.current = null;
      return;
    }
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const closer = () => onCloseRef.current();
    if (activePopoverCloser && activePopoverCloser !== closer) {
      activePopoverCloser();
    }
    activePopoverCloser = closer;
    return () => {
      if (activePopoverCloser === closer) activePopoverCloser = null;
    };
  }, [open, restoreFocusOnClose]);

  const anchorIdRef = useRef(anchorIdentity);

  useEffect(() => {
    if (anchorIdRef.current !== anchorIdentity) {
      anchorIdRef.current = anchorIdentity;
      if (open) onCloseRef.current();
    }
  }, [anchorIdentity, open]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    computePosition();
    const raf = requestAnimationFrame(computePosition);
    return () => cancelAnimationFrame(raf);
  }, [open, computePosition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (boxRef.current?.contains(target) || anchorRef?.current?.contains(target)) return;
      onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    const onResize = () => computePosition();
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, anchorRef, computePosition]);

  useEffect(() => {
    if (!open) return;
    const first = boxRef.current?.querySelector<HTMLElement>(
      '[role="menuitem"]:not([disabled]), [role="option"][aria-selected="true"]:not([disabled]), [role="option"]:not([disabled]), input:not([disabled]), select:not([disabled]), button:not([disabled])',
    );
    first?.focus({ preventScroll: true });
  }, [open]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (role !== 'menu' && role !== 'listbox') return;
    const selector = role === 'listbox'
      ? '[role="option"]:not([disabled])'
      : '[role="menuitem"]:not([disabled])';
    const items = Array.from(boxRef.current?.querySelectorAll<HTMLElement>(selector) ?? []);
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(idx + 1) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(idx - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    }
  };

  if (!open) return null;

  return createPortal(
    <div
      id={id}
      ref={boxRef}
      role={role}
      aria-label={ariaLabel}
      data-overlay-side={coords?.side ?? preferredSide}
      className={`c2-overlay overlay-menu ${className}`.trim()}
      onKeyDown={handleKeyDown}
      style={{
        top: coords ? `${coords.top}px` : '0px',
        left: coords ? `${coords.left}px` : '0px',
        minWidth: `${minWidth}px`,
        maxWidth: `${maxWidth}px`,
        maxHeight: coords ? `${coords.maxHeight}px` : '60vh',
        visibility: coords ? 'visible' : 'hidden',
      }}
    >
      {children}
    </div>,
    getPortalTarget(),
  );
}

export function ContextMenu({
  open,
  onClose,
  anchorRef,
  cursorPoint,
  ariaLabel,
  items,
  align = 'start',
}: {
  open: boolean;
  onClose: () => void;
  anchorRef?: RefObject<HTMLElement | null>;
  cursorPoint?: CursorPoint | null;
  ariaLabel: string;
  items: ContextMenuItem[];
  align?: 'start' | 'end';
}) {
  return (
    <OverlayPopover
      open={open}
      onClose={onClose}
      anchorRef={anchorRef}
      cursorPoint={cursorPoint}
      align={align}
      role="menu"
      ariaLabel={ariaLabel}
      minWidth={210}
      maxWidth={290}
    >
      <div className="c2-menu">
        {items.map(item => (
          <div key={item.id}>
            {item.separatorBefore ? <div className="c2-menu__sep" role="separator" /> : null}
            <button
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={[
                'c2-menu__item',
                item.danger ? 'c2-menu__item--danger' : '',
                item.selected ? 'c2-menu__item--selected' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => {
                onClose();
                item.onSelect();
              }}
            >
              {item.icon ? <span aria-hidden="true">{item.icon}</span> : null}
              <span className="c2-menu__label">{item.label}</span>
              {item.shortcut ? <span className="c2-menu__shortcut">{item.shortcut}</span> : null}
            </button>
          </div>
        ))}
      </div>
    </OverlayPopover>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  wide = false,
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  wide?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const focusableSelector =
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const first = dialogRef.current?.querySelector<HTMLElement>(focusableSelector);
    first?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const nodes = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(focusableSelector));
        if (!nodes.length) return;
        const firstEl = nodes[0];
        const lastEl = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === firstEl) {
          event.preventDefault();
          lastEl.focus();
        } else if (!event.shiftKey && document.activeElement === lastEl) {
          event.preventDefault();
          firstEl.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      if (previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus({ preventScroll: true });
      }
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="c2-dialog-backdrop"
      onMouseDown={event => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`c2-dialog ${wide ? 'c2-dialog--wide' : ''}`.trim()}
      >
        <div className="c2-dialog__header">
          <h2 className="c2-dialog__title">{title}</h2>
          <Button variant="icon" size="sm" label="Закрити діалог" onClick={onClose}>
            <X size={16} />
          </Button>
        </div>
        <div className="c2-dialog__body c2-scroll">{children}</div>
        {footer ? <div className="c2-dialog__footer">{footer}</div> : null}
      </div>
    </div>,
    getPortalTarget(),
  );
}

export function Tooltip({
  text,
  children,
}: {
  text: string;
  children: ReactNode;
}) {
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const hostRef = useRef<HTMLSpanElement>(null);

  const show = () => {
    const rect = hostRef.current?.getBoundingClientRect();
    if (!rect) return;
    setCoords({
      top: Math.max(8, rect.top - 30),
      left: Math.min(window.innerWidth - 180, Math.max(8, rect.left)),
    });
  };

  return (
    <span
      ref={hostRef}
      style={{ display: 'inline-flex' }}
      onMouseEnter={show}
      onMouseLeave={() => setCoords(null)}
      onFocus={show}
      onBlur={() => setCoords(null)}
    >
      {children}
      {coords
        ? createPortal(
            <span className="c2-tooltip" role="tooltip" style={{ top: `${coords.top}px`, left: `${coords.left}px` }}>
              {text}
            </span>,
            getPortalTarget(),
          )
        : null}
    </span>
  );
}
