<template>
  <button class="saved-search-button" type="button" aria-label="常用搜索" title="常用搜索" @click="open = true"><i class="far fa-bookmark" aria-hidden="true"></i><span>常用搜索</span></button>
  <AppDialog v-if="open" :is-open="true" title="常用搜索" :width="460" @close="open = false">
    <AppButton v-if="current" size="sm" variant="secondary" :disabled="loading || busy || exists" @click="saveCurrent">{{ exists ? '已保存当前搜索' : '保存当前搜索' }}</AppButton>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-else-if="!entries.length && !loading">还没有保存常用搜索</p>
    <ul v-else class="saved-search-list">
      <li v-for="entry in entries" :key="presetKey(entry)">
        <button type="button" class="saved-search-open" @click="restore(entry)">{{ entry.q }}<small>{{ description(entry) }}</small></button>
        <button type="button" class="saved-search-remove" :disabled="busy" :aria-label="'删除常用搜索 ' + entry.q" @click="remove(entry)">×</button>
      </li>
    </ul>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { readTauriStoreValue, updateTauriStoreValue } from '../../utils/tauriStore';

const router = useRouter();
const auth = useAuthStore();
const props = defineProps<{ query: Record<string, string> }>();
const account = computed(() => auth.isLoggedIn ? String(auth.user?.uid || 'guest') : 'guest');
type Preset = Record<string, string> & { q: string };
const fields = ['q', 'tab', 'pageType', 'pageParam', 'sort', 'feedType'] as const;
const file = 'saved_searches.json';
const open = ref(false), loading = ref(false), busy = ref(false);
const error = ref('');
const entries = ref<Preset[]>([]);
const current = computed(() => normalize(props.query));
const exists = computed(() => Boolean(current.value && entries.value.some(item => presetKey(item) === presetKey(current.value!))));
let revision = 0;

function normalize(value: unknown): Preset | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const query = typeof source.q === 'string' ? source.q.trim().slice(0, 200) : '';
  if (!query) return null;
  const result: Preset = { q: query };
  for (const name of fields.slice(1)) {
    const field = source[name];
    if (typeof field === 'string' && field.trim()) result[name] = field.trim().slice(0, 160);
  }
  if (!['user', 'tag'].includes(result.pageType || '') || !result.pageParam) { delete result.pageType; delete result.pageParam; }
  if (result.pageType) result.tab = 'feed';
  return result;
}

function presetKey(entry: Preset) { return JSON.stringify(fields.map(key => entry[key] || '')); }

function normalizeList(value: unknown) {
  const unique = new Map<string, Preset>();
  if (Array.isArray(value)) for (const item of value) {
    const entry = normalize(item);
    if (entry) unique.set(presetKey(entry), entry);
  }
  return [...unique.values()].slice(0, 30);
}

function description(entry: Preset) {
  const label = { all: '综合', feed: '动态', ask: '问答', user: '用户', apk: '应用', topic: '话题', game: '游戏', album: '应用集' }[entry.tab || 'all'] || entry.tab;
  return [label, entry.pageType === 'user' ? '用户 ' + entry.pageParam : entry.pageType === 'tag' ? '#' + entry.pageParam : ''].filter(Boolean).join(' · ');
}

watch([open, account], async ([visible, owner], prior) => {
  const version = ++revision;
  error.value = '';
  if (prior?.[1] && prior[1] !== owner) entries.value = [];
  if (!visible) { loading.value = false; return; }
  loading.value = true;
  try {
    const data = await readTauriStoreValue<unknown>(file, owner);
    if (version === revision) entries.value = normalizeList(data);
  } catch (failure) {
    if (version === revision) error.value = getErrorMessage(failure, '读取常用搜索失败');
  } finally { if (version === revision) loading.value = false; }
});

async function update(transform: (list: Preset[]) => Preset[]) {
  const owner = account.value;
  if (busy.value || loading.value) return;
  busy.value = true; error.value = '';
  try {
    const list = await updateTauriStoreValue<unknown>(file, owner, [], value => transform(normalizeList(value)));
    if (account.value === owner) entries.value = normalizeList(list);
  } catch (failure) {
    if (account.value === owner) error.value = getErrorMessage(failure, '保存常用搜索失败');
  } finally { busy.value = false; }
}

function saveCurrent() {
  const entry = current.value;
  if (entry && !exists.value) void update(list => [entry, ...list.filter(item => presetKey(item) !== presetKey(entry))].slice(0, 30));
}
function remove(entry: Preset) { void update(list => list.filter(item => presetKey(item) !== presetKey(entry))); }
function restore(entry: Preset) { open.value = false; void router.push({ name: 'Search', query: { ...entry } }); }
</script>

<style scoped>
.saved-search-button { display: inline-flex; gap: 6px; align-items: center; flex-shrink: 0; min-width: 40px; min-height: 40px; border: 0; background: transparent; color: var(--text-secondary); cursor: pointer; }
.saved-search-button:hover, .saved-search-open:hover { color: var(--brand-primary); }
.saved-search-list { list-style: none; padding: 0; max-height: 55dvh; overflow: auto; }
.saved-search-list li { display: flex; align-items: center; gap: 6px; border-bottom: 1px solid var(--border-light); }
.saved-search-list button { border: 0; background: transparent; color: inherit; cursor: pointer; }
.saved-search-open { flex: 1; text-align: left; padding: 8px 0; overflow-wrap: anywhere; }
.saved-search-open small { display: block; color: var(--text-secondary); }
.saved-search-remove { min-width: 42px; min-height: 42px; }
@media (max-width: 720px) { .saved-search-button span { display: none; } }
</style>
