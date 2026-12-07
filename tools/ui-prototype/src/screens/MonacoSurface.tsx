import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';
import { useEffect, useRef } from 'react';
import type { ThemeMode } from '../state/types';

const workers: Record<string, new () => Worker> = {
  css: CssWorker,
  scss: CssWorker,
  html: HtmlWorker,
  json: JsonWorker,
  typescript: TypeScriptWorker,
  javascript: TypeScriptWorker,
};

Reflect.set(globalThis, 'MonacoEnvironment', {
  getWorker: (_moduleId: string, label: string) => new (workers[label] ?? EditorWorker)(),
});

function detectLanguage(filename: string): string {
  const ext = filename.split('.').at(-1)?.toLowerCase();
  const map: Record<string, string> = {
    ts: 'typescript',
    tsx: 'typescript',
    js: 'javascript',
    jsx: 'javascript',
    json: 'json',
    css: 'css',
    scss: 'scss',
    html: 'html',
    md: 'markdown',
    ps1: 'powershell',
  };
  return ext ? (map[ext] ?? 'plaintext') : 'plaintext';
}

export default function MonacoSurface({
  filename,
  value,
  original,
  theme,
  readOnly,
  sideBySide = true,
  onChange,
  onSave,
  onBlur,
  onCursor,
}: {
  filename: string;
  value: string;
  original?: string;
  theme: ThemeMode;
  readOnly: boolean;
  sideBySide?: boolean;
  onChange?: (next: string) => void;
  onSave?: () => void;
  onBlur?: () => void;
  onCursor?: (line: number, col: number) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const modelRef = useRef<monaco.editor.ITextModel | undefined>(undefined);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | undefined>(undefined);
  const updatingRef = useRef(false);
  const focusedRef = useRef(false);
  const callbacksRef = useRef({ value, onChange, onSave, onBlur, onCursor });
  callbacksRef.current = { value, onChange, onSave, onBlur, onCursor };

  const flushBlur = () => {
    if (!focusedRef.current) return;
    focusedRef.current = false;
    callbacksRef.current.onBlur?.();
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const language = detectLanguage(filename);
    const monacoTheme = theme === 'dark' ? 'vs-dark' : 'vs';
    const modifiedModel = monaco.editor.createModel(callbacksRef.current.value, language);
    modelRef.current = modifiedModel;

    const changeSub = modifiedModel.onDidChangeContent(() => {
      if (!updatingRef.current) {
        callbacksRef.current.onChange?.(modifiedModel.getValue(monaco.editor.EndOfLinePreference.TextDefined, true));
      }
    });

    if (original !== undefined) {
      const origModel = monaco.editor.createModel(original, language);
      const diffEditor = monaco.editor.createDiffEditor(host, {
        theme: monacoTheme,
        readOnly: true,
        renderSideBySide: sideBySide,
        automaticLayout: true,
        minimap: { enabled: false },
        fontSize: 13,
        scrollBeyondLastLine: false,
        ariaLabel: `Порівняння змін ${filename}`,
      });
      diffEditor.setModel({ original: origModel, modified: modifiedModel });
      return () => {
        modelRef.current = undefined;
        changeSub.dispose();
        diffEditor.dispose();
        modifiedModel.dispose();
        origModel.dispose();
      };
    }

    const editor = monaco.editor.create(host, {
      model: modifiedModel,
      theme: monacoTheme,
      readOnly,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      scrollBeyondLastLine: false,
      ariaLabel: `Редактор ${filename}`,
    });
    editorRef.current = editor;

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      callbacksRef.current.onSave?.();
    });

    const blurSub = editor.onDidBlurEditorWidget(flushBlur);
    const cursorSub = editor.onDidChangeCursorPosition(event => {
      callbacksRef.current.onCursor?.(event.position.lineNumber, event.position.column);
    });

    return () => {
      flushBlur();
      modelRef.current = undefined;
      editorRef.current = undefined;
      blurSub.dispose();
      cursorSub.dispose();
      changeSub.dispose();
      editor.dispose();
      modifiedModel.dispose();
    };
  }, [filename, original, theme, readOnly, sideBySide]);

  useEffect(() => {
    const model = modelRef.current;
    if (!model) return;
    const currentText = model.getValue(monaco.editor.EndOfLinePreference.TextDefined, true);
    if (currentText === value) return;
    const viewState = editorRef.current?.saveViewState();
    updatingRef.current = true;
    try {
      model.setValue(value);
      if (viewState) editorRef.current?.restoreViewState(viewState);
    } finally {
      updatingRef.current = false;
    }
  }, [value]);

  return (
    <div
      ref={hostRef}
      className="c2-monaco-host"
      data-testid="monaco-surface"
      onFocus={() => {
        focusedRef.current = true;
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) flushBlur();
      }}
    />
  );
}
