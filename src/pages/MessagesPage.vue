<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileChatActive || isNotLoggedIn || loadingSessions || loadingMoreSessions }"
    class="messages-page"
    :class="{
      'is-mobile-chat-active': mobileChatActive,
      'is-mobile-login-state': isNotLoggedIn,
    }"
  >
    <!-- 左侧会话列表 -->
    <div class="messages-sidebar" :style="{ width: `${sidebarWidth}px` }">
      <div class="sidebar-header">
        <h2>{{ selectingSessions ? '批量管理' : '私信' }}</h2>
        <div v-if="!isNotLoggedIn" class="session-actions">
          <template v-if="selectingSessions">
            <button type="button" class="session-done-btn" @click="finishSessionSelection" :disabled="managingMessages">完成</button>
          </template>
          <template v-else>
            <button v-if="sessions.length" type="button" class="session-icon-btn" aria-label="跨会话搜索私信" title="跨会话搜索私信" @click="openInboxMessageSearch"><i class="fas fa-magnifying-glass" aria-hidden="true"></i></button>
            <button v-if="hasUnreadMessages" type="button" class="session-icon-btn" aria-label="私信全部已读" title="私信全部已读" @click="markAllChatsRead" :disabled="managingMessages">
              <i class="fas fa-check-double" aria-hidden="true"></i>
            </button>
            <button v-if="sessions.some(getBatchSessionKey)" type="button" class="session-icon-btn session-manage-btn" aria-label="批量删除会话" title="批量删除会话" @click="selectingSessions = true" :disabled="managingMessages">
              <i class="far fa-trash-can" aria-hidden="true"></i>
            </button>
          </template>
        </div>
      </div>

      <div v-if="!isNotLoggedIn && !selectingSessions" class="inbox-filters">
        <div class="inbox-search-box">
          <i class="fas fa-search inbox-search-icon" aria-hidden="true"></i>
          <input v-model.trim="inboxQuery" type="search" placeholder="搜索联系人" aria-label="搜索私信联系人" />
          <button
            v-if="inboxQuery"
            type="button"
            class="inbox-search-clear"
            aria-label="清空联系人搜索"
            @click="inboxQuery = ''"
          >
            <i class="fas fa-times" aria-hidden="true"></i>
          </button>
        </div>
        <div class="inbox-filter-options" role="group" aria-label="会话筛选">
          <button v-for="option in inboxFilterOptions" :key="option.key" type="button" :aria-pressed="inboxFilter === option.key" @click="inboxFilter = option.key">{{ option.label }}</button>
        </div>
      </div>
      <div v-if="!isNotLoggedIn && selectingSessions" class="session-batch-bar">
        <button
          type="button"
          class="session-select-all"
          :class="{ 'is-all': allSessionsSelected }"
          :disabled="managingMessages || !selectableSessionKeys.length"
          @click="toggleSelectAllSessions"
        >
          <i :class="allSessionsSelected ? 'fas fa-square-check' : 'far fa-square'" aria-hidden="true"></i>
          <span>{{ allSessionsSelected ? '取消全选' : '全选' }}</span>
        </button>
        <button
          type="button"
          class="session-delete-action"
          :disabled="!selectedSessions.size || managingMessages"
          @click="deleteSelectedSessions"
        >
          <i class="far fa-trash-can" aria-hidden="true"></i>
          <span>删除<template v-if="selectedSessions.size"> ({{ selectedSessions.size }})</template></span>
        </button>
      </div>
      
      <div class="session-list" v-if="sessions.length" data-resource-scroll-root @scroll.passive="handleSessionScroll">
        <div 
          v-for="session in filteredInboxSessions"
          :key="session.ukey || session.id" 
          class="session-item"
          :data-context-kind="selectingSessions ? undefined : 'message'"
          :data-context-message-ukey="String(session.ukey || (session.isNewConversation ? '' : session.id) || '')"
          :data-context-message-id="String(session.id || '')"
          :data-context-message-new="session.isNewConversation ? 'true' : 'false'"
          :data-context-message-pin-key="getPinKey(session)"
          :data-context-message-pinned="String(isSessionPinned(session))"
          :class="{
            active: !selectingSessions && isSameSession(currentSession, session),
            'is-selecting': selectingSessions,
            'is-selected': selectingSessions && selectedSessions.has(getBatchSessionKey(session)),
            unread: isSessionUnread(session),
            pinned: isSessionPinned(session),
          }"
          @click="selectingSessions ? toggleSessionSelection(session) : selectSession(session)"
        >
          <input v-if="selectingSessions" type="checkbox" class="session-select"
            :aria-label="`选择与${getUsername(session)}的会话`"
            :checked="selectedSessions.has(getBatchSessionKey(session))"
            :disabled="managingMessages || !getBatchSessionKey(session)"
            @click.stop @change="toggleSessionSelection(session)" />
          <AppAvatar :src="getSessionPartnerAvatar(session)" size="md" />
          <div class="session-info">
            <div class="session-header">
              <span class="username">{{ getUsername(session) }}</span>
              <span v-if="isSessionPinned(session)" class="session-pin" title="已置顶" aria-label="已置顶"><i class="fas fa-thumbtack" aria-hidden="true"></i></span>
              <span class="time">{{ formatTime(getDateline(session)) }}</span>
            </div>
            <div class="last-message" v-html="renderSessionLastMessage(session)"></div>
          </div>
          <span v-if="getSessionUnreadCount(session) > 0" class="session-unread-badge" aria-label="未读消息数">{{ getSessionUnreadLabel(session) }}</span>
        </div>
        <p v-if="!filteredInboxSessions.length" class="session-pagination-status">已加载的会话中暂无匹配项</p>
        <div v-if="loadingMoreSessions" class="session-pagination-status">加载更多会话...</div>
        <button v-else-if="sessionsMoreError" class="session-pagination-action" type="button" @click="loadMoreSessions">
          加载失败，点击重试
        </button>
        <button v-else-if="hasMoreSessions" class="session-pagination-action" type="button" @click="loadMoreSessions">
          加载更多会话
        </button>
      </div>
      
      <div class="session-list-status" v-else-if="isNotLoggedIn">
        <EmptyState v-if="!authStore.isWebDemo" title="暂无会话" description="登录后同步私信列表" icon="far fa-user" />
      </div>

      <div class="session-list-status" v-else-if="loadingSessions">
        <LoadingState text="加载中..." />
      </div>

      <div class="session-list-status" v-else-if="displaySessionsError">
        <ErrorState title="私信加载失败" :message="displaySessionsError" @retry="loadSessions" />
      </div>
      
      <div class="session-list-status" v-else>
        <EmptyState title="暂无私信" description="去寻找有趣的酷友聊聊吧" />
      </div>
      <AppDialog v-if="inboxSearchOpen" :is-open="true" title="搜索私信" :width="540" @close="inboxSearchOpen = false">
        <div class="chat-index-search-box">
          <i class="fas fa-search chat-index-search-icon" aria-hidden="true"></i>
          <input v-model.trim="inboxMessageQuery" class="chat-index-search" type="search" placeholder="输入关键词查找已加载私信…" aria-label="搜索已加载的私信" />
        </div>
        <div v-if="!inboxMessageQuery" class="chat-index-empty">
          <i class="fas fa-magnifying-glass" aria-hidden="true"></i>
          <p>搜索当前账号已加载的聊天记录</p>
          <span>支持跨会话匹配消息正文与分享卡片</span>
        </div>
        <div v-else-if="!inboxMessageResults.length" class="chat-index-empty">
          <i class="far fa-comment-dots" aria-hidden="true"></i>
          <p>已加载的聊天记录中暂无结果</p>
          <span>打开对应会话加载更多记录后可扩大查找范围</span>
        </div>
        <div v-else class="chat-index-results custom-scrollbar">
          <button v-for="row in inboxMessageResults" :key="row.sessionKey + ':' + row.messageKey" type="button" class="inbox-message-result" @click="openInboxMessageResult(row)">
            <span class="inbox-message-result-header"><strong>{{ row.name }}</strong><time>{{ formatMessageTime(row.time) }}</time></span>
            <span class="inbox-message-preview">{{ row.text }}</span>
          </button>
        </div>
      </AppDialog>
    </div>

    <!-- 左侧会话栏宽度调节手柄 -->
    <div 
      class="sidebar-resizer" 
      title="左右拖拽调整会话列表宽度，双击恢复默认" 
      @mousedown="startResizeSidebar" 
      @dblclick="resetSidebarWidth"
    ></div>

    <!-- 右侧聊天区域 -->
    <div class="messages-main" v-if="currentSession">
      <div class="main-header">
        <button
          type="button"
          class="mobile-session-back"
          aria-label="返回会话列表"
          @click="showMobileSessionList"
        >
          <i class="fas fa-arrow-left"></i>
        </button>
        <div 
          class="header-partner-info clickable-header" 
          @click="navigateToUser(getSessionPartnerUid(currentSession))"
          title="点击查看个人主页"
        >
          <AppAvatar :src="getSessionPartnerAvatar(currentSession)" size="sm" class="header-avatar" />
          <h3 class="header-username">{{ getUsername(currentSession) }}</h3>
          <i class="fas fa-chevron-right header-link-icon"></i>
        </div>
        <div class="chat-index-actions">
          <button type="button" title="搜索聊天记录" aria-label="搜索聊天记录" @click="openChatIndex('search')"><i class="fas fa-search" aria-hidden="true"></i></button>
          <button type="button" title="聊天图片和链接" aria-label="聊天图片和链接" @click="openChatIndex('images')"><i class="far fa-images" aria-hidden="true"></i></button>
        </div>
      </div>
      
      <AppDialog v-if="chatIndexMode" :is-open="true" :title="chatIndexMode === 'search' ? '搜索聊天记录' : '聊天图片和链接'" :width="540" @close="chatIndexMode = null">
        <div v-if="chatIndexMode === 'search'" class="chat-index-search-box">
          <i class="fas fa-search chat-index-search-icon" aria-hidden="true"></i>
          <input v-model.trim="chatIndexQuery" class="chat-index-search" aria-label="搜索当前会话" placeholder="输入关键词查找消息…" type="search" />
        </div>
        <div v-else class="chat-index-tabs" aria-label="媒体分类">
          <button type="button" :aria-pressed="chatIndexMode === 'images'" @click="chatIndexMode = 'images'">
            <i class="far fa-images" aria-hidden="true"></i>
            <span>图片</span>
            <span v-if="chatIndexImageCount" class="chat-index-tab-count">{{ chatIndexImageCount }}</span>
          </button>
          <button type="button" :aria-pressed="chatIndexMode === 'links'" @click="chatIndexMode = 'links'">
            <i class="fas fa-link" aria-hidden="true"></i>
            <span>链接</span>
            <span v-if="chatIndexLinkCount" class="chat-index-tab-count">{{ chatIndexLinkCount }}</span>
          </button>
        </div>
        <div v-if="!chatIndexRows.length" class="chat-index-empty">
          <i :class="chatIndexMode === 'search' ? 'fas fa-magnifying-glass' : chatIndexMode === 'images' ? 'far fa-images' : 'fas fa-link'" aria-hidden="true"></i>
          <p>{{ chatIndexMode === 'search' && !chatIndexQuery ? '输入关键词查找消息' : '已加载的消息中暂无结果' }}</p>
          <span v-if="hasMoreHistory">可点击下方加载更早的消息以扩大查找范围</span>
        </div>
        <div v-else class="chat-index-results custom-scrollbar" :class="{ 'chat-index-gallery': chatIndexMode === 'images' }">
          <div v-for="row in chatIndexRows" :key="row.key" class="chat-index-result">
            <button v-if="chatIndexMode === 'images'" type="button" class="chat-index-thumb-btn" aria-label="查看图片" @click="openMessageImage(row.message, $event)">
              <AppImage :src="row.image" alt="聊天图片" fit="cover" />
            </button>
            <div v-else-if="chatIndexMode === 'links'" class="chat-index-links-group">
              <button v-for="link in row.links" :key="link" type="button" class="chat-index-link" @click="openIndexedChatLink(link)">
                <i class="fas fa-arrow-up-right-from-square" aria-hidden="true"></i>
                <span>{{ link }}</span>
              </button>
            </div>
            <button v-else type="button" class="chat-index-snippet" @click="goToChatMessage(row.key)">{{ row.text }}</button>
            <div class="chat-index-result-footer">
              <button type="button" class="chat-index-location" @click="goToChatMessage(row.key)">
                <i class="fas fa-location-crosshairs" aria-hidden="true"></i>
                <span>{{ chatIndexMode === 'search' ? formatMessageTime(getDateline(row.message)) : '定位原消息' }}</span>
              </button>
            </div>
          </div>
        </div>
        <p v-if="historyLoadMoreError" class="chat-index-error" role="alert">
          <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
          <span>{{ historyLoadMoreError }}</span>
        </p>
        <template v-if="hasMoreHistory" #footer>
          <AppButton size="sm" variant="secondary" :loading="loadingMoreHistory" :disabled="loadingHistory || loadingMoreHistory" @click="loadMoreHistory">
            {{ loadingMoreHistory ? '正在加载…' : '加载更早的消息' }}
          </AppButton>
        </template>
      </AppDialog>

      <div 
        class="chat-area" 
        :class="{ 'is-ready': isChatPositionReady }" 
        ref="chatAreaRef" 
        @scroll.passive="handleChatScroll"
      >
        <div class="chat-status" v-if="loadingHistory">
          <LoadingState text="加载聊天记录..." />
        </div>

        <div class="chat-status" v-else-if="historyError && !chatHistory.length">
          <ErrorState title="聊天记录加载失败" :message="historyError" @retry="retryCurrentSession" />
        </div>
        
        <template v-else>
          <!-- APK 将 messageExtra/float 作为当前会话顶部的独立关注提示，不放进历史消息列表。 -->
          <div v-if="followTipEntity" class="system-notice-item message-follow-tip-item">
            <div class="system-notice-badge">
              <span>{{ getSystemNoticeText(followTipEntity) }}</span>
              <button class="follow-action-btn" type="button" @click="handleFollowPartner" :disabled="followingPartner || confirmingFollow">
                <i class="fas fa-user-plus"></i> {{ followingPartner ? '关注中...' : (confirmingFollow ? '确认中...' : '关注对方') }}
              </button>
            </div>
          </div>

          <div v-if="loadingMoreHistory" class="chat-pagination-status">加载更早消息...</div>
          <button v-else-if="historyLoadMoreError" class="chat-pagination-error" type="button" @click="retryLoadMoreHistory">
            {{ historyLoadMoreError }}，点击重试
          </button>
          <template v-for="(msg, index) in renderableChatHistory" :key="msg.id || msg.dateline || index">
            <!-- 酷安官方系统提醒 / 时间分隔项 (entityType === 'messageExtra') -->
            <div v-if="getEntityType(msg) === 'messageExtra'" class="system-notice-item">
              <div :class="['system-notice-badge', { 'is-warning': isWarningNotice(msg) }]">
                <i v-if="isWarningNotice(msg)" class="fas fa-shield-halved warning-icon"></i>
                <span>{{ getSystemNoticeText(msg) }}</span>
              </div>
            </div>

            <!-- 普通用户对话气泡消息 -->
            <div
              v-else
              class="message-item"
              :class="{ 'is-self': isSelf(msg) }"
            >
              <AppAvatar 
                v-if="!isSelf(msg)" 
                :src="getSessionPartnerAvatar(currentSession)" 
                size="sm" 
                class="msg-avatar clickable-avatar" 
                title="查看个人主页"
                @click="navigateToUser(getSessionPartnerUid(currentSession))"
              />
              <div class="message-content" data-context-kind="chat-message" :data-chat-history-key="getChatHistoryItemKey(msg)" :class="{ 'is-chat-index-target': chatIndexTarget === getChatHistoryItemKey(msg) }"
                :data-context-message-text="getMessageText(msg)"
                :data-context-message-id="getDeletableChatMessageId(msg)"
                :data-context-message-key="getSessionKey(currentSession)">
                <!-- 纯图片消息 -->
                <PrivateFeedCard v-if="parsePrivateFeedCard(msg.message_card || msg.messageCard)" :raw="msg.message_card || msg.messageCard" />
                <div v-else-if="getPicUrl(msg) && !getMessageText(msg)" class="msg-pic-only-card" :data-context-image-url="getPicUrl(msg)" @click.stop="openMessageImage(msg, $event)">
                  <AppImage :src="getPicUrl(msg)" fit="contain" image-class="msg-pure-img" />
                </div>
                <!-- 包含文本或文本+图片混合消息 -->
                <div
                  v-else
                  class="bubble-wrapper"
                  :data-context-message-id="getDeletableChatMessageId(msg)"
                >
                  <div class="bubble">
                    <div v-if="getPicUrl(msg)" class="msg-pic-container" :data-context-image-url="getPicUrl(msg)" @click.stop="openMessageImage(msg, $event)">
                      <AppImage :src="getPicUrl(msg)" fit="contain" image-class="msg-img" />
                    </div>
                    <div v-if="getMessageText(msg)" class="msg-text" v-html="renderMessageContent(msg)" @click="handleAnchorClick(router, $event)"></div>
                  </div>
                </div>
                <div class="msg-time">{{ formatMessageTime(getDateline(msg)) }}</div>
                <button v-if="canOpenDiagnosticReports && getDiagnosticLink(getMessageText(msg))" type="button" class="diagnostic-report-action"
                  @click="router.push({ path: '/settings/diagnostics', query: { report: getDiagnosticLink(getMessageText(msg)) } })">
                  <i class="fas fa-file-lines"></i> 查看诊断日志
                </button>
              </div>
              <AppAvatar 
                v-if="isSelf(msg)" 
                :src="authStore.user?.userAvatar" 
                size="sm" 
                class="msg-avatar clickable-avatar" 
                title="查看个人主页"
                @click="navigateToUser(currentUserUid)"
              />
            </div>
          </template>
        </template>
      </div>
      
      <div 
        :class="['input-area', { 'is-fullscreen': isInputFullscreen, 'has-pending-images': pendingImages.length > 0 }]"
        :style="isInputFullscreen ? {} : { height: `${visibleInputHeight}px` }"
      >
        <!-- 顶部拖拽调整高度分割线 -->
        <div 
          v-if="!isInputFullscreen"
          class="input-resizer" 
          title="上下拖拽调整输入框高度，双击恢复默认" 
          @pointerdown="startResizeInput"
          @dblclick="resetInputHeight"
        >
          <div class="resizer-handle-bar"></div>
        </div>

        <!-- 底部功能工具栏 (酷安表情贴图选择、发图、全屏编辑切换) -->
        <div class="input-toolbar">
          <div class="toolbar-left">
            <div class="emoji-picker-container" ref="emojiContainerRef">
              <button 
                :class="['toolbar-btn', { 'is-active': showEmojiPicker }]" 
                title="表情" 
                @click.stop="toggleEmojiPicker"
              >
                <i class="far fa-face-smile"></i>
              </button>

              <!-- 酷安 Emoji 表情包浮动面板 (参考微信：无顶部条，最近使用 + 所有表情) -->
              <div v-if="showEmojiPicker" class="emoji-picker-popover custom-scrollbar" @click.stop>
                <EmojiPanel :key="String(currentSession?.ukey || currentSession?.id || '')" :disabled="sending || sendingImage" :selected-urls="pendingImages.flatMap(image => image.url ? [image.url] : [])" @select="insertEmoji" @picture="selectFavoritePicture" />
              </div>
            </div>

            <button class="toolbar-btn" title="发图" @click="triggerImageSelect" :disabled="sendingImage">
              <i class="far fa-image"></i>
            </button>
            <input type="file" ref="fileInputRef" accept="image/*" style="display: none;" @change="handleImageSelected" />
          </div>

          <div class="toolbar-right">
            <button 
              class="toolbar-btn fullscreen-btn" 
              :class="{ 'is-active': isInputFullscreen }"
              :title="isInputFullscreen ? (showShortcutHints ? '退出全屏编辑 (Esc)' : '退出全屏编辑') : '全屏展开编辑'"
              @click="toggleInputFullscreen"
            >
              <i :class="isInputFullscreen ? 'fas fa-compress-alt' : 'fas fa-expand-alt'"></i>
              <span class="fullscreen-tip-text">{{ isInputFullscreen ? '退出全屏' : '全屏' }}</span>
            </button>
          </div>
        </div>

        <!-- 待发送图片预览区 -->
        <div v-if="pendingImages.length > 0" class="pending-images-bar">
          <div v-for="(img, idx) in pendingImages" :key="img.id" class="pending-image-card">
            <AppImage v-if="img.url" :src="img.previewUrl" class="pending-image-thumb" alt="待发送图片" fit="cover" />
            <img v-else :src="img.previewUrl" class="pending-image-thumb" alt="待发送图片" />
            <button
              type="button"
              class="pending-image-remove-btn"
              title="移除图片"
              :disabled="sending || sendingImage"
              @click.stop="removePendingImage(idx)"
            >
              <i class="fas fa-times"></i>
            </button>
          </div>
        </div>

        <div
          ref="editorRef"
          class="message-rich-editor"
          contenteditable="true"
          :data-placeholder="isInputFullscreen ? (showShortcutHints ? '在此全屏编辑消息内容，支持快捷粘贴或输入长篇文本（按 Esc 退出全屏）...' : '在此全屏编辑消息内容...') : '发消息... (支持直接粘贴图片)'"
          @input="handleEditorInput"
          @keydown="handleKeydown"
          @paste="handlePaste"
          @drop="handleDrop"
          @dragover.prevent
        ></div>
        
        <div class="input-bottom-bar">
          <div v-if="draftSaving" class="draft-status"><i class="fas fa-circle-notch fa-spin"></i> 草稿保存中...</div>
          <div v-else-if="draftSaved" class="draft-status"><i class="far fa-save"></i> 草稿已自动保存</div>
          <div v-else class="draft-status-placeholder"></div>

          <div class="input-actions">
            <AppButton 
              variant="primary" 
              size="sm"
              @click="sendMessage"
              :disabled="(!inputText.trim() && pendingImages.length === 0) || sending || sendingImage"
              :loading="sending || sendingImage"
            >发送</AppButton>
          </div>
        </div>
      </div>
    </div>
    
    <!-- 空状态占位 -->
    <div class="messages-main empty-main" v-else>
      <DemoLoginState v-if="authStore.isWebDemo && isNotLoggedIn" />
      <div v-else-if="isNotLoggedIn" class="not-login-main-card">
        <div class="not-login-main-icon">
          <i class="fas fa-comments"></i>
        </div>
        <h3 class="not-login-main-title">登录开启私信畅聊</h3>
        <p class="not-login-main-desc">与酷友畅谈数码科技，分享精彩生活动态</p>
        <AppButton variant="primary" size="md" @click="authStore.openLoginModal()">
          <i class="fas fa-sign-in-alt"></i> 立即登录酷安账号
        </AppButton>
      </div>
      <EmptyState v-else title="选择一个会话开始聊天" icon="far fa-comments" />
    </div>
  </div>
