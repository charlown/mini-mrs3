// -*- coding: utf-8 -*-
/* 领域值对象：编辑器文档（不可变语义的内容快照） */
'use strict';

function num(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function str(v, fallback = '') { return v == null ? fallback : String(v); }

class EditorDocument {
  constructor({ path, content = '', savedContent = null, mtime = 0 }) {
    this.path = str(path);
    this.content = str(content);
    this.savedContent = savedContent == null ? this.content : str(savedContent);
    this.mtime = num(mtime);
  }
  get isUntitled() { return /^untitled:/.test(this.path); }
  get isDirty() { return this.content !== this.savedContent; }
  get name() { return this.path.replace(/\\/g, '/').split('/').pop() || this.path; }
  updateContent(content) { this.content = str(content); return this; }
  markSaved(mtime) {
    this.savedContent = this.content;
    if (mtime != null) this.mtime = num(mtime);
    return this;
  }
  toDTO() {
    return {
      path: this.path, name: this.name, content: this.content,
      savedContent: this.savedContent, dirty: this.isDirty,
      mtime: this.mtime, isUntitled: this.isUntitled
    };
  }
}

module.exports = { EditorDocument };
