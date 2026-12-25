/* MVVM View：clangd 语言服务在 CodeMirror 6 编辑器中的视图适配（补全、悬停、Ctrl+Click 转到定义） */
'use strict';

const LspEditor = {
  isSupported(tabOrPath) {
    const p = typeof tabOrPath === 'string' ? tabOrPath : ((tabOrPath && tabOrPath.path) || '');
    return !!(window.LspPaths && window.LspPaths.isLspFile(p));
  },

  /**
   * 构建 C/C++ 编辑器的 LSP 扩展：
   * - lintGutter()：问题定位栏（与 setDiagnostics 配合显示波浪线与 gutter 标记）
   * - languageData autocomplete：把补全请求交给 clangd
   * - hoverTooltip：悬停显示 clangd 文档
   * - domEventHandlers：Ctrl+Click 转到定义
   */
  extensions(handlers) {
    const CM = window.CM6;
    if (!CM || typeof CM.hoverTooltip !== 'function' || !CM.EditorState) return [];
    const list = [];
    try { if (typeof CM.lintGutter === 'function') list.push(CM.lintGutter()); } catch (_) { /* ignore */ }
    // 注意：languageData 的 provider 在每次补全状态更新时都会被调用，必须返回稳定引用的 source 函数，
    // 否则 autocompletion 每次都会把 source 当成“新源”重新查询（导致循环请求且状态抖动）
    const completionSource = ctx => this._complete(ctx, handlers);
    list.push(CM.EditorState.languageData.of(() => [{ autocomplete: completionSource }]));
    list.push(CM.hoverTooltip((view, pos) => this._hover(view, pos, handlers)));
    if (CM.EditorView && CM.EditorView.domEventHandlers) {
      list.push(CM.EditorView.domEventHandlers({
        mousedown: (event, view) => this._ctrlClick(event, view, handlers)
      }));
    }
    return list;
  },

  _wordMatch(ctx) {
    try { return ctx.matchBefore(/[A-Za-z_][A-Za-z0-9_]*$/); } catch (_) { return null; }
  },

  _memberTrigger(ctx) {
    try { return !!ctx.matchBefore(/(?:->|\.)$/); } catch (_) { return false; }
  },

  async _complete(ctx, handlers) {
    if (!handlers || !handlers.complete) return null;
    const word = this._wordMatch(ctx);
    // 非显式触发时：仅在标识符输入中或成员访问符（. / ->）之后向 clangd 请求，避免每次输入无谓请求
    if (!ctx.explicit && !word && !this._memberTrigger(ctx)) return null;
    const docText = ctx.state.doc.toString();
    const position = window.LspPaths.offsetToPosition(docText, ctx.pos);
    let res = null;
    try {
      res = await handlers.complete({
        position, docText, explicit: !!ctx.explicit,
        triggerCharacter: word ? null : (this._memberTrigger(ctx) ? docText.slice(-1) : undefined)
      });
    } catch (_) { res = null; }
    if (!res || !Array.isArray(res.options) || !res.options.length) return null;
    return { from: word ? word.from : ctx.pos, options: res.options, filter: false };
  },

  _hover(view, pos, handlers) {
    if (!handlers || !handlers.hover) return null;
    const docText = view.state.doc.toString();
    const word = window.LspPaths.wordAt(docText, pos);
    if (!word) return null;
    const position = window.LspPaths.offsetToPosition(docText, pos);
    let p;
    try { p = handlers.hover({ position, docText }); } catch (_) { return null; }
    if (!p || typeof p.then !== 'function') return null;
    return p.then(res => {
      if (!res || !res.markdown) return null;
      let end = word.to;
      if (res.range && res.range.end) {
        const e = window.LspPaths.positionToOffset(docText, res.range.end);
        if (e > end && e <= docText.length) end = e;
      }
      const html = this.renderHover(res.markdown);
      return {
        pos: word.from, end, above: true,
        create() {
          const dom = document.createElement('div');
          dom.className = 'lsp-hover';
          dom.innerHTML = html;
          return { dom };
        }
      };
    }).catch(() => null);
  },

  _ctrlClick(event, view, handlers) {
    if (!handlers || !handlers.definition) return false;
    if (event.button !== 0 || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos == null) return false;
    const docText = view.state.doc.toString();
    if (!window.LspPaths.wordAt(docText, pos)) return false;
    const position = window.LspPaths.offsetToPosition(docText, pos);
    event.preventDefault();
    try { handlers.definition({ position, docText }); } catch (_) { /* ignore */ }
    return true;
  },

  _esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  },

  _inline(s) {
    return this._esc(s)
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  },

  /** 轻量 Markdown 渲染（适配 clangd hover 的标题/代码块/分隔线/列表/行内代码） */
  renderMarkdown(md) {
    const lines = String(md || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let inCode = false, code = [];
    const flushCode = () => {
      if (!code.length) return;
      out.push('<pre class="lsp-md-code">' + this._esc(code.join('\n')) + '</pre>');
      code = [];
    };
    const flushPara = para => {
      if (!para.length) return;
      out.push('<div class="lsp-md-p">' + para.map(l => this._inline(l)).join('<br>') + '</div>');
      para.length = 0;
    };
    let para = [];
    for (const line of lines) {
      if (/^\s*```/.test(line)) {
        if (inCode) { inCode = false; flushCode(); } else { flushPara(para); inCode = true; }
        continue;
      }
      if (inCode) { code.push(line); continue; }
      if (/^\s*---+\s*$/.test(line)) { flushPara(para); out.push('<hr class="lsp-md-hr">'); continue; }
      const h = /^(#{1,6})\s+(.*)$/.exec(line);
      if (h) { flushPara(para); out.push('<div class="lsp-md-h">' + this._inline(h[2]) + '</div>'); continue; }
      const li = /^\s*[-*]\s+(.*)$/.exec(line);
      if (li) { flushPara(para); out.push('<div class="lsp-md-li">• ' + this._inline(li[1]) + '</div>'); continue; }
      if (!line.trim()) { flushPara(para); continue; }
      para.push(line);
    }
    flushPara(para);
    flushCode();
    return out.join('');
  },

  /** clangd hover/文档可能是 MarkupContent、MarkedString 或数组，统一为 Markdown 文本 */
  markdownOf(contents) {
    if (contents == null) return '';
    if (typeof contents === 'string') return contents;
    if (Array.isArray(contents)) return contents.map(c => this.markdownOf(c)).filter(Boolean).join('\n\n');
    if (typeof contents === 'object') {
      if (typeof contents.value === 'string') return contents.value;
      if (typeof contents.language === 'string' && typeof contents.value === 'string') return '```' + contents.language + '\n' + contents.value + '\n```';
    }
    return '';
  },

  renderHover(contents) {
    return this.renderMarkdown(this.markdownOf(contents));
  }
};

window.LspEditor = LspEditor;