</template>

<script setup lang="ts">
import DemoLoginState from '../components/common/DemoLoginState.vue';
import { vPullRefresh } from '../directives/pullRefresh';
import { createEditorTextNodes } from "../utils/editorTextNodes";
import { ref, onMounted, onUnmounted, onActivated, onDeactivated, nextTick, computed, watch } from 'vue';

defineOptions({
  name: 'MessagesPage'
});
import { CoolapkTauriAPI } from '../api/coolapk';
import { useAuthStore } from '../stores/auth';
import { useAppStore } from '../stores/app';
import { captureImageViewerAnchor } from '../utils/imageViewerTransform';
import { useNotificationStore } from '../stores/notifications';
import { useSettingsStore } from '../stores/settings';
import { useUserRelationsStore } from '../stores/userRelations';
import { useShortcutHints } from '../composables/useShortcutHints';
import AppAvatar from '../components/common/AppAvatar.vue';
import { extractChatLinks, chatSearchMatches } from '../utils/chatHistoryIndex';
import AppDialog from '../components/common/AppDialog.vue';
import { htmlToPlainText } from '../utils/htmlText';
import PrivateFeedCard from '../components/feed/PrivateFeedCard.vue';
import { parsePrivateFeedCard } from '../utils/privateFeedCard';
import AppImage from '../components/common/AppImage.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import AppButton from '../components/common/AppButton.vue';
import { EMOJI_MAP, EMOJI_BASE, getEmojiUrl } from '../utils/coolapkEmoji';
import { useRecentEmojis } from '../utils/recentEmojis';
import EmojiPanel from '../components/common/EmojiPanel.vue';
import { isSystemEmoji, type EmojiPicture } from '../utils/emojiPanel';
import { renderCoolapkRichText } from '../utils/richText';
import { coolapkHtmlToPlainText } from '../utils/sanitizeHtml';
import { handleAnchorClick } from '../utils/anchorClick';
import { clearMessageDraft, listMessageDraftKeys, loadMessageDraft, saveMessageDraft } from '../utils/messageDrafts';
import { isTouchMobilePlatform } from '../utils/platform';
import { requestConfirmation } from '../utils/confirm';
import { showToast } from '../utils/toast';
import {
  getMessageSenderUid,
  getMessageUnreadCount,
  getRawMessageUnreadCount,
  isMessageSentByCurrentUser,
} from '../utils/messageUnread';

import { getDiagnosticLink } from '../utils/feedbackDiagnostics';

import { useRoute, useRouter } from 'vue-router';
import { webRouteFallback } from '../router/webRoutes';

import { useAndroidBackButton } from '../utils/androidBackButton';

// --- 状态管理 ---
const route = useRoute();
const router = useRouter();
const canOpenDiagnosticReports = !webRouteFallback('/settings/diagnostics');
const authStore = useAuthStore();
const notificationStore = useNotificationStore();
const settingsStore = useSettingsStore();
const userRelations = useUserRelationsStore();
const showShortcutHints = useShortcutHints();
const currentUserUid = computed(() => authStore.user?.uid || '');
const inboxQuery = ref('');
const inboxFilterOptions = [{ key: 'all', label: '全部' }, { key: 'unread', label: '仅未读' }, { key: 'drafts', label: '有草稿' }] as const;
const inboxFilter = ref<typeof inboxFilterOptions[number]['key']>('all');
const inboxDraftKeys = ref(new Set<string>());
const filteredInboxSessions = computed(() => {
  const query = inboxQuery.value.normalize('NFKC').toLowerCase();
  return displayedSessions.value.filter(session => {
    if (inboxFilter.value === 'unread' && !isSessionUnread(session)) return false;
    if (inboxFilter.value === 'drafts' && !inboxDraftKeys.value.has(getConversationKey(session))) return false;
    if (!query) return true;
    return [getUsername(session), session.remarkName, session.remark_name, session.messageRemarkName, session.message_remark_name, session.userInfo?.remarkName]
      .some(value => typeof value === 'string' && value.normalize('NFKC').toLowerCase().includes(query));
  });
});

const navigateToUser = (uid?: string | number) => {
  if (uid === undefined || uid === null || uid === '') return;
  router.push(`/user/${uid}`);
};

const sessions = ref<any[]>([]);
const pinRequests = new Set<string>();
const confirmedPins = new Map<string, { pinned: boolean; revision: number }>();
const selectingSessions = ref(false);
const selectedSessions = ref(new Set<string>());
const managingMessages = ref(false);
const hasUnreadMessages = computed(() => notificationStore.messageCount > 0 || sessions.value.some(isSessionUnread));
let messageManagementRevision = 0;
let allChatsReadRevision = 0;
const removedSessions = new Map<string, number>();
const removedChatMessages = new Map<string, Set<string>>();
let pinRevision = 0;
let messageAccountRevision = 0;

function getPinKey(session: any): string {
  return session?.isNewConversation ? '' : String(session?.ukey || '').trim();
}

function isSessionPinned(session: any): boolean {
  return !!getPinKey(session) && Number(session.is_top ?? session.isTop) === 1;
}

function getPinSortTime(session: any): number {
  const time = getDateline(session);
  const numeric = Number(time);
  return Number.isFinite(numeric) ? (numeric < 10_000_000_000 ? numeric * 1000 : numeric) : Date.parse(time) || 0;
}

// 只调整显示顺序，分页继续沿用服务端返回的会话顺序。
const displayedSessions = computed(() => [...sessions.value].sort((left, right) => {
  const transient = Number(!!right.isNewConversation) - Number(!!left.isNewConversation);
  if (transient) return transient;
  return Number(isSessionPinned(right)) - Number(isSessionPinned(left)) || getPinSortTime(right) - getPinSortTime(left);
}));
const loadingSessions = ref(false);
const loadingMoreSessions = ref(false);
const hasMoreSessions = ref(true);
const sessionsMoreError = ref('');
let sessionsNextPage = 2;
const sessionsError = ref('');
const currentSession = ref<any>(null);
const mobileChatActive = ref(false);

const isNotLoggedIn = computed(() => {
  if (!authStore.isLoggedIn) return true;
  const err = sessionsError.value.toLowerCase();
  return err.includes('login') || err.includes('登录') || err.includes('forwardurl') || err.includes('未登录');
});

const displaySessionsError = computed(() => {
  if (!sessionsError.value || isNotLoggedIn.value) return '';
  const err = sessionsError.value;
  if (err.includes('timeout') || err.includes('超时')) return '网络连接超时，请检查网络后重试';
  if (err.startsWith('{') && err.endsWith('}')) {
    try {
      const parsed = JSON.parse(err);
      return parsed.message || parsed.error || '会话列表加载失败';
    } catch {}
  }
  return err;
});

const chatHistory = ref<any[]>([]);
const loadingHistory = ref(false);
const historyError = ref('');
const loadingMoreHistory = ref(false);
const historyLoadMoreError = ref('');
const hasMoreHistory = ref(true);
const isChatPositionReady = ref(false);
const chatHistoryCache = new Map<string, any[]>();
const inboxSearchOpen = ref(false);
const inboxMessageQuery = ref('');
type InboxMessageResult = { sessionKey: string; messageKey: string; name: string; text: string; time: number };
const inboxMessageResults = computed<InboxMessageResult[]>(() => {
  if (!inboxSearchOpen.value || !inboxMessageQuery.value || !currentUserUid.value) return [];
  const results: InboxMessageResult[] = [];
  for (const session of sessions.value) {
    const sessionKey = getSessionKey(session);
    if (!sessionKey) continue;
    const history = getSessionKey(currentSession.value) === sessionKey ? renderableChatHistory.value : chatHistoryCache.get(sessionKey) || [];
    for (const message of history) {
      const messageKey = getChatHistoryItemKey(message);
      if (!messageKey || message.__localPending || isFollowTipEntity(message)) continue;
      const card = parsePrivateFeedCard(message.message_card || message.messageCard);
      const content = card ? [card.title, card.sub_title, card.extra_text, getMessageText(message)].join(' ') : getMessageText(message);
      if (!chatSearchMatches(String(content || ''), inboxMessageQuery.value)) continue;
      results.push({ sessionKey, messageKey, name: getUsername(session), text: htmlToPlainText(String(content)).slice(0, 240), time: Number(getDateline(message)) || 0 });
    }
  }
  return results.sort((left, right) => right.time - left.time).slice(0, 100);
});

function openInboxMessageSearch() {
  inboxMessageQuery.value = '';
  inboxSearchOpen.value = true;
}

async function openInboxMessageResult(row: InboxMessageResult) {
  const session = sessions.value.find(item => getSessionKey(item) === row.sessionKey);
  if (!session) return;
  inboxSearchOpen.value = false;
  if (getSessionKey(currentSession.value) === row.sessionKey) {
    mobileChatActive.value = true;
    await goToChatMessage(row.messageKey);
  } else {
    await selectSession(session, row.messageKey);
  }
}
const getEntityType = (item: any) => String(item?.entityType ?? item?.entity_type ?? '').trim();
const getEntityTemplate = (item: any) => String(item?.entityTemplate ?? item?.entity_template ?? '').trim();
const isFollowTipEntity = (item: any) => getEntityType(item) === 'messageExtra' && getEntityTemplate(item) === 'float';
const followTipEntity = computed(() => chatHistory.value.find(isFollowTipEntity) || null);
const renderableChatHistory = computed(() => chatHistory.value.filter((item) => !isFollowTipEntity(item)));
const chatIndexMode = ref<'search' | 'images' | 'links' | null>(null);
const chatIndexQuery = ref('');
const chatIndexTarget = ref('');
const chatIndexRows = computed(() => {
  const mode = chatIndexMode.value;
  if (!mode) return [];
  return renderableChatHistory.value.slice().reverse().flatMap(message => {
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

const chatIndexImageCount = computed(() => renderableChatHistory.value.filter(message => getEntityType(message) !== 'messageExtra' && Boolean(getPicUrl(message))).length);
const chatIndexLinkCount = computed(() => renderableChatHistory.value.filter(message => getEntityType(message) !== 'messageExtra' && extractChatLinks(String(getMessageText(message))).length > 0).length);

function openChatIndex(mode: 'search' | 'images') {
  chatIndexQuery.value = '';
  chatIndexMode.value = mode;
}

async function goToChatMessage(key: string) {
  chatIndexMode.value = null;
  chatIndexTarget.value = key;
  await nextTick();
  const target = Array.from(chatAreaRef.value?.querySelectorAll<HTMLElement>('[data-chat-history-key]') ?? [])
    .find(node => node.dataset.chatHistoryKey === key);
  // Chrome 74 不支持 behavior: 'instant'，使用兼容性最好的 'auto'。
  target?.scrollIntoView({ block: 'center', behavior: 'auto' });
}

function openIndexedChatLink(link: string) {
  void CoolapkTauriAPI.openUrl(link, settingsStore.settings.externalLinkMode);
}
interface ChatHistoryPaginationState {
  nextPage: number;
  firstItem: string;
  lastItem: string;
  hasMore: boolean;
}
const chatHistoryPagination = new Map<string, ChatHistoryPaginationState>();
// 会话历史缓存上限：按最近访问 LRU 淘汰，淘汰时同步清理 pagination 与滚动记录，避免状态错配。
const MAX_CACHED_CONVERSATIONS = 20;
function evictChatHistoryCacheEntry(key: string) {
  chatHistoryCache.delete(key);
  chatHistoryPagination.delete(key);
  chatScrollMap.delete(key);
}
function trimChatHistoryCaches(activeKey: string) {
  while (chatHistoryCache.size > MAX_CACHED_CONVERSATIONS) {
    const oldestKey = [...chatHistoryCache.keys()].find((key) => key !== activeKey);
    // 当前打开中的会话受保护不被淘汰；仅当缓存里只剩当前会话时保持现状。
    if (oldestKey === undefined) break;
    evictChatHistoryCacheEntry(oldestKey);
  }
}
function setChatHistoryCache(sessionKey: string, list: any[]) {
  if (!sessionKey) return;
  // Map 按插入序近似 LRU：重新插入把该会话移到最新端，再裁掉最旧的条目。
  chatHistoryCache.delete(sessionKey);
  chatHistoryCache.set(sessionKey, list);
  trimChatHistoryCaches(sessionKey);
}
let historyRequestSequence = 0;
const refreshingHistoryRequests = new Set<number>();
const MESSAGE_POLL_INTERVAL_MS = 10_000;
let messagePollTimer: number | null = null;
let messagePollingActive = false;

const inputText = ref('');
const draftSaved = ref(false);
const draftSaving = ref(false);
const sending = ref(false);
const sendingImage = ref(false);
const followingPartner = ref(false);
const confirmingFollow = ref(false);

const showEmojiPicker = ref(false);
const emojiContainerRef = ref<HTMLElement | null>(null);
const { addRecent } = useRecentEmojis();
const fileInputRef = ref<HTMLInputElement | null>(null);
const editorRef = ref<HTMLDivElement | null>(null);
const chatAreaRef = ref<HTMLElement | null>(null);

// --- 酷安富文本表情输入框工具函数 ---
function createEmojiImg(name: string, _filename?: string): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'coolapk-emoji';
  img.src = getEmojiUrl(name) || `${EMOJI_BASE}coolapk_emotion_1_hahaha.png`;
  img.alt = `[${name}]`;
  img.title = name;
  img.setAttribute('data-emoji', `[${name}]`);
  img.setAttribute('contenteditable', 'false');
  return img;
}

function parseTextToEditorNodes(text: string): Node[] {
  return createEditorTextNodes(text);
}

function getEditorText(el: HTMLElement | null): string {
  if (!el) return '';
  let result = '';
  const traverse = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      result += node.textContent || '';
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const element = node as HTMLElement;
      if (element.tagName === 'IMG' && element.getAttribute('data-emoji')) {
        result += element.getAttribute('data-emoji');
      } else if (element.tagName === 'BR') {
        result += '\n';
      } else {
        node.childNodes.forEach(traverse);
        if (element.tagName === 'DIV' || element.tagName === 'P') {
          if (node.nextSibling) result += '\n';
        }
      }
    }
  };
  el.childNodes.forEach(traverse);
  return result;
}

function syncTextToEditor(text: string) {
  const el = editorRef.value;
  if (!el) return;
  el.innerHTML = '';
  const nodes = parseTextToEditorNodes(text);
  nodes.forEach((n) => el.appendChild(n));
}

interface PendingImageItem {
  id: string;
  file?: File;
  url?: string;
  previewUrl: string;
}

const pendingImages = ref<PendingImageItem[]>([]);

function appendPendingImages(files: File[]) {
  for (const file of files) {
    if (!file.type.startsWith('image/')) continue;
    const previewUrl = URL.createObjectURL(file);
    pendingImages.value.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      file,
      previewUrl
    });
  }
}

