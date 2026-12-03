import { describe, expect, it } from 'vitest';
import { extractClaimedGiftCode, getGiftStock, parseGiftCount } from '../gameGifts';

describe('gameGifts helpers', () => {
  it('空字符串和缺失值不误判为 0 份库存', () => {
    expect(parseGiftCount('')).toBeNull();
    expect(parseGiftCount('   ')).toBeNull();
    expect(parseGiftCount(null)).toBeNull();
    expect(parseGiftCount(undefined)).toBeNull();
    expect(getGiftStock({ totalCount: '', useCount: '' })).toBeNull();
    expect(getGiftStock({ totalCount: null, useCount: 0 })).toBeNull();
  });

  it('正确计算字符串与数字库存及剩余百分比', () => {
    expect(getGiftStock({ totalCount: '100', useCount: '25' })).toEqual({
      total: 100,
      used: 25,
      remaining: 75,
      percent: 75,
    });
    expect(getGiftStock({ total_count: 50, use_count: 60 })).toEqual({
      total: 50,
      used: 60,
      remaining: 0,
      percent: 0,
    });
  });

  it('兼容字符串和对象形式的兑换码响应', () => {
    expect(extractClaimedGiftCode('  ABCD-1234  ')).toBe('ABCD-1234');
    expect(extractClaimedGiftCode({ gift_data: 'CODE-999' })).toBe('CODE-999');
    expect(extractClaimedGiftCode({ code: 'XYZ' })).toBe('XYZ');
    expect(extractClaimedGiftCode(null)).toBe('');
  });
});
