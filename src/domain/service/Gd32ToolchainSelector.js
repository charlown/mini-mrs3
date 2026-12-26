// -*- coding: utf-8 -*-
/* 领域服务：GD32 BSP 到工作区 toolchain 内工具链的映射策略 */
'use strict';

const C23_BOOL_CONFLICT_SERIES = new Set(['gd32f10x', 'gd32f20x', 'gd32f3x0']);
// GD32VF103 系列为 128 KB Flash，RT-Thread 默认 BSP 的 -O0 且未开启函数/数据段分离会溢出
const SMALL_FLASH_RISCV_BOARD = /^gd32vf103/i;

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
}

module.exports = { Gd32ToolchainSelector, C23_BOOL_CONFLICT_SERIES };