function removePendingImage(index: number, force = false) {
  if (!force && (sending.value || sendingImage.value)) return;
  const removed = pendingImages.value.splice(index, 1);
  if (removed.length > 0 && removed[0].previewUrl.startsWith('blob:')) {
    URL.revokeObjectURL(removed[0].previewUrl);
  }
}

function clearPendingImages() {
  for (const item of pendingImages.value) {
    if (item.previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(item.previewUrl);
    }
  }
  pendingImages.value = [];
}

async function convertSrcToFile(src: string): Promise<File | null> {
  try {
    if (src.startsWith('data:')) {
      const parts = src.split(',');
      const mimeMatch = parts[0].match(/:(.*?);/);
      const mime = mimeMatch ? mimeMatch[1] : 'image/png';
      const bstr = atob(parts[1]);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      const ext = mime.split('/')[1] || 'png';
      return new File([u8arr], `pasted_${Date.now()}.${ext}`, { type: mime });
    }
    const res = await fetch(src);
    const blob = await res.blob();
    const mime = blob.type || 'image/png';
    const ext = mime.split('/')[1] || 'png';
    return new File([blob], `pasted_${Date.now()}.${ext}`, { type: mime });
  } catch (e) {
    console.error('Failed to convert image src to file', e);
    return null;
  }
}

async function extractStrayImagesFromEditor() {
  const el = editorRef.value;
  if (!el) return;
  const strayImgs = el.querySelectorAll<HTMLImageElement>('img:not([data-emoji])');
  if (strayImgs.length === 0) return;

  const files: File[] = [];
  for (const img of Array.from(strayImgs)) {
    const src = img.src;
    img.remove();
    if (src) {
      const f = await convertSrcToFile(src);
      if (f) files.push(f);
    }
  }
  if (files.length > 0) {
    appendPendingImages(files);
  }
  inputText.value = getEditorText(el);
}

function handleEditorInput() {
  const el = editorRef.value;
  if (!el) return;
  void extractStrayImagesFromEditor();
  inputText.value = getEditorText(el);
}

function handlePaste(e: ClipboardEvent) {
  const clipboardData = e.clipboardData;
  if (!clipboardData) return;

  const imageFiles: File[] = [];
  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
  }

  if (imageFiles.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
    for (let i = 0; i < clipboardData.files.length; i++) {
      const file = clipboardData.files[i];
      if (file.type.startsWith('image/')) {
        imageFiles.push(file);
      }
    }
  }

  if (imageFiles.length > 0) {
    e.preventDefault();
    appendPendingImages(imageFiles);
    return;
  }

  const text = clipboardData.getData('text/plain');
  if (text) {
    e.preventDefault();
    const el = editorRef.value;
    if (!el) return;
    const nodes = parseTextToEditorNodes(text);
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const frag = document.createDocumentFragment();
      let lastNode: Node | null = null;
      nodes.forEach((n) => {
        lastNode = n;
        frag.appendChild(n);
      });
      range.insertNode(frag);
      if (lastNode) {
        const newRange = document.createRange();
        newRange.setStartAfter(lastNode);
        newRange.setEndAfter(lastNode);
        sel.removeAllRanges();
        sel.addRange(newRange);
      }
    } else {
      nodes.forEach((n) => el.appendChild(n));
    }
    inputText.value = getEditorText(el);
  }
}

function handleDrop(e: DragEvent) {
  if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
    const imgFiles: File[] = [];
    for (let i = 0; i < e.dataTransfer.files.length; i++) {
      const file = e.dataTransfer.files[i];
      if (file.type.startsWith('image/')) {
        imgFiles.push(file);
      }
    }
    if (imgFiles.length > 0) {
      e.preventDefault();
      appendPendingImages(imgFiles);
    }
  }
}

// --- 栏目拖拽调节与全屏状态 ---
const DEFAULT_SIDEBAR_WIDTH = 320;
const MIN_SIDEBAR_WIDTH = 220;
const MAX_SIDEBAR_WIDTH = 500;

const DEFAULT_INPUT_HEIGHT = 160;
// 最小高度需容纳工具栏、正文和发送按钮，避免拖小时底部操作区被裁切。
const MIN_INPUT_HEIGHT = 160;
const MAX_INPUT_HEIGHT = 600;

function getStoredNumber(key: string, fallback: number, min: number, max: number): number {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const val = parseInt(saved, 10);
      if (!Number.isNaN(val) && val >= min && val <= max) return val;
    }
  } catch {}
  return fallback;
}

const sidebarWidth = ref<number>(getStoredNumber('coolapk_messages_sidebar_width', DEFAULT_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH));
const inputAreaHeight = ref<number>(getStoredNumber('coolapk_messages_input_height', DEFAULT_INPUT_HEIGHT, MIN_INPUT_HEIGHT, MAX_INPUT_HEIGHT));
const visibleInputHeight = computed(() => Math.max(pendingImages.value.length > 0 ? 240 : MIN_INPUT_HEIGHT, inputAreaHeight.value));
const isInputFullscreen = ref(false);

function toggleInputFullscreen() {
  isInputFullscreen.value = !isInputFullscreen.value;
  void nextTick(() => {
    editorRef.value?.focus();
  });
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (showEmojiPicker.value) {
      showEmojiPicker.value = false;
      return;
    }
    if (isInputFullscreen.value) {
      isInputFullscreen.value = false;
    }
  }
}

function handleClickOutside(event: MouseEvent) {
  if (showEmojiPicker.value && emojiContainerRef.value && !emojiContainerRef.value.contains(event.target as Node)) {
    showEmojiPicker.value = false;
  }
}

// 侧边栏宽度拖拽
let isDraggingSidebar = false;
let startSidebarX = 0;
let startSidebarWidth = DEFAULT_SIDEBAR_WIDTH;

function startResizeSidebar(event: MouseEvent) {
  event.preventDefault();
  isDraggingSidebar = true;
  startSidebarX = event.clientX;
  startSidebarWidth = sidebarWidth.value;
  document.body.style.cursor = 'col-resize';
  document.body.style.userSelect = 'none';

  window.addEventListener('mousemove', onMouseMoveSidebar);
  window.addEventListener('mouseup', stopResizeSidebar);
}

function onMouseMoveSidebar(event: MouseEvent) {
  if (!isDraggingSidebar) return;
  const delta = event.clientX - startSidebarX;
  const newWidth = Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, startSidebarWidth + delta));
  sidebarWidth.value = newWidth;
}

function stopResizeSidebar() {
  if (!isDraggingSidebar) return;
  isDraggingSidebar = false;
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  window.removeEventListener('mousemove', onMouseMoveSidebar);
  window.removeEventListener('mouseup', stopResizeSidebar);
  try {
    localStorage.setItem('coolapk_messages_sidebar_width', String(sidebarWidth.value));
  } catch {}
}

function resetSidebarWidth() {
  sidebarWidth.value = DEFAULT_SIDEBAR_WIDTH;
  try {
    localStorage.setItem('coolapk_messages_sidebar_width', String(DEFAULT_SIDEBAR_WIDTH));
  } catch {}
}

// 输入框高度拖拽
let isDraggingInput = false;
let startInputY = 0;
let startInputHeight = DEFAULT_INPUT_HEIGHT;

function startResizeInput(event: PointerEvent) {
  if (event.button !== 0) return;
  event.preventDefault();
  isDraggingInput = true;
  startInputY = event.clientY;
  startInputHeight = visibleInputHeight.value;
  document.body.style.cursor = 'row-resize';
  document.body.style.userSelect = 'none';

  window.addEventListener('pointermove', onMouseMoveInput);
  window.addEventListener('pointerup', stopResizeInput);
  window.addEventListener('pointercancel', stopResizeInput);
}

function onMouseMoveInput(event: PointerEvent) {
  if (!isDraggingInput) return;
  const delta = startInputY - event.clientY; // 向上拖拽增大输入框高度
  const maxAllowed = typeof window !== 'undefined' ? Math.floor(window.innerHeight * 0.8) : MAX_INPUT_HEIGHT;
  const minAllowed = pendingImages.value.length > 0 ? 240 : MIN_INPUT_HEIGHT;
  const newHeight = Math.max(minAllowed, Math.min(maxAllowed, startInputHeight + delta));
  inputAreaHeight.value = newHeight;
}

function stopResizeInput() {
  if (!isDraggingInput) return;
  isDraggingInput = false;
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  window.removeEventListener('pointermove', onMouseMoveInput);
  window.removeEventListener('pointerup', stopResizeInput);
  window.removeEventListener('pointercancel', stopResizeInput);
  try {
    localStorage.setItem('coolapk_messages_input_height', String(inputAreaHeight.value));
  } catch {}
}

function resetInputHeight() {
  inputAreaHeight.value = DEFAULT_INPUT_HEIGHT;
  try {
    localStorage.setItem('coolapk_messages_input_height', String(DEFAULT_INPUT_HEIGHT));
  } catch {}
}

function getConversationKey(session: any = currentSession.value): string {
  return String(session?.ukey || session?.id || getSessionPartnerUid(session) || '');
}

async function saveCurrentDraft() {
  const key = getConversationKey();
  if (!key) { draftSaving.value = false; return; }
  await saveMessageDraft(currentUserUid.value, key, inputText.value);
  // 只有真正落盘后才提示“已自动保存”；输入期间显示“保存中”。
  draftSaved.value = Boolean(inputText.value.trim());
  draftSaving.value = false;
}

// 逐字输入时不必每次都写草稿：节流后再落盘，切换会话或离开页面时强制 flush。
const DRAFT_SAVE_DEBOUNCE_MS = 400;
let draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
let draftSavePending = false;

function scheduleSaveCurrentDraft() {
  draftSavePending = true;
  if (draftSaveTimer !== null) return;
  draftSaveTimer = setTimeout(() => {
    draftSaveTimer = null;
    void flushPendingDraftSave();
  }, DRAFT_SAVE_DEBOUNCE_MS);
}

async function flushPendingDraftSave() {
  if (draftSaveTimer !== null) {
    clearTimeout(draftSaveTimer);
    draftSaveTimer = null;
  }
  if (!draftSavePending) return;
  // 先清标记再保存，避免保存过程中触发新的输入重复排队。
  draftSavePending = false;
  await saveCurrentDraft();
}

async function restoreDraft(session: any) {
  const key = getConversationKey(session);
  const savedDraft = key ? await loadMessageDraft(currentUserUid.value, key) : '';
  
  // 检查是否从外部（如一键反馈）带入一次性预填内容
  const routeTargetUid = getRouteTargetUid();
  const sessionPartnerUid = String(getSessionPartnerUid(session) || '');
  const initialText = String(route.query.initialText || route.query.text || '').trim();

  if (initialText && routeTargetUid && sessionPartnerUid === routeTargetUid && !savedDraft) {
    // 仅在当前会话是路由目标会话且没有历史草稿时，填入预设模版
    inputText.value = initialText;
    consumeRouteInitialText();
  } else {
    // 读取当前会话专属草稿，没有则为空
    inputText.value = savedDraft || '';
  }

  draftSaved.value = Boolean(inputText.value.trim());
  draftSaving.value = false;
  syncTextToEditor(inputText.value);

  // 手机恢复草稿或分享链接时不抢焦点，避免 WebView 为显示光标上移整个页面并挤掉顶部安全区。
  if (inputText.value && !isTouchMobilePlatform()) {
    void nextTick(() => {
      if (editorRef.value) {
        editorRef.value.focus({ preventScroll: true });
        const sel = window.getSelection();
        if (sel) {
          const range = document.createRange();
          range.selectNodeContents(editorRef.value);
          range.collapse(false);
          sel.removeAllRanges();
          sel.addRange(range);
        }
      }
    });
  }
}

/** 预填文本只在地址栏出现一次：消费后立即清理，防止切换会话或清空后反复注入。 */
function consumeRouteInitialText() {
  if (!String(route.query.initialText || route.query.text || '')) return;
  const cleanQuery = { ...route.query };
  delete cleanQuery.initialText;
  delete cleanQuery.text;
  delete cleanQuery.open;
  void router.replace({ path: '/messages', query: cleanQuery });
}

/**
 * 地址栏预填文本（如一键反馈分享链接）在同一实例内变化时也要生效：
 * 目标会话已打开且用户没有正在编辑的内容时才注入，绝不覆盖用户草稿。
 */
watch(
  () => String(route.query.initialText || route.query.text || ''),
  () => {
    const initialText = String(route.query.initialText || route.query.text || '').trim();
    if (!initialText) return;
    const targetUid = getRouteTargetUid();
    const partnerUid = String(getSessionPartnerUid(currentSession.value) || '').trim();
    // 目标会话还没打开时交给 openTargetConversation / restoreDraft 流程消费预填文本。
    if (!targetUid || !partnerUid || partnerUid !== targetUid) return;
    if (inputText.value.trim()) return;
    inputText.value = initialText;
    draftSaved.value = true;
    syncTextToEditor(initialText);
    consumeRouteInitialText();
  },
);

watch(inputText, () => {
  // 输入首字符只进入“保存中”状态，防抖落盘成功后才显示“已自动保存”。
  draftSaved.value = false;
  draftSaving.value = true;
  scheduleSaveCurrentDraft();
});

function sessionsCacheKey() {
  return `coolapk_message_sessions_${currentUserUid.value || 'guest'}`;
}

function sessionsPaginationCacheKey() {
  return `coolapk_message_sessions_pagination_${currentUserUid.value || 'guest'}`;
}

function restoreSessionsCache() {
  try {
    const cached = sessionStorage.getItem(sessionsCacheKey());
    if (!cached) return;
    const parsed = JSON.parse(cached);
    if (Array.isArray(parsed)) {
      sessions.value = mergeSessionsByKey(parsed.map(normalizeSessionUnreadState), []);
      const pagination = JSON.parse(sessionStorage.getItem(sessionsPaginationCacheKey()) || 'null');
      sessionsNextPage = Number.isInteger(pagination?.nextPage) && pagination.nextPage >= 2 ? pagination.nextPage : 2;
      hasMoreSessions.value = typeof pagination?.hasMore === 'boolean' ? pagination.hasMore : parsed.length > 0;
    }
  } catch {
    sessionStorage.removeItem(sessionsCacheKey());
    sessionStorage.removeItem(sessionsPaginationCacheKey());
  }
}

function persistSessionsCache() {
  try {
    sessionStorage.setItem(sessionsCacheKey(), JSON.stringify(sessions.value));
    sessionStorage.setItem(sessionsPaginationCacheKey(), JSON.stringify({ nextPage: sessionsNextPage, hasMore: hasMoreSessions.value }));
  } catch {
    // 会话缓存写入失败时继续使用内存数据，不影响私信功能。
  }
}

// --- 字段提取工具（基于酷安真实 API 数据结构精确适配） ---
// 酷安 API 中：fromuid = 消息发送者，uid = 消息接收者
// 会话列表中：messageUid / messageUsername / messageUserAvatar = 对方信息

/**
 * 从会话列表项中提取对方（聊天伙伴）的 uid。
 * 会话列表 API 返回 messageUid 字段专门表示对方 uid。
 */
const getSessionPartnerUid = (session: any) => {
  if (!session) return '';
  if (session.messageUid) return session.messageUid;

  // 兼容缺少 messageUid 的旧响应：根据 fromuid（发送者）和 uid（接收者）
  // 排除当前账号，避免自己发消息时把会话错误地指向自己的 UID。
  const senderUid = getMessageSenderUid(session);
  const recipientUid = String(session.uid ?? session.toUid ?? session.to_uid ?? '').trim();
  const myUid = String(currentUserUid.value || '').trim();
  if (myUid && senderUid === myUid && recipientUid) return recipientUid;
  if (myUid && recipientUid === myUid && senderUid) return senderUid;
  return session.fromuid || session.uid || '';
};

const getSessionKey = (session: any) => String(session?.ukey || session?.id || '').trim();

function getBatchSessionKey(session: any): string {
  if (!session || session.isNewConversation) return '';
  return String(session.entityId || session.entity_id || getSessionKey(session)).trim();
}

function getDeletableChatMessageId(message: any): string {
  const id = String(message?.id ?? '');
  return !message?.__localPending && /^[1-9]\d*$/.test(id) ? id : '';
}

function filterDeletedChatMessages(sessionKey: string, rows: any[]): any[] {
  const deleted = removedChatMessages.get(sessionKey);
  return deleted ? rows.filter(row => !deleted.has(String(row?.id ?? ''))) : rows;
}

function prepareSessionRows(rows: any[], requestedRevision: number): any[] {
  // 旧列表响应可能在操作成功后才返回。保留新请求带来的真实未读和重新建立的会话。
  const surviving = rows.filter(item => (removedSessions.get(getSessionKey(item)) ?? 0) <= requestedRevision);
  if (allChatsReadRevision <= requestedRevision) return surviving;
  return surviving.map(item => {
    const read = { ...item };
    clearSessionUnreadState(read);
    return read;
  });
}

const getSessionUnreadCount = (session: any) => {
  return getMessageUnreadCount(session, currentUserUid.value);
};

const getSessionUnreadLabel = (session: any) => {
  const unreadCount = getSessionUnreadCount(session);
  return unreadCount > 99 ? '99+' : String(unreadCount);
};

const isSessionUnread = (session: any) => getSessionUnreadCount(session) > 0;

