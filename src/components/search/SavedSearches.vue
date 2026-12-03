<template>
  <button class="saved-search-button" type="button" aria-label="常用搜索" title="常用搜索" @click="open = true">
    <i class="far fa-bookmark" aria-hidden="true"></i>
    <span>常用搜索</span>
  </button>
  <AppDialog v-if="open" :is-open="true" title="常用搜索" :width="460" @close="open = false">
    <div v-if="current" class="saved-current-card">
      <div class="saved-current-info">
        <span class="saved-current-label">当前搜索</span>
        <div class="saved-current-query">
          <strong>{{ current.q }}</strong>
          <span v-if="description(current)" class="saved-tag">{{ description(current) }}</span>
        </div>
      </div>
      <AppButton size="sm" :variant="exists ? 'secondary' : 'primary'" :disabled="loading || busy || exists" @click="saveCurrent">
        {{ exists ? '已保存' : '保存当前搜索' }}
      </AppButton>
    </div>

    <p v-if="error" class="saved-search-error" role="alert">
      <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
      <span>{{ error }}</span>
    </p>

    <div v-if="loading && !entries.length" class="saved-search-loading">
      <LoadingState text="正在读取常用搜索…" />
    </div>
    <div v-else-if="!entries.length && !loading" class="saved-search-empty">
      <i class="far fa-bookmark" aria-hidden="true"></i>
      <p>还没有保存常用搜索</p>
      <span>保存常用的关键词和分类筛选，随时一键恢复</span>
    </div>
    <ul v-else class="saved-search-list custom-scrollbar">
      <li v-for="entry in entries" :key="presetKey(entry)" class="saved-search-row">
        <button type="button" class="saved-search-open" @click="restore(entry)">
          <span class="saved-search-query">{{ entry.q }}</span>
          <small v-if="description(entry)" class="saved-search-meta">{{ description(entry) }}</small>
        </button>
        <button
          type="button"
          class="saved-search-remove"
          :disabled="busy"
          :aria-label="'删除常用搜索 ' + entry.q"
          title="删除"
          @click="remove(entry)"
        >
          <i class="fas fa-times" aria-hidden="true"></i>
        </button>
      </li>
    </ul>
  </AppDialog>
</template>

<script setup lang="ts">
import { computed, onDeactivated, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import LoadingState from '../common/LoadingState.vue';
import { useAuthStore } from '../../stores/auth';
import { getErrorMessage } from '../../utils/errors';
import { readTauriStoreValue, updateTauriStoreValue } from '../../utils/tauriStore';

const route = useRoute();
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
  const label = { all: '综合', feed: '动态', ask: '问答', user: '用户', apk: '应用', topic: '话题', game: '游戏', album: '应用集', product: '数码', ershou: '二手', goods: '好物', goodsList: '好物榜', dyh: '看看号' }[entry.tab || 'all'] || entry.tab;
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

// KeepAlive 切离搜索页或路由切换时自动关闭弹窗，避免传送到 body 的遮罩滞留在其他页面上。
onDeactivated(() => { open.value = false; });
watch(() => route.path, (nextPath, prevPath) => {
  if (prevPath && nextPath !== prevPath) open.value = false;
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
.saved-search-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  flex-shrink: 0;
  height: 46px;
  padding: 0 14px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.saved-search-button:hover {
  border-color: var(--brand-primary);
  background: var(--surface-hover);
  color: var(--brand-primary);
}
.saved-current-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  margin-bottom: 12px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 10px;
  background: var(--background-secondary);
}
.saved-current-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.saved-current-label {
  font-size: 11.5px;
  color: var(--text-tertiary);
}
.saved-current-query {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.saved-current-query strong {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  overflow-wrap: anywhere;
}
.saved-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
  font-size: 11.5px;
  font-weight: 500;
}
.saved-search-error {
  margin: 0 0 10px;
  display: flex;
  align-items: flex-start;
  gap: 7px;
  padding: 8px 11px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.08);
  color: var(--danger);
  font-size: 13px;
  line-height: 1.45;
}
.saved-search-error i {
  margin-top: 2px;
  flex-shrink: 0;
}
.saved-search-loading {
  padding: 18px 0;
}
.saved-search-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 28px 16px;
  text-align: center;
}
.saved-search-empty i {
  font-size: 26px;
  color: var(--text-tertiary);
  margin-bottom: 4px;
}
.saved-search-empty p {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}
.saved-search-empty span {
  font-size: 12.5px;
  color: var(--text-tertiary);
}
.saved-search-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 360px;
  max-height: 55vh;
  max-height: 55dvh;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.saved-search-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px 4px 12px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 10px;
  background: var(--surface);
  transition: border-color var(--duration-fast) var(--ease-default), background var(--duration-fast) var(--ease-default);
}
.saved-search-row:hover {
  border-color: var(--brand-primary);
  background: var(--surface-hover);
}
.saved-search-list button {
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.saved-search-open {
  flex: 1;
  min-width: 0;
  text-align: left;
  padding: 6px 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  overflow-wrap: anywhere;
}
.saved-search-query {
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
  line-height: 1.4;
}
.saved-search-open:hover .saved-search-query {
  color: var(--brand-primary);
}
.saved-search-meta {
  display: block;
  font-size: 12px;
  color: var(--text-secondary);
}
.saved-search-remove {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-radius: 50%;
  color: var(--text-tertiary);
  font-size: 13px;
  transition: background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.saved-search-remove:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.12);
  color: var(--danger);
}
@media (max-width: 720px) {
  .saved-search-button {
    width: 40px;
    padding: 0;
  }
  .saved-search-button span {
    display: none;
  }
}
</style>
