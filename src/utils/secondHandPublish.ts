import { isTauri } from '@tauri-apps/api/core';
import type { PublishSecondHand } from '../types/publish';

export function emptySecondHand(): PublishSecondHand {
  return { title: '', categoryId: '', price: '', priceType: 0, dealType: 0, storeType: 2, link: '', city: '', province: '', country: '', cityCode: '' };
}

export function isValidSecondHandPrice(price: string, priceType: number) {
  return priceType === 3 || (/^\d{1,8}(?:\.\d{1,2})?$/.test(price.trim()) && Number(price) > 0);
}

export function extractSecondHandUrl(value: string): string {
  return value.match(/https?:\/\/[^\s\u3000，。！？；、<>"]+/i)?.[0] || '';
}

export function normalizeSecondHandConfigId(value: unknown): string {
  const id = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
  return id !== '0' && /^[a-zA-Z\d_.-]{1,128}$/.test(id) ? id : '';
}

export function getSecondHandRecoveryConfigId(info: Record<string, unknown>): string {
  // 优先使用发布时选定的配置，再兼容旧帖子中的配置与型号。
  for (const raw of [info.product_config_source ?? info.productConfigSource, info.product_config_data ?? info.productConfigData]) {
    try {
      const data = typeof raw === 'string' && raw ? JSON.parse(raw) : raw;
      const id = normalizeSecondHandConfigId(data?.configId);
      if (id) return id;
    } catch { /* 单个旧字段损坏时继续读取下一项。 */ }
  }
  return normalizeSecondHandConfigId(info.ershou_product_id ?? info.productId);
}

export async function getSecondHandCoordinates(): Promise<{ latitude: number; longitude: number }> {
  const options = { enableHighAccuracy: false, maximumAge: 60_000, timeout: 12_000 };
  if (isTauri() && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) {
    const geolocation = await import('@tauri-apps/plugin-geolocation');
    let permission = await geolocation.checkPermissions();
    if (permission.coarseLocation === 'prompt' || permission.coarseLocation === 'prompt-with-rationale') {
      permission = await geolocation.requestPermissions(['coarseLocation']);
    }
    if (permission.coarseLocation !== 'granted' && permission.location !== 'granted') {
      throw new Error('请允许应用访问大致位置，或选择按网络位置查找');
    }
    const position = await geolocation.getCurrentPosition(options);
    return { latitude: position.coords.latitude, longitude: position.coords.longitude };
  }
  if (!navigator.geolocation) throw new Error('当前环境无法获取设备位置，请选择按网络位置查找');
  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
  return { latitude: position.coords.latitude, longitude: position.coords.longitude };
}
