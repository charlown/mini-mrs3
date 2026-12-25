/* 主题与 CodeMirror 6 动态扩展管理 */
'use strict';

const DARK_HIGHLIGHT = {
  keyword: '#c586c0', controlKeyword: '#c586c0', operatorKeyword: '#569cd6',
  definitionKeyword: '#569cd6', string: '#ce9178', specialString: '#ce9178',
  number: '#b5cea8', bool: '#569cd6', null: '#569cd6', comment: '#6a9955',
  function: '#dcdcaa', functionVariable: '#dcdcaa', typeName: '#4ec9b0',
  className: '#4ec9b0', namespace: '#4ec9b0', variableName: '#9cdcfe',
  propertyName: '#9cdcfe', attributeName: '#9cdcfe', tagName: '#569cd6',
  operator: '#d4d4d4', punctuation: '#d4d4d4', bracket: '#ffd700',
  invalid: '#f14c4c', regexp: '#d16969', meta: '#9b9b9b', link: '#3794ff',
  heading: '#569cd6', strong: '#dcdcaa', emphasis: '#c586c0', atom: '#569cd6'
};

const LIGHT_HIGHLIGHT = {
  keyword: '#af00db', controlKeyword: '#af00db', operatorKeyword: '#0000ff',
  definitionKeyword: '#0000ff', string: '#a31515', specialString: '#a31515',
  number: '#098658', bool: '#0000ff', null: '#0000ff', comment: '#008000',
  function: '#795e26', functionVariable: '#795e26', typeName: '#267f99',
  className: '#267f99', namespace: '#267f99', variableName: '#001080',
  propertyName: '#001080', attributeName: '#e50000', tagName: '#800000',
  operator: '#000000', punctuation: '#000000', bracket: '#0431fa',
  invalid: '#cd3131', regexp: '#811f3f', meta: '#9b9b9b', link: '#0000ff',
  heading: '#0000ff', strong: '#795e26', emphasis: '#af00db', atom: '#0000ff'
};

function buildHighlightStyle(palette, tags) {
  const t = tags;
  return window.CM6.HighlightStyle.define([
    { tag: [t.keyword, t.controlKeyword, t.moduleKeyword], color: palette.keyword },
    { tag: [t.definitionKeyword, t.operatorKeyword, t.modifier], color: palette.definitionKeyword },
    { tag: [t.string, t.special(t.string)], color: palette.string },
    { tag: [t.number, t.integer, t.float], color: palette.number },
    { tag: [t.bool, t.null], color: palette.bool },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: palette.comment, fontStyle: 'italic' },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: palette.function },
    { tag: [t.typeName, t.className, t.namespace, t.typeOperator], color: palette.typeName },
    { tag: [t.variableName, t.propertyName, t.attributeName], color: palette.variableName },
    { tag: [t.tagName], color: palette.tagName },
    { tag: [t.operator, t.punctuation, t.separator], color: palette.operator },
    { tag: [t.bracket, t.squareBracket, t.paren, t.brace], color: palette.bracket },
    { tag: t.invalid, color: palette.invalid },
    { tag: t.regexp, color: palette.regexp },
    { tag: t.meta, color: palette.meta },
    { tag: t.link, color: palette.link, textDecoration: 'underline' },
    { tag: [t.heading], color: palette.heading, fontWeight: 'bold' },
    { tag: t.strong, color: palette.strong, fontWeight: 'bold' },
    { tag: t.emphasis, color: palette.emphasis, fontStyle: 'italic' },
    { tag: t.atom, color: palette.atom },
    { tag: t.processingInstruction, color: palette.keyword }
  ]);
}

