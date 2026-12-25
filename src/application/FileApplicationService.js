// -*- coding: utf-8 -*-
/* 应用服务：文件读写、目录浏览、重命名删除、全文搜索 */
'use strict';

class FileApplicationService {
  constructor({ container }) {
    this.fs = container.get('fsRepo');
    this.workbench = container.workbench;
  }

  readText(filePath) { return this.fs.readText(filePath); }
  writeText(filePath, content) { return this.fs.writeText(filePath, content); }
  listDir(dir) { return this.fs.listDir(dir); }
  stat(p) { return this.fs.stat(p); }
  create(p, isDir) { return this.fs.create(p, isDir); }
  rename(oldPath, newPath) { return this.fs.rename(oldPath, newPath); }
  remove(p) { return this.fs.remove(p); }
  reveal(p) { return this.fs.reveal(p); }
  allFiles(root) {
    return this.fs.allFiles(root, this.workbench.config.excludePatterns || []);
  }
  search(arg) {
    return this.fs.search({ ...(arg || {}), excludePatterns: this.workbench.config.excludePatterns || [] });
  }
}

module.exports = { FileApplicationService };
