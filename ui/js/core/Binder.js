/* MVVM Core：声明式 DOM 绑定引擎（单向状态同步 + 表单双向绑定） */
'use strict';

const Binder = (() => {
  const registry = new WeakMap();

  function isObservable(obj) {
    return !!obj && typeof obj.subscribe === 'function' && typeof obj.get === 'function';
  }

  function resolve(vm, path) {
    let cur = vm;
    for (const part of path.split('.')) {
      if (cur == null) return undefined;
      cur = cur[part];
    }
    if (typeof cur === 'function') {
      // Observable / Computed / getter 函数统一以无参调用取值
      try { return cur(); } catch (_) { return undefined; }
    }
    return cur;
  }

  function collectSubscriptions(vm, path, onUpdate) {
    const parts = path.split('.');
    const unsubs = [];
    let cur = vm;
    for (let i = 0; i < parts.length; i++) {
      if (cur == null) break;
      const next = cur[parts[i]];
      if (isObservable(next)) unsubs.push(next.subscribe(onUpdate));
      cur = typeof next === 'function' && isObservable(next) ? next.get() : next;
    }
    return unsubs;
  }

  function parseBindings(text) {
    const out = [];
    for (const raw of text.split(';')) {
      const s = raw.trim();
      if (!s) continue;
      const idx = s.indexOf(':');
      if (idx < 0) continue;
      out.push({ key: s.slice(0, idx).trim(), expr: s.slice(idx + 1).trim() });
    }
    return out;
  }

  function parseObject(expr) {
    const body = expr.replace(/^\{/, '').replace(/\}$/, '').trim();
    const out = [];
    if (!body) return out;
    // 仅支持简单扁平键:值对
    let depth = 0, buf = '';
    const chunks = [];
    for (const ch of body) {
      if (ch === '{' || ch === '(') depth++;
      if (ch === '}' || ch === ')') depth--;
      if (ch === ',' && depth === 0) { chunks.push(buf); buf = ''; }
      else buf += ch;
    }
    if (buf.trim()) chunks.push(buf);
    for (const c of chunks) {
      const i = c.indexOf(':');
      if (i > 0) out.push({ key: c.slice(0, i).trim().replace(/^['"]|['"]$/g, ''), expr: c.slice(i + 1).trim() });
    }
    return out;
  }

  function literal(expr) {
    const s = expr.trim();
    if ((s.startsWith("'") && s.endsWith("'")) || (s.startsWith('"') && s.endsWith('"'))) {
      return s.slice(1, -1);
    }
    return undefined;
  }

  function applyOne(el, vm, binding) {
    const { key, expr } = binding;
    if (key === 'text') {
      const lit = literal(expr);
      el.textContent = lit !== undefined ? lit : (resolve(vm, expr) == null ? '' : String(resolve(vm, expr)));
    } else if (key === 'html') {
      el.innerHTML = String(resolve(vm, expr) == null ? '' : resolve(vm, expr));
    } else if (key === 'visible') {
      el.hidden = !resolve(vm, expr);
    } else if (key === 'hidden') {
      el.hidden = !!resolve(vm, expr);
    } else if (key === 'disabled') {
      el.disabled = !!resolve(vm, expr);
    } else if (key === 'value') {
      if (document.activeElement !== el) {
        const v = resolve(vm, expr);
        el.value = v == null ? '' : String(v);
      }
    } else if (key === 'checked') {
      el.checked = !!resolve(vm, expr);
    } else if (key === 'class') {
      for (const item of parseObject(expr)) {
        el.classList.toggle(item.key, !!resolve(vm, item.expr));
      }
    } else if (key === 'attr') {
      for (const item of parseObject(expr)) {
        const val = resolve(vm, item.expr);
        if (val == null || val === false) el.removeAttribute(item.key);
        else el.setAttribute(item.key, val === true ? '' : String(val));
      }
    } else if (key === 'cssvar') {
      for (const item of parseObject(expr)) {
        document.documentElement.style.setProperty(item.key, String(resolve(vm, item.expr)));
      }
    }
  }

  function bind(root, vm) {
    if (!root) return () => {};
    const unsubs = [];
    const nodes = root.querySelectorAll('[data-bind]');
    if (root.hasAttribute && root.hasAttribute('data-bind')) {
      // 允许根节点自身绑定
      nodes.forEach(n => { /* NodeList 遍历 */ });
    }
    const list = Array.from(nodes);
    if (root.hasAttribute && root.hasAttribute('data-bind')) list.unshift(root);

    for (const el of list) {
      const bindings = parseBindings(el.getAttribute('data-bind'));
      const refresh = () => { for (const b of bindings) applyOne(el, vm, b); };
      refresh();
      for (const b of bindings) {
        if (b.key === 'class' || b.key === 'attr' || b.key === 'cssvar') {
          for (const item of parseObject(b.expr)) {
            unsubs.push(...collectSubscriptions(vm, item.expr, refresh));
          }
        } else if (b.key !== 'text' || literal(b.expr) === undefined) {
          unsubs.push(...collectSubscriptions(vm, b.expr, refresh));
        }
      }
      // 表单双向绑定
      for (const b of bindings) {
        if (b.key !== 'value' && b.key !== 'checked') continue;
        const parts = b.expr.split('.');
        let setter = vm;
        for (let i = 0; i < parts.length - 1; i++) setter = setter && setter[parts[i]];
        const target = setter && setter[parts[parts.length - 1]];
        const eventName = el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input';
        const listener = () => {
          const val = b.key === 'checked' ? el.checked : el.value;
          if (isObservable(target)) target.set(val);
          else if (setter) setter[parts[parts.length - 1]] = val;
        };
        el.addEventListener(eventName, listener);
        unsubs.push(() => el.removeEventListener(eventName, listener));
      }
    }
    const dispose = () => unsubs.forEach(u => u());
    const prev = registry.get(root);
    if (prev) prev();
    registry.set(root, dispose);
    return dispose;
  }

  function unbind(root) {
    const prev = registry.get(root);
    if (prev) prev();
    registry.delete(root);
  }

  function refresh(root) {
    const dispose = registry.get(root);
    if (dispose) { dispose(); registry.delete(root); }
  }

  return { bind, unbind, refresh, resolve, isObservable };
})();

window.Binder = Binder;