/** 服务端把自己发出的最后一条消息标为未读时，清除所有相关字段但保留其余会话数据。 */
const normalizeSessionUnreadState = (session: any) => {
  if (!session || !isMessageSentByCurrentUser(session, currentUserUid.value)) return session;
  const normalized = { ...session };
  clearSessionUnreadState(normalized);
  return normalized;
};

const isSameSession = (left: any, right: any) => {
  if (!left || !right) return false;
  const leftKey = getConversationKey(left);
  const rightKey = getConversationKey(right);
  if (leftKey && rightKey && leftKey === rightKey) return true;
  const leftUid = String(getSessionPartnerUid(left) || '');
  const rightUid = String(getSessionPartnerUid(right) || '');
  return Boolean(leftUid && rightUid && leftUid === rightUid);
};

const clearSessionUnreadState = (session: any) => {
  if (!session) return;
  session.isnew = 0;
  session.isNew = false;
  session.unreadNum = 0;
  session.unread_num = 0;
  session.unread_count = 0;
  session.unreadCount = 0;
};

/** 同时清理接口对象、当前会话和列表中的同一会话，避免轮询替换对象后角标残留。 */
const markSessionRead = (session: any) => {
  if (!session) return false;
  const relatedSessions = new Set<any>([session]);
  if (isSameSession(session, currentSession.value)) relatedSessions.add(currentSession.value);
  for (const item of sessions.value) {
    if (isSameSession(session, item)) relatedSessions.add(item);
  }
  const wasUnread = Array.from(relatedSessions).some((item) => isSessionUnread(item));
  relatedSessions.forEach(clearSessionUnreadState);
  return wasUnread;
};

/**
 * 置读成功后按会话实际未读数扣减全局私信角标：整会话未读可能 >1，固定 -1 会少扣。
 * 同一会话可能同时存在接口对象、currentSession 与列表多份副本且未读数不同步，
 * 扣减值取所有同会话副本中的最大未读：只看传入副本会少扣，固定 1 会把
 * 「副本已清零但列表仍有 2 条未读」的场景从 2 错减到 1。
 */
const markSessionAndViewBadge = (session: any) => {
  if (!session) return;
  const related = [session];
  if (currentSession.value && currentSession.value !== session && isSameSession(session, currentSession.value)) related.push(currentSession.value);
  for (const item of sessions.value) {
    if (item !== session && !related.includes(item) && isSameSession(session, item)) related.push(item);
  }
  const unread = related.reduce((max, item) => Math.max(max, getSessionUnreadCount(item)), 0);
  if (markSessionRead(session)) notificationStore.markMessagesViewed(unread);
};

const getRouteTargetUid = () => String(route.query.uid || route.query.targetUid || '').trim();

/**
 * 从会话列表项中提取对方的用户名。
 * 优先使用 messageUsername，其次 fromusername。
 */
const getUsername = (session: any) => {
  if (!session) return '未知酷友';
  return session.messageUsername || session.fromusername || session.username || '未知酷友';
};

/**
 * 从会话列表项中提取对方的头像 URL。
 * 优先使用 messageUserAvatar / fromUserAvatar（对方头像），
 * 而非 userAvatar（可能是自己的头像）。
 */
const getSessionPartnerAvatar = (session: any) => {
  if (!session) return '';
  return session.messageUserAvatar || session.fromUserAvatar
    || session.messageUserInfo?.userAvatar || '';
};

// 会话列表摘要：message 可能为富文本 HTML，转纯文本展示
const getLastMessage = (item: any) =>
  coolapkHtmlToPlainText(item.message || item.lastMessage || item.summary || item.last_message || '');
const getMessageText = (item: any) => item.message || item.text || item.content || '';
const getDateline = (item: any) => item.dateline || item.lastupdate || item.time || item.created_at || 0;

const getPicUrl = (msg: any) => {
  if (!msg) return '';
  const pic = msg.message_pic || msg.pic || msg.image;
  if (!pic) return '';
  // 私信图片消息走官方 showImage 接口（图片数据需登录态 + App Token 认证）
  if (msg.message_pic && msg.id) {
    return `https://api.coolapk.com/v6/message/showImage?id=${msg.id}&type=n`;
  }
  if (pic.startsWith('/')) {
    return `https://image.coolapk.com${pic}`;
  }
  return pic;
};

const renderMessageContent = (msg: any) => {
  if (!msg) return '';
  const text = getMessageText(msg);
  if (!text) return '';
  return renderCoolapkRichText(text);
};

const renderSessionLastMessage = (session: any) => {
  const text = getLastMessage(session);
  if (!text) return '';
  return renderCoolapkRichText(text);
};

const getSystemNoticeText = (msg: any) => {
  if (!msg) return '';
  return msg.title || msg.message || msg.text || '';
};

const isWarningNotice = (msg: any) => {
  const text = getSystemNoticeText(msg);
  return text.includes('交易') || text.includes('防骗') || text.includes('损失') || text.includes('现金') || text.includes('陌生人');
};

// --- 辅助函数 ---
function padZero(num: number): string {
  return num < 10 ? `0${num}` : String(num);
}

/**
 * 会话列表时间显示（紧凑且清晰）：
 * - 今天：14:30
 * - 昨天：昨天
 * - 今年其他日期：08-25
 * - 往年（跨年）：2025-05-23
 */
const formatSessionTime = (time: number | string) => {
  if (!time) return '';
  const date = new Date(typeof time === 'number' && time < 10000000000 ? time * 1000 : time);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = padZero(date.getHours());
  const minutes = padZero(date.getMinutes());

  // 今天：显示具体时分
  const isToday = year === now.getFullYear() && date.getMonth() === now.getMonth() && day === now.getDate();
  if (isToday) {
    return `${hours}:${minutes}`;
  }

  // 昨天：显示“昨天”
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const isYesterday = year === yesterday.getFullYear() && date.getMonth() === yesterday.getMonth() && day === yesterday.getDate();
  if (isYesterday) {
    return '昨天';
  }

  // 今年其他日期：显示 MM-DD
  if (year === now.getFullYear()) {
    return `${padZero(month)}-${padZero(day)}`;
  }

  // 跨年（非今年）：显示完整 YYYY-MM-DD
  return `${year}-${padZero(month)}-${padZero(day)}`;
};

/**
 * 聊天气泡消息时间显示：
 * - 今天：14:30
 * - 昨天：昨天 14:30
 * - 今年其他日期：08-25 14:30
 * - 往年（跨年）：2025-05-23 14:30
 */
const formatMessageTime = (time: number | string) => {
  if (!time) return '';
  const date = new Date(typeof time === 'number' && time < 10000000000 ? time * 1000 : time);
  if (Number.isNaN(date.getTime())) return '';

  const now = new Date();
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = padZero(date.getHours());
  const minutes = padZero(date.getMinutes());
  const timeStr = `${hours}:${minutes}`;

  const isToday = year === now.getFullYear() && date.getMonth() === now.getMonth() && day === now.getDate();
  if (isToday) {
    return timeStr;
  }

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const isYesterday = year === yesterday.getFullYear() && date.getMonth() === yesterday.getMonth() && day === yesterday.getDate();
  if (isYesterday) {
    return `昨天 ${timeStr}`;
  }

  if (year === now.getFullYear()) {
    return `${padZero(month)}-${padZero(day)} ${timeStr}`;
  }

  return `${year}-${padZero(month)}-${padZero(day)} ${timeStr}`;
};

const formatTime = formatSessionTime;

/**
 * 判断一条聊天消息是否是自己发出的。
 * 酷安私信 API 中 fromuid = 发送者，uid = 接收者。
 * 当 fromuid 等于自己的 uid 时，表示这条消息是自己发出的。
 */
const isSelf = (msg: any) => {
  if (!msg || !msg.fromuid) return false;
  const myUid = String(currentUserUid.value || '');
  return String(msg.fromuid) === myUid;
};

const chatScrollMap = new Map<string, { top: number; atBottom: boolean }>();
let messagePageActive = true;

function getChatHistoryItemId(item: any): string {
  return String(item?.entityId ?? item?.entity_id ?? item?.id ?? '').trim();
}

function getChatHistoryItemKey(item: any): string {
  const itemId = getChatHistoryItemId(item);
  if (itemId) return itemId;
  const dateline = String(item?.dateline ?? '');
  const sender = String(item?.fromuid ?? item?.fromUid ?? item?.uid ?? '');
  const message = String(item?.message ?? item?.messageText ?? '');
  const picture = String(item?.message_pic ?? item?.messagePic ?? '');
  return dateline || sender || message || picture ? `fallback:${dateline}:${sender}:${message}:${picture}` : '';
}

function sortChatHistory(items: any[]): any[] {
  return [...items].sort((a, b) => (getDateline(a) || 0) - (getDateline(b) || 0));
}

function mergeChatHistory(existing: any[], incoming: any[], prepend = false): any[] {
  const unmatchedIncoming = [...incoming];
  const existingIds = new Set(existing.filter((item) => !item.__localPending).map(getChatHistoryItemId).filter(Boolean));
  // 发送接口偶尔不返回消息 ID。历史记录到达后，用同一发送者、内容和时间
  // 对应的服务端消息替换临时气泡，每条历史消息最多匹配一个临时气泡。
  const reconciledExisting = existing.filter((item) => {
    if (!item.__localPending) return true;
    const matchIndex = unmatchedIncoming.findIndex((serverItem) =>
      getChatHistoryItemId(serverItem)
      && !existingIds.has(getChatHistoryItemId(serverItem))
      && String(serverItem.fromuid ?? serverItem.fromUid ?? '') === String(item.fromuid ?? '')
      && String(getMessageText(serverItem)) === String(getMessageText(item))
      && String(serverItem.message_pic ?? serverItem.messagePic ?? '') === String(item.message_pic ?? '')
      && Math.abs(Number(getDateline(serverItem)) - Number(getDateline(item))) <= 60,
    );
    if (matchIndex < 0) return true;
    unmatchedIncoming.splice(matchIndex, 1);
    return false;
  });
  const result = prepend ? [...incoming, ...reconciledExisting] : [...reconciledExisting, ...incoming];
  const seen = new Set<string>();
  return result.filter((item) => {
    const key = getChatHistoryItemKey(item);
    if (!key) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getOldestChatHistoryCursor(items: any[]): string {
  for (const item of items) {
    // APK 会跳过关注提示等浮层，只用真实消息或时间项的 entityId 翻页。
    if (item.__localPending || (getEntityType(item) === 'messageExtra' && getEntityTemplate(item) !== 'time')) continue;
    const itemId = getChatHistoryItemId(item);
    if (itemId) return itemId;
  }
  return '';
}

function getNewestChatHistoryCursor(items: any[]): string {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item.__localPending || (getEntityType(item) === 'messageExtra' && getEntityTemplate(item) !== 'time')) continue;
    const itemId = getChatHistoryItemId(item);
    if (itemId) return itemId;
  }
  return '';
}

function createChatHistoryPagination(items: any[] = [], nextPage = 2): ChatHistoryPaginationState {
  return { nextPage, firstItem: getOldestChatHistoryCursor(items), lastItem: '', hasMore: items.length > 0 };
}

function getChatHistoryPagination(sessionKey: string): ChatHistoryPaginationState {
  const cached = chatHistoryPagination.get(sessionKey);
  if (cached) return cached;
  const created = createChatHistoryPagination(chatHistoryCache.get(sessionKey) || []);
  chatHistoryPagination.set(sessionKey, created);
  return created;
}

const handleChatScroll = () => {
  if (!messagePageActive || !isChatPositionReady.value || !currentSession.value || !chatAreaRef.value?.isConnected) return;
  const ukey = currentSession.value.ukey || currentSession.value.id;
  if (ukey) {
    const area = chatAreaRef.value;
    chatScrollMap.set(String(ukey), { top: area.scrollTop, atBottom: area.scrollHeight - area.clientHeight - area.scrollTop <= 32 });
  }
  if (chatAreaRef.value.scrollTop <= 72) void loadMoreHistory();
};

const scrollToBottom = async () => {
  await nextTick();
  if (!messagePageActive) return;
  const sessionKey = getSessionKey(currentSession.value);
  if (sessionKey) chatScrollMap.set(sessionKey, { top: 0, atBottom: true });
  if (chatAreaRef.value) {
    chatAreaRef.value.scrollTop = chatAreaRef.value.scrollHeight;
    requestAnimationFrame(() => {
      if (messagePageActive && getSessionKey(currentSession.value) === sessionKey && chatAreaRef.value?.isConnected) {
        chatAreaRef.value.scrollTop = chatAreaRef.value.scrollHeight;
        isChatPositionReady.value = true;
      }
    });
  } else {
    isChatPositionReady.value = true;
  }
};

const restoreScrollPositionOrBottom = async (ukey?: string) => {
  const saved = ukey ? chatScrollMap.get(ukey) : undefined;
  if (!saved || saved.atBottom) return scrollToBottom();
  await nextTick();
  const restore = () => {
    if (!messagePageActive || getSessionKey(currentSession.value) !== ukey || !chatAreaRef.value?.isConnected) return;
    chatAreaRef.value.scrollTop = saved.top;
    isChatPositionReady.value = true;
  };
  restore();
  requestAnimationFrame(restore);
};

async function loadMoreHistory() {
  const session = currentSession.value;
  const chatArea = chatAreaRef.value;
  if (!session || session.isNewConversation || !chatArea || loadingHistory.value || loadingMoreHistory.value || !hasMoreHistory.value || !chatHistory.value.length) return;

  const sessionKey = String(session.ukey || session.id || '').trim();
  if (!sessionKey) return;
  const pagination = getChatHistoryPagination(sessionKey);
  if (!pagination.hasMore || !pagination.firstItem) {
    pagination.hasMore = false;
    hasMoreHistory.value = false;
    return;
  }

  const requestSequence = historyRequestSequence;
  const previousScrollTop = chatArea.scrollTop;
  const previousScrollHeight = chatArea.scrollHeight;
  loadingMoreHistory.value = true;
  historyLoadMoreError.value = '';

  try {
    const res = await withTimeout(
      CoolapkTauriAPI.listChatHistory(sessionKey, pagination.nextPage, pagination.firstItem, pagination.lastItem),
      15_000,
      '更早聊天记录请求超时，请重试',
    );
    if (requestSequence !== historyRequestSequence || currentSession.value !== session) return;
    if (!res?.data || !Array.isArray(res.data)) throw new Error('聊天记录返回格式不正确');

    const incoming = sortChatHistory(filterDeletedChatMessages(sessionKey, res.data));
    const existingKeys = new Set(chatHistory.value.map(getChatHistoryItemKey).filter(Boolean));
    const olderMessages = incoming.filter((item) => {
      const key = getChatHistoryItemKey(item);
      return !key || !existingKeys.has(key);
    });
    if (!olderMessages.length) {
      pagination.hasMore = false;
      hasMoreHistory.value = false;
    } else {
      chatHistory.value = mergeChatHistory(chatHistory.value, olderMessages, true);
      pagination.nextPage += 1;
      pagination.firstItem = getOldestChatHistoryCursor(chatHistory.value);
      pagination.hasMore = true;
      hasMoreHistory.value = true;
      setChatHistoryCache(sessionKey, [...chatHistory.value]);
    }

    await nextTick();
    if (requestSequence === historyRequestSequence && currentSession.value === session && chatAreaRef.value) {
      chatAreaRef.value.scrollTop = previousScrollTop + (chatAreaRef.value.scrollHeight - previousScrollHeight);
    }
  } catch (err) {
    if (requestSequence !== historyRequestSequence || currentSession.value !== session) return;
    console.error('加载更早聊天记录失败', err);
    historyLoadMoreError.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (requestSequence === historyRequestSequence && currentSession.value === session) loadingMoreHistory.value = false;
  }
}

function retryLoadMoreHistory() {
  historyLoadMoreError.value = '';
  void loadMoreHistory();
}

// --- 数据加载 ---
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        window.clearTimeout(timer);
        reject(error);
      }
    );
  });
}

const loadSessions = async () => {
  if (!authStore.isLoggedIn) {
    loadingSessions.value = false;
    sessions.value = [];
    hasMoreSessions.value = false;
    sessionsNextPage = 2;
    currentSession.value = null;
    mobileChatActive.value = false;
    return;
  }
  if (loadingSessions.value) return;
  if (!sessions.value.length) {
    loadingSessions.value = true;
  }
  sessionsError.value = '';
  const accountRevision = messageAccountRevision;
  const startedAtPinRevision = pinRevision;
  const requestedRevision = messageManagementRevision;
  try {
    const res = await withTimeout(
      CoolapkTauriAPI.listMessages(1),
      15_000,
      '会话列表请求超时，请检查网络后重试'
    );
    if (accountRevision !== messageAccountRevision) return;
    if (res?.data && Array.isArray(res.data)) {
      const rawServerSessions: any[] = prepareSessionRows(res.data, requestedRevision).map((session: any) => {
        const pending = confirmedPins.get(getPinKey(session));
        if (pending && pending.revision > startedAtPinRevision) return { ...session, is_top: Number(pending.pinned) };
        return session;
      });
      // 只抵消列表中明确标记为自己发送的未读数量，且按会话键幂等：
      // 轮询每轮拿到同一份服务端数据时不再重复扣减，未读增加才补扣差值。
      notificationStore.suppressMessageCounts(rawServerSessions.map((item) => ({
        key: String(item?.ukey || item?.id || getSessionPartnerUid(item) || ''),
        count: isMessageSentByCurrentUser(item, currentUserUid.value) ? getRawMessageUnreadCount(item) : 0,
      })));
      const serverSessions: any[] = rawServerSessions.map(normalizeSessionUnreadState);
      const hadSessions = sessions.value.length > 0;
      if (!hadSessions) hasMoreSessions.value = serverSessions.length > 0;
      const mergedSessions = mergeSessionsByKey(serverSessions, sessions.value);

      // 检查当前是否有正在活跃打开的临时未建联会话（例如一键反馈）
      const isCurrentTemp = Boolean(currentSession.value?.isNewConversation);
      const targetQueryUid = getRouteTargetUid();

      if (isCurrentTemp || targetQueryUid) {
        const activeTemp = isCurrentTemp ? currentSession.value : sessions.value.find((s) => s?.isNewConversation);
        if (activeTemp) {
          const partnerUid = String(getSessionPartnerUid(activeTemp) || '');
          const serverMatch = serverSessions.find((s) => String(getSessionPartnerUid(s)) === partnerUid);
          if (serverMatch) {
            if (isCurrentTemp) currentSession.value = serverMatch;
            sessions.value = mergedSessions;
          } else {
            sessions.value = [activeTemp, ...mergedSessions.filter((s) => !isSameSession(s, activeTemp))];
          }
        } else {
          sessions.value = mergedSessions;
        }
      } else {
        // 轮询只刷新第一页；已加载的旧会话继续保留在其后。
        sessions.value = mergedSessions;
      }

      persistSessionsCache();

      const queryUid = getRouteTargetUid();
      if (queryUid && String(getSessionPartnerUid(currentSession.value)) !== queryUid) {
        await openTargetConversation(queryUid);
      }
      // 通知和定时轮询都要同步当前聊天，不能只更新左侧摘要。
      void refreshCurrentChatHistory();
    } else {
      throw new Error('会话列表返回格式不正确');
    }
  } catch (err) {
    if (accountRevision !== messageAccountRevision) return;
    console.error('加载会话列表失败', err);
    sessionsError.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (accountRevision === messageAccountRevision) loadingSessions.value = false;
  }
};

