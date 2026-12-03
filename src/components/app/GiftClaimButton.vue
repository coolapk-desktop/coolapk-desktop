<template>
  <AppButton v-if="code" variant="secondary" size="sm" @click="open = true">查看兑换码</AppButton>
  <RouterLink v-else-if="claimed && accountUid" class="claimed-gift" to="/my-gifts">已领取</RouterLink>
  <AppButton v-else-if="remaining !== 0 && (docId || link)" size="sm" :variant="requiresGame || !docId ? 'secondary' : 'primary'" @click="beginClaim">
    {{ requiresGame ? '查看领取条件' : docId ? '领取' : '查看活动' }}
  </AppButton>
  <AppDialog v-if="open" :is-open="true" :title="code ? '礼包兑换码' : '领取礼包'" :width="400" @close="!pending && (open = false)">
    <p class="gift-claim-title">{{ title }}</p>
    <code v-if="code" class="gift-claim-code">{{ code }}</code>
    <LoadingState v-else-if="pending" text="正在领取礼包…" />
    <p v-if="error" class="gift-claim-error" role="alert">{{ error }}</p>
    <template #footer>
      <template v-if="code">
        <RouterLink class="claimed-gift" to="/my-gifts" @click="open = false">我的礼包</RouterLink>
        <AppButton size="sm" @click="copyGiftCode(code)">复制兑换码</AppButton>
      </template>
      <RouterLink v-else-if="claimed" class="claimed-gift" to="/my-gifts" @click="open = false">我的礼包</RouterLink>
      <AppButton v-else-if="error && !pending" size="sm" @click="claim">重试</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { copyGiftCode, giftDocId, giftWasClaimed, GIFT_CLAIMED_EVENT } from '../../utils/gameGifts';
import { showToast } from '../../utils/toast';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import LoadingState from '../common/LoadingState.vue';

const props = defineProps<{ gift: Record<string, unknown>; title: string; remaining?: number | null }>();
const emit = defineEmits<{ claimed: [] }>();
const auth = useAuthStore();
const accountUid = computed(() => auth.isLoggedIn ? String(auth.user?.uid || '') : '');
const docId = computed(() => giftDocId(props.gift));
const claimed = computed(() => giftWasClaimed(props.gift));
const requiresGame = computed(() => Number(props.gift.is_require_installed ?? props.gift.isRequireInstalled ?? 0) === 1);
const link = computed(() => String(props.gift.url || props.gift.link || props.gift.jumpUrl || props.gift.apkUrl || '').trim());
const open = ref(false);
const pending = ref(false);
const code = ref('');
const error = ref('');
let revision = 0;

async function beginClaim() {
  if (requiresGame.value || !docId.value) {
    if (!link.value) {
      showToast('这个礼包需要安装游戏，请在酷安官方客户端领取', 'info');
      return;
    }
    try {
      if (!await CoolapkTauriAPI.openUrl(link.value, 'system')) throw new Error('无法打开活动');
    } catch (failure) {
      showToast(getErrorMessage(failure, '无法打开活动'), 'error');
    }
    return;
  }
  if (!accountUid.value) { auth.openLoginModal(); return; }
  open.value = true;
  await claim();
}

async function claim() {
  const uid = accountUid.value;
  if (!uid || !docId.value || pending.value || requiresGame.value) return;
  const request = ++revision;
  pending.value = true;
  error.value = '';
  try {
    const result = await CoolapkTauriAPI.claimApkGift(docId.value, uid);
    if (request !== revision) return;
    if (result?.code !== 200) throw new Error(result?.message || '礼包领取失败');
    emit('claimed');
    window.dispatchEvent(new CustomEvent(GIFT_CLAIMED_EVENT, { detail: uid }));
    code.value = typeof result.data === 'string' ? result.data.trim() : '';
    if (!code.value) error.value = '服务端未返回兑换码，请在我的礼包中查看';
  } catch (failure) {
    if (request === revision) error.value = getErrorMessage(failure, '领取失败，请重试');
  } finally {
    if (request === revision) pending.value = false;
  }
}

watch([accountUid, docId], () => {
  // 切换账号后立即清除兑换码，丢弃上一账号尚未返回的请求。
  revision++;
  open.value = pending.value = false;
  code.value = error.value = '';
}, { flush: 'sync' });
onBeforeUnmount(() => { revision++; });
</script>

<style scoped>
.claimed-gift { color: var(--brand-primary); align-self: center; white-space: nowrap; }
.gift-claim-title { margin: 0 0 12px; overflow-wrap: anywhere; }
.gift-claim-code { display: block; padding: 12px; border-radius: var(--radius-control); background: var(--surface-hover); overflow-wrap: anywhere; user-select: text; }
.gift-claim-error { margin: 0; color: var(--danger); }
</style>
