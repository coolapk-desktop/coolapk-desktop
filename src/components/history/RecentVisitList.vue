<template>
  <section class="recent-visit-list" aria-label="最近访问记录">
    <div v-if="rows.length" class="recent-visit-toolbar">
      <div class="recent-visit-heading">
        <h2>最近访问</h2>
        <span class="recent-visit-count">{{ rows.length }} 条</span>
        <span v-if="pinnedCount" class="recent-visit-pinned-count"><i class="fas fa-thumbtack" aria-hidden="true"></i> {{ pinnedCount }} 条置顶</span>
      </div>
      <AppButton size="sm" variant="ghost" icon="fas fa-trash-can" :disabled="busy" @click="manage('clear')">清空最近访问</AppButton>
    </div>
    <LoadingState v-if="loading && !rows.length" text="正在读取最近访问…" />
    <ErrorState v-else-if="error && !rows.length" title="最近访问加载失败" :message="error" @retry="load(true)" />
    <EmptyState v-else-if="!rows.length" title="暂无最近访问记录" description="在酷安访问过的用户、话题、数码与应用会同步显示在这里" />
    <ul v-else class="recent-visit-rows">
      <li v-for="row in rows" :key="row.id" class="recent-visit-row" :class="{ 'is-pinned': row.pinned }">
        <button type="button" class="recent-visit-open" :disabled="!row.url" @click="openRow(row)">
          <AppImage
            v-if="row.logo"
            :src="row.logo"
            alt=""
            class="recent-visit-logo"
            :class="{ 'is-round': row.targetType.toLowerCase() === 'user' }"
            fit="cover"
          />
          <span
            v-else
            class="recent-visit-logo recent-visit-placeholder"
            :class="{ 'is-round': row.targetType.toLowerCase() === 'user' }"
          ><i :class="typeMeta(row.targetType).icon" aria-hidden="true"></i></span>
          <span class="recent-visit-copy">
            <span class="recent-visit-title-row">
              <strong>{{ row.title }}</strong>
              <span v-if="row.pinned" class="recent-visit-pin-badge">置顶</span>
            </span>
            <span class="recent-visit-meta-row">
              <span class="recent-visit-type-tag" :class="`type-${typeKey(row.targetType)}`">
                <i :class="typeMeta(row.targetType).icon" aria-hidden="true"></i>
                {{ typeMeta(row.targetType).label }}
              </span>
              <span v-if="row.subtitle" class="recent-visit-subtitle">{{ row.subtitle }}</span>
            </span>
          </span>
        </button>
        <div class="recent-visit-actions">
          <button v-if="row.pinned || (row.targetId && row.targetType)" type="button" class="recent-visit-pin" :class="{ 'is-active': row.pinned }"
            :aria-label="row.pinned ? '取消置顶' : '置顶'" :title="row.pinned ? '取消置顶' : '置顶'" :aria-pressed="row.pinned" :disabled="busy"
            @click="manage(row.pinned ? 'unpin' : 'pin', row)">
            <i class="fas fa-thumbtack" aria-hidden="true"></i>
          </button>
          <button type="button" class="recent-visit-delete" title="删除这条访问记录" aria-label="删除这条访问记录" :disabled="busy" @click="manage('delete', row)">
            <i class="fas fa-trash-can" aria-hidden="true"></i>
          </button>
        </div>
      </li>
    </ul>
    <div v-if="rows.length && (loading || error || hasMore)" class="recent-visit-pagination">
      <LoadingState v-if="loading" text="正在读取记录…" />
      <template v-else-if="error">
        <span role="alert">{{ error }}</span>
        <AppButton size="sm" variant="ghost" :disabled="busy" @click="load(page === 1)">重试</AppButton>
      </template>
      <AppButton v-else size="sm" variant="secondary" :disabled="busy" @click="load(false)">加载更多</AppButton>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import AppButton from '../common/AppButton.vue';
import AppImage from '../common/AppImage.vue';
import EmptyState from '../common/EmptyState.vue';
import ErrorState from '../common/ErrorState.vue';
import LoadingState from '../common/LoadingState.vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { requestConfirmation } from '../../utils/confirm';
import { normalizeCoolapkDeepLink, normalizeCoolapkRoute } from '../../utils/coolapkRoute';
import { getErrorMessage } from '../../utils/errors';
import { htmlToPlainText } from '../../utils/htmlText';
import { showToast } from '../../utils/toast';

interface Visit {
  id: string;
  cursor: string;
  targetId: string;
  targetType: string;
  title: string;
  subtitle: string;
  url: string;
  logo: string;
  pinned: boolean;
}

const props = defineProps<{ accountUid: string }>();
const router = useRouter();
const rows = ref<Visit[]>([]);
const loading = ref(false);
const error = ref('');
const hasMore = ref(true);
const page = ref(1);
const mutation = ref<symbol | null>(null);
const busy = computed(() => loading.value || !!mutation.value);
const pinnedCount = computed(() => rows.value.filter(row => row.pinned).length);
let requestSequence = 0;
let lastItem = '';

