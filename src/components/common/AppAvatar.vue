<template>
  <div ref="containerRef" :class="['app-avatar-container', `size-${size}`]" :style="{ width: `${sizePx}px`, height: `${sizePx}px` }">
    <div class="app-avatar">
      <AppImage :src="resolvedAvatarSrc" :alt="alt || 'avatar'" image-class="avatar-img" :hide-spinner="true" @error="handleAvatarError" />
    </div>
    <!-- 酷安官方头像装扮挂件 Overlay (纯透底 PNG) -->
    <img 
      v-if="pluginUrl && pluginDataUrl" 
      :src="pluginDataUrl" 
      alt="" 
      decoding="async"
      class="avatar-plugin-img" 
      referrerpolicy="no-referrer"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, onMounted, onActivated, onDeactivated, onUnmounted } from 'vue';
import AppImage from './AppImage.vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { isWebBuild } from '../../api/runtime';
import { useNoImageMode } from '../../composables/useNoImageMode';
import { canLoadWebImageDirectly, getNativeImageProtocolUrl, preloadWebImage, loadImageResource, normalizeResourceUrl, getMemoryCachedResourceSync } from '../../utils/resourceCache';
import { observeResourceVisibility } from '../../utils/resourceVisibility';
import { useResourceUrlLifetime } from '../../composables/useResourceUrlLifetime';
import { getActivePinia } from 'pinia';
import { isTouchMobilePlatform } from '../../utils/platform';
import { useSettingsStore } from '../../stores/settings';

const props = withDefaults(
  defineProps<{
    src?: string;
    alt?: string;
    pluginUrl?: string;
    size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  }>(),
  {
    size: 'md'
  }
);

const settingsStore = getActivePinia() ? useSettingsStore() : null;
const noImageMode = useNoImageMode();
const defaultAvatar = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23b0b0b0"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z"/></svg>';
const avatarFailed = ref(false);
watch(() => props.src, () => { avatarFailed.value = false; });
const resolvedAvatarSrc = computed(() => (!avatarFailed.value && props.src) ? props.src : defaultAvatar);
function handleAvatarError() {
  if (props.src) avatarFailed.value = true;
}

const initialTargetUrl = typeof IntersectionObserver === 'undefined' && !noImageMode.value && props.pluginUrl ? normalizeResourceUrl(props.pluginUrl) : '';
const pluginDataUrl = ref<string>(initialTargetUrl ? (getMemoryCachedResourceSync(initialTargetUrl) || '') : '');
useResourceUrlLifetime(pluginDataUrl);
let pluginLoadSequence = 0;
let active = true;
let nearViewport = typeof IntersectionObserver === 'undefined';
const containerRef = ref<HTMLElement | null>(null);
let stopObserving = () => {};
let deactivateReleaseTimer: ReturnType<typeof setTimeout> | undefined;
const MOBILE_DEACTIVATE_RELEASE_MS = 30_000;

function clearDeactivateReleaseTimer() {
  if (deactivateReleaseTimer !== undefined) {
    clearTimeout(deactivateReleaseTimer);
    deactivateReleaseTimer = undefined;
  }
}

function observePluginImage() {
  stopObserving();
  if (!containerRef.value || !active) return;
  nearViewport = typeof IntersectionObserver === 'undefined';
  stopObserving = observeResourceVisibility(containerRef.value, visible => {
    nearViewport = visible;
    if (!active) return;
    if (visible) void loadPluginImage(props.pluginUrl);
    else {
      pluginLoadSequence += 1;
      pluginDataUrl.value = '';
    }
  });
}

function releasePluginImage() {
  clearDeactivateReleaseTimer();
  active = false;
  stopObserving();
  pluginLoadSequence += 1;
  pluginDataUrl.value = '';
}

function deactivatePluginImage() {
  active = false;
  stopObserving();
  if (isTouchMobilePlatform() && pluginDataUrl.value) {
    clearDeactivateReleaseTimer();
    deactivateReleaseTimer = setTimeout(() => {
      deactivateReleaseTimer = undefined;
      if (!active) {
        pluginLoadSequence += 1;
        pluginDataUrl.value = '';
      }
    }, MOBILE_DEACTIVATE_RELEASE_MS);
    return;
  }
  pluginLoadSequence += 1;
  pluginDataUrl.value = '';
}

async function loadPluginImage(url?: string) {
  const sequence = ++pluginLoadSequence;
  if (!active || !nearViewport || noImageMode.value) {
    pluginDataUrl.value = '';
    return;
  }
  if (!url) {
    pluginDataUrl.value = '';
    return;
  }
  const targetUrl = normalizeResourceUrl(url);
  const nativeProtocolUrl = getNativeImageProtocolUrl(targetUrl, settingsStore ? {
    ttlDays: settingsStore.settings.cacheTtlDays,
    cacheDir: settingsStore.settings.cachePath,
    imageFallbackIp: settingsStore.settings.networkProxyUrl ? undefined : settingsStore.settings.imageFallbackIp,
  } : undefined);
  if (nativeProtocolUrl) {
    pluginDataUrl.value = nativeProtocolUrl;
    return;
  }
  const syncCached = getMemoryCachedResourceSync(targetUrl);
  if (syncCached) {
    pluginDataUrl.value = syncCached;
    return;
  }

  if (isWebBuild && canLoadWebImageDirectly(targetUrl)) {
    const loaded = await preloadWebImage(targetUrl);
    if (sequence !== pluginLoadSequence) return;
    if (loaded) {
      pluginDataUrl.value = targetUrl;
      return;
    }
  }

  try {
    const dataUrl = await loadImageResource(targetUrl, CoolapkTauriAPI.getImageDataUrl);
    if (sequence !== pluginLoadSequence) return;
    pluginDataUrl.value = dataUrl;
  } catch (err) {
    if (sequence !== pluginLoadSequence) return;
    pluginDataUrl.value = targetUrl;
  }
}

watch([() => props.pluginUrl, noImageMode], ([newUrl, disabled]) => {
  if (disabled) {
    pluginLoadSequence += 1;
    pluginDataUrl.value = '';
    return;
  }
  void loadPluginImage(newUrl);
});

onMounted(() => {
  observePluginImage();
});

onDeactivated(deactivatePluginImage);
onUnmounted(releasePluginImage);
onActivated(() => {
  clearDeactivateReleaseTimer();
  if (active) return;
  active = true;
  observePluginImage();
});

const sizePx = computed(() => {
  if (typeof props.size === 'number') return props.size;
  switch (props.size) {
    case 'sm': return 32;
    case 'md': return 44;
    case 'lg': return 56;
    case 'xl': return 72;
    default: return 44;
  }
});
</script>

<style scoped>
.app-avatar-container {
  position: relative;
  flex-shrink: 0;
  display: inline-block;
}

.app-avatar {
  width: 100%;
  height: 100%;
  border-radius: var(--radius-pill);
  overflow: hidden;
  background-color: var(--background-secondary);
  border: 1px solid var(--border-light);
  position: relative;
  z-index: 1;
}

:deep(.avatar-img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.avatar-plugin-img {
  position: absolute;
  top: -15%;
  left: -15%;
  width: 130% !important;
  height: 130% !important;
  max-width: none !important;
  pointer-events: none;
  z-index: 5;
  object-fit: contain;
  background: transparent !important;
  background-color: transparent !important;
  border: none !important;
  box-shadow: none !important;
}
</style>
