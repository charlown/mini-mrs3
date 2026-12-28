// -*- coding: utf-8 -*-
/* 领域服务：GD32 BSP 到工作区 toolchain 内工具链的映射策略 */
'use strict';

const C23_BOOL_CONFLICT_SERIES = new Set(['gd32f10x', 'gd32f20x', 'gd32f3x0']);
// GD32VF103 系列为 128 KB Flash，RT-Thread 默认 BSP 的 -O0 且未开启函数/数据段分离会溢出
const SMALL_FLASH_RISCV_BOARD = /^gd32vf103/i;
// GD32VW55x OpenOCD 速率（kHz）：WCH-LinkE DAP / CMSIS-DAP 实测 12–30 MHz 命中固件最高有效分频档，
// 取 12000 kHz 留裕量；目标 cfg 默认仅 1000 kHz。连接/探测阶段失败时按阶梯自动降速重试，null 表示回退 cfg 默认。
const GD32VW55X_SPEED_KHZ = 12000;
const GD32VW55X_SPEED_FALLBACK_KHZ = [12000, 8000, 4000, null];
// GD-Link（GDB Server -device / GDLink_CLI 脚本 sd）支持的芯片型号（仅列确定可映射的 BSP 系列）
const GD_LINK_PART_NO_BY_PREFIX = [
  ['gd32vf103r', 'GD32VF103RBT6'],
  ['gd32vf103v', 'GD32VF103VBT6'],
  ['gd32vf103c', 'GD32VF103CBT6'],
  ['gd32vf103t', 'GD32VF103TBU6'],
  ['gd32vf103', 'GD32VF103RBT6']
];

class Gd32ToolchainSelector {
  /** 选择编译器/GDB 来源（严格限定工作区 toolchain 内的 key） */
  selectToolchainKey(bsp) {
    if (!bsp) return null;
    if (bsp.arch === 'arm') return 'arm';
    if (bsp.arch === 'risc-v') {
      return /^gd32vw553/i.test(bsp.name || '') ? 'gcc15' : 'gcc10';
    }
    return null;
  }

  /** RISC-V BSP 要求 riscv-none-embed-* 前缀，需生成同卷兼容镜像 */
  needsRiscvCompat(bsp) {
    return !!bsp && bsp.arch === 'risc-v';
  }

  /** SCons 全局宏兼容项 */
  globalMacros(bsp) {
    if (!bsp) return [];
    if (bsp.arch === 'risc-v') return ['_POSIX_C_SOURCE=200809L'];
    const series = String(bsp.series || '').toLowerCase();
    if (C23_BOOL_CONFLICT_SERIES.has(series)) return ['bool=gd32_bool'];
    return [];
  }

  /** OpenOCD 目标配置名：GD32VF103 使用上游标准配置，其余沿用 GigaDevice 定制配置 */
  openocdTargetName(bsp) {
    if (!bsp) return null;
    let series = String(bsp.series || '').toLowerCase();
    if (series === 'gd32vf103v') series = 'gd32vf103';
    if (!series) return null;
    return /^gd32vf103/.test(series) ? 'gd32vf103.cfg' : `openocd_gdlink_${series}.cfg`;
  }

  /** OpenOCD 接口配置名：GD32VF103 使用标准 CMSIS-DAP v1（HID），无需任何 GD-Link 原厂 DLL */
  openocdInterfaceName(bsp) {
    if (!bsp) return null;
    return /^gd32vf103/.test(String(bsp.series || '').toLowerCase()) ? 'interface/cmsis-dap.cfg' : null;
  }

  /** 是否为 GD32VW55x（VW553 等）系列 BSP */
  isGd32Vw55x(bsp) {
    if (!bsp) return false;
    return /^gd32vw55x/i.test(String(bsp.series || '')) || /^gd32vw553/i.test(String(bsp.name || ''));
  }

  /** OpenOCD 烧录速率（kHz）：GD32VW55x 使用实测最快档 12000 kHz；其余返回 null（沿用目标配置默认） */
  openocdSpeedKhz(bsp) {
    return this.isGd32Vw55x(bsp) ? GD32VW55X_SPEED_KHZ : null;
  }

  /** OpenOCD 速率回退阶梯：连接/探测阶段失败时逐档降速重试，最后回退到目标配置默认速度（null） */
  openocdSpeedFallback(bsp) {
    return this.isGd32Vw55x(bsp) ? GD32VW55X_SPEED_FALLBACK_KHZ.slice() : [];
  }

