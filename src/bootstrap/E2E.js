// -*- coding: utf-8 -*-
/* 端到端自检：启动后在渲染进程执行关键用例（仅 GD32 RT-Thread 开发链路），输出 tools/e2e-result.json */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

async function run(container) {
  const result = { architecture: 'DDD + MVVM', scope: 'GD32 RT-Thread only', steps: {}, errors: [] };
  const outFile = process.env.GD32_E2E_OUT || path.join(container.root, 'tools', 'e2e-result.json');
  const shell = container.shell;

  result.console = [];
  shell.onConsoleMessage((ev, level, message, lineNumber, sourceId) => {
    result.console.push(`[L${level}] ${message} (${sourceId}:${lineNumber})`);
    if (level >= 2) result.errors.push('console: ' + message);
  });

  const js = async code => {
    try { return await shell.executeJavaScript(code); }
    catch (err) { result.errors.push('evaluate: ' + String(err && err.message || err)); return null; }
  };
  result.timings = {};
  const step = async (name, code) => {
    const t0 = Date.now();
    try { result.steps[name] = await js(code, name); }
    catch (err) { result.errors.push(name + ': ' + String(err && err.message || err)); }
    result.timings[name] = Date.now() - t0;
  };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  // 准备工作区 E2E 用的临时 GD32 工作区（最小 rtt 结构）与配置快照
  const configFile = path.join(container.userDir, 'config.json');
  let configSnapshot = null;
  try { configSnapshot = fs.readFileSync(configFile, 'utf8'); } catch (_) {}
  const wsTmpRoot = path.join(os.tmpdir(), 'gigadevice-ws-e2e');
  const wsA = path.join(wsTmpRoot, 'ws-a');
  const wsB = path.join(wsTmpRoot, 'ws-b');
  const makeWorkspace = (dir, bspName) => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'rtt', 'include'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'rtt', 'src'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'rtt', 'bsp', 'gd32', 'arm', bspName), { recursive: true });
    const ver = '#define RT_VERSION_MAJOR 5\n#define RT_VERSION_MINOR 3\n#define RT_VERSION_PATCH 1\n';
    fs.writeFileSync(path.join(dir, 'rtt', 'include', 'rtthread.h'), ver);
    fs.writeFileSync(path.join(dir, 'rtt', 'include', 'rtdef.h'), ver);
    fs.writeFileSync(path.join(dir, 'rtt', 'src', 'thread.c'), '/* e2e workspace stub */\n');
    fs.writeFileSync(path.join(dir, 'rtt', 'bsp', 'gd32', 'arm', bspName, 'rtconfig.h'),
      '#define SOC_SERIES_GD32F10x\n#define SOC_GD32F103RC\n');
    fs.writeFileSync(path.join(dir, 'rtt', 'bsp', 'gd32', 'arm', bspName, 'README.md'), '# GD32 ' + bspName + ' (E2E)\n');
  };
  makeWorkspace(wsA, 'ws-demo-a-eval');
  makeWorkspace(wsB, 'ws-demo-b-eval');
  const wsAStr = JSON.stringify(wsA.replace(/\\/g, '/'));
  const wsBStr = JSON.stringify(wsB.replace(/\\/g, '/'));

  await sleep(900);
  for (let i = 0; i < 30; i++) {
    try { if (await shell.executeJavaScript('!!(window.MVVM && window.MVVM.ready)')) break; } catch (_) {}
    await sleep(300);
  }
  await sleep(300);

  await step('layers', 'JSON.stringify({api:!!window.api,cm:!!window.CM6,mvvm:!!window.MVVM,binder:!!window.Binder,observable:!!window.Observable,classes:[typeof ApiGateway,typeof AppViewModel,typeof RttViewModel,typeof RttView,typeof CommandViewModel,typeof BuildViewModel,typeof DebugViewModel],removed:[typeof WchView,typeof WizardView,typeof MrsCommandViewModel],bootError:(document.querySelector("[style*=a33]")||{}).textContent||""})');
  await step('noWchUI', 'JSON.stringify({wchView:!!document.getElementById("view-wch"),wizard:!!document.getElementById("wizard-layer"),wchVm:!!(MVVM.viewModels&&MVVM.viewModels.wch),wizardVm:!!(MVVM.viewModels&&MVVM.viewModels.wizard),activity:[...document.querySelectorAll("#activitybar .activity-btn[data-view]")].map(b=>b.dataset.view),viewRtt:!!document.getElementById("view-rtt")})');
  await step('visibility', 'JSON.stringify({sidebar:document.getElementById("sidebar").hidden,panel:document.getElementById("bottom-panel").hidden,dbgToolbar:document.getElementById("debug-toolbar").hidden,dbgHidden:MVVM.viewModels.debug.toolbarHidden(),homeVisible:MVVM.app.homeVisible()})');
  await step('styles', 'JSON.stringify({theme:document.documentElement.getAttribute("data-theme"),titlebar:getComputedStyle(document.getElementById("titlebar")).backgroundColor,toolbar:getComputedStyle(document.getElementById("ide-toolbar")).backgroundColor,sidebar:getComputedStyle(document.getElementById("sidebar")).backgroundColor,statusbar:getComputedStyle(document.getElementById("statusbar")).backgroundColor})');
  await step('env', '(async()=>{const e=await api.rttEnvironment();const norm=v=>String(v||"").replace(/\\\\/g,"/").toLowerCase();const root=norm(e.root),dir=norm(e.toolchainDir);return JSON.stringify({reachable:e.reachable,rttRoot:e.rttRoot,version:e.rttVersion,toolchainDir:e.toolchainDir,bsps:e.bsps.length,arm:e.bsps.filter(b=>b.arch==="arm").length,riscV:e.bsps.filter(b=>b.arch==="risc-v").length,scons:!!(e.scons&&e.scons.ready),openocd:!!(e.openocd&&e.openocd.exe),gdlink:!!(e.gdlinkGdbServer&&e.gdlinkGdbServer.ready),debuggers:(e.debuggers||[]).map(d=>d.key+":"+d.available),workspaceToolchain:!!dir&&!!root&&dir===root+"/toolchain"&&e.toolchains.length===3&&e.toolchains.every(t=>t.ready&&norm(t.compiler).startsWith(dir+"/")&&norm(t.debugger).startsWith(dir+"/")),openocdInWorkspace:!!root&&norm(e.openocd&&e.openocd.exe).startsWith(root+"/debugger/"),debuggersInWorkspace:!!root&&(e.debuggers||[]).every(d=>norm(d.path).startsWith(root+"/debugger/")),toolchains:e.toolchains.map(t=>t.key+":"+t.label+":"+t.ready),errors:e.errors});})()');
  await step('layout', '(()=>{const q=s=>document.querySelector(s);const box=el=>{if(!el)return null;const r=el.getBoundingClientRect();return [Math.round(r.left),Math.round(r.width),Math.round(r.height)]};return JSON.stringify({iw:window.innerWidth,ih:window.innerHeight,dpr:window.devicePixelRatio,rootFont:getComputedStyle(document.documentElement).fontSize,bodyW:document.body.clientWidth,welcome:box(q("#welcome")),page:box(q(".gh-page")),wrap:box(q(".gh-wrap")),hero:box(q(".gh-hero")),stats:box(q(".gh-stats")),grid:box(q(".gh-bsp-grid")),bsp:box(q(".gh-bsp")),main:box(q("#main-area")),editorHost:box(q("#editor-host")),sidebarHidden:document.getElementById("sidebar").hidden,welcomeScroll:q("#welcome").scrollHeight,hscroll:q("#welcome").scrollWidth>q("#welcome").clientWidth});})()');
  await step('homeView', '(async()=>{MVVM.app.showView("rtt");await new Promise(r=>setTimeout(r,120));const w=document.getElementById("welcome");const grid=w.querySelector(".gh-bsp-grid");return JSON.stringify({home:!!w&&getComputedStyle(w).display!=="none",title:(w.querySelector(".gh-title")||{}).textContent||"",state:((w.querySelector(".gh-state")||{}).textContent||"").trim(),root:((w.querySelector(".gh-root")||{}).textContent||"").trim(),stats:[...w.querySelectorAll(".gh-stat b")].map(e=>e.textContent),toolCards:w.querySelectorAll(".gh-tool:not(.gh-dbg)").length,dbgCards:w.querySelectorAll(".gh-dbg").length,toolNames:[...w.querySelectorAll(".gh-tool:not(.gh-dbg) .gh-card-name")].map(e=>e.textContent),dbgNames:[...w.querySelectorAll(".gh-dbg .gh-card-name")].map(e=>e.textContent),bspCards:w.querySelectorAll(".gh-bsp").length,selected:w.querySelectorAll(".gh-bsp.sel").length,bspCols:grid?getComputedStyle(grid).gridTemplateColumns.split(" ").length:0,tabs:[...w.querySelectorAll(".gh-tab")].map(e=>e.textContent.replace(/\\s+/g," ").trim()),rttCard:!!w.querySelector(".gh-rt-card"),sidebarHidden:document.getElementById("sidebar").hidden,status:((w.querySelector("#gh-status")||{}).textContent)||"",toolbar:document.getElementById("tb-toolchain").textContent,statusBsp:document.getElementById("sb-bsp").textContent});})()');
  const wsCode = `(async()=>{
    const WS_A = wsAStr, WS_B = wsBStr;
    const key = p => String(p||'').replace(/\\\\/g,'/').replace(/\\/+$/,'').toLowerCase();
    const sleep = ms => new Promise(r=>setTimeout(r,ms));
    const rows = () => [...document.querySelectorAll('.gh-ws-item')];
    const rowOf = p => rows().find(li => key(li.dataset.path) === key(p));
    const out = {};
    out.initial = { list: MVVM.rtt.workspaces().slice(), active: MVVM.rtt.activeRoot(), panelBefore: !!document.getElementById('gh-ws-panel') };
    document.getElementById('gh-ws-toggle').click();
    await sleep(120);
    out.opened = { open: !!document.getElementById('gh-ws-panel'), chipOpen: document.getElementById('gh-ws-toggle').classList.contains('open'), items: rows().length, activeItems: rows().filter(li=>li.classList.contains('is-active')).length, hasInput: !!document.getElementById('gh-ws-input'), hasBrowse: !!document.getElementById('gh-ws-browse'), hasAdd: !!document.getElementById('gh-ws-add-btn') };
    const inp = document.getElementById('gh-ws-input');
    inp.value = 'Z:/no-such-gd32-workspace'; inp.dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('gh-ws-add-btn').click();
    await sleep(450);
    out.invalid = { error: MVVM.rtt.wsError(), msg: (document.getElementById('gh-ws-msg')||{}).textContent||'', listLen: MVVM.rtt.workspaces().length, active: MVVM.rtt.activeRoot(), inputKept: (document.getElementById('gh-ws-input')||{}).value||'' };
    document.getElementById('gh-ws-input').value = WS_A; document.getElementById('gh-ws-input').dispatchEvent(new Event('input',{bubbles:true}));
    document.getElementById('gh-ws-add-btn').click();
    await sleep(700);
    out.added = { list: MVVM.rtt.workspaces().slice(), active: MVVM.rtt.activeRoot(), root: MVVM.rtt.env().root, bsps: (MVVM.rtt.env().bsps||[]).length, chip: ((document.querySelector('.gh-root span')||{}).textContent||'').trim(), rows: rows().length, activeRows: rows().filter(li=>li.classList.contains('is-active')).length, activeName: ((document.querySelector('.gh-ws-item.is-active .gh-ws-name')||{}).textContent||''), draftCleared: (document.getElementById('gh-ws-input')||{}).value === '', persisted: (MVVM.app.config().gd32Workspaces||[]).slice(), persistedActive: MVVM.app.config().gd32ActiveWorkspace||'' };
    const rA = rowOf(WS_A);
    const editA = rA && rA.querySelector('[data-ws-act="edit"]');
    if (editA) editA.click();
    await sleep(150);
    let editInput = document.getElementById('gh-ws-edit-input');
    out.editOpen = { hasEdit: !!editInput, value: editInput ? editInput.value : '' };
    if (editInput) { editInput.value = WS_B; editInput.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('gh-ws-edit-save').click(); }
    await sleep(700);
    out.updated = { list: MVVM.rtt.workspaces().slice(), active: MVVM.rtt.activeRoot(), root: MVVM.rtt.env().root, bsps: (MVVM.rtt.env().bsps||[]).length, chip: ((document.querySelector('.gh-root span')||{}).textContent||'').trim(), hasB: !!rowOf(WS_B), hasA: !!rowOf(WS_A), persisted: (MVVM.app.config().gd32Workspaces||[]).slice() };
    const rB = rowOf(WS_B);
    const editB = rB && rB.querySelector('[data-ws-act="edit"]');
    if (editB) editB.click();
    await sleep(150);
    editInput = document.getElementById('gh-ws-edit-input');
    if (editInput) { editInput.value = 'Z:/missing-ws'; editInput.dispatchEvent(new Event('input',{bubbles:true})); document.getElementById('gh-ws-edit-save').click(); }
    await sleep(500);
    out.editRejected = { error: MVVM.rtt.wsError(), list: MVVM.rtt.workspaces().slice(), active: MVVM.rtt.activeRoot(), stillEditing: !!document.getElementById('gh-ws-edit-input'), editValue: (document.getElementById('gh-ws-edit-input')||{}).value||'' };
    const cancelBtn = document.getElementById('gh-ws-edit-cancel');
    if (cancelBtn) cancelBtn.click();
    await sleep(150);
    const orig = out.initial.list[0];
    const rO = rowOf(orig);
    const swO = rO && rO.querySelector('[data-ws-act="switch"]');
    if (swO) swO.click();
    await sleep(900);
    out.switchedBack = { active: MVVM.rtt.activeRoot(), root: MVVM.rtt.env().root, bsps: (MVVM.rtt.env().bsps||[]).length, chip: ((document.querySelector('.gh-root span')||{}).textContent||'').trim(), activeName: ((document.querySelector('.gh-ws-item.is-active .gh-ws-name')||{}).textContent||''), persistedActive: MVVM.app.config().gd32ActiveWorkspace||'' };
    const rB2 = rowOf(WS_B);
    const rmBtn = rB2 && rB2.querySelector('[data-ws-act="remove"]');
    if (rmBtn) rmBtn.click();
    await sleep(550);
    const lastRow = rows()[0];
    const lastRm = lastRow && lastRow.querySelector('[data-ws-act="remove"]');
    out.removed = { list: MVVM.rtt.workspaces().slice(), active: MVVM.rtt.activeRoot(), bsps: (MVVM.rtt.env().bsps||[]).length, rows: rows().length, persisted: (MVVM.app.config().gd32Workspaces||[]).slice(), lastRemoveDisabled: !!(lastRm && lastRm.disabled) };
    document.getElementById('gh-ws-close').click();
    await sleep(120);
    out.closed = { panel: !!document.getElementById('gh-ws-panel'), chipOpen: document.getElementById('gh-ws-toggle').classList.contains('open') };
    return JSON.stringify(out);
  })()`.replace('wsAStr', wsAStr).replace('wsBStr', wsBStr);
  await step('workspaces', wsCode);
  await step('selectBsp', '(async()=>{MVVM.rtt.selectBsp("arm/gd32103c-eval");await new Promise(r=>setTimeout(r,150));const b=MVVM.rtt.selectedBsp();const tc=MVVM.rtt.selectedToolchain();const d=document.getElementById("gh-detail");return JSON.stringify({bsp:b&&b.name,toolchain:tc&&tc.label,cc:tc&&tc.compiler,gdb:tc&&tc.debugger,statusBsp:document.getElementById("sb-bsp").textContent,statusArch:document.getElementById("sb-arch").textContent,detailName:((d.querySelector(".gh-detail-name")||{}).textContent||"").replace(/\\s+/g," ").trim(),detailPath:((d.querySelector(".gh-path")||{}).textContent)||"",hasBuild:!!document.getElementById("gh-build"),hasOpen:!!document.getElementById("gh-open"),selectedInList:document.querySelectorAll(".gh-bsp.sel").length,selName:((document.querySelector(".gh-bsp.sel .gh-bsp-name")||{}).textContent)||""});})()');
  await step('bspFilter', '(async()=>{const tab=document.querySelector(".gh-tab[data-arch=risc-v]");tab.click();await new Promise(r=>setTimeout(r,90));const rv=document.querySelectorAll(".gh-bsp").length;const inp=document.getElementById("gh-search");inp.value="gd32vw";inp.dispatchEvent(new Event("input",{bubbles:true}));await new Promise(r=>setTimeout(r,90));const hit=document.querySelectorAll(".gh-bsp").length;const hitName=((document.querySelector(".gh-bsp .gh-bsp-name")||{}).textContent)||"";document.querySelector(".gh-tab[data-arch=all]").click();inp.value="";inp.dispatchEvent(new Event("input",{bubbles:true}));await new Promise(r=>setTimeout(r,90));return JSON.stringify({riscv:rv,searchHits:hit,hitName,afterAll:document.querySelectorAll(".gh-bsp").length,activeTabs:[...document.querySelectorAll(".gh-tab.active")].map(e=>e.textContent.replace(/\\s+/g," ").trim())});})()');
  await step('openBsp', '(async()=>{const r=await MVVM.rtt.openBsp();await new Promise(r=>setTimeout(r,700));return JSON.stringify({ok:r&&r.ok,bsp:r&&r.bsp&&r.bsp.name,workspace:MVVM.app.workspace(),treeRows:document.querySelectorAll(".tree-row").length,homeVisible:MVVM.app.homeVisible(),welcomeDisplay:getComputedStyle(document.getElementById("welcome")).display,title:document.title});})()');
  await step('openFile', '(async()=>{const p=MVVM.app.workspace().replace(/\\\\/g,"/")+"/applications/main.c";await MVVM.app.openFile(p);await new Promise(r=>setTimeout(r,300));return JSON.stringify({tabs:MVVM.editor.tabs().length,lines:MVVM.editor.activeView().state.doc.lines,tokens:document.querySelectorAll(".cm-editor span").length,active:(MVVM.editor.activeTab()||{}).name});})()');
  await step('rttBuild', '(async()=>{await MVVM.rtt.build("build");for(let i=0;i<300&&MVVM.rtt.busy();i++)await new Promise(r=>setTimeout(r,500));await new Promise(r=>setTimeout(r,400));const t=MVVM.rtt.task();const log=(t&&t.log)||"";return JSON.stringify({status:t&&t.status,exit:t&&t.exitCode,ms:t&&t.durationMs,elf:!!(t&&t.artifacts&&t.artifacts.elf),elfSize:t&&t.artifacts&&t.artifacts.elf&&t.artifacts.elf.size,statusText:((document.getElementById("gh-status")||{}).textContent)||"",detailText:((document.getElementById("gh-detail")||{}).innerText||"").replace(/\\s+/g," ").slice(0,260),logTail:log.slice(-160)});})()');
  await step('riscvBuild', '(async()=>{MVVM.rtt.selectBsp("risc-v/gd32vf103r-start");await new Promise(r=>setTimeout(r,180));await MVVM.rtt.build("build");for(let i=0;i<300&&MVVM.rtt.busy();i++)await new Promise(r=>setTimeout(r,500));await new Promise(r=>setTimeout(r,300));const t=MVVM.rtt.task();const log=(t&&t.log)||"";const m=log.match(/flash:\\s+(\\d+)\\s+B/);const flash=m?Number(m[1]):null;MVVM.rtt.selectBsp("arm/gd32103c-eval");await new Promise(r=>setTimeout(r,120));return JSON.stringify({status:t&&t.status,exit:t&&t.exitCode,flash,optimized:log.includes("尺寸优化"),elf:!!(t&&t.artifacts&&t.artifacts.elf),bin:t&&t.artifacts&&t.artifacts.bin&&t.artifacts.bin.size,logTail:log.slice(-220)});})()');
  await step('explorerCompiledSources', `(async()=>{
    const sleep = ms => new Promise(r=>setTimeout(r,ms));
    MVVM.app.showView('explorer');
    let state = null;
    for (let i=0; i<200; i++) {
      state = MVVM.explorer.compiled();
      if (state && document.querySelector('.tree-row.tree-project-root')) break;
      await sleep(500);
    }
    await sleep(300);
    const nodes = MVVM.explorer.visibleNodes();
    const domRows = document.querySelectorAll('.tree-row').length;
    const topDirs = nodes.filter(n => n.type === 'dir' && n.depth === 1).map(n => n.name);
    const blueRows = [...document.querySelectorAll('.tree-row.compiled-src .tree-name.compiled-file')];
    const plainRows = [...document.querySelectorAll('.tree-row:not(.compiled-src) .tree-name')];
    const blueColor = blueRows.length ? getComputedStyle(blueRows[0]).color : '';
    const plainColor = plainRows.length ? getComputedStyle(plainRows[0]).color : '';
    const blueExts = [...new Set(blueRows.map(e => String(e.textContent).split('.').pop().toLowerCase()))].sort();
    return JSON.stringify({
      count: state && state.count,
      headerCount: state && state.headerCount,
      rootExists: !!document.querySelector('.tree-row.tree-project-root'),
      hasVirtualRoot: !!document.querySelector('.tree-row.tree-virtual-root'),
      topDirs,
      visibleBlue: nodes.filter(n => n.type === 'file' && n.compiled).length,
      blueDomRows: document.querySelectorAll('.tree-row.compiled-src').length,
      blueColor, plainColor, blueExts,
      domRows, nodeCount: nodes.length
    });
  })()`);
  {
    try {
      const ec = JSON.parse(result.steps.explorerCompiledSources || '{}');
      const hasTop = ['bsp', 'components', 'libcpu', 'src'].every(d => (ec.topDirs || []).some(n => n === d || n.startsWith(d + '/')));
      if (!ec.rootExists || ec.hasVirtualRoot || !ec.count || !ec.headerCount || !hasTop
        || !ec.visibleBlue || ec.blueDomRows !== ec.visibleBlue
        || !ec.blueColor || ec.blueColor === ec.plainColor || ec.blueColor !== 'rgb(13, 132, 216)'
        || !ec.blueExts.includes('c') || !ec.blueExts.includes('h')
        || ec.domRows !== ec.nodeCount) {
        result.errors.push('explorerCompiledSources: ' + JSON.stringify(ec));
      }
    } catch (err) {
      result.errors.push('explorerCompiledSources: ' + String(err && err.message || err));
    }
  }
  await step('projectSearch', `(async()=>{
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const out = {};
    const ws = String(MVVM.app.workspace() || '').replace(/\\\\/g, '/');
    const projectRoot = String(MVVM.explorer.treeRoot() || '').replace(/\\\\/g, '/');
    out.ws = ws; out.projectRoot = projectRoot;
    out.hasCompiled = (MVVM.explorer.compiledPaths() || []).length > 0;
    const mainPath = ws + '/applications/main.c';
    await MVVM.app.openFile(mainPath);
    await sleep(250);
    const tab = MVVM.editor.activeTab();
    const view = tab && tab.view;
    const lines = view.state.doc.toString().split('\\n');
    let li = lines.findIndex(l => /rt_pin_write\\(/.test(l));
    if (li < 0) li = lines.findIndex(l => /rt_pin_write/.test(l));
    const ci = li >= 0 ? lines[li].indexOf('rt_pin_write') : 0;
    out.activeTab = tab && tab.name;
    out.sourceLine = li + 1;
    MVVM.app.services.editorPort.revealLine(view, li + 1, ci + 1, true, 'rt_pin_write'.length);
    await sleep(80);
    out.selection = MVVM.editor.selectedText();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    await sleep(200);
    out.afterShortcut = { view: MVVM.app.activeView(), query: MVVM.search.query(), sidebar: document.getElementById('sidebar').hidden === false, title: (document.getElementById('sidebar-title') || {}).textContent || '' };
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {
      const s = MVVM.search.summary();
      if (!/正在查找/.test(s) && /个结果|未找到|失败|无效/.test(s)) break;
      await sleep(200);
    }
    const results = MVVM.search.results().slice();
    const files = [...new Set(results.map(r => r.path))];
    out.summary = MVVM.search.summary();
    out.resultCount = results.length;
    out.fileCount = files.length;
    out.scope = { id: MVVM.search.scope(), root: MVVM.search.scopeRoot(), options: MVVM.search.scopeOptions().map(o => o.id + ':' + o.label), label: MVVM.search._scopeText(MVVM.search.activeScope()) };
    out.hasMain = results.some(r => /gd32103c-eval\\/applications\\/main\\.c$/.test(String(r.rel || '')));
    out.outsideBsp = results.some(r => /^(components|src|include|libcpu)\\//.test(String(r.rel || '')));
    out.otherBspExcluded = results.every(r => !/^bsp\\/(?!gd32)/.test(String(r.rel || '')));
    out.dom = { groups: document.querySelectorAll('#gs-results .search-group').length, hits: document.querySelectorAll('#gs-results .search-hit').length, scopeOptions: document.querySelectorAll('#gs-scope option').length, scopeVal: (document.getElementById('gs-scope') || {}).value, scopeRootText: (document.getElementById('gs-scope-root') || {}).textContent || '' };
    const target = results.find(r => /^(components|src|libcpu)\\//.test(String(r.rel || ''))) || results.find(r => /\\/applications\\/main\\.c$/.test(String(r.rel || '')));
    out.clickTarget = target ? { rel: target.rel, line: target.line, col: target.col } : null;
    const rows = [...document.querySelectorAll('#gs-results .search-hit')];
    const row = target ? rows.find(el => el.dataset.path === target.path && Number(el.dataset.line) === target.line) : null;
    out.rowFound = !!row;
    if (row) { row.click(); await sleep(700); }
    const at = MVVM.editor.activeTab();
    const av = at && at.view;
    const sel = av ? av.state.selection.main : null;
    out.opened = { path: at && at.path, line: av && sel ? av.state.doc.lineAt(sel.from).number : 0, selected: av && sel && !sel.empty ? av.state.sliceDoc(sel.from, sel.to) : '' };
    out.jumpOk = !!(target && at && at.path === target.path && out.opened.line === target.line && out.opened.selected.toLowerCase() === 'rt_pin_write');
    const ex = ['node_modules', '.git', '__pycache__', '.venv', 'dist', 'build', '.DS_Store'];
    const onlyC = await api.fsSearch({ root: ws, roots: [ws], query: 'rt_pin_write', include: '*.c', excludePatterns: ex, maxResults: 50 });
    out.globC = { ok: onlyC && onlyC.ok, hits: onlyC && onlyC.results && onlyC.results.length, allC: !!(onlyC && onlyC.results && onlyC.results.every(r => /\\.c$/i.test(r.path))) };
    const onlyHC = await api.fsSearch({ root: ws, roots: [ws], query: 'rt_pin_write', include: '*.{h,c}', excludePatterns: ex, maxResults: 50 });
    out.globHC = { ok: onlyHC && onlyHC.ok, hits: onlyHC && onlyHC.results && onlyHC.results.length, allHC: !!(onlyHC && onlyHC.results && onlyHC.results.every(r => /\\.[ch]$/i.test(r.path))) };
    const badRe = await api.fsSearch({ root: ws, roots: [ws], query: '[', regex: true, excludePatterns: ex });
    out.badRegex = { ok: badRe && badRe.ok, error: (badRe && badRe.error) || '' };
    return JSON.stringify(out);
  })()`);
  {
    try {
      const ps = JSON.parse(result.steps.projectSearch || '{}');
      const ok = ps.selection === 'rt_pin_write'
        && ps.afterShortcut && ps.afterShortcut.view === 'search' && ps.afterShortcut.query === 'rt_pin_write'
        && ps.resultCount > 0 && ps.hasMain && ps.outsideBsp && ps.otherBspExcluded
        && ps.scope && ps.scope.id === 'project' && /\/rtt$/.test(String(ps.scope.root).replace(/\\/g, '/'))
        && ps.scope.options.some(x => /^project:/.test(x)) && ps.scope.options.some(x => /^bsp:/.test(x))
        && ps.dom && ps.dom.groups > 0 && ps.dom.hits > 0 && ps.dom.scopeOptions >= 2 && ps.dom.scopeVal === 'project'
        && ps.rowFound && ps.jumpOk
        && ps.globC && ps.globC.ok && ps.globC.hits > 0 && ps.globC.allC
        && ps.globHC && ps.globHC.ok && ps.globHC.hits > 0 && ps.globHC.allHC
        && ps.badRegex && ps.badRegex.ok === false && /正则/.test(ps.badRegex.error);
      if (!ok) result.errors.push('projectSearch: ' + JSON.stringify(ps));
    } catch (err) {
      result.errors.push('projectSearch: ' + String(err && err.message || err));
    }
  }
  await step('riscvDownloadGdlink', `(async()=>{
    const root = MVVM.rtt.activeRoot();
    const env = await api.rttEnvironment({ root });
    const ready = !!(env.openocd && env.openocd.exe && env.openocd.scripts) && env.reachable;
    MVVM.rtt.selectBsp('risc-v/gd32vf103r-start');
    await new Promise(r=>setTimeout(r,150));
    let snap = null;
    const seen = new Set();
    if (ready) {
      await api.rttDownload({ bspId: 'risc-v/gd32vf103r-start', root });
      snap = await api.rttDownloadSnapshot();
      for (let i=0; i<240 && snap && snap.status==='running'; i++) {
        await new Promise(r=>setTimeout(r,500));
        snap = await api.rttDownloadSnapshot();
        if (snap) seen.add(snap.progress);
      }
    }
    MVVM.rtt.selectBsp('arm/gd32103c-eval');
    await new Promise(r=>setTimeout(r,120));
    const log = (snap && snap.log) || '';
    return JSON.stringify({ ready, status: snap && snap.status, backend: snap && snap.backend, error: (snap && snap.error) || '', ms: snap && snap.durationMs, flashSize: snap && snap.flashSize, loadSize: snap && snap.loadSize, verified: snap && snap.verified, verifiedBytes: snap && snap.verifiedBytes, progressSteps: seen.size, maxProgress: seen.size ? Math.max(...seen) : 0, bspPinned: log.includes('# 指定 BSP: gd32vf103r-start'), hasDownloadOk: log.includes('# Flash 写入完成') && log.includes('# Flash 读回校验通过'), hasCmsisDap: log.includes('CMSIS-DAP: Interface ready'), hasReadbackVerify: log.includes('# Flash 读回校验通过'), hasCliScript: log.includes('gdlinkscript.gdlink'), hasPacketError: log.includes('Ignoring packet error'), settingsBackend: (MVVM.app.config() || {}).downloadBackend || 'auto' });
  })()`);
  await step('riscvBuildDownload', `(async()=>{
    MVVM.rtt.selectBsp('risc-v/gd32vf103r-start');
    await new Promise(r=>setTimeout(r,120));
    const res = await MVVM.rtt.buildAndDownload('risc-v/gd32vf103r-start');
    for (let i=0; i<300 && MVVM.rtt.downloadBusy(); i++) await new Promise(r=>setTimeout(r,500));
    const snap = MVVM.rtt.downloadSnapshot ? await MVVM.rtt.downloadSnapshot() : await api.rttDownloadSnapshot();
    const log = (snap && snap.log) || '';
    const buildTask = MVVM.rtt.task();
    MVVM.rtt.selectBsp('arm/gd32103c-eval');
    await new Promise(r=>setTimeout(r,120));
    return JSON.stringify({ ok: res && res.ok, status: snap && snap.status, backend: snap && snap.backend, bspId: snap && snap.bspId, buildStatus: buildTask && buildTask.status, flashSize: snap && snap.flashSize, loadSize: snap && snap.loadSize, verified: snap && snap.verified, verifiedBytes: snap && snap.verifiedBytes, hasDownloadOk: log.includes('# Flash 写入完成') && log.includes('# Flash 读回校验通过'), hasCmsisDap: log.includes('CMSIS-DAP: Interface ready'), hasReadbackVerify: log.includes('# Flash 读回校验通过'), hasCliScript: log.includes('gdlinkscript.gdlink'), hasPacketError: log.includes('Ignoring packet error'), error: (snap && snap.error) || (res && res.error) || '' });
  })()`);
  await step('downloadUI', '(async()=>{MVVM.app.showView("rtt");await new Promise(r=>setTimeout(r,160));const btn=document.getElementById("gh-download");const tb=document.querySelector("#ide-toolbar [data-cmd=download]");const cmd=MVVM.app.commands.find(c=>c.id==="download");const bd=MVVM.app.commands.find(c=>c.id==="buildDownload");return JSON.stringify({btnExists:!!btn,btnDisabled:btn?btn.disabled:null,btnText:((btn&&btn.textContent)||"").trim(),btnTitle:(btn&&btn.title)||"",toolbar:!!tb,command:!!cmd,cmdKey:cmd&&cmd.key,cmdLabel:cmd&&cmd.label,buildDownloadBtn:!!document.getElementById("gh-build-download"),buildDownloadToolbar:!!document.querySelector("#ide-toolbar [data-cmd=buildDownload]"),buildDownloadCmd:!!bd,buildDownloadKey:bd&&bd.key,buildEnabled:document.getElementById("gh-build")&&!document.getElementById("gh-build").disabled,buildDlbar:!!document.getElementById("build-dlbar"),buildDlbarPct:((document.querySelector("#build-dlbar .gh-dlbar-pct")||{}).textContent||""),status:(document.getElementById("gh-status")||{}).textContent||""});})()');
  await step('download', `(async()=>{
    const sleep = ms => new Promise(r=>setTimeout(r,ms));
    const root = MVVM.rtt.activeRoot();
    const bad = await api.rttDownload({ bspId: 'arm/no-such-bsp', root });
    const start = await api.rttDownload({ bspId: 'arm/gd32103c-eval', root });
    let snap = await api.rttDownloadSnapshot();
    for (let i = 0; i < 45 && snap && snap.status === 'running'; i++) { await sleep(300); snap = await api.rttDownloadSnapshot(); }
    let cancelled = false;
    if (snap && snap.status === 'running') {
      cancelled = true;
      await api.rttDownloadCancel();
      for (let i = 0; i < 20 && snap && snap.status === 'running'; i++) { await sleep(250); snap = await api.rttDownloadSnapshot(); }
    }
    await sleep(250);
    MVVM.app.showView('rtt'); await sleep(200);
    const bar = document.getElementById('gh-dlbar');
    const btn = document.getElementById('gh-download');
    const lines = MVVM.build.lines().map(l => String(l.text));
    return JSON.stringify({
      invalid: { ok: bad && bad.ok, error: (bad && bad.error) || '' },
      start: { ok: start && start.ok, status: start && start.task && start.task.status, error: (start && start.error) || '' },
      cancelled,
      task: snap ? { status: snap.status, exit: snap.exitCode, ms: snap.durationMs, stage: snap.stage, progress: snap.progress, error: snap.error || '', elf: snap.elf && snap.elf.size } : null,
      bar: bar ? { cls: bar.className.replace('gh-dlbar', '').trim(), status: bar.dataset.status, title: ((bar.querySelector('.gh-dlbar-title span') || {}).textContent || ''), pct: ((bar.querySelector('.gh-dlbar-pct') || {}).textContent || ''), err: ((bar.querySelector('.gh-dlbar-err') || {}).textContent || '') } : null,
      btn: { disabled: btn && btn.disabled, text: ((btn && btn.textContent) || '').trim() },
      vmTask: MVVM.rtt.downloadTask() ? { status: MVVM.rtt.downloadTask().status, error: MVVM.rtt.downloadTask().error || '' } : null,
      vmBusy: MVVM.rtt.downloadBusy(),
      logHasStart: lines.some(t => t.includes('下载到芯片')),
      logHasDone: lines.some(t => /\\[下载(完成|失败|已取消)\\]/.test(t)),
      logTail: lines.filter(t => /下载|Programming|Verified|Assertion|Error|failed/i.test(t)).slice(-4),
      status: (document.getElementById('gh-status') || {}).textContent || ''
    });
  })()`);
  await step('buildPanel', 'JSON.stringify({lines:MVVM.build.lines().length,problems:MVVM.build.problems().length,lastStatus:(MVVM.build.lastResult()&&MVVM.build.lastResult().task&&MVVM.build.lastResult().task.status)||null,panelVisible:MVVM.app.panelVisible(),downloadLines:MVVM.build.lines().filter(l=>/下载/.test(l.text)).length})');
  await step('backHome', '(async()=>{MVVM.app.showView("rtt");await new Promise(r=>setTimeout(r,160));const w=document.getElementById("welcome");return JSON.stringify({homeVisible:MVVM.app.homeVisible(),welcomeDisplay:getComputedStyle(w).display,panesDisplay:document.getElementById("editor-panes").style.display,activeTabHighlight:!!document.querySelector(".tab.active"),tabCount:document.querySelectorAll(".tab").length,sidebarHidden:document.getElementById("sidebar").hidden,detailName:((document.querySelector(".gh-detail-name")||{}).textContent||"").replace(/\\s+/g," ").trim(),elfBadge:((document.querySelector(".gh-detail-flags .gh-badge.neutral")||{}).textContent||"").trim(),status:((w.querySelector("#gh-status")||{}).textContent)||"",statusToolchain:document.getElementById("sb-toolchain").textContent,statusWorkspace:document.getElementById("sb-workspace").textContent});})()');
  await step('debugUI', '(async()=>{MVVM.app.showView("debug");await new Promise(r=>setTimeout(r,120));return JSON.stringify({sidebar:document.getElementById("sidebar-title").textContent,breakpoints:MVVM.debug.breakpointCount(),hasPanel:!!document.getElementById("debug-panel"),homeVisible:MVVM.app.homeVisible()});})()');

  // 真实硬件调试链路：F5 启动 / F10 跳过 / Shift+F10 进入 / Ctrl+F10 跳出 /
  // F9 断点 / F5 继续 / F6 暂停 / Shift+F5 停止
  // 说明：合成键盘事件直接派发到页面，由 LayoutView 兜底映射处理（F10 在 Windows 下
  // 物理按键走主进程窗口钩子 ElectronShell._bindFunctionKeys，页面拿不到该事件）。
  await step('debugLive', `(async()=>{
    const sleep=ms=>new Promise(r=>setTimeout(r,ms));
    const key=(k,o)=>document.dispatchEvent(new KeyboardEvent("keydown",Object.assign({key:k,bubbles:true,cancelable:true},o||{})));
    const wait=async(fn,ms)=>{const t=Date.now();while(Date.now()-t<ms){try{if(fn())return true;}catch(_){}await sleep(120);}return false;};
    const snap=()=>MVVM.rtt.debugSession()||{};
    const out={keys:{}};
    MVVM.app.showView("rtt");
    MVVM.rtt.selectBsp("arm/gd32e230-lckfb");
    await sleep(220);
    const bsp=MVVM.rtt.selectedBsp();
    out.bsp=bsp&&bsp.name;
    out.elf=!!(bsp&&bsp.artifacts&&bsp.artifacts.elf);
    out.pauseBtn=!!document.querySelector("#debug-toolbar [data-cmd=debugPause]");
    if(!out.elf){out.skipped="no elf";return JSON.stringify(out);}
    key("F5");
    let ok=await wait(()=>{const s=snap();return s.status==="paused"&&(s.frames||[]).length>0;},30000);
    let s=snap();
    await sleep(250);
    out.keys.f5Start={ok,status:s.status,error:s.error||"",fn:s.location&&s.location.function,line:s.location&&s.location.line,frames:(snap().frames||[]).length,toolbar:!document.getElementById("debug-toolbar").hidden,debugging:MVVM.debug.debugging()};
    if(!ok){
      out.skipped="hardware: "+(s.error||s.status);
      MVVM.app.runCommand("debugStop");
      return JSON.stringify(out);
    }
    const startLine=s.location&&s.location.line;
    await sleep(350);
    out.keys.f5Start.vars=(snap().variables||[]).length;
    out.keys.f5Start.dbgLine=!!document.querySelector(".editor-pane.active .cm-debugLine");
    const atab=MVVM.editor.activeTab();
    out.keys.f5Start.file=atab?atab.name:"";
    const stepWait=async(prevLine)=>await wait(()=>{const x=snap();return x.status==="paused"&&x.location&&x.location.line&&x.location.line!==prevLine;},8000);
    key("F10");
    ok=await stepWait(startLine);
    s=snap();
    out.keys.f10Over={ok,status:s.status,line:s.location&&s.location.line,fn:s.location&&s.location.function};
    const l2=s.location&&s.location.line;
    key("F10",{shiftKey:true});
    ok=await stepWait(l2);
    s=snap();
    out.keys.f10In={ok,status:s.status,line:s.location&&s.location.line,frames:(s.frames||[]).length};
    // 单步跳出（Ctrl+F10）仅在已位于子函数栈帧时有意义，main 顶层栈帧下 -exec-finish 相当于继续运行
    if((s.frames||[]).length>1){
      const l3=s.location&&s.location.line;
      key("F10",{ctrlKey:true});
      ok=await wait(()=>{const x=snap();return x.status==="paused"&&x.location&&x.location.line&&x.location.line>0&&(x.location.line!==l3||x.location.function!==s.location.function);},8000);
      const x=snap();
      out.keys.f10Out={ok,status:x.status,line:x.location&&x.location.line,fn:x.location&&x.location.function,frames:(x.frames||[]).length};
    } else {
      out.keys.f10Out={skipped:"top frame (main)"};
    }
    // F9 切换断点：先把光标移到不会再次执行到的 78 行，再按 F9 添加 / 移除
    const tab=MVVM.editor.activeTab();
    const tabPath=tab&&tab.path;
    if(tab){
      MVVM.app.services.editorPort.revealLine(tab.view,78,1,false);
      await sleep(150);
      const cur=()=>MVVM.editor.getCursor().line;
      const bps=()=>MVVM.debug.breakpoints().map(b=>b.line).join(",");
      const f9={cur0:cur(),bp0:bps()};
      key("F9");
      await sleep(700);
      f9.cur1=cur();f9.bp1=bps();
      key("F9");
      await sleep(700);
      f9.cur2=cur();f9.bp2=bps();
      out.f9dbg=f9;
      const c1=bps().split(",").filter(Boolean).length;
      const c2=bps().split(",").filter(Boolean).length;
      out.keys.f9Toggle={added:f9.bp1,removed:f9.bp2};
      MVVM.debug.toggleBreakpoint(tabPath,72);
      await sleep(700);
      out.bpCount=MVVM.debug.breakpointCount();
      out.bpMarkers=document.querySelectorAll(".cm-gutterElement.bp-line").length;
      key("F5");
      ok=await wait(()=>{const x=snap();return x.status==="paused"&&x.location&&x.location.line===72;},10000);
      s=snap();
      out.keys.f5Continue={ok,status:s.status,line:s.location&&s.location.line};
      if(ok){
        key("F5");
        await wait(()=>snap().status==="running",4000);
        const running=snap().status;
        key("F6");
        ok=await wait(()=>snap().status==="paused",8000);
        out.keys.f6Pause={running,ok,status:snap().status,line:snap().location&&snap().location.line};
      }
    }
    key("F5",{shiftKey:true});
    ok=await wait(()=>{const x=snap();return x.status==="stopped"||x.status==="exited";},8000);
    await sleep(250);
    out.keys.shiftF5Stop={ok,status:snap().status,toolbarHidden:document.getElementById("debug-toolbar").hidden,debugging:MVVM.debug.debugging()};
    if(tabPath){const list=MVVM.debug.breakpoints().slice();for(const b of list)MVVM.debug.removeBreakpoint(b.file,b.line);}
    await sleep(150);
    out.dbgLineCleared=!document.querySelector(".cm-debugLine");
    MVVM.rtt.selectBsp("arm/gd32103c-eval");
    MVVM.app.showView("rtt");
    await sleep(150);
    return JSON.stringify(out);
  })()`);
  await step('settingsView', '(async()=>{MVVM.app.showView("settings");await new Promise(r=>setTimeout(r,120));const t=document.getElementById("view-settings").innerText;return JSON.stringify({title:document.getElementById("sidebar-title").textContent,hasToolchain:t.includes("当前工作区 toolchain/")&&t.includes("工具链目录"),hasRtt:t.includes("RT-Thread"),hasWch:/WCH|MounRiver|MRS/.test(t)});})()');
  await step('palette', '(async()=>{MVVM.app.showView("explorer");await MVVM.overlay.openPalette(">");await new Promise(r=>setTimeout(r,120));return document.querySelectorAll(".palette-item").length;})()');
  await js('MVVM.overlay.hidePalette()');

  // ===== clangd 语言服务插件（C/C++）=====
  await step('clangdPlugin', `(async()=>{
    const st = await api.lspStatus({});
    const p = MVVM.lsp.plugin();
    const cmds = MVVM.app.commands.filter(c => /^lsp/.test(c.id)).map(c => c.id + ':' + (c.key || ''));
    const tools = (MVVM.app.menuDefs.find(m => m.label === '工具') || { items: [] }).items.filter(i => /clangd/.test(i.label || '')).map(i => i.cmd);
    return JSON.stringify({
      found: !!(p && p.found), version: p && p.version, exe: p && p.exe, source: p && p.source,
      statusFound: !!(st && st.plugin && st.plugin.found), enabled: st && st.enabled, state: st && st.state,
      label: MVVM.lsp.statusLabel(), hasPaths: !!window.LspPaths, hasEditor: !!window.LspEditor,
      hasModel: typeof LspModel === 'function', hasVm: typeof LspViewModel === 'function', hasProblems: typeof ProblemsViewModel === 'function',
      cm6Lint: typeof window.CM6.setDiagnostics === 'function' && typeof window.CM6.lintGutter === 'function' && typeof window.CM6.hoverTooltip === 'function',
      cmds, tools, statusBar: !!document.getElementById('sb-clangd'), statusText: (document.getElementById('sb-clangd') || {}).textContent || ''
    });
  })()`);

  await step('clangdSession', `(async()=>{
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    window.__e2eInitTabs = MVVM.editor.tabs().map(t => t.path);
    window.__e2eInitActive = (MVVM.editor.activeTab() || {}).path || '';
    MVVM.rtt.selectBsp('arm/gd32103c-eval');
    await sleep(160);
    const bsp = MVVM.rtt.selectedBsp();
    if (!bsp) return JSON.stringify({ ok: false, error: 'no bsp' });
    const mainPath = String(bsp.path).replace(/\\\\/g, '/') + '/applications/main.c';
    if (MVVM.app.workspace() !== bsp.path) await MVVM.app.setWorkspace(bsp.path);
    await MVVM.app.openFile(mainPath);
    const t0 = Date.now();
    let running = false;
    while (Date.now() - t0 < 30000) {
      if (MVVM.lsp.serverState() === 'running' && MVVM.lsp._openDocs.size > 0) { running = true; break; }
      if (MVVM.lsp.serverState() === 'error') break;
      await sleep(200);
    }
    await sleep(350);
    const tab = MVVM.editor.activeTab();
    const db = MVVM.lsp.compileDb();
    const st = await api.lspStatus({});
    return JSON.stringify({
      ok: running, state: MVVM.lsp.serverState(), ms: Date.now() - t0, label: MVVM.lsp.statusLabel(),
      message: MVVM.lsp.serverMessage(), root: MVVM.lsp.root(),
      compileDb: db ? { entries: db.entries, generated: db.generated, hasDir: !!db.dir, error: db.error || '', drivers: !!db.queryDrivers } : null,
      activeFile: tab && tab.path, activeName: tab && tab.name, languageName: tab && tab.languageName,
      docs: MVVM.lsp._openDocs.size, serverDocs: st && st.docs, pid: st && st.pid,
      statusBar: (document.getElementById('sb-clangd') || {}).textContent || ''
    });
  })()`);

  await step('clangdDiagnostics', `(async()=>{
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const tab = MVVM.editor.activeTab();
    if (!tab || !tab.view) return JSON.stringify({ ok: false, error: 'no active editor' });
    const view = tab.view;
    const orig = view.state.doc.toString();
    const bad = '\\nint e2e_bad_var = undeclared_symbol_xyz;\\n';
    view.dispatch({ changes: { from: view.state.doc.length, insert: bad } });
    const t0 = Date.now();
    let hit = null;
    while (Date.now() - t0 < 12000) {
      const list = MVVM.problems.items().filter(p => p.origin === 'clangd');
      hit = list.find(p => /undeclared_symbol_xyz/.test(p.message)) || null;
      if (hit) break;
      await sleep(200);
    }
    await sleep(200);
    MVVM.app.openPanel('problems');
    await sleep(200);
    const clangdProblems = MVVM.problems.items().filter(p => p.origin === 'clangd');
    const dom = { rows: document.querySelectorAll('#problems-content .problem-row').length, clangdRows: document.querySelectorAll('#problems-content .problem-row .pb-src').length, wave: document.querySelectorAll('.cm-content .cm-lintRange-error, .cm-content .cm-lintPoint-error').length, gutter: !!document.querySelector('.cm-gutter-lint') };
    const badge = (document.getElementById('badge-problems') || {}).textContent || '';
    const activeTabPath = tab.path;
    // 恢复文档
    view.dispatch({ changes: { from: orig.length, to: view.state.doc.length, insert: '' } });
    const t1 = Date.now();
    let cleared = false;
    while (Date.now() - t1 < 10000) {
      const still = MVVM.problems.items().some(p => p.origin === 'clangd' && /undeclared_symbol_xyz/.test(p.message));
      if (!still) { cleared = true; break; }
      await sleep(200);
    }
    return JSON.stringify({
      detected: !!hit, file: hit && hit.file, line: hit && hit.line, col: hit && hit.col, kind: hit && hit.kind,
      message: hit ? String(hit.message).slice(0, 90) : '', total: clangdProblems.length,
      dom, badge, cleared, restored: view.state.doc.toString() === orig, activeTabPath,
      lspProblems: MVVM.lsp.problems().length, problemsTotal: MVVM.problems.items().length
    });
  })()`);

  await step('clangdHover', `(async()=>{
    try {
    const tab = MVVM.editor.activeTab();
    const text = tab.view.state.doc.toString();
    const lines = text.split('\\n');
    const li = lines.findIndex(l => /rt_thread_mdelay\\(/.test(l));
    const ch = lines[li].indexOf('rt_thread_mdelay');
    const res = await MVVM.lsp.hoverAt(tab, { position: { line: li, character: ch + 3 } });
    return JSON.stringify({ line: li + 1, col: ch + 1, has: !!(res && res.markdown), len: res ? res.markdown.length : 0, hasName: !!(res && /rt_thread_mdelay/.test(res.markdown)), sample: res ? res.markdown.replace(/\\s+/g, ' ').slice(0, 140) : '' });
    } catch (e) { return JSON.stringify({ error: String(e && e.stack || e) }); }
  })()`);

  await step('clangdCompletion', `(async()=>{
    try {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const tab = MVVM.editor.activeTab();
    const view = tab.view;
    const text = view.state.doc.toString();
    const lines = text.split('\\n');
    const li = lines.findIndex(l => /rt_thread_mdelay\\(/.test(l));
    const ch = lines[li].indexOf('rt_thread_mdelay') + 3;
    MVVM.app.services.editorPort.revealLine(view, li + 1, ch + 1, true);
    await sleep(120);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, bubbles: true, cancelable: true }));
    let dom = { tooltip: false, count: 0, labels: [] };
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
      const tip = document.querySelector('.cm-tooltip-autocomplete');
      const items = tip ? [...tip.querySelectorAll('.cm-completionLabel')] : [];
      if (tip && items.length) {
        dom = { tooltip: true, count: items.length, labels: items.slice(0, 12).map(e => e.textContent) };
        break;
      }
      await sleep(150);
    }
    const content = view.contentDOM;
    if (content) content.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    await sleep(150);
    return JSON.stringify({ dom, hasRt: dom.labels.some(l => /^rt_/.test(l)), docUnchanged: view.state.doc.toString() === text, closed: !document.querySelector('.cm-tooltip-autocomplete') });
    } catch (e) { return JSON.stringify({ error: String(e && e.stack || e) }); }
  })()`);

  await step('clangdNavigation', `(async()=>{
    try {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const wait = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (fn()) return true; } catch (_) {} await sleep(150); } return false; };
    let tab = MVVM.editor.activeTab();
    const beforePath = tab.path;
    const text = tab.view.state.doc.toString();
    const lines = text.split('\\n');
    const li = lines.findIndex(l => /rt_thread_mdelay\\(/.test(l));
    const ch = lines[li].indexOf('rt_thread_mdelay');
    MVVM.app.services.editorPort.revealLine(tab.view, li + 1, ch + 2, true);
    await sleep(150);
    const key = (k, o) => document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {})));
    key('F12');
    const jumped = await wait(() => { const t = MVVM.editor.activeTab(); return t && t.path.toLowerCase() !== beforePath.toLowerCase(); }, 12000);
    const defTab = MVVM.editor.activeTab();
    const defPath = defTab ? defTab.path : '';
    const defCur = MVVM.editor.getCursor();
    // 查找引用（回到 main.c 原符号上）
    const mainTab = MVVM.editor.tabs().find(t => t.path === beforePath) || MVVM.editor.activeTab();
    const activePathBack = await MVVM.app.openFile(beforePath);
    await sleep(250);
    const t2 = MVVM.editor.activeTab();
    const lines2 = t2.view.state.doc.toString().split('\\n');
    const li2 = lines2.findIndex(l => /rt_thread_mdelay\\(/.test(l));
    const ch2 = lines2[li2].indexOf('rt_thread_mdelay');
    MVVM.app.services.editorPort.revealLine(t2.view, li2 + 1, ch2 + 2, true);
    await sleep(150);
    key('F12', { shiftKey: true });
    let modal = false, refRows = 0, refFirst = '';
    const okModal = await wait(() => { const ml = document.getElementById('modal-layer'); const rows = ml ? ml.querySelectorAll('.lsp-ref') : []; if (!ml.hidden && rows.length) { modal = true; refRows = rows.length; refFirst = rows[0].textContent.trim(); return true; } return false; }, 10000);
    if (modal) { const btn = document.getElementById('dialog-close'); if (btn) btn.click(); await sleep(120); }
    else { const directTab = MVVM.editor.activeTab(); refFirst = directTab ? directTab.path : ''; }
    return JSON.stringify({ beforePath, jumped, defPath, defIsHeader: /rtthread\\.h$|thread\\.c$|rtdef\\.h$/i.test(defPath), defLine: defCur.line, col: defCur.col, modal, refRows, refFirst, okModal, modalClosed: document.getElementById('modal-layer').hidden });
    } catch (e) { return JSON.stringify({ error: String(e && e.stack || e) }); }
  })()`);

  await step('clangdRename', `(async()=>{
    try {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const tab = MVVM.editor.activeTab();
    const view = tab.view;
    const orig = view.state.doc.toString();
    const lines = orig.split('\\n');
    const li = lines.findIndex(l => /int count\\s*=/.test(l));
    if (li < 0) return JSON.stringify({ ok: false, error: 'no count decl', tab: tab.path });
    const ch = lines[li].indexOf('count');
    MVVM.app.services.editorPort.revealLine(view, li + 1, ch + 2, true);
    await sleep(150);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
    let promptShown = false;
    for (let i = 0; i < 30; i++) { const inp = document.getElementById('dialog-input'); if (inp) { promptShown = true; break; } await sleep(100); }
    let applied = false, renamed = 0;
    if (promptShown) {
      const inp = document.getElementById('dialog-input');
      inp.value = 'count_e2e';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('dialog-ok').click();
      const t0 = Date.now();
      while (Date.now() - t0 < 12000) {
        const t = view.state.doc.toString();
        renamed = (t.match(/count_e2e/g) || []).length;
        if (renamed > 0 && !/\\bcount\\b/.test(t)) { applied = true; break; }
        await sleep(200);
      }
    }
    let undone = false;
    if (applied) {
      MVVM.editor.exec('undo');
      await sleep(250);
      undone = view.state.doc.toString() === orig;
      if (!undone) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: orig } }); await sleep(150); undone = view.state.doc.toString() === orig; }
    }
    return JSON.stringify({ promptShown, applied, renamed, undone, docRestored: view.state.doc.toString() === orig, tab: tab.path, activeTab: (MVVM.editor.activeTab() || {}).path });
    } catch (e) { return JSON.stringify({ error: String(e && e.stack || e) }); }
  })()`);

  await step('clangdFormat', `(async()=>{
    try {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const tab = MVVM.editor.activeTab();
    const view = tab.view;
    const orig = view.state.doc.toString();
    MVVM.app.services.editorPort.revealLine(view, 1, 1, true);
    await sleep(120);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', altKey: true, shiftKey: true, bubbles: true, cancelable: true }));
    let changed = false;
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) { if (view.state.doc.toString() !== orig) { changed = true; break; } await sleep(150); }
    const formatted = view.state.doc.toString();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: orig } });
    await sleep(200);
    return JSON.stringify({ shortcutChanged: changed, lengthBefore: orig.length, lengthAfter: formatted.length, restored: view.state.doc.toString() === orig, dirty: tab.dirty });
    } catch (e) { return JSON.stringify({ error: String(e && e.stack || e) }); }
  })()`);

  await step('clangdSettingsUI', `(async()=>{
    MVVM.app.showView('settings');
    await new Promise(r => setTimeout(r, 180));
    const host = document.getElementById('view-settings');
    const t = host.innerText;
    return JSON.stringify({
      title: document.getElementById('sidebar-title').textContent,
      hasEnabled: !!document.getElementById('lsp-enabled'), hasPath: !!document.getElementById('lsp-path'),
      hasInstall: !!document.getElementById('lsp-install'), hasRestart: !!document.getElementById('lsp-restart'), hasStop: !!document.getElementById('lsp-stop'), hasRefresh: !!document.getElementById('lsp-refresh'),
      mentionsClangd: /clangd/.test(t), mentionsCompileDb: /编译数据库/.test(t), mentionsVersion: /22\\.1\\.1/.test(t),
      checked: (document.getElementById('lsp-enabled') || {}).checked, progress: (document.getElementById('lsp-progress') || {}).textContent || '',
      textSample: t.replace(/\\s+/g, ' ').slice(0, 260)
    });
  })()`);

  await step('i18n', `(async()=>{
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    MVVM.app.showView('settings');
    await sleep(220);
    const out = {};
    const sel = document.getElementById('set-language');
    out.hasSelect = !!sel;
    out.before = { lang: window.I18n.lang, header: (document.querySelector('#view-settings .settings-header') || {}).textContent || '', menu0: (document.querySelector('#menubar .menu-item') || {}).textContent || '', tbOpen: (document.querySelector('#ide-toolbar [data-cmd=openFolder] span:last-child') || {}).textContent || '' };
    if (sel) { sel.value = 'en-US'; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    await sleep(400);
    const headers = [...document.querySelectorAll('#view-settings .settings-header')].map(e => e.textContent);
    out.en = {
      lang: window.I18n.lang, config: (MVVM.app.config() || {}).language, htmlLang: document.documentElement.getAttribute('lang'),
      header: headers[0] || '', lspHeader: headers[1] || '',
      label: (document.querySelector('#view-settings .setting-label') || {}).textContent || '',
      selectVal: (document.getElementById('set-language') || {}).value,
      menu0: (document.querySelector('#menubar .menu-item') || {}).textContent || '',
      tbOpen: (document.querySelector('#ide-toolbar [data-cmd=openFolder] span:last-child') || {}).textContent || '',
      panelProblems: (document.querySelector('#panel-tabs .panel-tab') || {}).textContent || '',
      toolbarHasZh: /[\u4e00-\u9fff]{2,}/.test(document.querySelector('#ide-toolbar').textContent || '')
    };
    const firstMenu = document.querySelector('#menubar .menu-item');
    if (firstMenu) firstMenu.click();
    await sleep(180);
    out.en.menuFirst = ((document.querySelector('.menu-dropdown-item span') || {}).textContent || '');
    document.body.click();
    await sleep(100);
    const sel2 = document.getElementById('set-language');
    if (sel2) { sel2.value = 'zh-CN'; sel2.dispatchEvent(new Event('change', { bubbles: true })); }
    await sleep(350);
    out.zh = {
      lang: window.I18n.lang, config: (MVVM.app.config() || {}).language, htmlLang: document.documentElement.getAttribute('lang'),
      header: (document.querySelector('#view-settings .settings-header') || {}).textContent || '',
      menu0: (document.querySelector('#menubar .menu-item') || {}).textContent || '',
      tbOpen: (document.querySelector('#ide-toolbar [data-cmd=openFolder] span:last-child') || {}).textContent || ''
    };
    return JSON.stringify(out);
  })()`);

  await step('i18nHome', `(async()=>{
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    await MVVM.app.setConfig({ language: 'en-US' });
    await sleep(150);
    MVVM.app.showView('rtt');
    await sleep(300);
    const w = document.getElementById('welcome');
    const txt = (w.innerText || '');
    const zh = (txt.match(/[\\u4e00-\\u9fff][^\\n]{0,24}/g) || []).slice(0, 12);
    const out = {
      lang: window.I18n.lang,
      title: (w.querySelector('.gh-title') || {}).textContent || '',
      state: (w.querySelector('.gh-state') || {}).textContent || '',
      stats: [...w.querySelectorAll('.gh-stat span')].map(e => e.textContent),
      sub: (w.querySelector('.gh-sub') || {}).textContent || '',
      meta: [...w.querySelectorAll('.gh-meta')].map(e => e.textContent).slice(0, 2),
      tabs: [...w.querySelectorAll('.gh-tab')].map(e => e.textContent.replace(/\\s+/g, ' ').trim()).slice(0, 2),
      buildBtn: (w.querySelector('#gh-build') || {}).textContent || '',
      badge: (w.querySelector('.gh-badge span') || {}).textContent || '',
      zhLeft: zh
    };
    const tog = w.querySelector('#gh-ws-toggle');
    if (tog) tog.click();
    await sleep(200);
    const panel = w.querySelector('#gh-ws-panel');
    out.ws = { title: ((panel && panel.querySelector('.gh-ws-title')) || {}).textContent || '', addBtn: ((panel && panel.querySelector('#gh-ws-add-btn')) || {}).textContent || '', addLabel: ((panel && panel.querySelector('.gh-ws-add-label')) || {}).textContent || '' };
    const close = w.querySelector('#gh-ws-close');
    if (close) close.click();
    await sleep(120);
    await MVVM.app.setConfig({ language: 'zh-CN' });
    await sleep(220);
    out.zhTitle = (w.querySelector('.gh-title') || {}).textContent || '';
    return JSON.stringify(out);
  })()`);

  await step('clangdCleanup', `(async()=>{
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const init = window.__e2eInitTabs || [];
    const initActive = window.__e2eInitActive || '';
    for (const t of MVVM.editor.tabs().slice()) {
      if (!init.includes(t.path) && !t.dirty) MVVM.editor.closeTab(t.path);
    }
    if (initActive && MVVM.editor.findTab(initActive)) MVVM.editor.setActive(initActive);
    const st = await MVVM.lsp.stop(true);
    await sleep(250);
    return JSON.stringify({ state: st && st.state, serverState: MVVM.lsp.serverState(), label: MVVM.lsp.statusLabel(), problems: MVVM.lsp.problems().length, tabs: MVVM.editor.tabs().map(t => t.name) });
  })()`);

  // 主进程侧自检：验证下载判定不会因 OpenOCD 文本标记而误报"假成功"
  try {
    const { RttDownloadGateway, isOpenocdLinkStageFailure } = require('../infrastructure/rtt/RttDownloadGateway');
    const { Gd32ToolchainSelector } = require('../domain/service/Gd32ToolchainSelector');
    const gw = new RttDownloadGateway({ repo: {}, getConfig: () => ({}) });
    const tmp = path.join(os.tmpdir(), 'gigadevice-verify-e2e');
    fs.mkdirSync(tmp, { recursive: true });
    const rb = path.join(tmp, 'gd32vf103-readback.bin');
    const good = Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05]);
    const baseLog = 'Info : CMSIS-DAP: Interface ready\n'
      + 'Info : JTAG tap: gd32vf103.cpu tap/device found: 0x1000563d\n'
      + '** Programming Started **\n** Programming Finished **\n** Verified OK **\n';
    const cases = {};
    cases.noProbe = !gw.verifyOpenocdReadback(baseLog.replace('CMSIS-DAP: Interface ready', ''), good, rb).ok;
    cases.noTap = !gw.verifyOpenocdReadback(baseLog.replace('gd32vf103.cpu tap/device found', ''), good, rb).ok;
    cases.noProgramming = !gw.verifyOpenocdReadback(baseLog.replace('Programming Finished', ''), good, rb).ok;
    try { fs.unlinkSync(rb); } catch (_) {}
    cases.noReadback = !gw.verifyOpenocdReadback(baseLog, good, rb).ok;
    fs.writeFileSync(rb, Buffer.from([0x01, 0x02, 0x03, 0x04, 0x00]));
    cases.contentMismatch = !gw.verifyOpenocdReadback(baseLog, good, rb).ok;
    fs.writeFileSync(rb, Buffer.concat([good, Buffer.from([0x00])]));
    cases.lengthMismatch = !gw.verifyOpenocdReadback(baseLog, good, rb).ok;
    fs.writeFileSync(rb, good);
    cases.allPass = gw.verifyOpenocdReadback(baseLog, good, rb).ok;
    const chunkLog = 'Info : CMSIS-DAP: Interface ready\n'
      + 'Info : JTAG tap: gd32vf103.cpu tap/device found: 0x1000563d\n'
      + 'flash erase_sector 0 0 82\nGS_PROGRESS 5 5\nGS_PROGRESS_READ 5 5\n';
    cases.chunkPass = gw.verifyOpenocdReadback(chunkLog, good, rb, { chunked: true }).ok;
    cases.chunkNoRead = !gw.verifyOpenocdReadback(chunkLog.replace('GS_PROGRESS_READ 5 5', ''), good, rb, { chunked: true }).ok;
    try { fs.unlinkSync(rb); } catch (_) {}
    // GD32VW55x 自动选速与连接失败自动降速重试自检
    const sel = new Gd32ToolchainSelector();
    const bspVw = { name: 'gd32vw553-lckfb', series: 'GD32VW55x', arch: 'risc-v' };
    const bspVf = { name: 'gd32vf103r-start', series: 'GD32VF103', arch: 'risc-v' };
    cases.vwSpeed12000 = sel.openocdSpeedKhz(bspVw) === 12000;
    cases.vfSpeedDefault = sel.openocdSpeedKhz(bspVf) === null;
    cases.vwSpeedFallback = JSON.stringify(sel.openocdSpeedFallback(bspVw)) === JSON.stringify([12000, 8000, 4000, null]);
    const linkFailLog = 'Error: [riscv.cpu] Examination failed\nfailed read at 0x10, status=1\n';
    cases.linkFailureRetryable = isOpenocdLinkStageFailure(linkFailLog) && !isOpenocdLinkStageFailure(baseLog);
    cases.noRetryAfterWrite = !isOpenocdLinkStageFailure(linkFailLog + '** Programming Started **\n');
    const cfgIn = path.join(tmp, 'target.cfg');
    const cfgOut = path.join(tmp, 'speed.cfg');
    fs.writeFileSync(cfgIn, 'adapter driver cmsis-dap\nadapter speed     1000\ninit\nhalt\n');
    const wroteCfg = gw.writeOpenocdSpeedConfig(cfgIn, 12000, cfgOut);
    cases.speedConfigPatched = !!wroteCfg
      && /adapter speed\s+12000/.test(fs.readFileSync(cfgOut, 'utf8'))
      && /adapter speed\s+1000/.test(fs.readFileSync(cfgIn, 'utf8'));
    try { fs.unlinkSync(cfgIn); } catch (_) {}
    try { fs.unlinkSync(cfgOut); } catch (_) {}
    try { fs.rmdirSync(tmp); } catch (_) {}
    result.steps.downloadVerify = JSON.stringify(cases);
    if (Object.values(cases).some(v => !v)) result.errors.push('downloadVerify: failed to reject fake success');
  } catch (err) {
    result.errors.push('downloadVerify: ' + String(err && err.message || err));
  }

  // 主进程侧自检：RISC-V 交叉工具链的 clangd 目标/系统头补齐（xPack/Nuclei 通用三元组导致 invalid AST）
  try {
    const { ClangdCompileDb } = require('../infrastructure/lsp/ClangdCompileDb');
    const cdb = new ClangdCompileDb({ userDir: os.tmpdir() });
    cdb._compilerSystemIncludes = () => ['C:/fake-riscv/include'];
    const vw = {};
    const rvEntries = [{ directory: 'E:/x', file: 'E:/x/a.c', arguments: ['E:/x/riscv-none-elf-gcc.exe', '-c', '-march=rv32imac', 'E:/x/a.c'] }];
    const rv = cdb._patchRiscvForClangd(rvEntries, { gcc: 'E:/x/riscv-none-elf-gcc.exe' });
    vw.riscvPatched = rv.patched === true && rv.target === 'riscv32-unknown-elf'
      && rvEntries[0].arguments[1] === '--target=riscv32-unknown-elf'
      && rvEntries[0].arguments.includes('-isystem') && rvEntries[0].arguments.includes('C:/fake-riscv/include');
    const rv64Entries = [{ directory: 'E:/x', file: 'E:/x/a.c', arguments: ['E:/x/riscv-none-elf-gcc.exe', '-c', '-march=rv64gc', 'E:/x/a.c'] }];
    vw.riscv64Target = cdb._patchRiscvForClangd(rv64Entries, { gcc: 'E:/x/riscv-none-elf-gcc.exe' }).target === 'riscv64-unknown-elf';
    const armEntries = [{ directory: 'E:/x', file: 'E:/x/a.c', arguments: ['E:/x/arm-none-eabi-gcc.exe', '-c', '-mcpu=cortex-m3', 'E:/x/a.c'] }];
    vw.armNotPatched = cdb._patchRiscvForClangd(armEntries, { gcc: 'E:/x/arm-none-eabi-gcc.exe' }).patched === false && armEntries[0].arguments.length === 4;
    const dryOut = [
      'riscv-none-embed-gcc -o build/trap.o -c -march=rv32imac board/trap_gcc.S',
      'arm-none-eabi-gcc -o build/main.o -c -mcpu=cortex-m3 applications/main.c',
      'arm-none-eabi-gcc -o build/main.o -c -mcpu=cortex-m3 applications/main.c',
      'arm-none-eabi-gcc -o rtthread.elf obj1.o obj2.o'
    ].join('\n');
    const collected = cdb._collectSources(dryOut, 'E:/x/bsp');
    vw.collectSources = collected.length === 2
      && collected.some(s => /\/applications\/main\.c$/.test(s))
      && collected.some(s => /\/board\/trap_gcc\.S$/.test(s));
    result.steps.clangdRiscvTarget = JSON.stringify(vw);
    if (Object.values(vw).some(v => !v)) result.errors.push('clangdRiscvTarget: failed');
  } catch (err) {
    result.errors.push('clangdRiscvTarget: ' + String(err && err.message || err));
  }

  // 清理临时工作区并还原配置快照
  try { fs.rmSync(wsTmpRoot, { recursive: true, force: true }); } catch (_) {}
  try {
    if (configSnapshot !== null) fs.writeFileSync(configFile, configSnapshot, 'utf8');
    else { const cfg = container.get('configRepo').loadConfig(); cfg.gd32Workspaces = []; cfg.gd32ActiveWorkspace = ''; container.get('configRepo').saveConfig(cfg); }
  } catch (_) {}

  // 打包版运行时 container.root 指向 resources/app（可能没有 tools 目录）；写失败则回退到用户配置目录
  try {
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(result, null, 2));
  } catch (err) {
    result.errors.push('write-result: ' + String(err && err.message || err));
    try { fs.writeFileSync(path.join(container.userDir, 'e2e-result.json'), JSON.stringify(result, null, 2)); } catch (_) { /* ignore */ }
  }
  setTimeout(() => container.app.quit(), 250);
}

module.exports = { run };