function mergeSessionsByKey(newer: any[], older: any[]): any[] {
  const seenKeys = new Set<string>();
  const seenPartners = new Set<string>();
  return [...newer, ...older].filter((session) => {
    // 同一聊天对象的临时会话、缓存和接口记录可能使用不同标识，必须同时按对方 UID 去重。
    const key = getSessionKey(session);
    const partnerUid = String(getSessionPartnerUid(session) || '').trim();
    if (!key && !partnerUid) return false;
    const duplicate = Boolean((key && seenKeys.has(key)) || (partnerUid && seenPartners.has(partnerUid)));
    if (key) seenKeys.add(key);
    if (partnerUid) seenPartners.add(partnerUid);
    return !duplicate;
  });
}

async function loadMoreSessions() {
  if (!authStore.isLoggedIn || loadingSessions.value || loadingMoreSessions.value || !hasMoreSessions.value) return;
  const lastItem = String([...sessions.value].reverse().find((session) => !session.isNewConversation)?.ukey || '');
  if (!lastItem) {
    hasMoreSessions.value = false;
    return;
  }
  loadingMoreSessions.value = true;
  sessionsMoreError.value = '';
  const accountRevision = messageAccountRevision;
  const requestedRevision = messageManagementRevision;
  try {
    const res = await withTimeout(
      CoolapkTauriAPI.listMessages(sessionsNextPage, '', lastItem),
      15_000,
      '更多会话请求超时，请重试',
    );
    if (accountRevision !== messageAccountRevision) return;
    if (!Array.isArray(res?.data)) throw new Error('会话列表返回格式不正确');
    const incoming = prepareSessionRows(res.data, requestedRevision).map(normalizeSessionUnreadState);
    const previousCount = sessions.value.length;
    const merged = mergeSessionsByKey(sessions.value, incoming);
    const nextLastItem = String([...merged].reverse().find((session) => !session.isNewConversation)?.ukey || '');
    sessions.value = merged;
    if (!incoming.length || merged.length === previousCount || nextLastItem === lastItem) {
      hasMoreSessions.value = false;
    } else {
      sessionsNextPage += 1;
    }
    persistSessionsCache();
  } catch (error) {
    if (accountRevision === messageAccountRevision) sessionsMoreError.value = error instanceof Error ? error.message : String(error);
  } finally {
    if (accountRevision === messageAccountRevision) loadingMoreSessions.value = false;
  }
}

function handleSessionScroll(event: Event) {
  const list = event.target as HTMLElement;
  if (list.scrollTop + list.clientHeight >= list.scrollHeight - 100) void loadMoreSessions();
}

function stopMessagePolling() {
  messagePollingActive = false;
  if (messagePollTimer !== null) {
    window.clearTimeout(messagePollTimer);
    messagePollTimer = null;
  }
}

function scheduleMessagePolling() {
  if (!messagePollingActive || messagePollTimer !== null) return;
  messagePollTimer = window.setTimeout(async () => {
    messagePollTimer = null;
    if (messagePollingActive && !document.hidden && authStore.isLoggedIn) {
      await loadSessions();
    }
    scheduleMessagePolling();
  }, MESSAGE_POLL_INTERVAL_MS);
}

function startMessagePolling() {
  if (messagePollingActive) return;
  messagePollingActive = true;
  scheduleMessagePolling();
}

/** 静默合并新消息，保留历史分页、输入草稿和用户正在阅读的位置。 */
async function refreshCurrentChatHistory() {
  const session = currentSession.value;
  const sessionKey = getSessionKey(session);
  const requestSequence = historyRequestSequence;
  if (!messagePageActive || !authStore.isLoggedIn || !sessionKey || session.isNewConversation || loadingHistory.value || refreshingHistoryRequests.has(requestSequence)) return;
  const isCurrentRequest = () => messagePageActive && authStore.isLoggedIn && requestSequence === historyRequestSequence && getSessionKey(currentSession.value) === sessionKey;
  refreshingHistoryRequests.add(requestSequence);
  try {
    const res = await withTimeout(CoolapkTauriAPI.listChatHistory(sessionKey, 1, '', getNewestChatHistoryCursor(chatHistory.value)), 15_000, '同步聊天记录超时');
    if (!isCurrentRequest()) return;
    if (!Array.isArray(res?.data)) throw new Error('聊天记录返回格式不正确');
    const area = chatAreaRef.value;
    const atBottom = !area || area.scrollHeight - area.clientHeight - area.scrollTop <= 32;
    const previousTop = area?.scrollTop || 0;
    // 基于响应到达时的记录合并，避免覆盖同步期间发出的消息或加载的历史。
    const list = sortChatHistory(mergeChatHistory(chatHistory.value, filterDeletedChatMessages(sessionKey, res.data)));
    chatHistory.value = list;
    setChatHistoryCache(sessionKey, list);
    historyError.value = '';
    const pagination = getChatHistoryPagination(sessionKey);
    if (!pagination.firstItem && list.length) {
      pagination.firstItem = getOldestChatHistoryCursor(list);
      pagination.hasMore = true;
      hasMoreHistory.value = true;
    }
    await nextTick();
    if (!isCurrentRequest()) return;
    if (atBottom) await scrollToBottom();
    else if (chatAreaRef.value) chatAreaRef.value.scrollTop = previousTop;

    // 收到并展示记录后再清理新角标；同步失败时保留未读提示。
    const hasUnread = isSessionUnread(session) || sessions.value.some((item) => isSameSession(item, session) && isSessionUnread(item));
    if (hasUnread) {
      const countVersion = notificationStore.notificationStateVersion;
      const readResult = await withTimeout(CoolapkTauriAPI.readMessage(sessionKey), 10_000, '标记已读请求超时');
      if (!isCurrentRequest()) return;
      if (countVersion === notificationStore.notificationStateVersion) {
        markSessionAndViewBadge(session);
        if (readResult?.data && typeof readResult.data === 'object') notificationStore.applyServerResponse(readResult);
        persistSessionsCache();
      }
    }
  } catch (err) {
    // 后台同步失败不遮挡已有聊天记录，下一轮通知或轮询会继续尝试。
    console.error('同步当前聊天记录失败', err);
  } finally {
    refreshingHistoryRequests.delete(requestSequence);
  }
}

async function openTargetConversation(uid: string) {
  const targetUid = String(uid || '').trim();
  if (!targetUid) return;

  const found = sessions.value.find((session) => String(getSessionPartnerUid(session)) === targetUid);
  if (found) {
    await selectSession(found);
    return;
  }

  // 优先使用路由传入的昵称，避免新会话名称先显示为默认占位符。
  const queryUsername = (route.query.username as string) || '';
  const queryAvatar = (route.query.avatar as string) || '';
  const defaultUsername = queryUsername || `酷友_${targetUid.slice(-4)}`;

  const tempSession = {
    id: `new-${targetUid}`,
    messageUid: targetUid,
    messageUsername: defaultUsername,
    messageUserAvatar: queryAvatar,
    lastMessage: '开始对话...',
    dateline: Math.floor(Date.now() / 1000),
    isNewConversation: true,
  };
  sessions.value = [tempSession, ...sessions.value.filter((session) => session.id !== tempSession.id)];
  await selectSession(tempSession);

  // 后台补充用户资料（如真实头像与最新昵称），平滑更新
  try {
    const userProf = await withTimeout(
      CoolapkTauriAPI.getPublicUserProfile(targetUid),
      15_000,
      '用户资料请求超时',
    );
    const userData = userProf?.data || {};
    if (userData.username) tempSession.messageUsername = userData.username;
    if (userData.userAvatar) tempSession.messageUserAvatar = userData.userAvatar;
  } catch {
    // 资料接口失败不影响打开空白会话，仍然可以直接发送私信。
  }
}

function showMobileSessionList() {
  mobileChatActive.value = false;
}

useAndroidBackButton(
  () => route.path === '/messages'
    && mobileChatActive.value
    && typeof window !== 'undefined'
    && window.matchMedia?.('(max-width: 720px)').matches !== false,
  showMobileSessionList,
);

/**
 * 聊天记录成功加载并渲染后再置为已读。
 * 加载失败/超时不能清角标，否则用户没看到的新消息会永久失去未读提示。
 */
async function markConversationRead(session: any, requestSequence: number) {
  const sessionKey = String(session?.ukey || session?.id || '');
  if (!sessionKey || requestSequence !== historyRequestSequence) return;
  const countVersion = notificationStore.notificationStateVersion;
  try {
    const readResult = await withTimeout(CoolapkTauriAPI.readMessage(sessionKey), 10_000, '标记已读请求超时');
    if (requestSequence !== historyRequestSequence || countVersion !== notificationStore.notificationStateVersion) return;
    // 与 refreshCurrentChatHistory 同一口径：整会话未读可能 >1，固定 -1 会把角标留在 2、3 上。
    markSessionAndViewBadge(session);
    if (readResult?.data && typeof readResult.data === 'object') notificationStore.applyServerResponse(readResult);
    persistSessionsCache();
  } catch (err) {
    // 置读失败不影响阅读，下一轮同步或轮询会继续尝试。
    console.error('标记会话已读失败', err);
  }
}

const selectSession = async (session: any, focusMessageKey = '') => {
  // 先把上一个会话的延迟草稿落盘，再切换会话，避免草稿写到新会话上。
  await flushPendingDraftSave();
  clearPendingImages();
  const requestSequence = ++historyRequestSequence;
  currentSession.value = session;
  mobileChatActive.value = true;
  isChatPositionReady.value = false;
  loadingMoreHistory.value = false;
  historyLoadMoreError.value = '';
  hasMoreHistory.value = false;
  // 进入会话立刻显示聊天区域（体验不变），但置读推迟到聊天记录成功加载之后。
  await restoreDraft(session);
  historyError.value = '';
  const partnerUid = getSessionPartnerUid(session);
  if (partnerUid && getRouteTargetUid() !== String(partnerUid)) {
    router.replace({ path: '/messages', query: { uid: String(partnerUid) } });
  }

  if (session.isNewConversation) {
    loadingHistory.value = false;
    chatHistory.value = [];
    historyError.value = '';
    chatHistoryPagination.delete(String(session.ukey || session.id || ''));
    isChatPositionReady.value = true;
    return;
  }

  const ukey = session.ukey || session.id;
  if (!ukey) {
    loadingHistory.value = false;
    chatHistory.value = [];
    historyError.value = '该会话缺少聊天标识，请刷新会话列表后重试';
    hasMoreHistory.value = false;
    isChatPositionReady.value = true;
    return;
  }
  const sessionKey = String(ukey);

  // 1. 如果缓存中已存在历史记录，直接使用，实现 0 延迟秒切无转圈
  const cachedHistory = chatHistoryCache.get(sessionKey) || [];
  const hasCachedHistory = cachedHistory.length > 0;
  if (chatHistoryCache.has(sessionKey)) {
    chatHistory.value = cachedHistory;
    const cachedPagination = getChatHistoryPagination(sessionKey);
    hasMoreHistory.value = cachedPagination.hasMore;
    loadingHistory.value = false;
    if (focusMessageKey) await goToChatMessage(focusMessageKey);
    else await scrollToBottom();
    isChatPositionReady.value = true;
  } else {
    chatHistoryPagination.set(sessionKey, createChatHistoryPagination());
    hasMoreHistory.value = true;
    loadingHistory.value = true;
    chatHistory.value = [];
  }

  // 2. 静默发送 API 请求抓取最新记录并同步更新缓存
  let historyLoaded = false;
  try {
    const refreshLastItem = hasCachedHistory ? getNewestChatHistoryCursor(cachedHistory) : '';
    const res = await withTimeout(
      CoolapkTauriAPI.listChatHistory(sessionKey, 1, '', refreshLastItem),
      15_000,
      '聊天记录请求超时，请重试'
    );
    if (requestSequence !== historyRequestSequence) return;
    if (res?.data && Array.isArray(res.data)) {
      const incoming = sortChatHistory(filterDeletedChatMessages(sessionKey, res.data));
      const existingHistory = hasCachedHistory ? chatHistory.value : [];
      const list = hasCachedHistory ? sortChatHistory(mergeChatHistory(existingHistory, incoming)) : incoming;
      chatHistory.value = list;
      setChatHistoryCache(sessionKey, list);
      const cachedPagination = hasCachedHistory ? chatHistoryPagination.get(sessionKey) : null;
      const pagination = cachedPagination
        ? { ...cachedPagination, firstItem: getOldestChatHistoryCursor(list), lastItem: '' }
        : createChatHistoryPagination(list);
      chatHistoryPagination.set(sessionKey, pagination);
      hasMoreHistory.value = pagination.hasMore;
      historyLoadMoreError.value = '';
      historyLoaded = true;
    } else {
      throw new Error('聊天记录返回格式不正确');
    }
  } catch (err) {
    if (requestSequence !== historyRequestSequence) return;
    console.error('加载聊天记录失败', err);
    historyError.value = err instanceof Error ? err.message : String(err);
  } finally {
    if (requestSequence === historyRequestSequence) {
      loadingHistory.value = false;
      if (!focusMessageKey) await scrollToBottom();
      else if (!hasCachedHistory) await goToChatMessage(focusMessageKey);
      isChatPositionReady.value = true;
      // 记录渲染完成后再置读；加载失败的会话保留未读角标，等待重试。
      if (historyLoaded) await markConversationRead(session, requestSequence);
    }
  }
};

const retryCurrentSession = () => {
  if (currentSession.value) void selectSession(currentSession.value);
};

const selectableSessionKeys = computed(() =>
  filteredInboxSessions.value.map(getBatchSessionKey).filter(Boolean),
);
const allSessionsSelected = computed(() =>
  selectableSessionKeys.value.length > 0
  && selectableSessionKeys.value.every(key => selectedSessions.value.has(key)),
);

function toggleSelectAllSessions() {
  if (managingMessages.value) return;
  if (allSessionsSelected.value) {
    selectedSessions.value.clear();
  } else {
    for (const key of selectableSessionKeys.value) selectedSessions.value.add(key);
  }
}

function finishSessionSelection() {
  selectingSessions.value = false;
  selectedSessions.value.clear();
}

function toggleSessionSelection(session: any) {
  const key = getBatchSessionKey(session);
  if (!key || managingMessages.value) return;
  if (selectedSessions.value.has(key)) selectedSessions.value.delete(key);
  else selectedSessions.value.add(key);
}

async function runMessageManagement(action: (uid: string, isCurrent: () => boolean) => Promise<void>) {
  const uid = currentUserUid.value;
  if (managingMessages.value || !authStore.isLoggedIn || !uid) return;
  const revision = messageAccountRevision;
  const isCurrent = () => revision === messageAccountRevision && currentUserUid.value === uid && authStore.isLoggedIn;
  managingMessages.value = true;
  try {
    await action(String(uid), isCurrent);
  } catch (error) {
    if (isCurrent()) showToast(error instanceof Error ? error.message : String(error), 'error');
  } finally {
    if (isCurrent()) managingMessages.value = false;
  }
}

function markAllChatsRead() {
  return runMessageManagement(async (uid, isCurrent) => {
    if (!await requestConfirmation({ title: '私信全部已读', message: '将全部私信会话设为已读？' }) || !isCurrent()) return;
    await CoolapkTauriAPI.readAllMessageChats(uid);
    if (!isCurrent()) return;
    allChatsReadRevision = ++messageManagementRevision;
    notificationStore.beginNotificationClear();
    notificationStore.markCategoryViewed('message');
    sessions.value.forEach(clearSessionUnreadState);
    clearSessionUnreadState(currentSession.value);
    persistSessionsCache();
  });
}

function deleteSelectedSessions() {
  const keys = [...selectedSessions.value];
  if (!keys.length) return;
  return runMessageManagement(async (uid, isCurrent) => {
    if (!await requestConfirmation({ title: '批量删除会话', message: `确定删除选中的 ${keys.length} 个私信会话？`, confirmText: '删除', danger: true }) || !isCurrent()) return;
    const response = await CoolapkTauriAPI.deleteMessageChats(keys, uid);
    if (!isCurrent()) return;
    const returned: unknown = response?.data;
    const confirmed = new Set<string>(Array.isArray(returned) ? returned.map(String).filter(key => keys.includes(key)) : []);
    if (!confirmed.size) throw new Error('服务端未确认删除会话，请刷新后重试');
    const removed = sessions.value.filter(session => confirmed.has(getBatchSessionKey(session)));
    const revision = ++messageManagementRevision;
    const closeChat = removed.some(session => isSameSession(currentSession.value, session));
    notificationStore.beginNotificationClear();
    notificationStore.markMessagesViewed(removed.reduce((count, session) => count + getSessionUnreadCount(session), 0));
    for (const session of removed) {
      const key = getSessionKey(session);
      removedSessions.set(key, revision);
      evictChatHistoryCacheEntry(key);
      confirmedPins.delete(getPinKey(session));
    }
    sessions.value = sessions.value.filter(session => !confirmed.has(getBatchSessionKey(session)));
    if (closeChat) {
      historyRequestSequence += 1;
      currentSession.value = null;
      mobileChatActive.value = false;
      chatHistory.value = [];
      historyError.value = '';
      loadingHistory.value = false;
      await router.replace({ path: '/messages' });
    }
    if (!isCurrent()) return;
    persistSessionsCache();
    for (const key of confirmed) selectedSessions.value.delete(key);
    if (selectedSessions.value.size === 0) finishSessionSelection();
    showToast(confirmed.size === keys.length ? '会话已删除' : `已删除 ${confirmed.size} 个会话，其余可重试`, confirmed.size === keys.length ? 'success' : 'warning');
    if (sessions.value.length === 0) { sessionsNextPage = 2; void loadSessions(); }
  });
}

