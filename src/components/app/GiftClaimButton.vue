<template>
  <AppButton v-if="code" variant="secondary" size="sm" icon="fas fa-ticket" @click="open = true">查看兑换码</AppButton>
  <RouterLink v-else-if="claimed && accountUid" class="claimed-gift" to="/my-gifts">
    <i class="fas fa-check" aria-hidden="true"></i>
    <span>已领取</span>
  </RouterLink>
  <span v-else-if="remaining === 0" class="exhausted-gift" aria-disabled="true">已领完</span>
  <AppButton v-else-if="docId || link" size="sm" :variant="requiresGame || !docId ? 'secondary' : 'primary'" @click="beginClaim">
    {{ requiresGame ? '查看领取条件' : docId ? '领取' : '查看活动' }}
  </AppButton>
  <AppDialog v-if="open" :is-open="true" :title="code ? '礼包兑换码' : '领取礼包'" :width="400" @close="!pending && (open = false)">
    <p class="gift-claim-title">{{ title }}</p>
    <div v-if="code" class="gift-claim-code-box">
      <code class="gift-claim-code">{{ code }}</code>
      <span class="gift-claim-tip">已自动保存至「我的礼包」，可随时查看</span>
    </div>
    <LoadingState v-else-if="pending" text="正在领取礼包…" />
    <p v-if="error" class="gift-claim-error" role="alert">{{ error }}</p>
    <template #footer>
      <template v-if="code">
        <RouterLink class="dialog-secondary-link" to="/my-gifts" @click="open = false">前往我的礼包</RouterLink>
        <AppButton size="sm" icon="far fa-copy" @click="copyGiftCode(code)">复制兑换码</AppButton>
      </template>
      <RouterLink v-else-if="claimed" class="dialog-secondary-link" to="/my-gifts" @click="open = false">前往我的礼包</RouterLink>
      <AppButton v-else-if="error && !pending" size="sm" @click="claim">重试</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { copyGiftCode, extractClaimedGiftCode, giftDocId, giftWasClaimed, GIFT_CLAIMED_EVENT } from '../../utils/gameGifts';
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
    code.value = extractClaimedGiftCode(result.data);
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
.claimed-gift {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background-color var(--duration-fast) var(--ease-default);
}

.claimed-gift:hover {
  background: var(--brand-soft-hover, var(--brand-soft));
}

.claimed-gift i {
  font-size: 11px;
}

.exhausted-gift {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  background: var(--surface-hover);
  color: var(--text-tertiary);
  font-size: 13px;
  white-space: nowrap;
  flex-shrink: 0;
  user-select: none;
}

.gift-claim-title {
  margin: 0 0 12px;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}

.gift-claim-code-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.gift-claim-code {
  display: block;
  padding: 14px 16px;
  border: 1px dashed var(--border);
  border-radius: 10px;
  background: var(--background);
  color: var(--text-primary);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.03em;
  text-align: center;
  overflow-wrap: anywhere;
  user-select: text;
}

.gift-claim-tip {
  font-size: 12px;
  color: var(--text-tertiary);
  text-align: center;
}

.gift-claim-error {
  margin: 0;
  font-size: 13px;
  color: var(--danger);
}

.dialog-secondary-link {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 0 10px;
  border-radius: var(--radius-control);
  color: var(--brand-primary);
  font-size: 13.5px;
  font-weight: 500;
  text-decoration: none;
  white-space: nowrap;
  transition: background-color var(--duration-fast) var(--ease-default);
}

.dialog-secondary-link:hover {
  background: var(--brand-soft);
}
</style>
