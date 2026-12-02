import { describe, expect, it } from 'vitest';
import { homeNodeFullId, matchesHomeBlockedNode, normalizeHomeBlockedNode, homeBlockedNodePaths } from '../homeBlockedNodes';

describe('首页节点屏蔽', () => {
  it('按官方编号区分数码、话题和应用', () => {
    expect(homeNodeFullId('product', '45')).toBe('7000000045');
    expect(homeNodeFullId('3', '45')).toBe('3000000045');
    expect(homeNodeFullId('apk', '45')).toBe('1000000045');
    expect(homeNodeFullId('apk', 'com.example.app')).toBe('');
  });

  it('使用节点编号及关联地址，只检查实际关联节点', () => {
    const node = normalizeHomeBlockedNode({ targetFullId: 1000000123, title: '示例应用', url: '/apk/com.example.app' });
    expect(node).not.toBeNull();
    const ids = new Set(['3000000012', '7000000345']);
    const paths = homeBlockedNodePaths([node!]);
    expect(matchesHomeBlockedNode({ targetFullId: '3000000012' }, ids, paths)).toBe(true);
    expect(matchesHomeBlockedNode({ targetNodeType: 7, targetNodeId: 345 }, ids, paths)).toBe(true);
    expect(matchesHomeBlockedNode({ targetRow: { entityType: 'feedTarget', id: 12, url: '/t/示例话题' } }, ids, paths)).toBe(true);
    expect(matchesHomeBlockedNode({ relationRows: [{ url: 'https://www.coolapk.com/apk/com.example.app' }] }, ids, paths)).toBe(true);
    expect(matchesHomeBlockedNode({ message: '示例应用', targetFullId: '7000000012' }, ids, paths)).toBe(false);
  });
});