function handleDeleteChatMessageContext(event: Event) {
  const { key, id } = (event as CustomEvent<{ key: string; id: string }>).detail ?? {};
  if (!key || key !== getSessionKey(currentSession.value) || currentSession.value?.isNewConversation
    || !chatHistory.value.some(message => getDeletableChatMessageId(message) === id)) return;
  void runMessageManagement(async (uid, isCurrent) => {
    if (!await requestConfirmation({ title: '删除此消息', message: '确定删除这条私信？', confirmText: '删除', danger: true })
      || !isCurrent() || key !== getSessionKey(currentSession.value)) return;
    await CoolapkTauriAPI.deleteChatMessage(key, id, uid);
    if (!isCurrent()) return;
    const deleted = removedChatMessages.get(key) ?? new Set<string>();
    deleted.add(id);
    removedChatMessages.set(key, deleted);
    const active = key === getSessionKey(currentSession.value);
    const history = filterDeletedChatMessages(key, active ? chatHistory.value : (chatHistoryCache.get(key) || []));
    if (active) chatHistory.value = history;
    if (active || chatHistoryCache.has(key)) {
      const pagination = getChatHistoryPagination(key);
      pagination.firstItem = getOldestChatHistoryCursor(history);
      setChatHistoryCache(key, history);
    }
    showToast('消息已删除', 'success');
    void loadSessions();
  });
}

async function deleteSession(detail: { ukey?: string; id?: string; isNew?: boolean }) {
  const session = sessions.value.find((item) => (
    (detail.ukey && String(item.ukey || item.id) === String(detail.ukey))
    || (detail.id && String(item.id) === String(detail.id))
  ));
  if (!session) return;

  const username = getUsername(session);
  const confirmed = await requestConfirmation({
    title: '删除聊天',
    message: `确定删除与“${username}”的聊天吗？删除后将从私信列表移除。`,
    confirmText: '删除',
    danger: true,
  });
  if (!confirmed) return;

  // 删除后立刻递增请求序号：让在途的 selectSession/refreshCurrentChatHistory 响应失效，
  // 避免把已删会话的聊天缓存写回，或对已删会话调用置读（markConversationRead 会校验序号）。
  historyRequestSequence += 1;

  const sessionKey = String(session.ukey || session.id || detail.ukey || '').trim();
  try {
    if (!session.isNewConversation && !detail.isNew) {
      if (!sessionKey) throw new Error('该会话缺少删除标识');
      await CoolapkTauriAPI.deleteMessageChat(sessionKey);
    }

    const index = sessions.value.indexOf(session);
    if (index >= 0) sessions.value.splice(index, 1);
    if (sessionKey) {
      chatHistoryCache.delete(sessionKey);
      chatHistoryPagination.delete(sessionKey);
      chatScrollMap.delete(sessionKey);
    }
    if (currentSession.value === session) {
      currentSession.value = null;
      mobileChatActive.value = false;
      chatHistory.value = [];
      historyError.value = '';
      await router.replace({ path: '/messages' });
    }
    persistSessionsCache();
    showToast('聊天已删除', 'success');
  } catch (err: any) {
    showToast(err?.message || '删除聊天失败，请稍后重试', 'error');
  }
}

async function setSessionPinned(ukey: string) {
  const accountRevision = messageAccountRevision;
  const session = sessions.value.find(item => getPinKey(item) === ukey);
  if (!session || !currentUserUid.value || !authStore.isLoggedIn || !ukey || pinRequests.has(ukey)) return;
  const pinned = !isSessionPinned(session);
  pinRequests.add(ukey);
  try {
    const response = await CoolapkTauriAPI.setMessageChatTop(ukey, pinned);
    if (accountRevision !== messageAccountRevision) return;
    if (response?.code !== 200) throw new Error(response?.message || '更新置顶状态失败');
    confirmedPins.set(ukey, { pinned, revision: ++pinRevision });
    const latest = sessions.value.find(item => getPinKey(item) === ukey);
    if (latest) latest.is_top = Number(pinned);
    if (getPinKey(currentSession.value) === ukey) currentSession.value.is_top = Number(pinned);
    persistSessionsCache();
    showToast(pinned ? '会话已置顶' : '已取消置顶', 'success');
  } catch (error) {
    if (accountRevision === messageAccountRevision) showToast(error instanceof Error ? error.message : String(error), 'error');
  } finally {
    if (accountRevision === messageAccountRevision) pinRequests.delete(ukey);
  }
}

function handlePinMessageContext(event: Event) {
  const key = (event as CustomEvent<{ ukey?: string }>).detail?.ukey;
  if (key) void setSessionPinned(key);
}

function handleDeleteMessageContext(event: Event) {
  const detail = (event as CustomEvent<{ ukey?: string; id?: string; isNew?: boolean }>).detail;
  if (detail) void deleteSession(detail);
}

function handleMessageCountIncrease() {
  if (authStore.isLoggedIn) void loadSessions();
}

watch(
  () => `${getRouteTargetUid()}|${String(route.query.open || '')}`,
  (value, previousValue) => {
    if (!value || value === previousValue) return;
    const [uid, openToken] = value.split('|');
    if (!uid || (!openToken && String(getSessionPartnerUid(currentSession.value)) === uid)) return;
    void openTargetConversation(uid);
  },
);

/**
 * 切号防线：chatHistoryCache / chatHistoryPagination / chatScrollMap 都是
 * 以会话 ukey 为 key 的页面级 Map，不含账号维度；authStore 的全局清理够不到这里。
 * uid 变化时必须清空三份 Map、作废在途聊天记录请求、清掉待发图片与发送态，
 * 并重置当前会话后重新加载会话列表，否则 A 账号的私信数据会呈现给 B 账号。
 */
function resetMessagesPageForAccountSwitch() {
  finishSessionSelection();
  managingMessages.value = false;
  removedSessions.clear();
  removedChatMessages.clear();
  chatHistoryCache.clear();
  chatHistoryPagination.clear();
  chatScrollMap.clear();
  // 递增序号后，isCurrentRequest() 对所有在途聊天记录响应返回 false，直接丢弃。
  historyRequestSequence += 1;
  refreshingHistoryRequests.clear();
  clearPendingImages();
  sending.value = false;
  sendingImage.value = false;
  currentSession.value = null;
  mobileChatActive.value = false;
  chatHistory.value = [];
  loadingHistory.value = false;
  historyError.value = '';
  loadingMoreHistory.value = false;
  historyLoadMoreError.value = '';
  hasMoreHistory.value = true;
  isChatPositionReady.value = false;
  sessionsError.value = '';
}

watch(currentUserUid, (uid, previousUid) => {
  if (uid === previousUid) return;
  messageAccountRevision += 1;
  pinRequests.clear();
  confirmedPins.clear();
  sessions.value = [];
  loadingSessions.value = false;
  loadingMoreSessions.value = false;
  sessionsMoreError.value = '';
  hasMoreSessions.value = false;
  sessionsNextPage = 2;
  resetMessagesPageForAccountSwitch();
  // loadSessions 内部对未登录（清空列表）与已登录（重新拉取）都有对应路径；
  // keep-alive 的 onActivated 行为不受影响，重新激活时仍按原逻辑恢复。
  void loadSessions();
});

onActivated(() => {
  messagePageActive = true;
  bindGlobalListeners();
  if (currentSession.value) void restoreScrollPositionOrBottom(getSessionKey(currentSession.value));
  void loadSessions();
  startMessagePolling();
});

onDeactivated(() => {
  messagePageActive = false;
  chatIndexMode.value = null;
  inboxSearchOpen.value = false;
  clearPendingImages();
  unbindGlobalListeners();
  stopMessagePolling();
  // 离开页面时立即落盘未保存的草稿，避免防抖窗口内的输入丢失。
  void flushPendingDraftSave();
});

// --- 交互事件 ---
const handleKeydown = (e: KeyboardEvent) => {
  if (e.key === 'Backspace' && !inputText.value && pendingImages.value.length > 0) {
    removePendingImage(pendingImages.value.length - 1);
    return;
  }

  if (e.key !== 'Enter') return;
  // 根据设置决定 Enter 是发送还是换行；换行模式使用 Ctrl/Command+Enter 发送。
  const shouldSend = settingsStore.settings.messageEnterBehavior === 'send'
    ? !e.shiftKey
    : e.ctrlKey || e.metaKey;
  if (shouldSend) {
    e.preventDefault();
    if ((inputText.value.trim() || pendingImages.value.length > 0) && !sending.value && !sendingImage.value) {
      sendMessage();
    }
  }
};

function removeFollowTipFromSession(sessionKey: string) {
  if (!sessionKey) return;
  const cachedHistory = chatHistoryCache.get(sessionKey);
  if (cachedHistory) setChatHistoryCache(sessionKey, cachedHistory.filter((item) => !isFollowTipEntity(item)));
  if (getSessionKey(currentSession.value) === sessionKey) {
    chatHistory.value = chatHistory.value.filter((item) => !isFollowTipEntity(item));
    setChatHistoryCache(sessionKey, [...chatHistory.value]);
  }
}

const handleFollowPartner = async () => {
  if (!currentSession.value || followingPartner.value || confirmingFollow.value || !followTipEntity.value) return;
  // 私信接口返回的 messageUid 可能是数字，Tauri 关注命令统一接收字符串 UID。
  const partnerUid = String(getSessionPartnerUid(currentSession.value) || '').trim();
  if (!partnerUid) return;
  const session = currentSession.value;
  const sessionKey = getSessionKey(session);

  confirmingFollow.value = true;
  let confirmed = false;
  try {
    confirmed = await requestConfirmation({
      title: '关注用户',
      message: `是否关注用户『${getUsername(session)}』？关注对方即可让TA与你无限制聊天`,
      confirmText: '确认关注',
    });
  } finally {
    confirmingFollow.value = false;
  }
  if (!confirmed || currentSession.value !== session || !followTipEntity.value) return;

  followingPartner.value = true;
  try {
    // 关注关系统一走 userRelations store：并发去重、乐观更新与失败回滚提示都由 store 负责。
    // 该提示只在未关注时出现，点击语义恒为「关注」，因此当前状态按 false 传入 toggle。
    const followed = await userRelations.toggle(partnerUid, false);
    if (!followed) return;
    // APK 关注成功后只移除当前会话的顶部提示，不改写历史消息，也不查询用户资料。
    removeFollowTipFromSession(sessionKey);
    showToast('关注成功', 'success');
  } finally {
    followingPartner.value = false;
  }
};

const toggleEmojiPicker = () => {
  showEmojiPicker.value = !showEmojiPicker.value;
};

const insertEmoji = (emojiName: string) => {
  addRecent(emojiName);
  const filename = EMOJI_MAP[emojiName];
  const el = editorRef.value;
  const emojiCode = isSystemEmoji(emojiName) ? emojiName : `[${emojiName}]`;
  if (!el) {
    inputText.value += emojiCode;
    showEmojiPicker.value = false;
    return;
  }

  el.focus();
  const sel = window.getSelection();
  const img = isSystemEmoji(emojiName) ? document.createTextNode(emojiName) : createEmojiImg(emojiName, filename);

  if (sel && sel.rangeCount > 0 && el.contains(sel.anchorNode)) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(img);

    const newRange = document.createRange();
    newRange.setStartAfter(img);
    newRange.setEndAfter(img);
    sel.removeAllRanges();
    sel.addRange(newRange);
  } else {
    el.appendChild(img);
  }

  inputText.value = getEditorText(el);
  showEmojiPicker.value = false;
};

const triggerImageSelect = () => {
  showEmojiPicker.value = false;
  if (fileInputRef.value) {
    fileInputRef.value.click();
  }
};

const selectFavoritePicture = (picture: EmojiPicture) => {
  if (sending.value || sendingImage.value) return;
  if (pendingImages.value.some(image => image.url === picture.url)) { showToast('已经添加了', 'info'); return; }
  pendingImages.value.push({ id: `favorite_${picture.id}`, url: picture.url, previewUrl: picture.url });
};

const handleImageSelected = async (e: Event) => {
  const target = e.target as HTMLInputElement;
  const file = target.files && target.files[0];
  if (!file) return;

  try {
    await sendImageFile(file);
  } finally {
    if (target) target.value = '';
  }
};

const sendImageFile = async (file?: File, existingUrl?: string, pendingItem?: PendingImageItem): Promise<boolean> => {
  if (!currentSession.value) {
    alert('请先选择一个会话再发送图片');
    return false;
  }
  const targetUid = getSessionPartnerUid(currentSession.value);
  if (!targetUid) {
    alert('未识别到对方的合法酷安账号 UID');
    return false;
  }
  // owner 快照：上传/发送是两次 await，期间用户可能切换会话；与文本路径一致，
  // 不校验的话乐观气泡、摘要与会话置顶会写到切换后的新会话上。
  const ownerUid = String(currentUserUid.value);
  const ownerSession = currentSession.value;
  const cacheKey = String(ownerSession.ukey || ownerSession.id || '');
  const isOwnerSession = () => (
    currentSession.value === ownerSession
    && String(currentUserUid.value) === ownerUid
    && getConversationKey(currentSession.value) === getConversationKey(ownerSession)
  );

  sendingImage.value = true;
  // picPath 提到 try 外：发送失败但已上传时，catch 里把地址回写待发送项以便重试复用。
  let picPath = existingUrl || '';
  try {
    if (!picPath) {
      if (!file) throw new Error('图片尚未准备好');
      // 本地图片才上传，收藏表情直接使用已有 URL。
      const bytes = new Uint8Array(await file.arrayBuffer());
      const contentType = file.type || 'image/jpeg';
      const ext = contentType.split('/')[1] || 'jpg';
      const fileName = file.name || `image_${Date.now()}.${ext}`;
      const res = await CoolapkTauriAPI.uploadImage(bytes, fileName, contentType, 'message', String(targetUid));
      const uploaded: any = res?.data || res;
      picPath = typeof uploaded === 'string' ? uploaded : (uploaded?.url || uploaded?.data || uploaded?.pic || '');

      // 新上传的私信图片使用 /message/ 相对路径，收藏 URL 保持原样。
      if (picPath && !picPath.startsWith('/')) {
        const idx = String(picPath).indexOf('/message/');
        picPath = idx >= 0 ? String(picPath).slice(idx) : String(picPath);
      }
    }
    if (!picPath) {
      throw new Error('图片上传成功但未获取到图片地址');
    }
    // 上传期间已切换会话：尚未发送，中断并把图片退回待发送状态（catch 里回写已上传地址）。
    if (!isOwnerSession()) {
      throw new Error('会话已切换，图片已退回待发送列表，请在目标会话重新发送');
    }

    // 发送图片私信（返回的真实消息带服务端 id，图片显示依赖真实 id）
    const sendRes = await CoolapkTauriAPI.sendPrivateImage(String(targetUid), picPath);
    const realMsg = sendRes?.data && Array.isArray(sendRes.data) ? sendRes.data[0] : null;

    const nowTimestamp = Math.floor(Date.now() / 1000);
    // 与酷安 API 字段一致：uid=接收者，fromuid=发送者
    const newMsg = {
      ...(realMsg && getChatHistoryItemId(realMsg) ? realMsg : { id: Date.now(), __localPending: true }),
      uid: targetUid,
      fromuid: ownerUid,
      message_pic: picPath,
      dateline: realMsg?.dateline || nowTimestamp
    };

    if (isOwnerSession()) {
      // 乐观更新当前会话 UI；与文本路径一致先排序再合并，避免本地时钟偏差导致乱序。
      chatHistory.value = sortChatHistory(mergeChatHistory(chatHistory.value, [newMsg]));
    } else {
      // 发送期间切换了会话：消息已发出，不能写新会话视图，只更新原会话的缓存。
      const cached = cacheKey ? chatHistoryCache.get(cacheKey) : null;
      if (cached) setChatHistoryCache(cacheKey, sortChatHistory(mergeChatHistory(cached, [newMsg])));
    }

    // 同步写入缓存
    if (cacheKey && isOwnerSession()) {
      setChatHistoryCache(cacheKey, [...chatHistory.value]);
    }

    // 更新左侧列表摘要与时间（始终写原会话快照，避免写错切换后的会话）。
    // 发送不是阅读：不动会话未读态与全局私信角标，服务端未置读的未读数
    // 交由下一次快照 reconcile，避免角标被永久压低。
    ownerSession.message = '[图片]';
    ownerSession.lastMessage = '[图片]';
    ownerSession.summary = '[图片]';
    ownerSession.last_message = '[图片]';
    ownerSession.dateline = nowTimestamp;
    ownerSession.lastupdate = nowTimestamp;

    // 将原会话置顶
    const idx = sessions.value.findIndex(s => s === ownerSession || (s.ukey && s.ukey === ownerSession.ukey) || s.id === ownerSession.id);
    if (idx > 0) {
      const [s] = sessions.value.splice(idx, 1);
      sessions.value.unshift(s);
    }

    if (cacheKey) {
      chatScrollMap.delete(cacheKey);
    }
    if (isOwnerSession()) scrollToBottom();
    return true;
  } catch (err: any) {
    // 发送失败但图片已上传：把已上传地址回写待发送项，重试时直接复用，不必重新上传。
    if (picPath && !existingUrl) {
      if (pendingItem) {
        if (!pendingItem.url) pendingItem.url = picPath;
      } else if (file) {
        pendingImages.value.push({
          id: `requeued_${Date.now()}`,
          file,
          url: picPath,
          previewUrl: URL.createObjectURL(file)
        });
      }
    }
    console.error('发送图片失败', err);
    const errMsg = typeof err === 'string'
      ? err
      : (err?.message || JSON.stringify(err) || '图片发送失败，请确认网络与账号权限状态');
    showToast(errMsg, 'error');
    return false;
  } finally {
    sendingImage.value = false;
  }
};

const appStore = useAppStore();

const openMessageImage = (msg: any, event?: MouseEvent) => {
  const url = getPicUrl(msg);
  if (!url) return;
  const sourceEl = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  captureImageViewerAnchor(sourceEl, url);
  appStore.openImageViewer([url], 0);
};

