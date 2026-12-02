import { flushPromises, mount } from '@vue/test-utils';
import { expect, it, vi } from 'vitest';
import { getSecondHandRecoveryConfigId } from '../../../utils/secondHandPublish';
import SecondHandRecoveryPrice from '../SecondHandRecoveryPrice.vue';

const api = vi.hoisted(() => ({ getSecondHandRecoveryPrice: vi.fn(), openUrl: vi.fn() }));
vi.mock('../../../api/coolapk', () => ({ CoolapkTauriAPI: api }));

it('优先读取原始配置，兼容旧二手动态的配置和型号', () => {
  expect(getSecondHandRecoveryConfigId({ product_config_source: '{"configId":"901_12_256"}', product_config_data: { configId: '900' } })).toBe('901_12_256');
  expect(getSecondHandRecoveryConfigId({ product_config_source: '{', product_config_data: { configId: 902 } })).toBe('902');
  expect(getSecondHandRecoveryConfigId({ ershou_product_id: 901 })).toBe('901');
  expect(getSecondHandRecoveryConfigId({ ershou_product_id: 0 })).toBe('');
});

it('只显示当前配置的有效报价，收到旧报价后保留现有价格', async () => {
  let resolveOld!: (value: unknown) => void;
  api.getSecondHandRecoveryPrice.mockReset()
    .mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }))
    .mockResolvedValueOnce({ code: 200, data: { price: 1260, url: 'https://example.com/quote' } })
    .mockResolvedValueOnce({ code: 200, data: { price: 0 } });
  const wrapper = mount(SecondHandRecoveryPrice, { props: { configId: '901' } });
  try {
    await wrapper.setProps({ configId: '902' });
    await flushPromises();
    resolveOld({ code: 200, data: { price: 200 } });
    await flushPromises();
    expect(wrapper.get('.recovery-price').text()).toContain('¥1,260');
    await wrapper.get('.recovery-price').trigger('click');
    expect(api.openUrl).toHaveBeenCalledWith('https://example.com/quote', 'system');
    await wrapper.setProps({ configId: '903' });
    await flushPromises();
    expect(wrapper.find('.recovery-price').exists()).toBe(false);
    expect(wrapper.find('.recovery-state').exists()).toBe(false);
  } finally { wrapper.unmount(); }
});
