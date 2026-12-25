/* MVVM Model：文件系统读写、目录、全文搜索 */
'use strict';

class FileModel {
  constructor(api) { this.api = api; }
  readText(path) { return this.api.invoke('fsReadText', path); }
  writeText(path, content) { return this.api.invoke('fsWriteText', path, content); }
  listDir(path) { return this.api.invoke('fsListDir', path); }
  stat(path) { return this.api.invoke('fsStat', path); }
  create(path, isDir) { return this.api.invoke('fsCreate', path, isDir); }
  rename(oldPath, newPath) { return this.api.invoke('fsRename', oldPath, newPath); }
  remove(path) { return this.api.invoke('fsDelete', path); }
  reveal(path) { return this.api.invoke('fsReveal', path); }
  allFiles(root) { return this.api.invoke('fsAllFiles', root); }
  search(arg) { return this.api.invoke('fsSearch', arg); }
}

window.FileModel = FileModel;