const sendTextMessage = async (text: string): Promise<boolean> => {
  if (!currentSession.value) return false;
  // 发送期间用户可能切到另一个会话：先快照 owner 会话与账号，写回前逐一校验，
  // 保证乐观气泡、摘要/置顶、草稿清除都只作用于发起发送的原会话。
  const ownerSession = currentSession.value;
  const ownerUid = String(currentUserUid.value);
  const targetUid = getSessionPartnerUid(ownerSession);
  if (!targetUid) {
    throw new Error('未识别到对方的合法酷安账号 UID');
  }
  const cacheKey = String(ownerSession.ukey || ownerSession.id || '');
  const isOwnerSession = () => (
    currentSession.value === ownerSession
    && String(currentUserUid.value) === ownerUid
    && getConversationKey(currentSession.value) === getConversationKey(ownerSession)
  );

  // 调用后台原生 API 发送
  const sendRes = await CoolapkTauriAPI.sendPrivateMessage(String(targetUid), text);
  const realMsg = Array.isArray(sendRes?.data) ? sendRes.data[0] : null;

  // 乐观更新 UI（与酷安 API 字段一致：uid=接收者，fromuid=发送者）
  const nowTimestamp = Math.floor(Date.now() / 1000);
  const newMsg = {
    ...(realMsg && getChatHistoryItemId(realMsg) ? realMsg : { id: Date.now(), __localPending: true }),
    uid: targetUid,
    fromuid: ownerUid,
    message: text,
    dateline: realMsg?.dateline || nowTimestamp
  };

  if (isOwnerSession()) {
    chatHistory.value = mergeChatHistory(chatHistory.value, [newMsg]);
    // 同步写入缓存
    if (cacheKey) setChatHistoryCache(cacheKey, [...chatHistory.value]);
  } else {
    // 发送期间已切换会话：消息已发出，不能写新会话视图，只更新原会话的缓存。
    const cached = cacheKey ? chatHistoryCache.get(cacheKey) : null;
    if (cached) setChatHistoryCache(cacheKey, sortChatHistory(mergeChatHistory(cached, [newMsg])));
  }

  // 更新左侧列表的摘要和时间（始终写原会话快照，避免写错切换后的会话）。
  // 发送不是阅读：不动会话未读态与全局私信角标，服务端未置读的未读数
  // 交由下一次快照 reconcile，避免角标被永久压低。
  ownerSession.message = text;
  ownerSession.lastMessage = text;
  ownerSession.summary = text;
  ownerSession.last_message = text;
  ownerSession.dateline = nowTimestamp;
  ownerSession.lastupdate = nowTimestamp;

  // 将原会话置顶
  const idx = sessions.value.findIndex(s => s === ownerSession || (s.ukey && s.ukey === ownerSession.ukey) || s.id === ownerSession.id);
  if (idx > 0) {
    const [s] = sessions.value.splice(idx, 1);
    sessions.value.unshift(s);
  }

  if (cacheKey) {
    chatScrollMap.delete(cacheKey);
  }
  // 消息已发出，原会话的草稿必须清除（即使当前视图已是别的会话）。
  await clearMessageDraft(ownerUid, getConversationKey(ownerSession));
  if (isOwnerSession()) {
    inputText.value = '';
    if (editorRef.value) editorRef.value.innerHTML = '';
    draftSaved.value = false;
    draftSaving.value = false;
    scrollToBottom();
  }
  return true;
};

const sendMessage = async () => {
  if (sending.value || sendingImage.value) return;
  await extractStrayImagesFromEditor();
  const text = inputText.value.trim();
  if (!text && pendingImages.value.length === 0) return;
  if (!currentSession.value) return;

  sending.value = true;
  try {
    const owner = `${currentUserUid.value}:${getConversationKey()}`;
    // 1. 发送待发送列表中的所有图片
    while (pendingImages.value.length > 0) {
      const item = pendingImages.value[0];
      // 传入待发送项：发送失败但已上传时，可直接把 picPath 回写到该项供重试复用。
      const success = await sendImageFile(item.file, item.url, item);
      if (success) {
        removePendingImage(0, true);
      } else {
        return;
      }
    }

    // 2. 发送文本消息
    if (text) {
      if (`${currentUserUid.value}:${getConversationKey()}` !== owner) throw new Error('会话或账号已切换，请在目标会话重试');
      await sendTextMessage(text);
    } else if (editorRef.value) {
      inputText.value = '';
      editorRef.value.innerHTML = '';
    }
  } catch (err: any) {
    console.error('发送消息失败', err);
    const errMsg = typeof err === 'string'
      ? err
      : (err?.message || JSON.stringify(err) || '消息发送失败，请确认网络与账号权限状态');
    showToast(errMsg, 'error');
  } finally {
    sending.value = false;
  }
};

watch([() => getConversationKey(), () => currentUserUid.value], () => {
  chatIndexMode.value = null;
  chatIndexTarget.value = '';
});

// 草稿列表与搜索条件随账号隔离，发送清空草稿后重新计算筛选结果。
watch(currentUserUid, () => {
  inboxQuery.value = '';
  inboxFilter.value = 'all';
  inboxDraftKeys.value = new Set();
  inboxSearchOpen.value = false;
  inboxMessageQuery.value = '';
});
watch([currentUserUid, inboxFilter, draftSaved, draftSaving], async ([uid, filter], _, onCleanup) => {
  if (!uid || filter !== 'drafts') return;
  let current = true;
  onCleanup(() => { current = false; });
  const keys = await listMessageDraftKeys(uid);
  if (current) inboxDraftKeys.value = keys;
});

// --- 生命周期 ---
function bindGlobalListeners() {
  window.addEventListener('coolapk-context-delete-message', handleDeleteMessageContext);
  window.addEventListener('coolapk-context-delete-chat-message', handleDeleteChatMessageContext);
  window.addEventListener('coolapk-context-pin-message', handlePinMessageContext);
  window.addEventListener('keydown', handleGlobalKeydown);
  window.addEventListener('click', handleClickOutside);
  window.addEventListener('coolapk-message-count-increased', handleMessageCountIncrease);
}

function unbindGlobalListeners() {
  window.removeEventListener('coolapk-context-delete-message', handleDeleteMessageContext);
  window.removeEventListener('coolapk-context-delete-chat-message', handleDeleteChatMessageContext);
  window.removeEventListener('coolapk-context-pin-message', handlePinMessageContext);
  window.removeEventListener('keydown', handleGlobalKeydown);
  window.removeEventListener('click', handleClickOutside);
  window.removeEventListener('coolapk-message-count-increased', handleMessageCountIncrease);
}

onMounted(() => {
  restoreSessionsCache();
});

onUnmounted(() => {
  messagePageActive = false;
  clearPendingImages();
  unbindGlobalListeners();
  if (isDraggingSidebar) stopResizeSidebar();
  if (isDraggingInput) stopResizeInput();
  stopMessagePolling();
  void flushPendingDraftSave();
});

// 下拉仅刷新当前栏目，不切换筛选、路由或页面实例。
async function refreshMobilePage() { await loadSessions(); }
</script>

<style scoped>
.messages-page {
  display: flex;
  width: 100%;
  height: 100%; /* 占满整个可用区域 */
  background: var(--surface);
  border-radius: var(--radius-card);
  overflow: hidden;
  box-shadow: 0 2px 12px rgba(0, 0, 0, 0.05);
}

/* 左侧侧边栏 */
.messages-sidebar {
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--border-light);
  background: var(--surface);
  flex-shrink: 0;
  min-width: 220px;
  max-width: 500px;
}

.sidebar-resizer {
  width: 6px;
  margin-left: -3px;
  margin-right: -3px;
  cursor: col-resize;
  z-index: 10;
  transition: background-color var(--duration-fast);
  background: transparent;
  flex-shrink: 0;
}

.sidebar-resizer:hover,
.sidebar-resizer:active {
  background-color: var(--brand-primary);
  opacity: 0.6;
}

.sidebar-header {
  padding: var(--space-4);
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid var(--border-light);
  background: var(--surface);
  z-index: 1;
}

.sidebar-header h2 {
  font-size: var(--font-size-title-md);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  margin: 0;
}

.session-actions {
  display: flex;
  align-items: center;
  gap: 4px;
}

.session-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: var(--radius-control);
  background: transparent;
  color: var(--text-secondary);
  font-size: 14px;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.session-icon-btn:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.session-icon-btn.session-manage-btn:hover:not(:disabled) {
  background: rgba(240, 68, 68, 0.1);
  color: var(--danger);
}

.session-icon-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.session-done-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--background);
  color: var(--text-primary);
  font-size: 12.5px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default);
}

.session-done-btn:hover:not(:disabled) {
  background: var(--surface-hover);
  border-color: var(--text-tertiary);
}

.session-done-btn:disabled {
  opacity: 0.5;
  cursor: default;
}

.session-batch-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px var(--space-4);
  background: var(--background);
  border-bottom: 1px solid var(--border-light);
}

.session-select-all {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 6px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: var(--font-weight-medium);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}

.session-select-all:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--text-primary);
}

.session-select-all.is-all,
.session-select-all.is-all i {
  color: var(--brand-primary);
}

.session-select-all i {
  font-size: 14px;
}

.session-select-all:disabled {
  opacity: 0.45;
  cursor: default;
}

.session-delete-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--radius-pill);
  background: var(--danger);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: var(--font-weight-semibold);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: opacity var(--duration-fast) var(--ease-default), filter var(--duration-fast) var(--ease-default);
}

.session-delete-action i {
  font-size: 11.5px;
}

.session-delete-action:hover:not(:disabled) {
  filter: brightness(0.92);
}

.session-delete-action:disabled {
  background: var(--background-secondary);
  color: var(--text-disabled);
  border: 1px solid var(--border-light);
  cursor: default;
}

.session-select {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  flex: none;
  width: 18px;
  height: 18px;
  margin: 0;
  border: 1.5px solid var(--border);
  border-radius: 5px;
  background: var(--surface);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default);
}

.session-select:hover:not(:disabled) {
  border-color: var(--brand-primary);
}

.session-select:checked {
  background: var(--brand-primary);
  border-color: var(--brand-primary);
}

.session-select:checked::after {
  content: '';
  position: absolute;
  left: 5px;
  top: 2px;
  width: 5px;
  height: 9px;
  border: solid #ffffff;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}

.session-select:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

.session-select:disabled {
  opacity: 0.45;
  cursor: default;
}

.session-item.is-selected {
  background: var(--brand-soft);
}

@media (pointer: coarse) {
  .session-icon-btn {
    width: 40px;
    height: 40px;
  }

  .session-done-btn,
  .session-select-all,
  .session-delete-action {
    min-height: 36px;
  }
}

.inbox-filters {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-light);
}
.inbox-search-box {
  position: relative;
  display: flex;
  align-items: center;
}
.inbox-search-icon {
  position: absolute;
  left: 10px;
  color: var(--text-tertiary);
  font-size: 12px;
  pointer-events: none;
}
.inbox-search-box input {
  width: 100%;
  height: 32px;
  box-sizing: border-box;
  padding: 0 26px 0 29px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-primary);
  background: var(--background-secondary);
  font-size: 12.5px;
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}
.inbox-search-box input::placeholder {
  color: var(--text-tertiary);
}
.inbox-search-box input::-webkit-search-cancel-button {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}
.inbox-search-box input:focus {
  border-color: var(--brand-primary);
  background: var(--surface);
  box-shadow: 0 0 0 2px var(--brand-soft, rgba(15, 157, 88, 0.12));
}
.inbox-search-clear {
  position: absolute;
  right: 5px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 11px;
  cursor: pointer;
}
.inbox-search-clear:hover {
  background: var(--surface-hover);
  color: var(--text-primary);
}
.inbox-filter-options {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  border-radius: 8px;
  background: var(--background-secondary);
}
.inbox-filter-options button {
  height: 28px;
  min-width: 0;
  padding: 0 4px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}
.inbox-filter-options button:hover {
  color: var(--text-primary);
}
.inbox-filter-options button[aria-pressed="true"] {
  background: var(--surface);
  color: var(--brand-primary);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
}
@media (pointer: coarse) {
  .inbox-search-box input { height: 38px; font-size: 13.5px; }
  .inbox-filter-options button { height: 34px; font-size: 13px; }
}

.session-list {
  flex: 1;
  overflow-y: auto;
}

.session-pagination-status,
.session-pagination-action {
  display: block;
  width: 100%;
  padding: 12px;
  color: var(--text-secondary);
  text-align: center;
}

.session-pagination-action {
  border: 0;
  background: transparent;
  cursor: pointer;
}

.session-list-status .main-header h3 {
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin: 0;
}

.header-partner-info {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--radius-md);
  transition: all var(--duration-fast);
}

.header-partner-info:hover {
  background: var(--surface-hover);
}

.header-avatar {
  flex-shrink: 0;
}

.header-link-icon {
  font-size: 11px;
  color: var(--text-tertiary);
  opacity: 0.6;
  transition: transform var(--duration-fast);
}

.header-partner-info:hover .header-link-icon {
  opacity: 1;
  transform: translateX(2px);
  color: var(--brand-primary);
}

.session-list-status {
  flex: 1;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: var(--space-4);
}

/* 左侧会话未登录引导状态卡片 */
.not-login-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: var(--space-6) var(--space-4);
  gap: 10px;
  animation: notLoginPop 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.not-login-icon-box {
  width: 54px;
  height: 54px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft, rgba(16, 185, 129, 0.12));
  color: var(--brand-primary, #10b981);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 22px;
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.15);
  margin-bottom: 4px;
}

.not-login-title {
  font-size: var(--font-size-title-sm, 15px);
  font-weight: var(--font-weight-semibold, 600);
  color: var(--text-primary);
  margin: 0;
}

.not-login-desc {
  font-size: var(--font-size-caption, 12px);
  color: var(--text-tertiary);
  margin: 0;
  line-height: 1.5;
  max-width: 200px;
}

.not-login-btn {
  margin-top: 6px;
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.25);
  transition: all 0.2s ease;
}

.not-login-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 6px 16px rgba(16, 185, 129, 0.35);
}

/* 右侧主聊天区未登录大卡片 */
.not-login-main-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  padding: 40px 24px;
  gap: 12px;
  animation: notLoginPop 0.35s cubic-bezier(0.16, 1, 0.3, 1);
}

.not-login-main-icon {
  width: 72px;
  height: 72px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft, rgba(16, 185, 129, 0.12));
  color: var(--brand-primary, #10b981);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 30px;
  box-shadow: 0 6px 20px rgba(16, 185, 129, 0.2);
  margin-bottom: 6px;
}

.not-login-main-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--text-primary);
  margin: 0;
}

.not-login-main-desc {
  font-size: 14px;
  color: var(--text-secondary);
  margin: 0 0 8px 0;
}

