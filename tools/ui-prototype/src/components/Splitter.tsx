import { useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';

export function Splitter({
  orientation,
  value,
  min,
  max,
  step = 16,
  invertDelta = false,
  ariaLabel,
  onChange,
  onDragStateChange,
  onReset,
}: {
  orientation: 'vertical' | 'horizontal';
  value: number;
  min: number;
  max: number;
  step?: number;
  invertDelta?: boolean;
  ariaLabel: string;
  onChange: (nextValue: number) => void;
  onDragStateChange?: (dragging: boolean) => void;
  onReset?: () => void;
}) {
  const [active, setActive] = useState(false);
  const startPos = useRef(0);
  const startVal = useRef(value);

  const clamp = (val: number) => Math.max(min, Math.min(max, Math.round(val)));

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    startPos.current = orientation === 'vertical' ? event.clientX : event.clientY;
    startVal.current = value;
    setActive(true);
    onDragStateChange?.(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!active) return;
    const current = orientation === 'vertical' ? event.clientX : event.clientY;
    const rawDelta = current - startPos.current;
    const signedDelta = invertDelta ? -rawDelta : rawDelta;
    onChange(clamp(startVal.current + signedDelta));
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (!active) return;
    setActive(false);
    onDragStateChange?.(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const deltaStep = event.shiftKey ? step * 3 : step;
    if (orientation === 'vertical') {
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        onChange(clamp(value + (invertDelta ? -deltaStep : deltaStep)));
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        onChange(clamp(value + (invertDelta ? deltaStep : -deltaStep)));
      }
    } else {
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        onChange(clamp(value + (invertDelta ? deltaStep : -deltaStep)));
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        onChange(clamp(value + (invertDelta ? -deltaStep : deltaStep)));
      }
    }
    if (event.key === 'Home') {
      event.preventDefault();
      onChange(min);
    } else if (event.key === 'End') {
      event.preventDefault();
      onChange(max);
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(value)}
      className={`c2-splitter c2-splitter--${orientation} ${active ? 'c2-splitter--active' : ''}`.trim()}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onKeyDown={handleKeyDown}
      onDoubleClick={onReset}
    >
      <div className="c2-splitter__line" />
    </div>
  );
}
