import { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker';
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker';
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker';
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker.js?worker';

const workers:Record<string,new()=>Worker> = {css:CssWorker,scss:CssWorker,less:CssWorker,html:HtmlWorker,handlebars:HtmlWorker,razor:HtmlWorker,json:JsonWorker,typescript:TypeScriptWorker,javascript:TypeScriptWorker};
Reflect.set(globalThis,'MonacoEnvironment',{getWorker:(_module:string,label:string) => new (workers[label] ?? EditorWorker)()});

export default function Editor({text,original,filename,theme,readOnly,onChange}:{text:string;original?:string;filename:string;theme:string;readOnly:boolean;onChange:(value:string)=>void}) {
  const element = useRef<HTMLDivElement>(null);
  const update = useRef(onChange);
  update.current = onChange;
  const initial = useRef(text);
  initial.current = text;
  useEffect(() => {
    if (!element.current) return;
    const extension = filename.split('.').at(-1);
    const language = extension ? ({js:'javascript',ts:'typescript',html:'html',css:'css',scss:'scss',json:'json',md:'markdown'} as Record<string,string>)[extension] ?? 'plaintext' : 'plaintext';
    const options = {theme:theme === 'dark' ? 'vs-dark' : 'vs',automaticLayout:true,minimap:{enabled:false},fontSize:13,scrollBeyondLastLine:false};
    const modified = monaco.editor.createModel(initial.current,language);
    const listener = modified.onDidChangeContent(() => update.current(modified.getValue()));
    if (original !== undefined) {
      const prior = monaco.editor.createModel(original,language);
      const editor = monaco.editor.createDiffEditor(element.current,{...options,readOnly:true});
      editor.setModel({original:prior,modified});
      return () => {listener.dispose();editor.dispose();modified.dispose();prior.dispose();};
    }
    const editor = monaco.editor.create(element.current,{...options,model:modified,readOnly});
    return () => {listener.dispose();editor.dispose();modified.dispose();};
  },[filename,original,theme,readOnly]);
  return <div className="editor__monaco" ref={element}/>;
}

