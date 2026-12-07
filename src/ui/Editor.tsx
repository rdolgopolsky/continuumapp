import { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';

const workers:Record<string,new()=>Worker> = {css:CssWorker,scss:CssWorker,less:CssWorker,html:HtmlWorker,handlebars:HtmlWorker,razor:HtmlWorker,json:JsonWorker,typescript:TypeScriptWorker,javascript:TypeScriptWorker};
Reflect.set(globalThis,'MonacoEnvironment',{getWorker:(_module:string,label:string) => new (workers[label] ?? EditorWorker)()});

interface EditorPosition {lineNumber: number; column: number; scrollTop: number}

export default function Editor({text,original,filename,theme,readOnly,onChange,onSave,onBlur,onInsert,position,onPosition,sideBySide = true}:{
  text:string; original?:string; filename:string; theme:string; readOnly:boolean; onChange:(value:string)=>void;
  onSave?:()=>void; onBlur?:()=>void; onInsert?:(value:string)=>void; position?:EditorPosition; onPosition?:(value:EditorPosition)=>void; sideBySide?:boolean;
}) {
  const element = useRef<HTMLDivElement>(null);
  const model = useRef<monaco.editor.ITextModel | undefined>(undefined);
  const standalone = useRef<monaco.editor.IStandaloneCodeEditor | undefined>(undefined);
  const diffEditor = useRef<monaco.editor.IStandaloneDiffEditor | undefined>(undefined);
  const updating = useRef(false);
  const focused = useRef(false);
  const callbacks = useRef({onChange,onSave,onBlur,onInsert,position,onPosition,text});
  callbacks.current = {onChange,onSave,onBlur,onInsert,position,onPosition,text};

  function finishFocus() {
    if (!focused.current) return;
    focused.current = false;
    callbacks.current.onBlur?.();
  }

  useEffect(() => {
    if (!element.current) return;
    const extension = filename.split('.').at(-1)?.toLowerCase();
    const language = extension ? ({js:'javascript',jsx:'javascript',mjs:'javascript',cjs:'javascript',ts:'typescript',tsx:'typescript',html:'html',css:'css',scss:'scss',json:'json',md:'markdown',yaml:'yaml',yml:'yaml',xml:'xml',ps1:'powershell',py:'python',sh:'shell'} as Record<string,string>)[extension] ?? 'plaintext' : 'plaintext';
    const options = {theme:theme === 'dark' ? 'vs-dark' : 'vs',automaticLayout:true,minimap:{enabled:false},fontSize:13,scrollBeyondLastLine:false,ariaLabel:'Редактор ' + filename};
    const modified = monaco.editor.createModel(callbacks.current.text,language);
    model.current = modified;
    const listener = modified.onDidChangeContent(() => {
      if (!updating.current) callbacks.current.onChange(modified.getValue(monaco.editor.EndOfLinePreference.TextDefined, true));
    });
    if (original !== undefined) {
      const prior = monaco.editor.createModel(original,language);
      const editor = monaco.editor.createDiffEditor(element.current,{...options,readOnly:true,renderSideBySide:sideBySide});
      diffEditor.current = editor;
      editor.setModel({original:prior,modified});
      return () => {model.current=undefined;diffEditor.current=undefined;listener.dispose();editor.dispose();modified.dispose();prior.dispose();};
    }
    const editor = monaco.editor.create(element.current,{...options,model:modified,readOnly});
    standalone.current = editor;
    const saved = callbacks.current.position;
    if (saved) { editor.setPosition(saved); editor.setScrollTop(saved.scrollTop); }
    function rememberPosition() {
      if (updating.current) return;
      const current = editor.getPosition();
      if (current) callbacks.current.onPosition?.({...current,scrollTop:editor.getScrollTop()});
    }
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => callbacks.current.onSave?.());
    if (callbacks.current.onInsert) editor.addAction({
      id:'continuum-insert-selection', label:'Додати виділене до чату', contextMenuGroupId:'navigation',
      run() {
        const selection = editor.getSelection();
        if (selection && !selection.isEmpty()) callbacks.current.onInsert?.(modified.getValueInRange(selection));
      },
    });
    const blur = editor.onDidBlurEditorWidget(finishFocus);
    const cursor = editor.onDidChangeCursorPosition(rememberPosition);
    const scroll = editor.onDidScrollChange(rememberPosition);
    return () => {
      finishFocus();
      model.current = undefined;
      standalone.current = undefined;
      blur.dispose(); cursor.dispose(); scroll.dispose(); listener.dispose(); editor.dispose(); modified.dispose();
    };
  },[filename,original,theme,readOnly,sideBySide]);
  useEffect(() => {
    const current = model.current;
    if (!current || current.getValue(monaco.editor.EndOfLinePreference.TextDefined, true) === text) return;
    const saved = standalone.current?.saveViewState();
    updating.current = true;
    try {
      current.setValue(text);
      if (saved) standalone.current?.restoreViewState(saved);
    }
    finally { updating.current = false; }
  },[text]);
  return <>
    {original !== undefined && <div className="editor__diff-actions" aria-label="Навігація змінами">
      <button className="c2-btn c2-btn--ghost c2-btn--sm" type="button" onClick={() => diffEditor.current?.goToDiff('previous')}>Попередня зміна</button>
      <button className="c2-btn c2-btn--ghost c2-btn--sm" type="button" onClick={() => diffEditor.current?.goToDiff('next')}>Наступна зміна</button>
    </div>}
    <div className="editor__monaco" ref={element} onFocus={() => { focused.current = true; }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) finishFocus();
    }} />
  </>;
}

