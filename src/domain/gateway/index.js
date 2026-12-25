// -*- coding: utf-8 -*-
/* 外部能力网关接口：串口、终端、对话框、窗口等进程级能力 */
'use strict';

const ISerialGateway = Symbol('ISerialGateway');      // open(arg), close(), send(text), onData(cb), onClosed(cb), ports()
const ITerminalGateway = Symbol('ITerminalGateway');  // run({command,cwd,id}), kill(), onStart/onOutput/onEnd
const IDialogGateway = Symbol('IDialogGateway');      // openFolder(), openFile(), saveAs(arg)
const IWindowGateway = Symbol('IWindowGateway');      // minimize(), toggleMaximize(), close(), isMaximized(), setTheme()

module.exports = {
  ISerialGateway, ITerminalGateway, IDialogGateway, IWindowGateway
};
