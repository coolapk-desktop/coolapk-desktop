<template>
  <!-- 正文输入「#」后就地弹出的联想候选：不跳页，选中即插入。 -->
  <div class="topic-suggest custom-scrollbar" role="listbox" aria-label="话题联想" :style="{ maxHeight: `${maxHeight}px` }">
    <button
      v-for="(entry, index) in entries"
      :key="entry.key"
      type="button"
      role="option"
      class="topic-suggest-item"
      :class="{ 'is-active': index === activeIndex, 'is-custom': entry.kind === 'custom' }"
      :aria-selected="index === activeIndex"
      @mousedown.prevent
      @click="choose(entry)"
    >
      <span class="topic-suggest-hash" aria-hidden="true">#</span>
      <span class="topic-suggest-name">{{ entry.title }}</span>
      <small v-if="entry.kind === 'custom'">新建话题</small>
    </button>
    <p v-if="loading" class="topic-suggest-state"><i class="fas fa-circle-notch fa-spin" aria-hidden="true"></i> 正在搜索话题…</p>
    <p v-else-if="error" class="topic-suggest-state" role="alert">{{ error }}</p>
    <p v-else-if="!entries.length" class="topic-suggest-state">没有匹配的话题</p>
    <button v-if="moreAvailable && !loading" type="button" class="topic-suggest-more" @mousedown.prevent @click="emit('more', query.trim())">查看更多话题</button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { normalizePublishTopics, rememberPublishTopic, type PublishTopic } from '../../utils/publishTopics';

const props = defineProps<{ uid: string; query: string; maxItems?: number; maxHeight?: number }>();
const emit = defineEmits<{ select: [topic: PublishTopic]; more: [query: string] }>();

interface SuggestEntry { key: string; kind: 'topic' | 'custom'; title: string; topic?: PublishTopic }

const topics = ref<PublishTopic[]>([]);
const loading = ref(false);
const error = ref('');
const activeIndex = ref(0);
let revision = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const limit = computed(() => Math.max(3, props.maxItems || 6));
const customTitle = computed(() => {
  const title = props.query.trim().replace(/^#|#$/g, '');
  if (!title) return '';
  return topics.value.some((topic) => topic.title === title) ? '' : title;
});
const visibleTopics = computed(() => topics.value.slice(0, customTitle.value ? Math.max(1, limit.value - 1) : limit.value));
// 自定义话题固定在末尾，保证「搜索结果 + 新建」都不超过屏幕算出来的条数。
const entries = computed<SuggestEntry[]>(() => [
  ...visibleTopics.value.map((topic) => ({ key: `topic-${topic.id}`, kind: 'topic' as const, title: topic.title, topic })),
  ...(customTitle.value ? [{ key: 'custom', kind: 'custom' as const, title: customTitle.value }] : []),
]);
const moreAvailable = computed(() => topics.value.length > visibleTopics.value.length);

// 响应按请求序号校验，防止旧关键词覆盖新结果。
async function search() {
  clearTimeout(timer);
  const request = ++revision;
  loading.value = true;
  error.value = '';
  try {
    const response = await CoolapkTauriAPI.searchPublishTopics(props.query.trim(), 1);
    if (request !== revision) return;
    if (response?.code !== 200) throw new Error(response?.message || '获取话题失败');
    topics.value = normalizePublishTopics(response.data);
    activeIndex.value = 0;
  } catch (failure) {
    if (request === revision) {
      topics.value = [];
      error.value = String(failure instanceof Error ? failure.message : failure);
    }
  } finally {
    if (request === revision) loading.value = false;
  }
}

function choose(entry: SuggestEntry) {
  if (entry.kind === 'custom') { emit('select', { id: '', title: entry.title }); return; }
  if (!entry.topic) return;
  // 先插入再落盘：联想面板会随插入立刻收起，异步等待会丢掉这次选择。
  emit('select', entry.topic);
  void rememberPublishTopic(props.uid, entry.topic).catch((failure) => console.warn('保存最近话题失败', failure));
}

function move(delta: number) {
  const count = entries.value.length;
  if (!count) return;
  activeIndex.value = (Math.min(activeIndex.value, count - 1) + delta + count) % count;
}

function selectActive(): boolean {
  const entry = entries.value[Math.min(activeIndex.value, entries.value.length - 1)];
  if (!entry) return false;
  choose(entry);
  return true;
}

// 编辑器方向键/回车通过这两个方法操作候选，焦点始终留在正文。
defineExpose({ move, selectActive });

watch(() => props.query, () => {
  ++revision;
  topics.value = [];
  activeIndex.value = 0;
  loading.value = true;
  clearTimeout(timer);
  timer = setTimeout(() => void search(), 200);
}, { immediate: true });
watch(() => entries.value.length, (count) => { if (activeIndex.value > count - 1) activeIndex.value = Math.max(0, count - 1); });
onBeforeUnmount(() => { ++revision; clearTimeout(timer); });
</script>

<style scoped>
.topic-suggest {
  position: absolute;
  bottom: 6px;
  left: 0;
  right: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--border-light);
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 12px 32px rgb(0 0 0 / 16%);
}
.topic-suggest-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 44px;
  padding: 0 10px;
  border-radius: 8px;
  color: var(--text-primary);
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}
.topic-suggest-item.is-active,
.topic-suggest-item:hover { background: var(--surface-hover); }
.topic-suggest-hash { color: var(--brand-primary); font-weight: 600; }
.topic-suggest-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.topic-suggest-item small { flex: 0 0 auto; color: var(--text-tertiary); font-size: 12px; }
.topic-suggest-item.is-custom .topic-suggest-name { color: var(--brand-primary); }
.topic-suggest-state { padding: 14px 10px; text-align: center; color: var(--text-tertiary); font-size: 13px; }
.topic-suggest-more { padding: 10px; color: var(--brand-primary); font-size: 13px; text-align: center; }
</style>