const CMTheme = {
  compartments: null,
  config: null,

  init(config) {
    CMTheme.config = Object.assign({}, config);
    CMTheme.compartments = {
      appearance: new window.CM6.Compartment(),
      highlight: new window.CM6.Compartment(),
      font: new window.CM6.Compartment(),
      wrap: new window.CM6.Compartment(),
      gutter: new window.CM6.Compartment(),
      indent: new window.CM6.Compartment()
    };
    CMTheme.applyDocument();
  },

  applyDocument() {
    const c = CMTheme.config;
    document.documentElement.setAttribute('data-theme', c.theme === 'light' ? 'light' : 'dark');
    document.documentElement.style.setProperty('--editor-font-size', (c.fontSize || 14) + 'px');
    document.documentElement.style.setProperty('--editor-font-family', c.fontFamily || 'Consolas, monospace');
    document.documentElement.style.setProperty('--sidebar-width', (c.sidebarWidth || 260) + 'px');
    document.documentElement.style.setProperty('--panel-height', (c.panelHeight || 220) + 'px');
  },

  setConfig(config) {
    CMTheme.config = Object.assign({}, CMTheme.config, config);
    CMTheme.applyDocument();
  },

  baseExtensions() {
    const { EditorView, keymap, history, defaultKeymap, historyKeymap,
            indentWithTab, indentOnInput, bracketMatching, foldGutter, foldKeymap,
            drawSelection, dropCursor, rectangularSelection, crosshairCursor,
            highlightSpecialChars, highlightActiveLine, highlightActiveLineGutter,
            lineNumbers, closeBrackets, closeBracketsKeymap, autocompletion,
            completionKeymap, search, searchKeymap } = window.CM6;
    return [
      history(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      crosshairCursor(),
      highlightSpecialChars(),
      highlightActiveLine(),
      highlightActiveLineGutter(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      autocompletion(),
      foldGutter(),
      search(),
      keymap.of([
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        ...foldKeymap,
        ...completionKeymap,
        ...searchKeymap,
        indentWithTab
      ])
    ];
  },

  dynamicExtensions() {
    const C = CMTheme.compartments;
    const CM = window.CM6;
    const c = CMTheme.config;
    const dark = c.theme !== 'light';
    return [
      C.appearance.of(CM.EditorView.theme({
        '&': {
          height: '100%',
          fontSize: (c.fontSize || 14) + 'px',
          backgroundColor: dark ? '#1e1e1e' : '#ffffff',
          color: dark ? '#d4d4d4' : '#000000'
        },
        '.cm-scroller': { fontFamily: c.fontFamily || 'Consolas, monospace', lineHeight: '1.55' },
        '.cm-content': { caretColor: dark ? '#aeafad' : '#000000', padding: '10px 0 60px 0' },
        '.cm-cursor, .cm-dropCursor': { borderLeftColor: dark ? '#aeafad' : '#000000', borderLeftWidth: '2px' },
        '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
          { backgroundColor: dark ? '#264f78' : '#add6ff' },
        '.cm-activeLine': { backgroundColor: dark ? '#2a2d2e' : '#f3f3f3' },
        '.cm-activeLineGutter': { backgroundColor: dark ? '#2a2d2e' : '#f3f3f3', color: dark ? '#cccccc' : '#333333' },
        '.cm-gutters': {
          backgroundColor: dark ? '#1e1e1e' : '#ffffff',
          color: dark ? '#858585' : '#a0a0a0',
          border: 'none',
          minWidth: '52px'
        },
        '.cm-foldPlaceholder': { backgroundColor: dark ? '#2d2d2d' : '#e8e8e8', border: 'none', color: dark ? '#cccccc' : '#444444' },
        '.cm-matchingBracket': { backgroundColor: dark ? '#3a3d41' : '#d9e8f5', outline: '1px solid #88888888' },
        '.cm-searchMatch': { backgroundColor: dark ? '#613214' : '#f0a37a55', outline: '1px solid #ea5c0066' },
        '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: dark ? '#ea5c00aa' : '#f0a37aaa' },
        '.cm-panels': { backgroundColor: dark ? '#252526' : '#f3f3f3', color: dark ? '#cccccc' : '#333333' },
        '.cm-tooltip': { backgroundColor: dark ? '#252526' : '#ffffff', border: '1px solid var(--border)', color: 'inherit' },
        '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: dark ? '#094771' : '#0060c0', color: '#ffffff' }
      })),
      C.highlight.of(CM.syntaxHighlighting(
        buildHighlightStyle(dark ? DARK_HIGHLIGHT : LIGHT_HIGHLIGHT, CM.tags)
      )),
      C.wrap.of(c.wordWrap ? CM.EditorView.lineWrapping : []),
      C.gutter.of(c.showLineNumbers === false ? [] : CM.lineNumbers()),
      C.indent.of(CM.indentUnit.of(c.insertSpaces ? ' '.repeat(c.tabSize || 4) : '\t')),
      C.font.of([])
    ];
  },

  updateView(view) {
    if (!view) return;
    const C = CMTheme.compartments;
    const CM = window.CM6;
    const c = CMTheme.config;
    const dark = c.theme !== 'light';
    view.dispatch({
      effects: [
        C.appearance.reconfigure(CM.EditorView.theme({
          '&': {
            height: '100%', fontSize: (c.fontSize || 14) + 'px',
            backgroundColor: dark ? '#1e1e1e' : '#ffffff',
            color: dark ? '#d4d4d4' : '#000000'
          },
          '.cm-scroller': { fontFamily: c.fontFamily || 'Consolas, monospace', lineHeight: '1.55' },
          '.cm-content': { caretColor: dark ? '#aeafad' : '#000000', padding: '10px 0 60px 0' },
          '.cm-cursor, .cm-dropCursor': { borderLeftColor: dark ? '#aeafad' : '#000000', borderLeftWidth: '2px' },
          '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
            { backgroundColor: dark ? '#264f78' : '#add6ff' },
          '.cm-activeLine': { backgroundColor: dark ? '#2a2d2e' : '#f3f3f3' },
          '.cm-activeLineGutter': { backgroundColor: dark ? '#2a2d2e' : '#f3f3f3', color: dark ? '#cccccc' : '#333333' },
          '.cm-gutters': { backgroundColor: dark ? '#1e1e1e' : '#ffffff', color: dark ? '#858585' : '#a0a0a0', border: 'none', minWidth: '52px' },
          '.cm-foldPlaceholder': { backgroundColor: dark ? '#2d2d2d' : '#e8e8e8', border: 'none' },
          '.cm-matchingBracket': { backgroundColor: dark ? '#3a3d41' : '#d9e8f5', outline: '1px solid #88888888' },
          '.cm-searchMatch': { backgroundColor: dark ? '#613214' : '#f0a37a55', outline: '1px solid #ea5c0066' },
          '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: dark ? '#ea5c00aa' : '#f0a37aaa' },
          '.cm-panels': { backgroundColor: dark ? '#252526' : '#f3f3f3', color: dark ? '#cccccc' : '#333333' },
          '.cm-tooltip': { backgroundColor: dark ? '#252526' : '#ffffff', border: '1px solid var(--border)', color: 'inherit' },
          '.cm-tooltip-autocomplete ul li[aria-selected]': { backgroundColor: dark ? '#094771' : '#0060c0', color: '#ffffff' }
        })),
        C.highlight.reconfigure(CM.syntaxHighlighting(
          buildHighlightStyle(dark ? DARK_HIGHLIGHT : LIGHT_HIGHLIGHT, CM.tags)
        )),
        C.wrap.reconfigure(c.wordWrap ? CM.EditorView.lineWrapping : []),
        C.gutter.reconfigure(c.showLineNumbers === false ? [] : CM.lineNumbers()),
        C.indent.reconfigure(CM.indentUnit.of(c.insertSpaces ? ' '.repeat(c.tabSize || 4) : '\t'))
      ]
    });
  }
};

window.CMTheme = CMTheme;
