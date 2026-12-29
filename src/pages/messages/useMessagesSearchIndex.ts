import { computed, nextTick, ref, watch, type ComputedRef, type Ref } from 'vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { chatSearchMatches, extractChatLinks } from '../../utils/chatHistoryIndex';
import { htmlToPlainText } from '../../utils/htmlText';
import { parsePrivateFeedCard } from '../../utils/privateFeedCard';
import { listMessageDraftKeys } from '../../utils/messageDrafts';
import {
  getChatHistoryItemKey,
  getConversationKeyForSession,
  getDateline,
  getEntityType,
  getMessageText,
  getPicUrl,
  getSessionKey,
  getUsername,
  isFollowTipEntity,
  isSessionUnread,
} from './messageFormatters';

export type InboxMessageResult = {
  sessionKey: string;
  messageKey: string;
  name: string;
  text: string;
  time: number;
};

export const INBOX_FILTER_OPTIONS = [
  { key: 'all', label: '全部' },
  { key: 'unread', label: '仅未读' },
  { key: 'drafts', label: '有草稿' },
] as const;

export type InboxFilterKey = typeof INBOX_FILTER_OPTIONS[number]['key'];

export interface UseMessagesSearchIndexOptions {
  currentUserUid: ComputedRef<string | number>;
  sessions: Ref<any[]>;
  displayedSessions: ComputedRef<any[]>;
  currentSession: Ref<any>;
  mobileChatActive: Ref<boolean>;
  renderableChatHistory: ComputedRef<any[]>;
  chatHistoryCache: Map<string, any[]>;
  chatAreaRef: Ref<HTMLElement | null>;
  draftSaved: Ref<boolean>;
  draftSaving: Ref<boolean>;
  externalLinkMode: () => any;
  selectSession: (session: any, focusMessageKey?: string) => Promise<void>;
}