@keyframes notLoginPop {
  from {
    opacity: 0;
    transform: translateY(10px) scale(0.96);
  }
  to {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.session-item {
  display: flex;
  align-items: center;
  padding: var(--space-3) var(--space-4);
  gap: var(--space-3);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default);
  border-bottom: 1px solid transparent;
}

.session-item:hover {
  background: var(--surface-hover);
}

.session-item {
  display: flex;
  align-items: center;
  padding: var(--space-3) var(--space-4);
  gap: var(--space-3);
  cursor: pointer;
  transition: background-color 0.2s ease, transform 0.15s ease;
  border-bottom: 1px solid transparent;
  position: relative;
}

.session-item:hover {
  background: var(--surface-hover);
}

.session-item:hover .app-avatar {
  transform: scale(1.05);
  transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.session-item.active {
  background: var(--brand-soft);
}

.session-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: var(--space-1);
}

.inbox-message-result {
  display: flex;
  flex-direction: column;
  gap: 5px;
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 10px;
  padding: 10px 12px;
  text-align: left;
  color: var(--text-primary);
  background: var(--background-secondary);
  font-size: 13px;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default);
}
.inbox-message-result:hover,
.inbox-message-result:focus-visible {
  background: var(--surface-hover);
  border-color: var(--brand-primary);
}
.inbox-message-result-header {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: space-between;
}
.inbox-message-result-header strong {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.inbox-message-result time {
  flex-shrink: 0;
  color: var(--text-tertiary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.inbox-message-preview {
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.chat-index-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: auto;
  flex-shrink: 0;
}
.chat-index-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 14px;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.chat-index-actions button:hover {
  background: var(--surface-hover);
  color: var(--brand-primary);
}
.chat-index-search-box {
  position: relative;
  display: flex;
  align-items: center;
}
.chat-index-search-icon {
  position: absolute;
  left: 12px;
  color: var(--text-tertiary);
  font-size: 13.5px;
  pointer-events: none;
}
.chat-index-search {
  width: 100%;
  height: 38px;
  box-sizing: border-box;
  padding: 0 12px 0 34px;
  border: 1px solid var(--border);
  border-radius: 10px;
  color: var(--text-primary);
  background: var(--background-secondary);
  font-size: 14px;
  outline: none;
  transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}
.chat-index-search::placeholder {
  color: var(--text-tertiary);
}
.chat-index-search:focus {
  border-color: var(--brand-primary);
  background: var(--surface);
  box-shadow: 0 0 0 3px var(--brand-soft, rgba(15, 157, 88, 0.12));
}
.chat-index-tabs {
  display: flex;
  gap: 4px;
  padding: 4px;
  border-radius: 10px;
  background: var(--background-secondary);
}
.chat-index-tabs button {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.chat-index-tabs button:hover {
  color: var(--text-primary);
}
.chat-index-tabs button[aria-pressed="true"] {
  background: var(--surface);
  color: var(--brand-primary);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}
.chat-index-tab-count {
  padding: 0 6px;
  border-radius: 999px;
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.5;
}
.chat-index-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 32px 16px;
  text-align: center;
  color: var(--text-secondary);
}
.chat-index-empty i {
  font-size: 26px;
  color: var(--text-tertiary);
  margin-bottom: 4px;
}
.chat-index-empty p {
  margin: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--text-primary);
}
.chat-index-empty span {
  font-size: 12.5px;
  color: var(--text-tertiary);
}
.chat-index-results {
  max-height: 420px;
  max-height: min(62vh, 450px);
  max-height: min(62dvh, 450px);
  overflow: auto;
  display: grid;
  gap: 8px;
  margin-top: 12px;
}
.chat-index-gallery {
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 10px;
}
.chat-index-result {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 10px;
  background: var(--surface);
}
.chat-index-gallery .chat-index-result {
  padding: 6px;
  gap: 6px;
}
.chat-index-result button {
  background: transparent;
  color: var(--text-primary);
  border: 0;
  cursor: pointer;
}
.chat-index-thumb-btn {
  display: block;
  width: 100%;
  height: 104px;
  overflow: hidden;
  padding: 0;
  border-radius: 8px;
}
@supports (aspect-ratio: 1) {
  .chat-index-thumb-btn {
    height: auto;
    aspect-ratio: 1;
  }
}
.chat-index-links-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.chat-index-link {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  width: 100%;
  text-align: left;
  padding: 4px 6px;
  border-radius: 6px;
  color: var(--brand-primary) !important;
  font-size: 13px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.chat-index-link:hover {
  background: var(--brand-soft, rgba(15, 157, 88, 0.08));
}
.chat-index-link i {
  margin-top: 3px;
  font-size: 11px;
  flex-shrink: 0;
}
.chat-index-snippet {
  display: block;
  width: 100%;
  text-align: left;
  padding: 0;
  font-size: 13.5px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.chat-index-snippet:hover {
  color: var(--brand-primary);
}
.chat-index-result-footer {
  display: flex;
  justify-content: flex-end;
}
.chat-index-gallery .chat-index-result-footer {
  justify-content: center;
}
.chat-index-result .chat-index-location {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--background-secondary);
  color: var(--text-secondary);
  font-size: 11.5px;
  line-height: 1.4;
  transition: background var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
.chat-index-result .chat-index-location:hover {
  background: var(--brand-soft, rgba(15, 157, 88, 0.12));
  color: var(--brand-primary);
}
.chat-index-error {
  margin: 10px 0 0;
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
.chat-index-error i {
  margin-top: 2px;
  flex-shrink: 0;
}
.is-chat-index-target {
  outline: 2px solid var(--brand-primary);
  outline-offset: 4px;
  border-radius: 10px;
  box-shadow: 0 0 0 5px var(--brand-soft, rgba(15, 157, 88, 0.14));
}

.session-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}

.session-header .username {
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.session-item.pinned:not(.active) {
  background: var(--surface-hover);
}

.session-item.pinned:not(.active):hover {
  background: var(--surface-active);
}

.session-pin {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  border-radius: var(--radius-xs);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 10px;
}

.session-header .time {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  flex-shrink: 0;
  white-space: nowrap;
}

.session-unread-badge {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 9px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;
  background: #ef4444;
  font-size: 11px;
  font-weight: var(--font-weight-bold);
  line-height: 18px;
  box-sizing: border-box;
  flex-shrink: 0;
  margin-left: 2px;
  animation: badgePopIn 0.25s cubic-bezier(0.34, 1.56, 0.64, 1);
}

@keyframes badgePopIn {
  from {
    transform: scale(0.6);
    opacity: 0;
  }
  to {
    transform: scale(1);
    opacity: 1;
  }
}

.session-item.unread .session-header .username {
  font-weight: var(--font-weight-bold);
}

.last-message {
  font-size: var(--font-size-sub);
  color: var(--text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  display: flex;
  align-items: center;
  gap: 2px;
}

.last-message :deep(.coolapk-emoji),
.last-message :deep(img.coolapk-emoji) {
  width: 15px !important;
  height: 15px !important;
  max-width: 15px !important;
  max-height: 15px !important;
  min-width: 15px !important;
  min-height: 15px !important;
  vertical-align: middle !important;
  display: inline-block !important;
  margin: 0 1px !important;
}

/* 右侧主聊天区 */
.messages-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  background: var(--background);
  min-width: 0;
  position: relative;
}

.messages-main.empty-main {
  justify-content: center;
  align-items: center;
  background: var(--surface);
}

.main-header {
  padding: var(--space-4);
  background: var(--surface);
  border-bottom: 1px solid var(--border-light);
  display: flex;
  align-items: center;
  z-index: 1;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
}

.main-header h3 {
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  margin: 0;
}

.chat-area {
  flex: 1;
  overflow-y: auto;
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  position: relative;
  opacity: 0;
  transition: opacity 0.12s ease-out;
}

.chat-area.is-ready {
  opacity: 1;
}

.chat-status {
  display: flex;
  justify-content: center;
  padding: var(--space-4);
}

.chat-pagination-status,
.chat-pagination-error {
  position: absolute;
  top: 8px;
  left: 50%;
  z-index: 2;
  transform: translateX(-50%);
  padding: 4px 12px;
  border: 0;
  border-radius: var(--radius-pill);
  background: var(--surface-hover);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.chat-pagination-error {
  cursor: pointer;
  color: var(--brand-primary);
}

.system-notice-item {
  display: flex;
  justify-content: center;
  margin: var(--space-2) 0;
  width: 100%;
}

.system-notice-badge {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 6px 14px;
  border-radius: var(--radius-pill);
  background: var(--background-secondary, rgba(0, 0, 0, 0.04));
  color: var(--text-tertiary);
  font-size: 12px;
  line-height: 1.4;
  text-align: center;
  max-width: 85%;
  transition: all 0.2s ease;
}

.system-notice-badge.is-warning {
  background: rgba(234, 179, 8, 0.12);
  color: #b45309;
  border: 1px solid rgba(234, 179, 8, 0.25);
}

.system-notice-badge .warning-icon {
  color: #d97706;
  font-size: 13px;
  flex-shrink: 0;
}

.message-item {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  max-width: 75%;
  animation: msgBubblePopIn 0.22s cubic-bezier(0.16, 1, 0.3, 1) backwards;
}

@keyframes msgBubblePopIn {
  0% {
    opacity: 0;
    transform: translateY(8px) scale(0.97);
  }
  100% {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
}

.message-item.is-self {
  align-self: flex-end;
  justify-content: flex-end;
}

.msg-avatar {
  flex-shrink: 0;
  margin-top: 2px;
}

.msg-avatar.clickable-avatar {
  cursor: pointer;
  transition: transform 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
}

.msg-avatar.clickable-avatar:hover {
  transform: scale(1.08);
}

.header-partner-info.clickable-header {
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--radius-md);
  transition: all var(--duration-fast);
}

.header-partner-info.clickable-header:hover {
  background: var(--surface-hover);
}

.header-partner-info.clickable-header:hover .header-username {
  color: var(--brand-primary);
}

.header-partner-info.clickable-header:hover .header-link-icon {
  opacity: 1;
  transform: translateX(3px);
  color: var(--brand-primary);
}

.message-content {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: var(--space-1);
}

.message-item.is-self .message-content {
  align-items: flex-end;
}

.bubble-wrapper {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
}

.bubble {
  position: relative;
  min-width: 0;
  max-width: 100%;
  box-sizing: border-box;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  font-size: var(--font-size-body);
  line-height: 1.5;
  word-break: break-word;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
  display: inline-block;
  transition: box-shadow 0.2s ease;
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}

.bubble:hover {
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
}

.msg-text {
  user-select: text;
  -webkit-user-select: text;
  cursor: text;
}

.bubble :deep(*) {
  user-select: text;
  -webkit-user-select: text;
}

/* 对方消息气泡（左侧，白色/Surface背景 + 左小尖角引出） */
.message-item:not(.is-self) .bubble {
  border-top-left-radius: 2px;
}

.message-item:not(.is-self) .bubble::before {
  content: '';
  position: absolute;
  top: 10px;
  left: -6px;
  width: 0;
  height: 0;
  border-top: 5px solid transparent;
  border-bottom: 5px solid transparent;
  border-right: 7px solid var(--surface);
}

/* 自己消息气泡（右侧，品牌绿背景 + 右小尖角引出） */
.message-item.is-self .bubble {
  background: var(--brand-primary);
  color: #ffffff;
  border-top-right-radius: 2px;
}

.message-item.is-self .bubble::before {
  content: '';
  position: absolute;
  top: 10px;
  right: -6px;
  width: 0;
  height: 0;
  border-top: 5px solid transparent;
  border-bottom: 5px solid transparent;
  border-left: 7px solid var(--brand-primary);
}

/* 富文本、超链接与表情图片全局样式 */
.bubble :deep(a) {
  color: var(--brand-primary);
  text-decoration: underline;
  word-break: break-all;
  cursor: pointer;
}

.message-item.is-self .bubble :deep(a) {
  color: #ffffff !important;
  font-weight: bold;
  text-decoration: underline;
  cursor: pointer;
}

.bubble :deep(.coolapk-emoji) {
  width: 22px;
  height: 22px;
  vertical-align: -5px;
  display: inline-block;
  margin: 0 1px;
  user-select: none;
  -webkit-user-select: none;
}

.msg-pic-only-card {
  max-width: min(320px, 100%);
  box-sizing: border-box;
  max-height: 480px;
  border-radius: var(--radius-card, 10px);
  overflow: hidden;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  border: 1px solid var(--border-light);
  background: transparent;
  display: inline-block;
  cursor: pointer;
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.msg-pic-only-card:hover {
  transform: scale(1.02);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.12);
}

.msg-pic-only-card :deep(.msg-pure-img) {
  min-width: 0;
  max-width: 100%;
  max-height: 480px;
  width: auto;
  height: auto;
  display: flex;
  background: transparent;
}

.msg-pic-only-card :deep(.msg-pure-img img) {
  min-width: 0;
  max-width: 100%;
  max-height: 480px;
  width: auto;
  height: auto;
  object-fit: contain;
  border-radius: var(--radius-card, 10px);
  display: block;
}

.bubble :deep(.msg-pic-container) {
  max-width: min(320px, 100%);
  max-height: 380px;
  border-radius: var(--radius-sm);
  overflow: hidden;
  margin-bottom: var(--space-1);
  background: transparent;
}

.bubble :deep(.msg-img) {
  min-width: 0;
  max-width: 100%;
  max-height: 380px;
  width: auto;
  height: auto;
  background: transparent;
  display: flex;
}

.bubble :deep(.msg-img img) {
  min-width: 0;
  max-width: 100%;
  max-height: 380px;
  width: auto;
  height: auto;
  object-fit: contain;
  border-radius: var(--radius-sm);
  display: block;
  cursor: pointer;
  transition: transform 0.2s ease;
}

.bubble :deep(.msg-img img:hover) {
  transform: scale(1.03);
}

.msg-time {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  margin-top: 2px;
}

.input-area {
  background: var(--surface);
  border-top: 1px solid var(--border-light);
  padding: var(--space-3) var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  position: relative;
  box-sizing: border-box;
  /* 输入区不参与聊天列表的压缩，列表通过自身滚动让出空间。 */
  flex-shrink: 0;
  min-height: 160px;
  transition: box-shadow 0.25s ease, padding 0.25s ease;
}

/* 粘贴图片后为预览额外留出一行，移除后恢复用户原来的输入区高度。 */
.input-area.has-pending-images { min-height: 240px; }

.input-area.is-fullscreen {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  height: 100% !important;
  z-index: 100;
  padding: var(--space-4);
  border-top: none;
  background: var(--surface);
  box-shadow: 0 0 24px rgba(0, 0, 0, 0.12);
  animation: fullscreenExpand 0.25s cubic-bezier(0.16, 1, 0.3, 1);
}

@keyframes fullscreenExpand {
  from {
    opacity: 0.92;
    transform: scaleY(0.97);
    transform-origin: bottom;
  }
  to {
    opacity: 1;
    transform: scaleY(1);
  }
}

.input-resizer {
  /* 指针拖动同时支持鼠标与触屏，避免触屏手势变成页面滚动。 */
  touch-action: none;
  position: absolute;
  top: -4px;
  left: 0;
  right: 0;
  height: 8px;
  cursor: row-resize;
  z-index: 20;
  display: flex;
  justify-content: center;
  align-items: center;
}

.input-resizer .resizer-handle-bar {
  width: 36px;
  height: 3px;
  border-radius: 2px;
  background: var(--border);
  opacity: 0.6;
  transition: all var(--duration-fast);
}

.input-resizer:hover .resizer-handle-bar,
.input-resizer:active .resizer-handle-bar {
  background: var(--brand-primary);
  width: 52px;
  opacity: 1;
}

.input-toolbar {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  position: relative;
}

.toolbar-left,
.toolbar-right {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.toolbar-btn {
  background: transparent;
  border: none;
  font-size: 16px;
  color: var(--text-secondary);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--radius-xs);
  transition: all var(--duration-fast);
}

.toolbar-btn:hover,
.toolbar-btn.is-active {
  color: var(--brand-primary);
  background: var(--surface-hover);
}

.toolbar-btn:active {
  transform: scale(0.92);
}

.fullscreen-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--text-secondary);
  border-radius: var(--radius-pill);
  padding: 3px 10px;
  transition: all 0.2s ease;
}

.fullscreen-btn.is-active {
  color: var(--brand-primary);
  background: var(--brand-soft);
  font-weight: var(--font-weight-medium);
}

.fullscreen-btn:active {
  transform: scale(0.94);
}

.fullscreen-tip-text {
  font-size: 12px;
}

.emoji-picker-container {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.emoji-picker-popover {
  position: absolute;
  bottom: 36px;
  left: 0;
  width: min(360px, calc(100vw - 32px));
  background: var(--surface);
  border: 1px solid var(--border-light);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.14);
  border-radius: var(--radius-card);
  z-index: 100;
  display: block;
  overflow: hidden;
  padding: 0;
  animation: emojiSpringPop 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
  transform-origin: bottom left;
}

@keyframes emojiSpringPop {
  0% {
    opacity: 0;
    transform: scale(0.9) translateY(8px);
  }
  70% {
    opacity: 1;
    transform: scale(1.02) translateY(-2px);
  }
  100% {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}

.emoji-section-title {
  font-size: 0.75rem;
  color: var(--text-tertiary);
  padding: 4px 4px 6px 4px;
  user-select: none;
  font-weight: 500;
  line-height: 1;
}

.emoji-section-title:not(:first-child) {
  margin-top: 8px;
}

.emoji-grid-recent {
  margin-bottom: 2px;
}

.emoji-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  gap: 4px;
}

.emoji-item-btn {
  background: transparent;
  border: none;
  padding: 4px;
  border-radius: var(--radius-xs);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.15s cubic-bezier(0.34, 1.56, 0.64, 1), background-color 0.15s ease;
}

.emoji-item-btn:hover {
  background: var(--surface-hover);
  transform: scale(1.28);
  z-index: 10;
}

.emoji-item-btn:active {
  transform: scale(1.05);
}

.emoji-item-btn img {
  width: 24px;
  height: 24px;
}

.follow-action-btn {
  margin-left: var(--space-2);
  background: var(--brand-primary);
  color: #ffffff;
  border: none;
  padding: 2px 10px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: all 0.2s ease;
}

.follow-action-btn:hover {
  opacity: 0.92;
  transform: scale(1.02);
}

.follow-action-btn:disabled {
  cursor: wait;
  opacity: 0.7;
}

.follow-action-btn:disabled:hover {
  transform: none;
}

.pending-images-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  overflow-x: auto;
  flex-shrink: 0;
}

.pending-image-card {
  position: relative;
  width: 64px;
  height: 64px;
  border-radius: var(--radius-sm, 8px);
  overflow: hidden;
  border: 1px solid var(--border-light);
  background: var(--surface-hover);
  flex-shrink: 0;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
}

.pending-image-thumb {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.pending-image-remove-btn {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.65);
  color: #ffffff;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  transition: all 0.15s ease;
  padding: 0;
}

.pending-image-remove-btn:hover {
  background: rgba(239, 68, 68, 0.9);
  transform: scale(1.1);
}

.message-rich-editor {
  width: 100%;
  /* 正文只占剩余空间并独立滚动，不能把发送按钮挤出固定高度的输入区。 */
  flex: 1 1 0;
  min-height: 0;
  border: none;
  background: transparent;
  font-family: inherit;
  font-size: var(--font-size-body);
  color: var(--text-primary);
  outline: none;
  line-height: 1.6;
  padding: 0;
  box-sizing: border-box;
  overflow-y: auto;
  word-break: break-word;
  white-space: pre-wrap;
  user-select: text;
}

.message-rich-editor:empty::before {
  content: attr(data-placeholder);
  color: var(--text-tertiary);
  pointer-events: none;
}

.input-area.is-fullscreen .message-rich-editor {
  font-size: 14.5px;
  line-height: 1.7;
}

.message-rich-editor :deep(.coolapk-emoji),
.message-rich-editor img.coolapk-emoji {
  width: 22px;
  height: 22px;
  vertical-align: -4px;
  display: inline-block;
  margin: 0 1px;
}

.diagnostic-report-action {
  margin-top: 6px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--surface);
  color: var(--text-primary);
  cursor: pointer;
}
textarea::placeholder {
  color: var(--text-tertiary);
}

.input-bottom-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: auto;
  flex-shrink: 0;
}

.draft-status-placeholder {
  flex: 1;
}

.draft-status { 
  color: var(--text-tertiary); 
  font-size: var(--font-size-caption); 
  animation: draftFade 0.2s ease;
}

@keyframes draftFade {
  from { opacity: 0; transform: translateX(-4px); }
  to { opacity: 1; transform: translateX(0); }
}

.draft-status i { margin-right: 5px; color: var(--brand-primary); }

.input-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
}

.mobile-session-back {
  display: none;
}

@media (max-width: 720px) {
  .messages-sidebar {
    width: 100% !important;
    min-width: 0;
    max-width: none;
    border-right: 0;
  }

  .sidebar-resizer {
    display: none;
  }

  .messages-main {
    display: none;
  }

  .messages-page.is-mobile-chat-active .messages-sidebar,
  .messages-page.is-mobile-login-state .messages-sidebar {
    display: none;
  }

  .messages-page.is-mobile-chat-active .messages-main:not(.empty-main),
  .messages-page.is-mobile-login-state .messages-main.empty-main {
    display: flex;
    width: 100%;
    min-width: 0;
    flex: 1 1 auto;
  }

  .messages-page.is-mobile-chat-active .main-header {
    gap: 8px;
    padding: 10px 12px;
  }

  .messages-page.is-mobile-chat-active .mobile-session-back {
    display: inline-flex;
    flex: 0 0 36px;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--text-primary);
    font-size: 16px;
  }

  .messages-page.is-mobile-chat-active .header-partner-info {
    min-width: 0;
    flex: 1;
  }
}
</style>
