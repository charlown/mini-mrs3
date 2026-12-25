// -*- coding: utf-8 -*-
/* 领域服务：GD32 BSP 到工作区 toolchain 内工具链的映射策略 */
'use strict';

const C23_BOOL_CONFLICT_SERIES = new Set(['gd32f10x', 'gd32f20x', 'gd32f3x0']);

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

  /** OpenOCD 目标配置名（GD-Link / CMSIS-DAP） */
  openocdTargetName(bsp) {
    if (!bsp) return null;
    let series = String(bsp.series || '').toLowerCase();
    if (series === 'gd32vf103v') series = 'gd32vf103';
    return series ? `openocd_gdlink_${series}.cfg` : null;
  }
}

module.exports = { Gd32ToolchainSelector, C23_BOOL_CONFLICT_SERIES };
