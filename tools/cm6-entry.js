/* CodeMirror 6 离线打包入口：输出 IIFE，挂到 globalThis.CM6 */
import { EditorState, Compartment, StateEffect, StateField, RangeSetBuilder } from '@codemirror/state';
import {
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  highlightSpecialChars, drawSelection, dropCursor, rectangularSelection,
  crosshairCursor, placeholder, Decoration, WidgetType, hoverTooltip
} from '@codemirror/view';
import {
  defaultKeymap, history, historyKeymap, indentWithTab, undo, redo,
  indentMore, indentLess, toggleComment, copyLineDown, deleteLine,
  selectAll, cursorDocStart, cursorDocEnd, moveLineUp, moveLineDown
} from '@codemirror/commands';
import {
  indentOnInput, bracketMatching, foldGutter, foldKeymap,
  syntaxHighlighting, HighlightStyle, defaultHighlightStyle,
  indentUnit, StreamLanguage
} from '@codemirror/language';
import {
  closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap, startCompletion
} from '@codemirror/autocomplete';
import { search, searchKeymap, openSearchPanel, closeSearchPanel, findNext, findPrevious } from '@codemirror/search';
import { linter, lintGutter, setDiagnostics, diagnosticCount, forceLinting } from '@codemirror/lint';
import { tags } from '@lezer/highlight';
import { cpp } from '@codemirror/lang-cpp';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { json } from '@codemirror/lang-json';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { markdown } from '@codemirror/lang-markdown';
import { xml } from '@codemirror/lang-xml';
import { java } from '@codemirror/lang-java';
import { rust } from '@codemirror/lang-rust';
import { sql } from '@codemirror/lang-sql';

export {
  EditorState, Compartment, StateEffect, StateField, RangeSetBuilder,
  EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter,
  highlightSpecialChars, drawSelection, dropCursor, rectangularSelection,
  crosshairCursor, placeholder, Decoration, WidgetType, hoverTooltip,
  defaultKeymap, history, historyKeymap, indentWithTab,
  undo, redo, indentMore, indentLess, toggleComment, copyLineDown, deleteLine,
  selectAll, cursorDocStart, cursorDocEnd, moveLineUp, moveLineDown,
  indentOnInput, bracketMatching, foldGutter, foldKeymap,
  syntaxHighlighting, HighlightStyle, defaultHighlightStyle, indentUnit,
  StreamLanguage, closeBrackets, closeBracketsKeymap,
  autocompletion, completionKeymap, startCompletion,
  search, searchKeymap, openSearchPanel, closeSearchPanel, findNext, findPrevious,
  linter, lintGutter, setDiagnostics, diagnosticCount, forceLinting,
  tags, cpp, javascript, python, json, html, css, markdown, xml, java, rust, sql
};

// 简易 shell / ini / makefile 词法高亮（基于 StreamLanguage）
const shellLang = StreamLanguage.define({
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match(/^#.*/)) return 'comment';
    if (stream.match(/^(?:if|then|else|elif|fi|for|in|do|done|while|case|esac|function|return|export|local|set|echo|cd|exit|alias)\b/)) return 'keyword';
    if (stream.match(/^(?:--?[A-Za-z0-9_-]+)/)) return 'attributeName';
    if (stream.match(/^("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/)) return 'string';
    if (stream.match(/^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/)) return 'variableName';
    if (stream.match(/^(?:[0-9]+)/)) return 'number';
    stream.next();
    return null;
  }
});

const iniLang = StreamLanguage.define({
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match(/^[;#].*/)) return 'comment';
    if (stream.match(/^\[[^\]]+\]/)) return 'className';
    if (stream.match(/^[A-Za-z0-9_.-]+\s*(?==)/)) return 'propertyName';
    if (stream.match(/^(?:=)/)) return 'operator';
    if (stream.match(/^\d+/)) return 'number';
    stream.next();
    return null;
  }
});

export function languageFor(filename) {
  const ext = (filename.split('.').pop() || '').toLowerCase();
  const base = filename.toLowerCase();
  switch (ext) {
    case 'c': case 'h': case 'cc': case 'cpp': case 'cxx': case 'hpp': case 'hh': case 'hxx':
      return { name: 'C/C++', support: cpp() };
    case 'js': case 'mjs': case 'cjs': case 'jsx':
      return { name: 'JavaScript', support: javascript({ jsx: true }) };
    case 'ts': case 'tsx':
      return { name: 'TypeScript', support: javascript({ jsx: true, typescript: true }) };
    case 'py': case 'pyw':
      return { name: 'Python', support: python() };
    case 'json': case 'jsonc':
      return { name: 'JSON', support: json() };
    case 'html': case 'htm': case 'vue': case 'shtml':
      return { name: 'HTML', support: html() };
    case 'css': case 'scss': case 'less':
      return { name: 'CSS', support: css() };
    case 'md': case 'markdown':
      return { name: 'Markdown', support: markdown() };
    case 'xml': case 'svg': case 'plist':
      return { name: 'XML', support: xml() };
    case 'java':
      return { name: 'Java', support: java() };
    case 'rs':
      return { name: 'Rust', support: rust() };
    case 'sql':
      return { name: 'SQL', support: sql() };
    case 'sh': case 'bash': case 'zsh': case 'bat': case 'cmd': case 'ps1':
      return { name: 'Shell', support: shellLang };
    case 'ini': case 'cfg': case 'conf': case 'toml': case 'properties': case 'env':
      return { name: 'INI/Config', support: iniLang };
    case 'mk': case 'cmake':
      return { name: 'Makefile', support: shellLang };
    default:
      if (base === 'makefile' || base === 'cmakelists.txt') return { name: 'Makefile', support: shellLang };
      if (base === '.gitignore' || base === '.gitattributes') return { name: 'Config', support: iniLang };
      return { name: 'Plain Text', support: null };
  }
}
