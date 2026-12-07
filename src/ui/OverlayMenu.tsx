import type { ReactNode, RefObject } from 'react';
import { closeAllOverlays, OverlayPopover } from '../../shared/ui/components/Overlay';

export function closeAllOverlayMenus() {
  closeAllOverlays();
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
  return (
    <OverlayPopover
      id={id}
      open={open}
      onClose={onClose}
      anchorRef={anchorRef}
      anchorIdentity={anchorIdentity}
      align={align}
      preferredSide={preferredSide}
      minWidth={minWidth}
      maxWidth={maxWidth}
      className={className}
      ariaLabel={ariaLabel}
      role={role}
      restoreFocusOnClose={restoreFocusOnClose}
    >
      {children}
    </OverlayPopover>
  );
}
