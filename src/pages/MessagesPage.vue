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
import { ref, onMounted, onUnmounted, onActivated, onDeactivated, computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';

defineOptions({
  name: 'MessagesPage'
});

import { useAuthStore } from '../stores/auth';
import { useSettingsStore } from '../stores/settings';
import { useShortcutHints } from '../composables/useShortcutHints';
import AppAvatar from '../components/common/AppAvatar.vue';
import AppDialog from '../components/common/AppDialog.vue';
import PrivateFeedCard from '../components/feed/PrivateFeedCard.vue';
import { parsePrivateFeedCard } from '../utils/privateFeedCard';
import AppImage from '../components/common/AppImage.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import AppButton from '../components/common/AppButton.vue';
import EmojiPanel from '../components/common/EmojiPanel.vue';
import { handleAnchorClick } from '../utils/anchorClick';
import { getDiagnosticLink } from '../utils/feedbackDiagnostics';
import { webRouteFallback } from '../router/webRoutes';
import { useAndroidBackButton } from '../utils/androidBackButton';
import {
  type ChatHistoryPaginationState,
  formatMessageTime,
  formatTime,
  getBatchSessionKey,
  getChatHistoryItemKey,
  getDateline,
  getDeletableChatMessageId,
  getEntityType,
  getMessageText,
  getPicUrl,
  getPinKey,
  getSessionKey,
  getSessionPartnerAvatar,
  getSessionPartnerUid as getSessionPartnerUidForUser,
  getSessionUnreadCount as getSessionUnreadCountForUser,
  getSessionUnreadLabel as getSessionUnreadLabelForUser,
  getSystemNoticeText,
  getUsername,
  isSameSession as isSameSessionForUser,
  isSelfMessage,
  isSessionPinned,
  isSessionUnread as isSessionUnreadForUser,
  isWarningNotice,
  renderMessageContent,
  renderSessionLastMessage,
} from './messages/messageFormatters';
import { useMessagesLayoutResize } from './messages/useMessagesLayoutResize';
import { useMessagesEditorAndDraft } from './messages/useMessagesEditorAndDraft';
import { useMessagesChat, type MessagesSharedContext } from './messages/useMessagesChat';
import { useMessagesSessions } from './messages/useMessagesSessions';
import { useMessagesSearchIndex } from './messages/useMessagesSearchIndex';

const route = useRoute();
const router = useRouter();
const canOpenDiagnosticReports = !webRouteFallback('/settings/diagnostics');
const authStore = useAuthStore();
const settingsStore = useSettingsStore();
const showShortcutHints = useShortcutHints();
const currentUserUid = computed(() => authStore.user?.uid || '');

const navigateToUser = (uid?: string | number) => {
  if (uid === undefined || uid === null || uid === '') return;
  router.push(`/user/${uid}`);
};

const getSessionPartnerUid = (session: any) => getSessionPartnerUidForUser(session, currentUserUid.value);
const isSameSession = (left: any, right: any) => isSameSessionForUser(left, right, currentUserUid.value);
const isSessionUnread = (session: any) => isSessionUnreadForUser(session, currentUserUid.value);
const getSessionUnreadCount = (session: any) => getSessionUnreadCountForUser(session, currentUserUid.value);
const getSessionUnreadLabel = (session: any) => getSessionUnreadLabelForUser(session, currentUserUid.value);
const isSelf = (msg: any) => isSelfMessage(msg, currentUserUid.value);

const sessions = ref<any[]>([]);
const currentSession = ref<any>(null);
const mobileChatActive = ref(false);
const chatAreaRef = ref<HTMLElement | null>(null);
const editorRef = ref<HTMLDivElement | null>(null);
const sending = ref(false);
const sendingImage = ref(false);

const shared: MessagesSharedContext = {
  sessions,
  currentSession,
  mobileChatActive,
  chatHistoryCache: new Map<string, any[]>(),
  chatHistoryPagination: new Map<string, ChatHistoryPaginationState>(),
  chatScrollMap: new Map<string, { top: number; atBottom: boolean }>(),
  removedChatMessages: new Map<string, Set<string>>(),
  historyRequestSequence: { value: 0 },
  messagePageActive: { value: true },
};

const {
  sidebarWidth,
  visibleInputHeight,
  isInputFullscreen,
  toggleInputFullscreen,
  startResizeSidebar,
  resetSidebarWidth,
  startResizeInput,
  resetInputHeight,
  cleanupResizeListeners,
} = useMessagesLayoutResize({
  pendingImageCount: () => editorDraft.pendingImages.value.length,
  editorRef,
});

const editorDraft = useMessagesEditorAndDraft({
  route,
  router,
  currentUserUid,
  currentSession,
  editorRef,
  sending,
  sendingImage,
  isInputFullscreen,
  messageEnterBehavior: () => settingsStore.settings.messageEnterBehavior,
  sendMessage: () => chat.sendMessage(),
  sendImageFile: (file, existingUrl, pendingItem) => chat.sendImageFile(file, existingUrl, pendingItem),
});

const {
  inputText,
  draftSaved,
  draftSaving,
  showEmojiPicker,
  emojiContainerRef,
  fileInputRef,
  pendingImages,
  removePendingImage,
  clearPendingImages,
  extractStrayImagesFromEditor,
  handleEditorInput,
  handlePaste,
  handleDrop,
  handleGlobalKeydown,
  handleClickOutside,
  flushPendingDraftSave,
  restoreDraft,
  handleKeydown,
  toggleEmojiPicker,
  insertEmoji,
  triggerImageSelect,
  selectFavoritePicture,
  handleImageSelected,
} = editorDraft;

const chat = useMessagesChat({
  shared,
  route,
  router,
  currentUserUid,
  chatAreaRef,
  editorRef,
  sending,
  sendingImage,
  inputText,
  draftSaved,
  draftSaving,
  pendingImages,
  flushPendingDraftSave,
  clearPendingImages,
  removePendingImage,
  extractStrayImagesFromEditor,
  restoreDraft,
  goToChatMessage: (key) => searchIndex.goToChatMessage(key),
  markSessionAndViewBadge: (session) => sessionsMgr.markSessionAndViewBadge(session),
  persistSessionsCache: () => sessionsMgr.persistSessionsCache(),
});

const {
  chatHistory,
  loadingHistory,
  historyError,
  loadingMoreHistory,
  historyLoadMoreError,
  hasMoreHistory,
  isChatPositionReady,
  followingPartner,
  confirmingFollow,
  followTipEntity,
  renderableChatHistory,
  handleChatScroll,
  restoreScrollPositionOrBottom,
  loadMoreHistory,
  retryLoadMoreHistory,
  selectSession,
  showMobileSessionList,
  retryCurrentSession,
  handleFollowPartner,
  openMessageImage,
  sendMessage,
} = chat;

useAndroidBackButton(
  () => route.path === '/messages'
    && mobileChatActive.value
    && typeof window !== 'undefined'
    && window.matchMedia?.('(max-width: 720px)').matches !== false,
  showMobileSessionList,
);

const sessionsMgr = useMessagesSessions({
  shared,
  route,
  router,
  currentUserUid,
  getFilteredInboxSessions: () => searchIndex.filteredInboxSessions.value,
  chatHistory,
  loadingHistory,
  historyError,
  filterDeletedChatMessages: (sessionKey, rows) => chat.filterDeletedChatMessages(sessionKey, rows),
  evictChatHistoryCacheEntry: (key) => chat.evictChatHistoryCacheEntry(key),
  setChatHistoryCache: (sessionKey, list) => chat.setChatHistoryCache(sessionKey, list),
  getChatHistoryPagination: (sessionKey) => chat.getChatHistoryPagination(sessionKey),
  refreshCurrentChatHistory: () => chat.refreshCurrentChatHistory(),
  openTargetConversation: (uid) => chat.openTargetConversation(uid),
  resetChatStateForAccountSwitch: () => chat.resetChatStateForAccountSwitch(),
});

const {
  selectingSessions,
  selectedSessions,
  managingMessages,
  hasUnreadMessages,
  displayedSessions,
  loadingSessions,
  loadingMoreSessions,
  hasMoreSessions,
  sessionsMoreError,
  isNotLoggedIn,
  displaySessionsError,
  selectableSessionKeys,
  allSessionsSelected,
  restoreSessionsCache,
  loadSessions,
  loadMoreSessions,
  handleSessionScroll,
  stopMessagePolling,
  startMessagePolling,
  toggleSelectAllSessions,
  finishSessionSelection,
  toggleSessionSelection,
  markAllChatsRead,
  deleteSelectedSessions,
  handleDeleteChatMessageContext,
  handlePinMessageContext,
  handleDeleteMessageContext,
  handleMessageCountIncrease,
  refreshMobilePage,
} = sessionsMgr;

const searchIndex = useMessagesSearchIndex({
  currentUserUid,
  sessions,
  displayedSessions,
  currentSession,
  mobileChatActive,
  renderableChatHistory,
  chatHistoryCache: shared.chatHistoryCache,
  chatAreaRef,
  draftSaved,
  draftSaving,
  externalLinkMode: () => settingsStore.settings.externalLinkMode,
  selectSession,
});

const {
  inboxQuery,
  inboxFilterOptions,
  inboxFilter,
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
} = searchIndex;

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

onActivated(() => {
  shared.messagePageActive.value = true;
  bindGlobalListeners();
  if (currentSession.value) void restoreScrollPositionOrBottom(getSessionKey(currentSession.value));
  void loadSessions();
  startMessagePolling();
});

onDeactivated(() => {
  shared.messagePageActive.value = false;
  chatIndexMode.value = null;
  inboxSearchOpen.value = false;
  clearPendingImages();
  unbindGlobalListeners();
  cleanupResizeListeners();
  stopMessagePolling();
  // 离开页面时立即落盘未保存的草稿，避免防抖窗口内的输入丢失。
  void flushPendingDraftSave();
});

onMounted(() => {
  restoreSessionsCache();
});

onUnmounted(() => {
  shared.messagePageActive.value = false;
  clearPendingImages();
  unbindGlobalListeners();
  cleanupResizeListeners();
  stopMessagePolling();
  void flushPendingDraftSave();
});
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
