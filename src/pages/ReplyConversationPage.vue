<template>
  <main class="reply-conversation custom-scrollbar" data-resource-scroll-root>
    <header>
      <button type="button" aria-label="返回" @click="navigateBack(router)"><i class="fas fa-arrow-left" aria-hidden="true"></i></button>
      <h1>评论会话</h1>
      <RouterLink :to="{ name: 'FeedDetail', params: { feedId }, query: { rid: replyId } }">查看原帖</RouterLink>
    </header>
    <LoadingState v-if="loading" text="正在加载评论…" />
    <ErrorState v-else-if="error" :message="error" @retry="load" />
    <FeedCommentSection v-else-if="rows.length" :key="feedId + ':' + replyId" :feed-id="feedId" :conversation-reply-id="replyId" :comments="rows" :reply-control="replyControl" hide-collapse-button search-loaded-comments-only preserve-api-order @retry-comments="load" />
  </main>
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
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
let revision = 0;

async function load() {
  const request = ++revision;
  const { feedId, replyId } = props;
  loading.value = true;
  error.value = '';
  try {
    if (!/^[1-9]\d*$/.test(feedId) || !/^[1-9]\d*$/.test(replyId)) throw new Error('评论地址无效');
    const [response, feed] = await Promise.all([
      CoolapkTauriAPI.getReplyDetail(replyId),
      CoolapkTauriAPI.getFeedDetail(feedId).catch(() => null),
    ]);
    if (request !== revision) return;
    const root = response?.data;
    if (String(root?.id) !== replyId) throw new Error(response?.message || '这条评论不存在或已被删除');
    const owner = String(root.feedId || root.feed_id || '');
    if (owner && owner !== feedId) throw new Error('这条评论不属于当前动态');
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
.reply-conversation { width: 100%; max-width: 920px; height: 100%; overflow: auto; margin: auto; padding: 0 16px max(16px, var(--app-safe-area-bottom, 0px)); }
header { display: flex; align-items: center; gap: 12px; min-height: 52px; position: sticky; top: 0; z-index: 3; background: var(--surface); border-bottom: 1px solid var(--border); margin-bottom: 12px; }
h1 { flex: 1; margin: 0; font-size: 17px; }
a { color: var(--brand-primary); padding: 10px 4px; }
header button { width: 40px; height: 44px; border: 0; background: transparent; color: var(--text-primary); cursor: pointer; }
</style>
