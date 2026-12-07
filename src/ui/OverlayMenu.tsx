import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';

let activeMenuCloser: (() => void) | null = null;

export function closeAllOverlayMenus() {
  if (activeMenuCloser) {
    const fn = activeMenuCloser;
    activeMenuCloser = null;
    fn();
  }
}

export interface OverlayMenuProps {
  open: boolean;
  onClose: () => void;
  anchorRef: RefObject<HTMLElement | null>;
  children: ReactNode;
  align?: 'start' | 'end';
  preferredSide?: 'bottom' | 'top';
  minWidth?: number;
  maxWidth?: number;
  className?: string;
  id?: string;
  ariaLabel?: string;
  role?: 'menu' | 'dialog' | 'listbox';
  restoreFocusOnClose?: boolean;
  anchorIdentity?: string;
}

interface MenuCoords {
  top: number;
  left: number;
  maxHeight: number;
  side: 'bottom' | 'top';
}

export function OverlayMenu({
  open,
  onClose,
  anchorRef,
  children,
  align = 'start',
  preferredSide = 'bottom',
  minWidth = 200,
  maxWidth = 340,
  className = '',
  id,
  ariaLabel = 'Контекстне меню',
  role = 'menu',
  restoreFocusOnClose = true,
  anchorIdentity,
}: OverlayMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const wasOpenRef = useRef(false);

  const computePosition = useCallback(() => {
    const anchor = anchorRef.current;
    const menu = menuRef.current;
    if (!anchor || !anchor.isConnected) {
      onCloseRef.current();
      return;
    }
    const rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      onCloseRef.current();
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 6;
    const menuRect = menu ? menu.getBoundingClientRect() : { width: minWidth, height: 220 };
    const measuredWidth = Math.min(Math.max(menuRect.width || minWidth, minWidth), Math.min(maxWidth, vw - margin * 2));
    const measuredHeight = menu?.scrollHeight || menuRect.height || 220;

    const spaceBelow = Math.max(0, vh - rect.bottom - gap - margin);
    const spaceAbove = Math.max(0, rect.top - gap - margin);

    let side: 'bottom' | 'top' = preferredSide;
    if (preferredSide === 'bottom') {
      if (measuredHeight > spaceBelow && spaceAbove > spaceBelow) {
        side = 'top';
      }
    } else if (measuredHeight > spaceAbove && spaceBelow > spaceAbove) {
      side = 'bottom';
    }

    const availableVertical = side === 'bottom' ? spaceBelow : spaceAbove;
    const maxHeight = Math.max(120, availableVertical);
    const renderedHeight = Math.min(measuredHeight, maxHeight);

    let top = side === 'bottom' ? rect.bottom + gap : rect.top - gap - renderedHeight;
    if (top < margin) top = margin;
    if (top + renderedHeight > vh - margin) {
      top = Math.max(margin, vh - margin - renderedHeight);
    }

    let left = align === 'end' ? rect.right - measuredWidth : rect.left;
    if (left + measuredWidth > vw - margin) {
      left = vw - margin - measuredWidth;
    }
    if (left < margin) left = margin;

    setCoords({ top, left, maxHeight, side });
  }, [anchorRef, align, preferredSide, minWidth, maxWidth]);

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current && restoreFocusOnClose) {
        anchorRef.current?.focus({ preventScroll: true });
      }
      wasOpenRef.current = false;
      return;
    }
    wasOpenRef.current = true;
    const closeThis = () => onCloseRef.current();
    if (activeMenuCloser && activeMenuCloser !== closeThis) {
      activeMenuCloser();
    }
    activeMenuCloser = closeThis;

    return () => {
      if (activeMenuCloser === closeThis) {
        activeMenuCloser = null;
      }
    };
  }, [open, anchorRef, restoreFocusOnClose]);

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    computePosition();
    const raf = requestAnimationFrame(() => computePosition());
    return () => cancelAnimationFrame(raf);
  }, [open, anchorIdentity, computePosition]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
      }
    };
    const handleResize = () => {
      computePosition();
    };
    const handleScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      if (target === document || target === document.documentElement || (target && anchorRef.current && target.contains(anchorRef.current))) {
        onCloseRef.current();
      }
    };
    let scrollArmed = false;
    const armRaf = requestAnimationFrame(() => {
      scrollArmed = true;
      window.addEventListener('scroll', handleScroll, true);
    });
    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResize);
    return () => {
      cancelAnimationFrame(armRaf);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResize);
      if (scrollArmed) window.removeEventListener('scroll', handleScroll, true);
    };
  }, [open, anchorRef, computePosition]);

  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled]), [role="option"][aria-selected="true"]:not([aria-disabled="true"]), [role="option"]:not([aria-disabled="true"]), input:not([disabled]), select:not([disabled]), button:not([disabled])');
    first?.focus({ preventScroll: true });
  }, [open]);

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (role !== 'menu' && role !== 'listbox') return;
    const selector = role === 'listbox'
      ? '[role="option"]:not([aria-disabled="true"])'
      : '[role="menuitem"]:not([disabled])';
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(selector) ?? []);
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      items[(currentIndex + 1) % items.length].focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length].focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      items[0].focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      items[items.length - 1].focus();
    }
  };

  if (!open) return null;

  const portalRoot = document.getElementById('continuum-overlay-root') ?? document.body;

  return createPortal(
    <div
      id={id}
      ref={menuRef}
      role={role}
      aria-label={ariaLabel}
      data-overlay-side={coords?.side ?? preferredSide}
      className={className ? `overlay-menu ${className}` : 'overlay-menu'}
      onKeyDown={handleMenuKeyDown}
      style={{
        position: 'fixed',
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
    portalRoot,
  );
}