export function useMessagesSearchIndex(options: UseMessagesSearchIndexOptions) {
  const inboxQuery = ref('');
  const inboxFilterOptions = INBOX_FILTER_OPTIONS;
  const inboxFilter = ref<InboxFilterKey>('all');
  const inboxDraftKeys = ref(new Set<string>());

  const filteredInboxSessions = computed(() => {
    const query = inboxQuery.value.normalize('NFKC').toLowerCase();
    const uid = options.currentUserUid.value;
    return options.displayedSessions.value.filter(session => {
      if (inboxFilter.value === 'unread' && !isSessionUnread(session, uid)) return false;
      if (inboxFilter.value === 'drafts' && !inboxDraftKeys.value.has(getConversationKeyForSession(session, uid))) return false;
      if (!query) return true;
      return [getUsername(session), session.remarkName, session.remark_name, session.messageRemarkName, session.message_remark_name, session.userInfo?.remarkName]
        .some(value => typeof value === 'string' && value.normalize('NFKC').toLowerCase().includes(query));
    });
  });

  const inboxSearchOpen = ref(false);
  const inboxMessageQuery = ref('');
  const inboxMessageResults = computed<InboxMessageResult[]>(() => {
    if (!inboxSearchOpen.value || !inboxMessageQuery.value || !options.currentUserUid.value) return [];
    const results: InboxMessageResult[] = [];
    for (const session of options.sessions.value) {
      const sessionKey = getSessionKey(session);
      if (!sessionKey) continue;
      const history = getSessionKey(options.currentSession.value) === sessionKey
        ? options.renderableChatHistory.value
        : options.chatHistoryCache.get(sessionKey) || [];
      for (const message of history) {
        const messageKey = getChatHistoryItemKey(message);
        if (!messageKey || message.__localPending || isFollowTipEntity(message)) continue;
        const card = parsePrivateFeedCard(message.message_card || message.messageCard);
        const content = card ? [card.title, card.sub_title, card.extra_text, getMessageText(message)].join(' ') : getMessageText(message);
        if (!chatSearchMatches(String(content || ''), inboxMessageQuery.value)) continue;
        results.push({
          sessionKey,
          messageKey,
          name: getUsername(session),
          text: htmlToPlainText(String(content)).slice(0, 240),
          time: Number(getDateline(message)) || 0,
        });
      }
    }
    return results.sort((left, right) => right.time - left.time).slice(0, 100);
  });

  function openInboxMessageSearch() {
    inboxMessageQuery.value = '';
    inboxSearchOpen.value = true;
  }

  const chatIndexMode = ref<'search' | 'images' | 'links' | null>(null);
  const chatIndexQuery = ref('');
  const chatIndexTarget = ref('');

  const chatIndexRows = computed(() => {
    const mode = chatIndexMode.value;
    if (!mode) return [];
    return options.renderableChatHistory.value.slice().reverse().flatMap(message => {
      const key = getChatHistoryItemKey(message);
      if (!key || getEntityType(message) === 'messageExtra') return [];
      const card = parsePrivateFeedCard(message.message_card || message.messageCard);
      const content = String(getMessageText(message)) + (card ? ' ' + (card.sub_title || card.title || '') : '');
      const image = mode === 'images' ? getPicUrl(message) : '';
      const links = mode === 'links' ? extractChatLinks(String(getMessageText(message))) : [];
      if (!(image || links.length || (mode === 'search' && chatSearchMatches(content, chatIndexQuery.value)))) return [];
      return [{ key, message, image, links, text: htmlToPlainText(content).slice(0, 300) }];
    });
  });

  const chatIndexImageCount = computed(() =>
    options.renderableChatHistory.value.filter(message => getEntityType(message) !== 'messageExtra' && Boolean(getPicUrl(message))).length,
  );
  const chatIndexLinkCount = computed(() =>
    options.renderableChatHistory.value.filter(message => getEntityType(message) !== 'messageExtra' && extractChatLinks(String(getMessageText(message))).length > 0).length,
  );

  function openChatIndex(mode: 'search' | 'images') {
    chatIndexQuery.value = '';
    chatIndexMode.value = mode;
  }

  async function goToChatMessage(key: string) {
    chatIndexMode.value = null;
    chatIndexTarget.value = key;
    await nextTick();
    const target = Array.from(options.chatAreaRef.value?.querySelectorAll<HTMLElement>('[data-chat-history-key]') ?? [])
      .find(node => node.dataset.chatHistoryKey === key);
    // Chrome 74 不支持 behavior: 'instant'，使用兼容性最好的 'auto'。
    target?.scrollIntoView({ block: 'center', behavior: 'auto' });
  }

  async function openInboxMessageResult(row: InboxMessageResult) {
    const session = options.sessions.value.find(item => getSessionKey(item) === row.sessionKey);
    if (!session) return;
    inboxSearchOpen.value = false;
    if (getSessionKey(options.currentSession.value) === row.sessionKey) {
      options.mobileChatActive.value = true;
      await goToChatMessage(row.messageKey);
    } else {
      await options.selectSession(session, row.messageKey);
    }
  }

  function openIndexedChatLink(link: string) {
    void CoolapkTauriAPI.openUrl(link, options.externalLinkMode());
  }

  watch(
    [() => getConversationKeyForSession(options.currentSession.value, options.currentUserUid.value), () => options.currentUserUid.value],
    () => {
      chatIndexMode.value = null;
      chatIndexTarget.value = '';
    },
  );

  // 草稿列表与搜索条件随账号隔离，发送清空草稿后重新计算筛选结果。
  watch(options.currentUserUid, () => {
    inboxQuery.value = '';
    inboxFilter.value = 'all';
    inboxDraftKeys.value = new Set();
    inboxSearchOpen.value = false;
    inboxMessageQuery.value = '';
  });

  watch([options.currentUserUid, inboxFilter, options.draftSaved, options.draftSaving], async ([uid, filter], _, onCleanup) => {
    if (!uid || filter !== 'drafts') return;
    let current = true;
    onCleanup(() => { current = false; });
    const keys = await listMessageDraftKeys(String(uid));
    if (current) inboxDraftKeys.value = keys;
  });

  return {
    inboxQuery,
    inboxFilterOptions,
    inboxFilter,
    inboxDraftKeys,
    filteredInboxSessions,
    inboxSearchOpen,
    inboxMessageQuery,
    inboxMessageResults,
    openInboxMessageSearch,
    openInboxMessageResult,
    chatIndexMode,
    chatIndexQuery,
    chatIndexTarget,
    chatIndexRows,
    chatIndexImageCount,
    chatIndexLinkCount,
    openChatIndex,
    goToChatMessage,
    openIndexedChatLink,
  };
}
