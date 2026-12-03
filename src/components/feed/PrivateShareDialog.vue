<template>
  <AppDialog :is-open="open" :title="title" :width="420" @close="emit('close')">
    <LoadingState v-if="loading" text="正在加载最近联系人..." />
    <ErrorState v-else-if="error" title="联系人加载失败" :message="error" @retry="loadContacts" />
    <template v-else-if="recipient && card">
      <PrivateFeedCard :raw="card" preview />
      <p v-if="sendError" role="alert">{{ sendError }}</p>
      <p>发送给 {{ recipient.username }}</p>
    </template>
    <div v-else-if="contacts.length" class="share-contacts">
      <button v-for="contact in contacts" :key="contact.uid" type="button" @click="selectContact(contact)">{{ contact.username }}</button>
    </div>
    <p v-else>暂无最近联系人</p>
    <template v-if="recipient && card" #footer>
      <AppButton variant="secondary" :disabled="sending" @click="recipient = null">返回联系人</AppButton>
      <AppButton :loading="sending" @click="sendCard">发送卡片</AppButton>
    </template>
  </AppDialog>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import PrivateFeedCard from './PrivateFeedCard.vue';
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
type Contact = { uid: string; username: string };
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
      if (uid && !unique.has(uid)) unique.set(uid, { uid, username: row.username || row.userInfo?.username || '酷友' });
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
.share-contacts { max-height: min(400px, 50dvh); overflow: auto; }
.share-contacts > button { display: block; width: 100%; min-height: 44px; border: 0; border-bottom: 1px solid var(--border-light); padding: 10px 14px; background: var(--surface); color: var(--text-primary); text-align: left; font: inherit; }
.share-contacts > button:hover { background: var(--background); }
</style>
