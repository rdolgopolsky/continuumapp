import { ChevronRight, FileCode2, FileJson, FileText, Folder, FolderOpen, Loader2 } from 'lucide-react';
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';

export type GitStatusCode = 'A' | 'M' | 'D' | 'R' | 'U';

export interface VfsAgentActivity {
  kind?: 'reading' | 'editing' | 'creating' | 'checking';
  label: string;
  active: boolean;
}

function fileIcon(name: string): ReactNode {
  const ext = name.split('.').at(-1)?.toLowerCase();
  if (ext === 'ts' || ext === 'tsx' || ext === 'js' || ext === 'jsx') {
    return <FileCode2 size={14} aria-hidden="true" />;
  }
  if (ext === 'json') {
    return <FileJson size={14} aria-hidden="true" />;
  }
  return <FileText size={14} aria-hidden="true" />;
}

export function TreeItem({
  name,
  path,
  depth,
  isFolder,
  expanded = false,
  selected = false,
  gitStatus,
  agentActivity,
  onClick,
  onContextMenu,
  onKeyDown,
  inlineContent,
  itemRole = 'treeitem',
}: {
  name: string;
  path: string;
  depth: number;
  isFolder: boolean;
  expanded?: boolean;
  selected?: boolean;
  gitStatus?: GitStatusCode;
  agentActivity?: VfsAgentActivity;
  onClick: () => void;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLButtonElement>) => void;
  inlineContent?: ReactNode;
  itemRole?: 'treeitem' | 'button';
}) {
  const paddingLeft = 6 + depth * 16;

  if (inlineContent) {
    return (
      <div className="c2-explorer__inline" style={{ paddingLeft: `${paddingLeft + 20}px` }}>
        {inlineContent}
      </div>
    );
  }

  const accessibleDescription = [
    gitStatus ? `Git: ${gitStatus}` : '',
    agentActivity ? `Агент: ${agentActivity.label}` : '',
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <button
      type="button"
      role={itemRole === 'treeitem' ? 'treeitem' : undefined}
      aria-expanded={isFolder ? expanded : undefined}
      aria-selected={itemRole === 'treeitem' ? selected : undefined}
      aria-pressed={itemRole === 'button' ? selected : undefined}
      aria-label={name}
      aria-description={accessibleDescription || undefined}
      data-vfs-path={path}
      title={path}
      className={`c2-tree-item ${selected ? 'c2-tree-item--selected' : ''}`.trim()}
      style={{ paddingLeft: `${paddingLeft}px` }}
      onClick={onClick}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
    >
      {isFolder ? (
        <>
          <span className={`c2-tree-item__chevron ${expanded ? 'c2-tree-item__chevron--open' : ''}`.trim()} aria-hidden="true">
            <ChevronRight size={14} />
          </span>
          {expanded ? <FolderOpen size={14} aria-hidden="true" /> : <Folder size={14} aria-hidden="true" />}
        </>
      ) : (
        <>
          <span style={{ width: 16, flexShrink: 0 }} aria-hidden="true" />
          {fileIcon(name)}
        </>
      )}
      <span className="c2-tree-item__label">{name}</span>
      {agentActivity ? (
        <span className="c2-tree-item__agent" title={`Агент: ${agentActivity.label}`}>
          {agentActivity.active ? <Loader2 size={11} className="c2-spin" aria-hidden="true" /> : null}
          <span>{agentActivity.label}</span>
        </span>
      ) : null}
      {gitStatus ? (
        <span className={`c2-tree-item__git c2-tree-item__git--${gitStatus}`} title={`Git: ${gitStatus}`}>
          {gitStatus}
        </span>
      ) : null}
    </button>
  );
}