  /** OpenOCD 烧录策略：GD32VF103 按块写入并逐块读回，输出真实字节进度并逐字节校验 */
  openocdProgramCommands(bsp) {
    if (bsp && /^gd32vf103/.test(String(bsp.series || '').toLowerCase())) {
      return ['{chunkedFlashVerify}'];
    }
    return ['program {rtthread.elf} verify reset exit'];
  }

  /**
   * 128 KB Flash 的 GD32VF103 RISC-V BSP 默认 -O0 且无段分离，构建会超出 Flash。
   * 返回需在 SCons 环境末尾追加的尺寸优化选项（纯规则，不修改用户 BSP 文件）。
   * @param {object} bsp BSP 领域实体
   * @param {string} rtconfigPy <bsp>/rtconfig.py 文本
   */
  sizeOptimizationFlags(bsp, rtconfigPy) {
    if (!bsp || bsp.arch !== 'risc-v' || !SMALL_FLASH_RISCV_BOARD.test(bsp.name || '')) return [];
    const text = String(rtconfigPy || '');
    if (!text) return [];
    const flags = [];
    if (!/(?:^|\s)-Os(?:\s|$)/.test(text)) flags.push('-Os');
    if (!text.includes('-ffunction-sections')) flags.push('-ffunction-sections');
    if (!text.includes('-fdata-sections')) flags.push('-fdata-sections');
    return flags;
  }

  /** GD-Link GDB Server 的 -device 型号：用户显式配置优先，其次按 BSP 名称推断 */
  gdLinkPartNo(bsp, config = {}) {
    const explicit = String(config.gdLinkDevice || '').trim().toUpperCase();
    if (/^GD32[A-Z0-9]+$/.test(explicit)) return explicit;
    if (!bsp) return null;
    const key = String(bsp.name || '').toLowerCase() || String(bsp.series || '').toLowerCase();
    for (const [prefix, partNo] of GD_LINK_PART_NO_BY_PREFIX) {
      if (key.startsWith(prefix)) return partNo;
    }
    return null;
  }

  /** GD-Link GDB Server 启动参数（RISC-V GD32VF103 使用 JTAG，其余默认 SWD） */
  gdLinkServerArgs(bsp, device, options = {}) {
    if (!device) return [];
    const speed = Number(options.speedKhz) || 500;
    const args = ['-device', device, '-speed', String(speed), '-if', bsp && bsp.arch === 'risc-v' ? 'jtag' : 'swd'];
    if (options.connectUnderReset) args.push('-ConnectUnderReset');
    return args;
  }

  /** GDLink_CLI.exe 命令行参数（与 GD32EmbeddedBuilder 一致：commandfile 为首个参数） */
  gdLinkCliArgs(scriptName) {
    return scriptName ? ['-commandfile', scriptName] : [];
  }

  /**
   * GDLink_CLI.exe 脚本内容（复刻 GD32EmbeddedBuilder 的 GDLinkOperation 烧录流程）：
   *   SetConnectUnderReset <0|1> / sd <PartNo> / connect / load "<hex>" / halt / reset / q
   * 使用 Intel HEX 时地址由镜像自带，无需硬编码 Flash 起始地址。
   */
  gdLinkCliScriptLines({ device, hexName, connectUnderReset = false } = {}) {
    if (!device || !hexName) return [];
    return [
      `SetConnectUnderReset ${connectUnderReset ? 1 : 0}`,
      `sd ${device}`,
      'connect',
      `load "${hexName}"`,
      'halt',
      'reset',
      'q',
      ''
    ];
  }

  /** 下载后端策略：auto 优先 OpenOCD 标准 CMSIS-DAP（不依赖 GD-Link 原厂 DLL/CLI），原厂后端仅作兼容回退 */
  downloadBackend(bsp, config = {}) {
    const pref = String(config.downloadBackend || 'auto').toLowerCase();
    if (pref === 'gdlink-cli') return 'gdlink-cli';
    if (pref === 'gdlink' || pref === 'gdlink-gdb-server') return 'gdlink-gdb-server';
    if (pref === 'openocd') return 'openocd';
    if (bsp && /^gd32vf103/.test(String(bsp.series || '').toLowerCase())) return 'openocd';
    return this.gdLinkPartNo(bsp, config) ? 'gdlink-gdb-server' : 'openocd';
  }
}

module.exports = { Gd32ToolchainSelector, C23_BOOL_CONFLICT_SERIES };
