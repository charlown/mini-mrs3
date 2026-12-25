/* MVVM Core：可观察状态、计算属性与可观察集合（可调用取值函数 + 订阅方法） */
'use strict';

class Observable {
  constructor(initial) {
    let value = initial;
    const subs = new Set();
    const fn = function (next) {
      if (arguments.length === 0) return value;
      if (Object.is(value, next)) return false;
      const prev = value;
      value = next;
      for (const handler of Array.from(subs)) handler(value, prev);
      return true;
    };
    fn.get = () => value;
    fn.set = next => fn(next);
    fn.update = updater => fn(updater(value));
    fn.subscribe = handler => { subs.add(handler); return () => subs.delete(handler); };
    fn.map = evaluator => new Computed(() => evaluator(fn()), [fn]);
    fn._isObservable = true;
    return fn;
  }
}

class Computed {
  constructor(evaluator, deps = []) {
    let value;
    const subs = new Set();
    const fn = function () { return value; };
    fn.get = () => value;
    fn.subscribe = handler => { subs.add(handler); return () => subs.delete(handler); };
    fn.recompute = () => {
      const next = evaluator();
      if (Object.is(value, next)) return false;
      const prev = value;
      value = next;
      for (const handler of Array.from(subs)) handler(value, prev);
      return true;
    };
    fn.dispose = () => {
      for (const unsub of unsubs) unsub();
      unsubs.length = 0;
      subs.clear();
    };
    fn._isObservable = true;
    const unsubs = deps.map(d => d.subscribe(() => fn.recompute()));
    fn.recompute();
    return fn;
  }
}

class ObservableList {
  constructor(items = []) {
    let list = items.slice();
    const subs = new Set();
    const fn = function () { return list; };
    const emit = change => { for (const handler of Array.from(subs)) handler(list, change); };
    fn.get = () => list;
    fn.at = i => list[i];
    fn.slice = () => list.slice();
    fn.toArray = () => list.slice();
    fn.map = evaluator => list.map(evaluator);
    fn.filter = predicate => list.filter(predicate);
    fn.find = predicate => list.find(predicate);
    fn.some = predicate => list.some(predicate);
    fn.every = predicate => list.every(predicate);
    fn.indexOf = item => list.indexOf(item);
    fn.subscribe = handler => { subs.add(handler); return () => subs.delete(handler); };
    fn._emit = emit;
    fn.add = item => { list.push(item); emit({ type: 'add', item }); return item; };
    fn.insert = (index, item) => { list.splice(index, 0, item); emit({ type: 'add', item, index }); };
    fn.removeWhere = predicate => {
      const before = list.length;
      list = list.filter(x => !predicate(x));
      if (list.length !== before) emit({ type: 'remove' });
      return before - list.length;
    };
    fn.replace = items => { list = (items || []).slice(); emit({ type: 'replace' }); return list; };
    fn.clear = () => fn.replace([]);
    fn._isObservable = true;
    return fn;
  }
}

class ViewModel {
  constructor(name) {
    this.name = name || 'ViewModel';
    this._disposables = [];
    this.commands = {};
  }
  command(id, fn) { this.commands[id] = fn.bind(this); return this.commands[id]; }
  track(disposable) { this._disposables.push(disposable); return disposable; }
  dispose() {
    for (const d of this._disposables) { try { d(); } catch (_) {} }
    this._disposables = [];
  }
}

window.Observable = Observable;
window.Computed = Computed;
window.ObservableList = ObservableList;
window.ViewModel = ViewModel;
