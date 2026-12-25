// -*- coding: utf-8 -*-
/* 基础设施：基于 PowerShell System.IO.Ports 的串口网关 */
'use strict';

const { spawn, spawnSync } = require('child_process');

function psExec(script) {
  const b64 = Buffer.from(script, 'utf16le').toString('base64');
  const r = spawnSync('powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', b64],
    { windowsHide: true, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  return { code: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim(), error: r.error };
}

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

function serialPorts() {
  const r = psExec('[Console]::OutputEncoding=[Text.Encoding]::UTF8; [System.IO.Ports.SerialPort]::GetPortNames() -join ","');
  return r.code === 0 ? r.stdout.split(',').map(s => s.trim()).filter(Boolean) : [];
}

class PowershellSerialGateway {
  constructor() {
    this.child = null;
    this._dataHandlers = [];
    this._closeHandlers = [];
  }

  onData(cb) { this._dataHandlers.push(cb); return () => { this._dataHandlers = this._dataHandlers.filter(x => x !== cb); }; }
  onClosed(cb) { this._closeHandlers.push(cb); return () => { this._closeHandlers = this._closeHandlers.filter(x => x !== cb); }; }

  ports() { return serialPorts(); }

  close() {
    if (!this.child) return;
    const child = this.child;
    this.child = null;
    try { child.stdin.write('__CLOSE__\n'); } catch (_) {}
    try { child.kill(); } catch (_) {}
  }

  open({ port, baudrate }) {
    this.close();
    const script = [
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
      '[Console]::InputEncoding=[Text.Encoding]::UTF8',
      '$sp = New-Object System.IO.Ports.SerialPort(' + psQuote(port) + ',' + baudrate + ')',
      '$sp.ReadTimeout = 50',
      '$sp.NewLine = "\\n"',
      '$sp.add_DataReceived({ param($s,$e) try { [Console]::Out.Write($s.ReadExisting()); [Console]::Out.Flush() } catch {} })',
      '$sp.Open()',
      'while ($sp.IsOpen) {',
      '  $line = [Console]::In.ReadLine()',
      '  if ($null -eq $line -or $line -eq "__CLOSE__") { break }',
      '  try { $sp.Write($line) } catch {}',
      '}',
      'try { $sp.Close() } catch {}'
    ].join('; ');
    const b64 = Buffer.from(script, 'utf16le').toString('base64');
    const child = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', b64],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', d => { stderr += d.toString('utf8'); });
    child.stdout.on('data', d => {
      const text = d.toString('utf8');
      for (const h of this._dataHandlers) h(text);
    });
    child.on('exit', code => {
      if (this.child === child) {
        this.child = null;
        const error = stderr.trim().slice(-400);
        for (const h of this._closeHandlers) h(code, error);
      }
    });
    this.child = child;
  }

  send(text) {
    if (!this.child) throw new Error('串口未打开');
    this.child.stdin.write(text);
  }
}

module.exports = { PowershellSerialGateway, serialPorts, psExec, psQuote };
