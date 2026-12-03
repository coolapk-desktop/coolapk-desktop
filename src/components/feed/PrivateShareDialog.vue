<template>
  <AppDialog :is-open="open" :title="title" :width="420" @close="emit('close')">
    <LoadingState v-if="loading" text="正在加载最近联系人..." />
    <ErrorState v-else-if="error" title="联系人加载失败" :message="error" @retry="loadContacts" />
    <div v-else-if="recipient && card" class="share-confirm">
      <div class="share-recipient">
        <AppAvatar :src="recipient.avatar" :size="32" />
        <div class="share-recipient-info">
          <span class="share-recipient-label">发送给</span>
          <strong class="share-recipient-name">{{ recipient.username }}</strong>
        </div>
      </div>
      <div class="share-card-preview">
        <PrivateFeedCard :raw="card" preview />
      </div>
      <p v-if="sendError" class="share-error" role="alert">{{ sendError }}</p>
    </div>
    <div v-else-if="contacts.length" class="share-contacts custom-scrollbar">
      <button v-for="contact in contacts" :key="contact.uid" type="button" class="share-contact-row" @click="selectContact(contact)">
        <AppAvatar :src="contact.avatar" :size="34" />
        <span class="share-contact-name">{{ contact.username }}</span>
        <i class="fas fa-chevron-right share-contact-chevron" aria-hidden="true"></i>
      </button>
    </div>
    <div v-else class="share-empty">
      <i class="far fa-comment-dots" aria-hidden="true"></i>
      <p>暂无最近联系人</p>
      <span>与酷友发起私信后，可在这里快速分享</span>
    </div>
    <template v-if="recipient && card" #footer>
      <AppButton variant="secondary" :disabled="sending" @click="recipient = null">返回联系人</AppButton>
      <AppButton :loading="sending" @click="sendCard">发送卡片</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { onDeactivated, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import PrivateFeedCard from './PrivateFeedCard.vue';
import AppAvatar from '../common/AppAvatar.vue';
import AppButton from '../common/AppButton.vue';
import type { PrivateFeedCard as Card } from '../../utils/privateFeedCard';
import { getErrorMessage } from '../../utils/errors';
import AppDialog from '../common/AppDialog.vue';
import ErrorState from '../common/ErrorState.vue';
import LoadingState from '../common/LoadingState.vue';

const props = defineProps<{ open: boolean; title: string; link: string; card?: Card | null }>();
const emit = defineEmits<{ (event: 'close'): void }>();
const router = useRouter();
const auth = useAuthStore();
type Contact = { uid: string; username: string; avatar: string };
const contacts = ref<Contact[]>([]);
const loading = ref(false);
const error = ref('');
const recipient = ref<Contact | null>(null);
const sending = ref(false);
const sendError = ref('');
let request = 0;

async function loadContacts() {
  const version = ++request;
  loading.value = true;
  error.value = '';
  contacts.value = [];
  try {
    const response = await CoolapkTauriAPI.getRecentChatUsers();
    if (version !== request) return;
    const rows: any[] = Array.isArray(response?.data) ? response.data : [];
    const unique = new Map<string, Contact>();
    for (const row of rows) {
      const uid = String(row?.uid || row?.userInfo?.uid || '');
      if (uid && !unique.has(uid)) {
        unique.set(uid, {
          uid,
          username: row.username || row.userInfo?.username || '酷友',
          avatar: String(row.userAvatar || row.avatar || row.userInfo?.userAvatar || ''),
        });
      }
    }
    contacts.value = [...unique.values()];
  } catch (failure) {
    if (version === request) error.value = getErrorMessage(failure, '请稍后重试');
  } finally {
    if (version === request) loading.value = false;
  }
}

watch([() => props.open, () => auth.user?.uid], ([open], previous) => {
  if (!open || (previous?.[0] && previous[1] !== auth.user?.uid)) {
    request++;
    recipient.value = null;
    contacts.value = [];
    loading.value = false;
    if (open) emit('close');
    return;
  }
  void loadContacts();
}, { immediate: true });

onDeactivated(() => {
  if (props.open) emit('close');
});

function selectContact(contact: Contact) {
  if (!props.link || !auth.isLoggedIn) return;
  if (props.card) { recipient.value = contact; sendError.value = ''; return; }
  void router.push({ path: '/messages', query: { uid: contact.uid, username: contact.username, initialText: props.link } });
  emit('close');
}

async function sendCard() {
  const target = recipient.value;
  const account = String(auth.user?.uid || '');
  const version = request;
  if (!target || !account || !props.card || sending.value) return;
  sending.value = true;
  sendError.value = '';
  try {
    const result = await CoolapkTauriAPI.sendPrivateFeedCard(target.uid, props.link, props.card, account);
    if (version !== request || String(auth.user?.uid || '') !== account || !props.open) return;
    if (result?.code !== 200) throw new Error(result?.message || '发送卡片失败');
    void router.push({ path: '/messages', query: { uid: target.uid, username: target.username } });
    emit('close');
  } catch (failure) {
    if (version === request) sendError.value = getErrorMessage(failure, '发送卡片失败');
  } finally { sending.value = false; }
}
</script>

<style scoped>
.share-contacts {
  max-height: 360px;
  max-height: min(400px, 50vh);
  max-height: min(400px, 50dvh);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.share-contact-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 48px;
  border: 0;
  border-radius: 10px;
  padding: 8px 10px;
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  font-size: 14px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-default);
}
.share-contact-row:hover {
  background: var(--surface-hover);
}
.share-contact-name {
  flex: 1;
  min-width: 0;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.share-contact-chevron {
  color: var(--text-tertiary);
  font-size: 12px;
}
.share-confirm {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.share-recipient {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-radius: 10px;
  background: var(--background-secondary);
}
.share-recipient-info {
  min-width: 0;
  display: flex;
  align-items: baseline;
  gap: 6px;
}
.share-recipient-label {
  font-size: 12.5px;
  color: var(--text-secondary);
  flex-shrink: 0;
}
.share-recipient-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.share-card-preview {
  display: flex;
  justify-content: center;
  padding: 12px;
  border-radius: 12px;
  background: var(--background-secondary);
}
.share-error {
  margin: 0;
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.08);
  color: var(--danger);
  font-size: 13px;
  line-height: 1.45;
}
.share-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 28px 16px;
  text-align: center;
  color: var(--text-secondary);
}
.share-empty i {
  font-size: 28px;
  color: var(--text-tertiary);
  margin-bottom: 4px;
}
.share-empty p {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}
.share-empty span {
  font-size: 12.5px;
  color: var(--text-tertiary);
}
</style>
