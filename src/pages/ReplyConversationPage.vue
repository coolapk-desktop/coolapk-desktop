<template>
  <main class="reply-conversation custom-scrollbar" data-resource-scroll-root>
    <div class="reply-conversation-inner">
      <header class="reply-conversation-header">
        <button type="button" class="reply-back-btn" aria-label="返回" @click="navigateBack(router)">
          <i class="fas fa-arrow-left" aria-hidden="true"></i>
        </button>
        <div class="reply-header-title">
          <h1>评论会话</h1>
          <span v-if="replyCountText" class="reply-count-badge">{{ replyCountText }}</span>
        </div>
        <RouterLink class="reply-origin-link" :to="{ name: 'FeedDetail', params: { feedId }, query: { rid: replyId } }">
          <i class="far fa-file-lines" aria-hidden="true"></i>
          <span>查看原帖</span>
        </RouterLink>
      </header>
      <div v-if="loading" class="reply-conversation-state"><LoadingState text="正在加载评论…" /></div>
      <div v-else-if="error" class="reply-conversation-state"><ErrorState :message="error" @retry="load" /></div>
      <FeedCommentSection
        v-else-if="rows.length"
        :key="feedId + ':' + conversationRootId + ':' + replyId"
        :feed-id="feedId"
        :conversation-reply-id="conversationRootId"
        :target-reply-id="highlightedSubReplyId"
        :comments="rows"
        :reply-control="replyControl"
        hide-collapse-button
        search-loaded-comments-only
        preserve-api-order
        @retry-comments="load"
      />
    </div>
  </main>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { CoolapkTauriAPI } from '../api/coolapk';
import { getErrorMessage } from '../utils/errors';
import { navigateBack } from '../utils/navigation';
import FeedCommentSection from '../components/feed/FeedCommentSection.vue';
import LoadingState from '../components/common/LoadingState.vue';
import ErrorState from '../components/common/ErrorState.vue';

const props = defineProps<{ feedId: string; replyId: string }>();
const router = useRouter();
const rows = ref<any[]>([]);
const replyControl = ref<string | number>();
const loading = ref(false);
const error = ref('');
const conversationRootId = ref('');
const highlightedSubReplyId = ref<string | undefined>(undefined);
let revision = 0;

const replyCountText = computed(() => {
  const root = rows.value[0];
  const count = Number(root?.replynum ?? root?.replyNum ?? 0);
  return count > 0 ? `${count} 条回复` : '';
});

async function load() {
  const request = ++revision;
  const { feedId, replyId } = props;
  loading.value = true;
  error.value = '';
  rows.value = [];
  conversationRootId.value = replyId;
  highlightedSubReplyId.value = undefined;
  try {
    if (!/^[1-9]\d*$/.test(feedId) || !/^[1-9]\d*$/.test(replyId)) throw new Error('评论地址无效');
    const [response, feed] = await Promise.all([
      CoolapkTauriAPI.getReplyDetail(replyId),
      CoolapkTauriAPI.getFeedDetail(feedId).catch(() => null),
    ]);
    if (request !== revision) return;
    let root = response?.data;
    if (String(root?.id) !== replyId) throw new Error(response?.message || '这条评论不存在或已被删除');
    const owner = String(root.fid || root.feedId || root.feed_id || '');
    if (owner && owner !== feedId) throw new Error('这条评论不属于当前动态');

    // 从楼中楼子回复进入会话时，自动回溯到所属根评论并高亮当前子回复，避免仅展示 0 条回复的孤立楼层。
    const parentRootId = String(root.rrid || '');
    if (/^[1-9]\d*$/.test(parentRootId) && parentRootId !== replyId) {
      const parentResp = await CoolapkTauriAPI.getReplyDetail(parentRootId).catch(() => null);
      if (request !== revision) return;
      const parentData = parentResp?.data;
      const parentOwner = String(parentData?.fid || parentData?.feedId || parentData?.feed_id || '');
      if (String(parentData?.id) === parentRootId && (!parentOwner || parentOwner === feedId)) {
        root = parentData;
        conversationRootId.value = parentRootId;
        highlightedSubReplyId.value = replyId;
      }
    }

    const detail = feed?.data;
    replyControl.value = detail ? detail.replyControl ?? detail.disallow_reply ?? detail.disallowReply : undefined;
    rows.value = [root];
  } catch (cause) {
    if (request === revision) error.value = getErrorMessage(cause, '加载评论会话失败');
  } finally {
    if (request === revision) loading.value = false;
  }
}

watch(() => [props.feedId, props.replyId], load, { immediate: true });
onBeforeUnmount(() => { revision++; });
</script>

<style scoped>
.reply-conversation {
  width: 100%;
  height: 100%;
  overflow: auto;
  padding: 12px 16px 16px;
  padding-bottom: max(16px, var(--app-safe-area-bottom, 0px));
  box-sizing: border-box;
}
.reply-conversation-inner {
  width: 100%;
  max-width: 900px;
  margin: 0 auto;
}
.reply-conversation-header {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 52px;
  position: sticky;
  top: 0;
  z-index: 3;
  padding: 8px 12px;
  margin-bottom: 12px;
  background: var(--surface);
  border: 1px solid var(--border-light, var(--border));
  border-radius: 12px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
}
.reply-back-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-primary);
  font-size: 15px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-default);
}
.reply-back-btn:hover {
  background: var(--surface-hover);
}
.reply-header-title {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.reply-header-title h1 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
  line-height: 1.3;
}
.reply-count-badge {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--background-secondary);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.4;
  white-space: nowrap;
}
.reply-origin-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  padding: 6px 12px;
  border-radius: 999px;
  background: var(--brand-soft, rgba(15, 157, 88, 0.1));
  color: var(--brand-primary);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.3;
  text-decoration: none;
  transition: filter var(--duration-fast) var(--ease-default), background var(--duration-fast) var(--ease-default);
}
.reply-origin-link:hover {
  filter: brightness(0.95);
}
.reply-conversation-state {
  padding: 36px 16px;
  background: var(--surface);
  border: 1px solid var(--border-light, var(--border));
  border-radius: 12px;
}
@media (max-width: 720px) {
  .reply-conversation {
    padding: 0 0 16px;
    padding-bottom: max(16px, var(--app-safe-area-bottom, 0px));
  }
  .reply-conversation-header {
    border-left: 0;
    border-right: 0;
    border-top: 0;
    border-radius: 0;
    margin-bottom: 8px;
    box-shadow: none;
  }
  .reply-conversation-state {
    margin: 0 12px;
  }
}
</style>
