import { ChevronRight } from 'lucide-react';
import { Fragment } from 'react';

export interface BreadcrumbPart {
  id: string;
  label: string;
  onClick?: () => void;
}

export function Breadcrumbs({ items }: { items: BreadcrumbPart[] }) {
  return (
    <nav className="c2-breadcrumbs" aria-label="Навігаційний шлях">
      {items.map((item, idx) => {
        const last = idx === items.length - 1;
        return (
          <Fragment key={item.id}>
            {idx > 0 ? <ChevronRight size={14} aria-hidden="true" /> : null}
            {item.onClick && !last ? (
              <button
                type="button"
                className="c2-breadcrumbs__item c2-breadcrumbs__btn"
                title={item.label}
                onClick={item.onClick}
              >
                {item.label}
              </button>
            ) : (
              <span
                className={`c2-breadcrumbs__item ${last ? 'c2-breadcrumbs__item--current' : ''}`.trim()}
                title={item.label}
              >
                {item.label}
              </span>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