const types: Record<string, { label: string; icon: string }> = {
  product: { label: '数码', icon: 'fas fa-mobile-alt' }, apk: { label: '应用', icon: 'fas fa-cube' },
  dyh: { label: '看看号', icon: 'fas fa-newspaper' }, feed: { label: '动态', icon: 'fas fa-align-left' },
  user: { label: '用户', icon: 'fas fa-user' }, topic: { label: '话题', icon: 'fas fa-hashtag' },
};
function typeKey(type: string) {
  const key = type.toLowerCase();
  return key in types ? key : 'other';
}
function typeMeta(type: string) {
  return types[type.toLowerCase()] || { label: '其他', icon: 'far fa-clock' };
}

function text(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function normalizeVisit(raw: Record<string, unknown> | null): Visit | null {
  const type = text(raw?.entityType ?? raw?.entity_type).toLowerCase();
  const id = text(raw?.id);
  if (!raw || !/^[1-9]\d*$/.test(id) || (type && type !== 'recenthistory')) return null;
  const url = text(raw.url);
  return {
    id, cursor: text(raw.entityId ?? raw.entity_id) || id,
    targetId: text(raw.target_id ?? raw.targetId), targetType: text(raw.target_type ?? raw.targetType),
    title: htmlToPlainText(text(raw.title)) || '访问记录',
    subtitle: htmlToPlainText(text(raw.subTitle ?? raw.subtitle ?? raw.description)),
    url: /^(?:\/|https?:\/\/|coolmarket:\/\/)/i.test(url) ? url : '',
    logo: text(raw.logo ?? raw.pic), pinned: Number(raw.is_top ?? raw.isTop) === 1,
  };
}

async function load(reset: boolean) {
  if (!props.accountUid || busy.value || (!reset && !hasMore.value)) return;
  const request = ++requestSequence;
  if (reset) { page.value = 1; lastItem = ''; }
  loading.value = true;
  error.value = '';
  try {
    // 官方最近访问翻页只携带最近访问实体的末尾游标。
    const result = await CoolapkTauriAPI.getRecentHistory(page.value, undefined, lastItem || undefined, props.accountUid);
    if (request !== requestSequence) return;
    if (result?.code !== 200 || !Array.isArray(result.data)) throw new Error(result?.message || '最近访问返回格式不正确');
    const incoming = (result.data as (Record<string, unknown> | null)[]).map(normalizeVisit).filter((row): row is Visit => row !== null);
    const all = new Map((reset ? [] : rows.value).map(row => [row.id, row]));
    const previousSize = all.size;
    for (const row of incoming) all.set(row.id, row);
    const nextCursor = incoming.at(-1)?.cursor || '';
    hasMore.value = Boolean(nextCursor && nextCursor !== lastItem && all.size > previousSize);
    lastItem = nextCursor;
    page.value += 1;
    rows.value = [...all.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  } catch (failure) {
    if (request === requestSequence) error.value = getErrorMessage(failure, '读取最近访问失败');
  } finally {
    if (request === requestSequence) loading.value = false;
  }
}

async function manage(action: 'pin' | 'unpin' | 'delete' | 'clear', row?: Visit) {
  const account = props.accountUid;
  const operation = action === 'clear' ? { action }
    : row && (action === 'pin' ? { action, targetId: row.targetId, targetType: row.targetType } : { action, historyId: row.id });
  if (!account || busy.value || !operation) return;
  const token = Symbol('recent-visit');
  mutation.value = token;
  const current = () => mutation.value === token && props.accountUid === account;
  const clear = action === 'clear';
  const label = { pin: '置顶', unpin: '取消置顶', delete: '删除', clear: '清空' }[action];
  let reload = false;
  try {
    if (clear || action === 'delete') {
      const confirmed = await requestConfirmation(clear
        ? { title: '清空最近访问', message: '确定清空这个酷安账号的全部最近访问记录吗？此操作无法撤销。', danger: true, confirmText: '清空' }
        : { title: '删除访问记录', message: `确定删除「${row?.title || '这条记录'}」的最近访问记录吗？`, danger: true, confirmText: '删除' });
      if (!confirmed || !current()) return;
    }
    const res = await CoolapkTauriAPI.manageRecentHistory(account, operation);
    if (!current()) return;
    if (res?.code !== 200) throw new Error(res?.message || `${label}失败`);
    if (clear) {
      resetList();
      hasMore.value = false;
    } else if (action === 'delete') {
      rows.value = rows.value.filter(item => item.id !== row?.id);
    } else if (row) {
      const updated = { ...row, pinned: action === 'pin' };
      rows.value = [updated, ...rows.value.filter(item => item.id !== updated.id)].sort((a, b) => Number(b.pinned) - Number(a.pinned));
    }
    reload = !clear;
    showToast(`${label}成功`);
  } catch (failure) {
    if (current()) showToast(getErrorMessage(failure, `${label}失败`), 'error');
  } finally {
    if (current()) {
      mutation.value = null;
      if (reload) void load(true);
    }
  }
}

function resetList() {
  ++requestSequence;
  rows.value = [];
  loading.value = false;
  error.value = '';
  hasMore.value = true;
  page.value = 1;
  lastItem = '';
}

function openRow(row: Visit) {
  const local = normalizeCoolapkDeepLink(row.url) || normalizeCoolapkRoute(row.url);
  if (local && router.resolve(local).matched.length) {
    void router.push(local);
    return;
  }
  const url = row.url.startsWith('//') ? `https:${row.url}` : row.url.startsWith('/') ? `https://www.coolapk.com${row.url}` : row.url;
  if (url) void CoolapkTauriAPI.openUrl(url, 'internal');
}

watch(() => props.accountUid, () => { mutation.value = null; resetList(); void load(true); }, { immediate: true });
onBeforeUnmount(() => { mutation.value = null; ++requestSequence; });
defineExpose({ busy, refresh: () => load(true) });
</script>

<style scoped>
.recent-visit-list { min-width: 0; width: 100%; }
.recent-visit-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 4px 0 12px;
}
.recent-visit-heading {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.recent-visit-heading h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
}
.recent-visit-count {
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--surface);
  border: 1px solid var(--border-light);
  color: var(--text-tertiary);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.recent-visit-pinned-count {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.recent-visit-rows {
  list-style: none;
  margin: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
}
.recent-visit-row {
  display: flex;
  min-height: 64px;
  align-items: center;
  gap: 8px;
  padding-inline: 14px 10px;
  transition: background-color var(--duration-fast) var(--ease-default);
}
.recent-visit-row + .recent-visit-row { border-top: 1px solid var(--border-light); }
.recent-visit-row:hover { background: var(--surface-hover); }
.recent-visit-row.is-pinned {
  background: rgba(16, 183, 104, 0.06);
  background: color-mix(in srgb, var(--brand-primary) 7%, var(--surface));
}
.recent-visit-row.is-pinned:hover {
  background: rgba(16, 183, 104, 0.1);
  background: color-mix(in srgb, var(--brand-primary) 11%, var(--surface));
}
.recent-visit-open {
  display: flex;
  flex: 1;
  align-items: center;
  gap: 12px;
  align-self: stretch;
  min-width: 0;
  padding: 10px 2px;
  text-align: left;
  cursor: pointer;
}
.recent-visit-open:disabled { cursor: default; }
.recent-visit-logo {
  width: 40px;
  height: 40px;
  flex: 0 0 40px;
  border-radius: var(--radius-control);
  overflow: hidden;
  border: 1px solid var(--border-light);
}
.recent-visit-logo.is-round { border-radius: 50%; }
.recent-visit-placeholder {
  display: grid;
  place-items: center;
  background: var(--background-secondary);
  color: var(--text-secondary);
  border-color: transparent;
}
.recent-visit-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1; }
.recent-visit-title-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.recent-visit-title-row strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
}
.recent-visit-pin-badge {
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 11px;
  font-weight: 600;
}
.recent-visit-meta-row { display: flex; align-items: center; gap: 6px; min-width: 0; }
.recent-visit-type-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  background: var(--background);
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 500;
}
.recent-visit-type-tag i { font-size: 10px; }
.recent-visit-type-tag.type-user { background: rgba(47, 128, 237, 0.1); color: #2f80ed; }
.recent-visit-type-tag.type-topic { background: rgba(245, 159, 0, 0.12); color: #d98200; }
.recent-visit-type-tag.type-product { background: var(--brand-soft); color: var(--brand-primary); }
.recent-visit-type-tag.type-apk { background: rgba(139, 92, 246, 0.12); color: #8b5cf6; }
.recent-visit-subtitle {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--text-tertiary);
}
.recent-visit-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.recent-visit-actions button {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  border-radius: var(--radius-control);
  color: var(--text-tertiary);
  font-size: 13.5px;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.recent-visit-actions button:disabled { opacity: 0.5; cursor: default; }
.recent-visit-actions button:hover:not(:disabled) { background: var(--background); color: var(--text-primary); }
.recent-visit-actions .is-active { background: var(--brand-soft); color: var(--brand-primary); }
.recent-visit-actions .is-active:hover:not(:disabled) { background: var(--brand-soft); color: var(--brand-primary); opacity: 0.88; }
.recent-visit-actions .recent-visit-delete:hover:not(:disabled) { background: rgba(240, 68, 68, 0.1); color: var(--danger); }
.recent-visit-open:focus-visible, .recent-visit-actions button:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }
.recent-visit-pagination { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 8px; padding-block: 16px; color: var(--text-secondary); font-size: 13px; }
@media (max-width: 600px) {
  .recent-visit-row { padding-inline: 10px 6px; gap: 4px; }
  .recent-visit-open { gap: 10px; }
  .recent-visit-actions { gap: 2px; }
  .recent-visit-actions button { width: 40px; height: 40px; }
}
</style>
