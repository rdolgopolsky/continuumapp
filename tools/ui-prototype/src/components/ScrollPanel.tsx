import type { HTMLAttributes, ReactNode } from 'react';

export interface ScrollPanelProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
}

export function ScrollPanel({ className = '', children, ...rest }: ScrollPanelProps) {
  return (
    <div className={`c2-scroll ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}
