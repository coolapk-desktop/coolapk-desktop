<template>
  <div ref="sectionRef" class="feed-comment-section" :class="{ 'official-detail-comments': officialDetail, 'aside-comments': asideLayout }">
    <div v-if="!standaloneTarget" class="comment-toolbar">
      <div class="comment-toolbar-main">
        <strong class="comment-title"><template v-if="officialDetail">共 {{ commentCount }} 回复</template><template v-else>评论 <span>{{ commentCount }}</span></template></strong>
        <div v-if="!preserveApiOrder || showSortControls" class="comment-sort" aria-label="评论排序和筛选">
          <button
            v-for="option in commentSortOptions"
            :key="option.value"
            type="button"
            :class="['comment-sort-button', { 'is-active': !authorOnly && commentSortMode === option.value }]"
            :aria-pressed="!authorOnly && commentSortMode === option.value"
            @click.stop="selectCommentSort(option.value)"
          >
            {{ option.label }}
          </button>
          <button
            type="button"
            :class="['comment-sort-button', { 'is-active': authorOnly }]"
            :aria-pressed="authorOnly"
            @click.stop="selectAuthorOnly"
          >
            楼主
          </button>
        </div>
      </div>
      <div v-if="feedId || (!officialDetail && !hideCollapseButton)" class="comment-toolbar-actions">
        <button v-if="canManageReplies" type="button" class="comment-toolbar-action comment-hidden-trigger" title="隐藏的回复" aria-label="隐藏的回复" @click.stop="openHiddenReplies">
          <i class="far fa-eye-slash" aria-hidden="true"></i><span>隐藏的回复</span>
        </button>
        <button v-if="feedId" type="button" class="comment-toolbar-action comment-search-trigger" title="搜索评论" aria-label="搜索评论" :aria-expanded="commentSearchOpen" @click.stop="toggleCommentSearch">
          <i class="fas fa-search" aria-hidden="true"></i>
        </button>
      <button
        v-if="!officialDetail && !hideCollapseButton"
        type="button"
        class="comment-toolbar-action comment-toolbar-collapse-btn"
        :title="showShortcutHints ? '收起评论 (Esc)' : '收起评论'"
        aria-label="收起评论"
        @click.stop="handleCollapse"
      >
        <i class="fa-solid fa-chevron-up" aria-hidden="true"></i>
        <span>收起评论</span>
      </button>
      </div>
    </div>
    <div v-if="commentSearchOpen" class="comment-inline-search">
      <div class="comment-search-field">
        <i class="fas fa-search" aria-hidden="true"></i>
        <input ref="commentSearchInput" v-model.trim="commentSearchQuery" type="search" placeholder="搜索评论正文或昵称" aria-label="搜索评论正文或昵称" @keydown.esc.stop="closeCommentSearch" />
      </div>
      <span v-if="commentSearchLoading || commentSearchTerms.length" role="status">
        {{ commentSearchLoading ? '正在补齐…' : `${commentSearchComplete ? '' : '已加载 · '}${visibleComments.length} 个匹配楼层` }}
      </span>
      <button v-if="!searchLoadedCommentsOnly && !commentSearchComplete" type="button" :disabled="commentSearchLoading" @click="loadAllCommentsForSearch">{{ commentSearchError ? '重试' : '搜索全部评论' }}</button>
      <span v-if="commentSearchError" role="alert">{{ commentSearchError }}</span>
    </div>

    <!-- 回复时保留顶部输入区的占位，浮层打开不会挤动当前楼层。 -->
    <div v-if="floatingReplyComposer" :style="{ height: `${inlineComposerHeight}px` }" aria-hidden="true"></div>
    <!-- 评论发表输入框组件 -->
    <div v-if="repliesClosed" class="reply-closed-note">动态已关闭回复</div>
    <Teleport to="body" :disabled="!floatingComposer">
    <div v-if="!repliesClosed && (!floatingComposer || composerOpen)" :class="floatingComposer ? ['official-composer-layer', { 'desktop-reply-composer': !officialDetail }] : 'inline-composer-layer'" @pointerdown.capture="composerBackdropPressed = false" @pointercancel.capture="composerBackdropPressed = false">
    <div v-if="floatingComposer" class="official-composer-backdrop" @pointerdown.left="composerBackdropPressed = true" @click="handleComposerBackdropClick"></div>
    <div class="comment-composer-box" :data-resource-scroll-root="floatingComposer || undefined">
      <button v-if="floatingComposer" type="button" class="official-composer-close" aria-label="关闭评论输入" @click="closeComposer"><i class="fas fa-xmark"></i></button>
      <!-- 针对楼层的回复目标提示栏 -->
      <div v-if="replyTargetUser" class="comment-reply-target-bar">
        <span class="reply-target-text">
          <i class="fa-solid fa-reply"></i>
          回复 <span class="reply-target-name">@{{ replyTargetUser }}</span>
        </span>
        <button
          type="button"
          class="reply-target-clear-btn"
          title="取消回复"
          aria-label="取消回复"
          v-if="!standaloneTarget"
          @click="clearReplyTarget"
        >
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>

      <!-- 多行评论富文本输入框 (原生直接显示彩色酷安表情) -->
      <div
        ref="inputRef"
        class="comment-textarea comment-rich-editor custom-scrollbar"
        contenteditable="true"
        role="textbox"
        tabindex="0"
        :data-placeholder="replyTargetUser ? '撰写回复...' : '撰写你的精彩评论... (支持直接粘贴截图)'"
        @input="handleEditorInput"
        @paste="handlePaste"
        @keydown="handleKeydown"
        @blur="flushDraft"
        @pointerdown="handleEditorPointerDown"
        @focus="handleEditorFocus"
      ></div>

      <!-- 已选图片预览列表 -->
      <div v-if="images.length > 0" class="comment-media-preview" :data-resource-scroll-root="floatingComposer || undefined">
        <div v-for="(img, i) in images" :key="i" class="comment-media-thumb">
          <AppImage v-if="img.url" :src="img.preview" alt="评论配图" fit="cover" />
          <img v-else :src="img.preview" alt="评论配图" />
          <button
            type="button"
            class="comment-media-remove-btn"
            title="移除图片"
            :disabled="sending"
            @click="removeImage(i)"
          >
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>
        <div v-if="uploadingImages" class="comment-uploading-tip">
          <i class="fa-solid fa-circle-notch fa-spin"></i>
          <span>正在上传配图 {{ uploadedCount }}/{{ imageUploadTotal }}...</span>
        </div>
      </div>

      <!-- 隐藏的文件选择器 -->
      <input
        ref="imageInputRef"
        type="file"
        accept="image/*"
        multiple
        style="display: none"
        @change="handleImageSelected"
      />

      <!-- 工具栏与表情面板 -->
      <div v-if="floatingComposer && showEmojiPicker" ref="inlineEmojiPanelRef" class="official-composer-emoji" @click.stop>
        <EmojiPanel :key="String(feedId)" initial-tab="recent" :disabled="sending" :selected-urls="images.flatMap(image => image.url ? [image.url] : [])" @select="insertEmoji" @picture="selectFavoritePicture" />
      </div>
      <div class="comment-composer-toolbar">
        <div class="composer-tools-left">
          <!-- 表情按钮 -->
          <div ref="emojiContainerRef" class="emoji-picker-container">
            <button
              type="button"
              class="composer-tool-btn"
              :class="{ 'is-active': showEmojiPicker }"
              title="插入表情"
              aria-label="插入表情"
              :aria-expanded="showEmojiPicker"
              @click.stop="toggleEmojiPicker"
            >
              <i class="fa-regular fa-face-smile"></i>
              <span>表情</span>
            </button>

            <!-- 官方分类表情浮层 -->
            <div
              v-if="showEmojiPicker && !floatingComposer && !asideLayout"
              class="emoji-picker-popover custom-scrollbar"
              @click.stop
            >
              <EmojiPanel :key="String(feedId)" initial-tab="recent" :disabled="sending" :selected-urls="images.flatMap(image => image.url ? [image.url] : [])" @select="insertEmoji" @picture="selectFavoritePicture" />
            </div>
          </div>

          <!-- 图片按钮 -->
          <button
            type="button"
            class="composer-tool-btn"
            :title="showShortcutHints ? `添加图片 (最多9张，支持直接${formatShortcut('Ctrl+V')}粘贴截图)` : '添加图片 (最多9张)'"
            aria-label="添加图片"
            :disabled="sending"
            @click="triggerImageSelect"
          >
            <i class="fa-regular fa-image"></i>
            <span>图片</span>
          </button>
        </div>

        <div class="composer-tools-right">
          <span v-if="inputMsg.length > 0" class="comment-word-count">
            {{ inputMsg.length }} / 1000
          </span>
          <Button
            variant="primary"
            size="sm"
            icon="fa-solid fa-paper-plane"
            :loading="sending"
            :disabled="(!inputMsg.trim() && images.length === 0) || sending"
            @click="handleSend"
          >
            {{ replyTargetUser ? '回复' : '评论' }}
          </Button>
        </div>
      </div>
      <!-- 右栏在滚动容器内，表情面板随评论一起滚动，避免被栏顶裁切。 -->
      <div v-if="showEmojiPicker && asideLayout && !floatingComposer" ref="inlineEmojiPanelRef" class="aside-composer-emoji" @click.stop>
        <EmojiPanel :key="String(feedId)" initial-tab="recent" :disabled="sending" :selected-urls="images.flatMap(image => image.url ? [image.url] : [])" @select="insertEmoji" @picture="selectFavoritePicture" />
      </div>
    </div>

    </div>
    </Teleport>

    <template v-if="!standaloneTarget">
    <!-- 评论加载中 -->
    <div v-if="targetReplyError" class="comment-error" role="status">
      <span>{{ targetReplyError }}</span>
      <button type="button" @click="loadTargetReply">重试</button>
    </div>
    <div v-if="loading && !targetComments.length" class="comment-loading">
      <i class="fa-solid fa-circle-notch fa-spin text-green"></i>
      <span>载入评论楼层中...</span>
    </div>

    <div v-else-if="error && !targetComments.length" class="comment-error">
      <i class="fa-solid fa-triangle-exclamation"></i>
      <span>{{ error }}</span>
      <button type="button" @click="$emit('retry-comments')">重试</button>
    </div>

    <!-- 无评论提示 -->
    <div v-else-if="!visibleComments.length" class="comment-empty">
      <i class="fa-regular fa-comments empty-icon"></i>
      <span>{{ commentSearchTerms.length ? (commentSearchLoading ? '正在搜索评论…' : '没有匹配的评论') : authorOnly ? '暂无楼主评论' : '暂无评论，快来抢沙发吧~' }}</span>
    </div>

    <!-- 微博/酷安 规范楼中楼树状结构列表 -->
    <div v-else class="comment-list">
      <div
        v-for="c in visibleComments"
        :key="c.id || c.uid"
        class="comment-row"
        :class="{ 'notification-comment-target': String(c.id) === targetReplyId && !hasInlineTargetReply }"
        data-context-kind="comment"
        :data-context-feed-id="feedId"
        :data-context-comment-id="c.id"
        :data-can-like-reply="!!c.id"
        :data-comment-liked="isLiked(c)"
        :data-can-delete-reply="isOwn(c) && !!c.id"
        :data-can-share-reply="!!(feedId && c.id)"
        :data-can-pin-reply="canManageReplies && !!c.id"
        :data-reply-pinned="isPinnedComment(c)"
        :data-can-hide-reply="canManageReplies && !isOwn(c) && !!c.id"
        :tabindex="c.id ? 0 : undefined"
        @coolapk-like-reply.stop="toggleLike(c)"
        @coolapk-delete-reply.stop="handleDeleteComment(c)"
        @coolapk-reply-action.stop="handleReplyAction($event, c, true)"
        :data-comment-username="c.username || c.userInfo?.username || '酷友'"
        :data-comment-text="getCommentText(c)"
        @pointerdown="recordCommentPointerStart"
      >
        <!-- 1. 一级评论人头像 -->
        <UserHoverCard
          :uid="c.uid || c.userId || c.userInfo?.uid"
          :avatar="getCommentAvatar(c)"
          :username="c.username || c.userInfo?.username"
          :level="getCommentUserLevel(c)"
          :verify-title="getCommentVerifyTitle(c)"
        >
          <AppAvatar
            class="comment-avatar"
            :src="getCommentAvatar(c)"
            :plugin-url="getCommentPluginUrl(c)"
            :size="32"
            alt="头像"
            @click.stop="openCommentUser(c)"
          />
        </UserHoverCard>

        <!-- 一级评论主体 -->
        <div class="comment-main">
          <!-- 用户名、身份标签与时间 -->
          <div class="comment-meta">
            <UserHoverCard
              :uid="c.uid || c.userId || c.userInfo?.uid"
              :avatar="getCommentAvatar(c)"
              :username="c.username || c.userInfo?.username"
              :level="getCommentUserLevel(c)"
              :verify-title="getCommentVerifyTitle(c)"
            >
              <span
                class="comment-username"
                v-html="formatSearchName(c.username || c.userInfo?.username || '酷友')"
                @click.stop="openCommentUser(c)"
              ></span>
            </UserHoverCard>
            
            <!-- 楼主 Tag -->
            <span v-if="isAuthor(c)" class="badge-author">
              <i class="fa-solid fa-user-pen"></i> 楼主
            </span>
            <span v-else-if="authorOnly && c.authorOnlyContext" class="author-filter-context-label">上下文</span>
            <span v-if="!isAuthor(c) && isOwn(c)" class="badge-identity">我</span>
            <span v-if="isPinnedComment(c)" class="badge-pinned">置顶</span>

            <span v-if="getCommentUserLevel(c)" class="level-tag">LV{{ getCommentUserLevel(c) }}</span>
            <span v-if="getCommentVerifyTitle(c)" class="verify-tag" :title="getCommentVerifyTitle(c)">
              <i class="fa-solid fa-circle-check"></i>
              {{ getCommentVerifyTitle(c) }}
            </span>
            <button
              v-if="!officialDetail && displayCommentTime(c)"
              type="button"
              class="comment-time-button"
              :title="isAbsoluteTimeVisible(c) ? '点击恢复相对时间' : '点击查看完整时间'"
              @click.stop="toggleCommentTime(c)"
            >
              <i class="fa-regular fa-clock" aria-hidden="true"></i>
              {{ displayCommentTime(c) }}
            </button>
          </div>

          <div v-if="!officialDetail && (getCommentDeviceTitle(c) || getCommentFloor(c) || getCommentLocation(c))" class="comment-detail-row">
            <span v-if="getCommentDeviceTitle(c)" class="comment-device" :title="getCommentDeviceTooltip(c)">
              <i class="fa-solid fa-mobile-screen-button"></i>
              {{ displayDeviceName(getCommentDeviceTitle(c)) }}
            </span>
            <span v-if="getCommentFloor(c)" class="comment-secondary-meta">#{{ getCommentFloor(c) }}楼</span>
            <span v-if="getCommentLocation(c)" class="comment-secondary-meta">
              <i class="fa-solid fa-location-dot"></i>
              {{ getCommentLocation(c) }}
            </span>
          </div>

          <!-- 一级评论正文 -->
          <div
            class="comment-text"
            v-html="formatCommentText(getCommentText(c))"
            @click="handleCommentTextClick($event, c)"
          ></div>

          <FeedImageGrid
            v-if="getCommentImages(c).length"
            class="comment-image-grid"
            :images="getCommentImages(c)"
            :content-id="c.id"
            content-type="reply"
            variant="comment"
          />

          <div v-if="officialDetail && displayCommentTime(c)" class="comment-detail-row">
            <button
              type="button"
              class="comment-time-button"
              :title="isAbsoluteTimeVisible(c) ? '点击恢复相对时间' : '点击查看完整时间'"
              @click.stop="toggleCommentTime(c)"
            >
              <i class="fa-regular fa-clock" aria-hidden="true"></i>
              {{ displayCommentTime(c) }}
            </button>
          </div>

          <div class="comment-actions">
            <button
              type="button"
              :class="['comment-like-btn', { 'is-liked': isLiked(c) }]"
              :disabled="isLikePending(c)"
              aria-label="点赞评论"
              @click.stop="toggleLike(c)"
            >
              <i :class="[officialDetail ? (isLiked(c) ? 'fa-solid fa-thumbs-up' : 'fa-regular fa-thumbs-up') : (isLiked(c) ? 'fa-solid fa-heart' : 'fa-regular fa-heart')]"></i>
              <span>{{ getLikeCount(c) > 0 ? formatLikeCount(getLikeCount(c)) : '赞' }}</span>
            </button>
            <button
              type="button"
              class="comment-reply-btn"
              @click.stop="setReplyTarget(c.username || c.userInfo?.username, c.id)"
            >
              <i class="fa-regular fa-comment"></i>
              回复
            </button>
            <button
              v-if="isOwn(c)"
              type="button"
              class="comment-delete-btn"
              aria-label="删除评论"
              @click.stop="handleDeleteComment(c)"
            >
              <i class="fa-solid fa-trash-can"></i>
              删除
            </button>
          </div>

          <!-- 2. 带竖线的多层级楼中楼回复 -->
          <div v-if="commentSearchTerms.length ? getVisibleSubReplies(c).length > 0 : getSubReplyRows(c).length > 0 || hasSubReplyMore(c)" class="sub-reply-thread">
            <div
              v-for="sub in getVisibleSubReplies(c)"
              :key="sub.id || sub.uid"
              class="sub-reply-row"
              :class="{ 'notification-comment-target': String(sub.id) === targetReplyId }"
              data-context-kind="comment"
              :data-context-feed-id="feedId"
              :data-context-comment-id="sub.id"
              :data-can-like-reply="!!sub.id"
              :data-comment-liked="isLiked(sub)"
              :data-can-delete-reply="isOwn(sub) && !!sub.id"
              :data-can-share-reply="!!(feedId && sub.id)"
              :data-can-hide-reply="canManageReplies && !isOwn(sub) && !!sub.id"
              :tabindex="sub.id ? 0 : undefined"
              @coolapk-like-reply.stop="toggleLike(sub)"
              @coolapk-delete-reply.stop="handleDeleteSubReply(sub)"
              @coolapk-reply-action.stop="handleReplyAction($event, sub, false)"
              :data-comment-username="sub.username || sub.fromUserName || '酷友'"
              :data-comment-text="getCommentText(sub)"
              @click="handleSubReplyClick($event, sub, c)"
            >
              <!-- 子回复头像 -->
              <UserHoverCard
                :uid="sub.uid || sub.fromUid || sub.userId || sub.userInfo?.uid"
                :avatar="getCommentAvatar(sub)"
                :username="sub.username || sub.fromUserName"
                :level="getCommentUserLevel(sub)"
                :verify-title="getCommentVerifyTitle(sub)"
              >
                <AppAvatar
                  class="sub-reply-avatar"
                  :src="getCommentAvatar(sub)"
                  :plugin-url="getCommentPluginUrl(sub)"
                  :size="28"
                  alt="头像"
                  @click.stop="openCommentUser(sub)"
                />
              </UserHoverCard>
              <div class="sub-reply-main">
                <!-- 子回复 meta -->
                <div class="sub-reply-meta">
                  <UserHoverCard
                    :uid="sub.uid || sub.fromUid || sub.userId || sub.userInfo?.uid"
                    :avatar="getCommentAvatar(sub)"
                    :username="sub.username || sub.fromUserName"
                    :level="getCommentUserLevel(sub)"
                    :verify-title="getCommentVerifyTitle(sub)"
                  >
                    <span class="sub-user" v-html="formatSearchName(sub.username || sub.fromUserName || sub.userInfo?.username || '酷友')" @click.stop="openCommentUser(sub)"></span>
                  </UserHoverCard>
                  <span v-if="isAuthor(sub)" class="badge-author sub-badge">楼主</span>
                  <span v-if="!isAuthor(sub) && isOwn(sub)" class="badge-identity sub-badge">我</span>
                  <span v-if="getCommentUserLevel(sub)" class="level-tag">LV{{ getCommentUserLevel(sub) }}</span>
                  <span v-if="getCommentVerifyTitle(sub)" class="verify-tag" :title="getCommentVerifyTitle(sub)">
                    <i class="fa-solid fa-circle-check"></i>
                    {{ getCommentVerifyTitle(sub) }}
                  </span>

                  <!-- 被回复人 -->
                  <template v-if="sub.replyUsername || sub.rusername || sub.toUserName">
                    <span class="sub-reply-to">回复</span>
                    <span class="sub-target-user">@{{ sub.replyUsername || sub.rusername || sub.toUserName }}</span>
                  </template>

                  <button
                    v-if="!officialDetail && displayCommentTime(sub)"
                    type="button"
                    class="comment-time-button"
                    :title="isAbsoluteTimeVisible(sub) ? '点击恢复相对时间' : '点击查看完整时间'"
                    @click.stop="toggleCommentTime(sub)"
                  >
                    <i class="fa-regular fa-clock" aria-hidden="true"></i>
                    {{ displayCommentTime(sub) }}
                  </button>
                </div>
                <div v-if="!officialDetail && (getCommentDeviceTitle(sub) || getCommentLocation(sub))" class="comment-detail-row sub-detail-row">
                  <span v-if="getCommentDeviceTitle(sub)" class="comment-device" :title="getCommentDeviceTooltip(sub)">
                    <i class="fa-solid fa-mobile-screen-button"></i>
                    {{ displayDeviceName(getCommentDeviceTitle(sub)) }}
                  </span>
                  <span v-if="getCommentLocation(sub)" class="comment-secondary-meta">
                    <i class="fa-solid fa-location-dot"></i>
                    {{ getCommentLocation(sub) }}
                  </span>
                </div>
                <!-- 子回复正文 -->
                <div class="sub-reply-text" v-html="formatCommentText(getCommentText(sub))" @click="handleSubReplyTextClick($event, sub)"></div>
                <FeedImageGrid
                  v-if="getCommentImages(sub).length"
                  class="comment-image-grid sub-comment-images"
                  :images="getCommentImages(sub)"
                  :content-id="sub.id"
                  content-type="reply"
                  variant="comment"
                />
                <div class="sub-reply-actions">
                  <button
                    type="button"
                    :class="['comment-like-btn', 'sub-like-btn', { 'is-liked': isLiked(sub) }]"
                    :disabled="isLikePending(sub)"
                    :aria-label="isLiked(sub) ? '取消点赞回复' : '点赞回复'"
                    :aria-pressed="isLiked(sub)"
                    @click.stop="toggleLike(sub)"
                  >
                    <i :class="[isLiked(sub) ? 'fa-solid fa-heart' : 'fa-regular fa-heart']"></i>
                    <span>{{ getLikeCount(sub) > 0 ? formatLikeCount(getLikeCount(sub)) : '赞' }}</span>
                  </button>
                  <button type="button" class="comment-reply-btn" @click.stop="setReplyTarget(sub.username || sub.fromUserName || sub.userInfo?.username || '酷友', sub.id || c.id)">
                    <i class="fa-regular fa-comment" aria-hidden="true"></i>
                    回复
                  </button>
                  <button
                    v-if="isOwn(sub) && sub.id"
                    type="button"
                    :disabled="deletingSubReplyIds.has(String(sub.id))"
                    class="comment-delete-btn sub-delete-btn"
                    aria-label="删除回复"
                    @click.stop="handleDeleteSubReply(sub)"
                  >
                    <i class="fa-solid fa-trash-can"></i>
                    删除
                  </button>
                </div>
              </div>
            </div>

            <template v-if="!commentSearchTerms.length">
            <div v-if="getSubReplyLoading(c)" class="sub-reply-status" aria-live="polite">
              <i class="fa-solid fa-circle-notch fa-spin text-green"></i>
              <span>加载楼中楼...</span>
            </div>
            <button
              v-else-if="getSubReplyError(c)"
              type="button"
              class="sub-more-btn sub-reply-error"
              @click.stop="retrySubReplies(c)"
            >
              {{ getSubReplyError(c) }}，点击重试
            </button>

            <!-- 楼中楼按 APK 的 replyList 分页；展开时只请求当前楼层，不预取所有楼层。 -->
            <div v-else-if="canExpandSubReplies(c) || expandedFloorIds.has(String(c.id))" class="sub-more-btn-wrap">
              <button
                v-if="!expandedFloorIds.has(String(c.id))"
                type="button"
                class="sub-more-btn"
                @click.stop="toggleExpandSub(c)"
              >
                <template v-if="getSubReplyTotal(c) !== null">
                  查看更多回复({{ getSubReplyTotal(c) }})
                </template>
                <template v-else>
                  查看更多回复
                </template>
                <i class="fa-solid fa-chevron-down icon-arrow"></i>
              </button>
              <template v-else>
                <button
                  v-if="hasSubReplyMore(c)"
                  type="button"
                  class="sub-more-btn"
                  @click.stop="loadMoreSubReplies(c)"
                >
                  加载更多楼中楼 <i class="fa-solid fa-chevron-down icon-arrow"></i>
                </button>
                <button
                  type="button"
                  class="sub-more-btn sub-collapse-btn"
                  @click.stop="toggleExpandSub(c)"
                >
                  收起回复 <i class="fa-solid fa-chevron-up icon-arrow"></i>
                </button>
              </template>
            </div>
            </template>
          </div>
        </div>
      </div>
    </div>

    <div
      v-if="hasMoreComments && !commentSearchTerms.length"
      ref="loadMoreSentinel"
      class="comment-load-more"
      aria-live="polite"
    >
      <div v-if="loadingMoreComments" class="comment-loading-more">
        <i class="fa-solid fa-circle-notch fa-spin text-green"></i>
        <span>加载更多评论...</span>
      </div>
      <button
        v-else-if="loadMoreError"
        type="button"
        class="comment-load-more-error"
        @click.stop="$emit('retry-more-comments')"
      >
        {{ loadMoreError }}，点击重试
      </button>
      <button
        v-else
        type="button"
        class="comment-load-more-hint"
        @click.stop="$emit('load-more-comments')"
      >
        继续下滑加载更多评论
      </button>
    </div>
    </template>

    <ForwardDialog v-if="forwardReply" :show="true" :feed="forwardReply.row" :reply-link="forwardReply.link" @update:show="forwardReply = null" />
    <PrivateShareDialog v-if="privateReply" :open="true" title="分享回复到私信" :link="privateReply.link" :card="createPrivateReplyCard(privateReply.row, privateReply.link)" @close="privateReply = null" />

    <AppDialog v-if="hiddenRepliesOpen" :is-open="true" title="隐藏的回复" :width="500" @close="hiddenRepliesOpen = false">
      <div class="hidden-replies">
        <div v-for="row in hiddenReplies" :key="String(row.id)" class="hidden-reply">
          <div class="hidden-reply-copy">
            <strong>{{ row.username || row.userInfo?.username || '酷友' }}</strong>
            <p>{{ htmlToPlainText(String(row.message || '')) || '图片回复' }}</p>
          </div>
          <AppButton size="sm" variant="secondary" :disabled="replyManagePending" @click="manageReply('restore', row)">取消隐藏</AppButton>
        </div>
        <LoadingState v-if="hiddenRepliesLoading" text="正在读取隐藏的回复..." />
        <ErrorState v-else-if="hiddenRepliesError" title="加载隐藏回复失败" :message="hiddenRepliesError" @retry="loadHiddenReplies" />
        <p v-else-if="!hiddenReplies.length && hiddenRepliesDone">暂无隐藏的回复</p>
        <AppButton v-else-if="!hiddenRepliesDone" size="sm" variant="ghost" :disabled="replyManagePending" @click="loadHiddenReplies">加载更多</AppButton>
      </div>
    </AppDialog>
  </div>
</template>

<script setup lang="ts">
import { createEditorTextNodes } from "../../utils/editorTextNodes";
import { ref, computed, watch, onMounted, onUnmounted, onActivated, onDeactivated, nextTick, getCurrentInstance } from 'vue';
import { trackInitialScrollAnchor } from '../../utils/initialScrollAnchor';
import { routeNavigationIsHistory } from '../../utils/routeScroll';
import { triggerHapticFeedback } from '../../utils/haptics';
import { useRouter } from 'vue-router';
import { loadStatisticsReplies } from '../../utils/feedStatistics';
import { htmlToPlainText } from '../../utils/htmlText';
import { highlightRenderedHtml } from '../../utils/sanitizeHtml';
import { normalizeUserUid } from '../../utils/userRoute';
import { useDeviceModelNames } from '../../utils/deviceModelNames';

const displayDeviceName = useDeviceModelNames();
const router = useRouter();
import { usePlatformShortcuts } from '../../utils/shortcuts';
import { useShortcutHints } from '../../composables/useShortcutHints';
import AppAvatar from '../common/AppAvatar.vue';
import UserHoverCard from '../user/UserHoverCard.vue';
import Button from '../ui/Button.vue';
import FeedImageGrid from './FeedImageGrid.vue';
import { isWebBuild } from '../../api/runtime';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { useAuthStore } from '../../stores/auth';
import ForwardDialog from '../overlays/ForwardDialog.vue';
import { buildCoolapkReplyLink } from '../../utils/feedNavigation';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import ErrorState from '../common/ErrorState.vue';
import LoadingState from '../common/LoadingState.vue';
import PrivateShareDialog from './PrivateShareDialog.vue';
import { createPrivateReplyCard } from '../../utils/privateFeedCard';
import { useSettingsStore } from '../../stores/settings';
import { EMOJI_MAP, EMOJI_BASE, getEmojiUrl } from '../../utils/coolapkEmoji';
import { useRecentEmojis } from '../../utils/recentEmojis';
import EmojiPanel from '../common/EmojiPanel.vue';
import { isTouchMobilePlatform, isCoarsePointer } from '../../utils/platform';
import AppImage from '../common/AppImage.vue';
import { isSystemEmoji, type EmojiPicture } from '../../utils/emojiPanel';
import { clearCommentDraft, loadCommentDraft, saveCommentDraft } from '../../utils/commentDrafts';
import { handleAnchorClick } from '../../utils/anchorClick';
import { showToast } from '../../utils/toast';
import { requestConfirmation } from '../../utils/confirm';
import { getErrorMessage } from '../../utils/errors';
import { renderCoolapkRichText } from '../../utils/richText';
import { hasFeedMoreSuffix } from '../../utils/feedContent';
import { logDiagnostic, summarizeDiagnosticError } from '../../utils/diagnosticLogger';
import { reactiveUserProfileMap, getCachedUserProfileSync } from '../../utils/userProfilePreloader';
import { verifyWithCaptcha, extractCaptchaParamsFromResponse } from '../../utils/neteaseCaptcha';
import { openShuzilmGuide, isRiskControlError, hasActiveShuzilmDeviceId } from '../../utils/shuzilmDeviceGuide';
import { recordSelectionPointerStart, shouldSkipClickForSelection, type SelectionDragStart } from '../../utils/selection';
// 评论正文同样是可选中文本：按下位置用来区分「抖动产生的零星选区」与真正的选字拖动。
let commentPointerStart: SelectionDragStart = null;
function recordCommentPointerStart(event: PointerEvent) {
  commentPointerStart = recordSelectionPointerStart(event);
}
/** 读取并清空按下起点：每次点击只结算一次，避免旧起点污染下一次点击。 */
function consumeCommentPointerStart(): SelectionDragStart {
  const start = commentPointerStart;
  commentPointerStart = null;
  return start;
}
import { useAndroidBackButton } from '../../utils/androidBackButton';
import {
  COMMENT_SORT_OPTIONS,
  formatCommentAbsoluteTime,
  formatCommentTime,
  getCommentDeviceTitle,
  getCommentImages,
  getCommentLocation,
  getCommentUserLevel,
  getCommentVerifyTitle,
  getReplyData,
  getReplyPageCursor,
  hasMoreReplyPages,
  mergeReplies,
  sortComments,
  type CommentSortMode,
  type CommentSortSelection,
} from '../../utils/commentList';

const props = withDefaults(
  defineProps<{
    feedId?: string | number;
    targetReplyId?: string;
    conversationReplyId?: string;
    officialDetail?: boolean;
    standaloneTarget?: { rid?: string; username: string };
    defaultSortMode?: CommentSortMode;
    /** 宿主保存楼主筛选，切换互动栏目后重新挂载时恢复按钮状态。 */
    defaultAuthorOnly?: boolean;
    preserveApiOrder?: boolean;
    /** 应用评论使用独立分页接口，搜索范围由已加载的数据决定。 */
    searchLoadedCommentsOnly?: boolean;
    /** 侧栏共用话题评论的无卡片布局；服务端排序时仍可显示共用筛选按钮。 */
    asideLayout?: boolean;
    showSortControls?: boolean;
    /** 抑制工具栏「收起评论」按钮与 Esc 的 collapse 事件：
     *  给分栏详情页右栏这种没有「收起」语义的宿主用；默认 false，既有调用点行为不变。 */
    hideCollapseButton?: boolean;
    feedUid?: string | number;
    replyControl?: string | number;
    feedUsername?: string;
    comments: any[];
    pinnedComments?: any[];
    totalCommentCount?: number | string | null;
    loading?: boolean;
    error?: string;
    hasMoreComments?: boolean;
    loadingMoreComments?: boolean;
    loadMoreError?: string;
    normalizeImg?: (url: string, type: 'avatar' | 'feed') => string;
    formatRichText?: (text: string) => string;
  }>(),
  {
    feedId: '',
    targetReplyId: '',
    defaultAuthorOnly: false,
    preserveApiOrder: false,
    asideLayout: false,
    showSortControls: false,
    hideCollapseButton: false,
    feedUid: '',
    feedUsername: '',
    pinnedComments: () => [],
    totalCommentCount: undefined,
    loading: false,
    error: '',
    hasMoreComments: false,
    loadingMoreComments: false,
    loadMoreError: '',
    normalizeImg: (url: string) => url,
    formatRichText: (text: string) => renderCoolapkRichText(text),
  }
);

function getCommentText(item: any): string {
  const text = String(item?.message || item?.replyRowsText || '');
  if (!text || getCommentImages(item).length === 0) return text;
  return text.replace(/\[\s*图片\s*\]/gi, '').trim();
}

function formatCommentText(text: string): string {
  if (!text) return '';
  const html = props.formatRichText ? props.formatRichText(text) : renderCoolapkRichText(text);
  return highlightRenderedHtml(html, commentSearchTerms.value);
}

function formatSearchName(value: string) {
  const text = String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return highlightRenderedHtml(text, commentSearchTerms.value);
}

/** 新评论创建结果：宿主据此就地插入列表/更新计数，无需整页重拉评论。 */
type CommentCreatedPayload = {
  /** 接口返回的新评论；服务端未回包时为 undefined。 */
  comment?: any;
  /** 有值时表示这是一条楼中楼回复，只更新计数，不插入主评论列表。 */
  replyId?: string;
};

const emit = defineEmits<{
  (e: 'send-comment', text: string): void;
  (e: 'comment-created', payload: CommentCreatedPayload): void;
  (e: 'delete-comment', id: string | number): void;
  (e: 'pinned-comments-change', rows: any[]): void;
  /** 仅用于「显式重试」：发表评论成功时改为发 comment-created，不再整页重拉。 */
  (e: 'retry-comments'): void;
  (e: 'load-more-comments'): void;
  (e: 'retry-more-comments'): void;
  (e: 'comment-sort-change', selection: CommentSortSelection): void;
  (e: 'collapse'): void;
  (e: 'close-composer'): void;
}>();

const instance = getCurrentInstance();
/** 宿主是否监听了 comment-created：老宿主只认 retry-comments，需要回退到整页刷新。 */
function hasCommentCreatedListener(): boolean {
  const vnodeProps = instance?.vnode.props;
  if (!vnodeProps) return false;
  return Boolean(vnodeProps.onCommentCreated || vnodeProps['onComment-created']);
}
const authStore = useAuthStore();
const repliesClosed = computed(() => Number(props.replyControl) === 1);
const settingsStore = useSettingsStore();
const { formatShortcut } = usePlatformShortcuts();
const showShortcutHints = useShortcutHints();

const inputMsg = ref('');
const sending = ref(false);
const inputRef = ref<HTMLDivElement | null>(null);
const composerOpen = ref(Boolean(props.standaloneTarget));
const floatingReplyComposer = ref(false);
const inlineComposerHeight = ref(0);
const floatingComposer = computed(() => props.officialDetail || !!props.standaloneTarget || floatingReplyComposer.value);
const systemBarDimOwner = Symbol('comment-composer');
watch([composerOpen, () => props.officialDetail], ([open, official]) => {
  settingsStore.setAndroidSystemBarDimmed(systemBarDimOwner, Boolean(open && official));
}, { flush: 'sync', immediate: !!props.standaloneTarget });
onUnmounted(() => {
  settingsStore.setAndroidSystemBarDimmed(systemBarDimOwner, false);
  // 卸载前补一次落盘，避免最后 400ms 的输入随组件销毁丢失。
  flushDraft();
});
async function openComposer() { if (repliesClosed.value) { showToast('动态已关闭回复'); return; } if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; } composerOpen.value = true; await nextTick(); syncMsgToEditor(inputMsg.value); inputRef.value?.focus({ preventScroll: true }); }
watch(composerOpen, async visible => { if (visible) { await nextTick(); syncMsgToEditor(inputMsg.value); } });
onDeactivated(closeComposer);
watch(repliesClosed, closed => { if (closed && composerOpen.value) closeComposer(); });
useAndroidBackButton(() => !!props.standaloneTarget && composerOpen.value, closeComposer);
defineExpose({ openComposer });
const replyTargetUser = ref(props.standaloneTarget?.username || '');
const replyTargetId = ref(props.standaloneTarget?.rid || '');
const commentSortMode = ref<CommentSortMode>(props.defaultSortMode ?? settingsStore.settings.commentDefaultSortMode);
const authorOnly = ref(props.defaultAuthorOnly);
const commentSortOptions = COMMENT_SORT_OPTIONS;
const absoluteTimeIds = ref<Set<string>>(new Set());
const loadMoreSentinel = ref<HTMLElement | null>(null);
let loadMoreObserver: IntersectionObserver | null = null;

watch([() => props.defaultSortMode, () => props.defaultAuthorOnly], ([sortMode, authorFilter]) => {
  if (sortMode) commentSortMode.value = sortMode;
  authorOnly.value = authorFilter;
});

watch(() => settingsStore.settings.commentDefaultSortMode, (sortMode) => {
  commentSortMode.value = sortMode;
  authorOnly.value = false;
});

function disconnectLoadMoreObserver() {
  loadMoreObserver?.disconnect();
  loadMoreObserver = null;
}

function findScrollableParent(element: HTMLElement): HTMLElement | null {
  const markedRoot = element.closest<HTMLElement>('[data-resource-scroll-root]');
  if (markedRoot && markedRoot !== element) {
    return markedRoot;
  }
  let parent = element.parentElement;
  while (parent) {
    const style = window.getComputedStyle(parent);
    if (
      /(auto|scroll|overlay)/.test(`${style.overflowY} ${style.overflowX}`)
      && parent.scrollHeight > parent.clientHeight
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return null;
}

function refreshLoadMoreObserver() {
  disconnectLoadMoreObserver();
  if (
    !props.hasMoreComments ||
    props.loadingMoreComments ||
    props.loadMoreError ||
    !loadMoreSentinel.value ||
    typeof IntersectionObserver === 'undefined'
  ) {
    return;
  }

  const root = findScrollableParent(loadMoreSentinel.value);
  loadMoreObserver = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      emit('load-more-comments');
    }
  }, { root, rootMargin: '0px 0px 200px 0px', threshold: 0 });
  loadMoreObserver.observe(loadMoreSentinel.value);
}

function selectCommentSort(mode: CommentSortMode) {
  if (!authorOnly.value && commentSortMode.value === mode) return;
  authorOnly.value = false;
  commentSortMode.value = mode;
  emit('comment-sort-change', { mode, authorOnly: false });
}

function selectAuthorOnly() {
  authorOnly.value = !authorOnly.value;
  emit('comment-sort-change', {
    mode: commentSortMode.value,
    authorOnly: authorOnly.value,
  });
}

// 评论配图与酷安表情输入
const MAX_IMAGES = 9;
const images = ref<{ file?: File; preview: string; url?: string }[]>([]);
const imageUploadTotal = ref(0);
const uploadingImages = ref(false);
const uploadedCount = ref(0);
const imageInputRef = ref<HTMLInputElement | null>(null);
const showEmojiPicker = ref(false);
const emojiContainerRef = ref<HTMLElement | null>(null);
const inlineEmojiPanelRef = ref<HTMLElement | null>(null);
const { addRecent } = useRecentEmojis();
// 恢复草稿时程序写入的正文：只跳过这一次写回，不影响后续输入落盘。
let draftJustRestored: string | null = null;
// 草稿按防抖落盘：逐字写入会每次全量重写整个草稿文件，既费 I/O 又容易卡输入。
const DRAFT_SAVE_DELAY = 400;
type PendingDraft = { account: string; feedId: string | number; replyId?: string; text: string };
let pendingDraft: PendingDraft | null = null;
let draftSaveTimer: ReturnType<typeof setTimeout> | null = null;
// 本次编辑是否已产生过用户输入，用于阻止异步恢复的草稿覆盖已输入内容。
let draftDirty = false;
let draftRestoreToken = 0;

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

function syncMsgToEditor(text: string) {
  const el = inputRef.value;
  if (!el) return;
  el.innerHTML = '';
  const nodes = parseTextToEditorNodes(text);
  nodes.forEach((n) => el.appendChild(n));
}

function handleEditorInput() {
  const el = inputRef.value;
  if (!el) return;
  const text = getEditorText(el);
  // 用户直接在编辑器里打字时立即标记 dirty，抢在异步草稿返回前生效。
  if (text.trim()) draftDirty = true;
  inputMsg.value = text;
}

function currentDraftAccount(): string {
  return String(authStore.user?.uid || 'guest');
}

/** 丢弃仍在防抖窗口内的草稿写入（发表成功、目标切换后重新开始时使用）。 */
function cancelPendingDraft() {
  if (draftSaveTimer) {
    clearTimeout(draftSaveTimer);
    draftSaveTimer = null;
  }
  pendingDraft = null;
}

/** 立即落盘仍在防抖窗口内的草稿：失焦、收起评论、切换动态与卸载时调用。 */
function flushDraft() {
  if (draftSaveTimer) {
    clearTimeout(draftSaveTimer);
    draftSaveTimer = null;
  }
  const pending = pendingDraft;
  pendingDraft = null;
  if (!pending) return;
  void saveCommentDraft(pending.account, pending.feedId, pending.replyId, pending.text);
}

async function restoreDraft() {
  if (!props.feedId) return;
  // 每次恢复都取一个新 token：目标切换或连续触发时，只让最后一次结果生效。
  const token = ++draftRestoreToken;
  const account = currentDraftAccount();
  const feedId = props.feedId;
  const replyId = replyTargetId.value || props.conversationReplyId || undefined;
  const draft = await loadCommentDraft(account, feedId, replyId);
  if (token !== draftRestoreToken) return;
  // 编辑器已有内容或本次编辑已产生输入时不覆盖，避免异步返回的草稿盖掉用户刚打的字。
  if (draftDirty || inputMsg.value.trim()) return;
  if (String(props.feedId) !== String(feedId)) return;
  if ((replyTargetId.value || props.conversationReplyId || undefined) !== replyId) return;
  if (draft && inputMsg.value !== draft) {
    // 恢复草稿自身的赋值不写回磁盘，其余任何输入仍照常防抖落盘。
    draftJustRestored = draft;
    inputMsg.value = draft;
    syncMsgToEditor(draft);
  }
}

watch([() => props.feedId, replyTargetId, () => authStore.user?.uid], () => {
  // 先把旧目标尚未落盘的草稿写掉，再按新目标恢复。
  flushDraft();
  draftDirty = false;
  void restoreDraft();
});

watch(inputMsg, (val) => {
  if (draftJustRestored !== null) {
    const restored = draftJustRestored;
    draftJustRestored = null;
    if (val === restored) return;
  }
  if (!props.feedId) return;
  draftDirty = val.trim().length > 0;
  pendingDraft = {
    account: currentDraftAccount(),
    feedId: props.feedId,
    replyId: replyTargetId.value || props.conversationReplyId || undefined,
    text: val,
  };
  if (draftSaveTimer) clearTimeout(draftSaveTimer);
  draftSaveTimer = setTimeout(() => {
    draftSaveTimer = null;
    flushDraft();
  }, DRAFT_SAVE_DELAY);
});

const RELATIVE_TIME_TICK_MS = 30_000;
const nowSeconds = ref(Math.floor(Date.now() / 1000));
let relativeTimeTimer: number | null = null;
let sectionActive = false;

function syncNowSeconds() {
  const next = Math.floor(Date.now() / 1000);
  if (next !== nowSeconds.value) nowSeconds.value = next;
}

function stopRelativeTimeTicker() {
  if (relativeTimeTimer !== null) {
    window.clearInterval(relativeTimeTimer);
    relativeTimeTimer = null;
  }
}

function startRelativeTimeTicker() {
  syncNowSeconds();
  stopRelativeTimeTicker();
  if (!sectionActive || document.visibilityState === 'hidden') return;
  relativeTimeTimer = window.setInterval(syncNowSeconds, RELATIVE_TIME_TICK_MS);
}

function handleRelativeTimeVisibilityChange() {
  if (document.visibilityState === 'hidden') stopRelativeTimeTicker();
  else startRelativeTimeTicker();
}

watch([() => props.comments, () => props.pinnedComments], syncNowSeconds);

function isAbsoluteTimeVisible(item: any): boolean {
  return absoluteTimeIds.value.has(itemKey(item));
}

function displayCommentTime(item: any): string {
  return isAbsoluteTimeVisible(item)
    ? formatCommentAbsoluteTime(item)
    : formatCommentTime(item, nowSeconds.value);
}

function toggleCommentTime(item: any) {
  const key = itemKey(item);
  const nextSet = new Set(absoluteTimeIds.value);
  if (nextSet.has(key)) nextSet.delete(key);
  else nextSet.add(key);
  absoluteTimeIds.value = nextSet;
}

function getCommentFloor(item: any): string {
  const value = item?.floor ?? item?.rank ?? '';
  return String(value).trim();
}

function getCommentAvatar(item: any): string {
  const direct =
    item?.userAvatar ||
    item?.avatar ||
    item?.user_avatar ||
    item?.userSmallAvatar ||
    item?.userBigAvatar ||
    item?.userInfo?.userAvatar ||
    item?.userInfo?.avatar ||
    item?.userInfo?.user_avatar ||
    item?.userInfo?.userSmallAvatar ||
    item?.userInfo?.userBigAvatar;
  if (direct && typeof direct === 'string' && direct.trim()) {
    return direct.trim();
  }
  const uid = String(item?.uid || item?.fromUid || item?.userId || item?.userInfo?.uid || '').trim();
  if (uid) {
    const p = reactiveUserProfileMap[uid] || getCachedUserProfileSync(uid);
    const candidate =
      p?.userAvatar ||
      p?.avatar ||
      p?.user_avatar ||
      p?.userSmallAvatar ||
      p?.userBigAvatar ||
      p?.userInfo?.userAvatar ||
      p?.userInfo?.avatar;
    if (candidate && typeof candidate === 'string' && candidate.trim()) {
      return candidate.trim();
    }
  }
  return '';
}

function getCommentPluginUrl(item: any): string {
  const direct = item?.avatar_plugin_url || item?.userInfo?.avatar_plugin_url || item?.userAvatarPluginUrl;
  if (direct) return String(direct).trim();
  const uid = String(item?.uid || item?.fromUid || item?.userId || item?.userInfo?.uid || '').trim();
  if (uid) {
    const p = reactiveUserProfileMap[uid] || getCachedUserProfileSync(uid);
    return p?.avatar_plugin_url || p?.userInfo?.avatar_plugin_url || p?.userAvatarPluginUrl || '';
  }
  return '';
}

function getCommentDeviceRom(item: any): string {
  return String(item?.deviceRom ?? item?.device_rom ?? '').trim();
}

function getCommentDeviceTooltip(item: any): string {
  return [
    getCommentDeviceTitle(item),
    getCommentDeviceRom(item),
    String(item?.deviceBuild ?? item?.device_build ?? '').trim(),
  ].filter(Boolean).join(' · ');
}

const myUid = computed(() => (authStore.isLoggedIn ? String(authStore.user?.uid ?? '').trim() : ''));

function getCommentUid(item: any): string {
  return String(item?.uid || item?.fromUid || item?.fromuid || item?.userId || item?.userInfo?.uid || item?.user_info?.uid || item?.user?.uid || '').trim();
}

function isOwn(item: any): boolean {
  const uid = getCommentUid(item);
  return !!uid && !!myUid.value && uid === myUid.value;
}

async function handleDeleteComment(comment: any) {
  const confirmed = await requestConfirmation({
    title: '删除评论',
    message: '确定要删除这条评论吗？',
    confirmText: '删除',
    danger: true
  });
  if (!confirmed) return;
  try {
    const res = await CoolapkTauriAPI.deleteReply(String(comment.id));
    if (res && res.code === 200) {
      showToast('评论已删除');
      deletedCommentIds.value = new Set([...deletedCommentIds.value, String(comment.id)]);
      emit('delete-comment', comment.id);
    } else {
      showToast(res?.message || '删除评论失败', 'error');
    }
  } catch (err: any) {
    showToast(getErrorMessage(err, '删除评论失败'), 'error');
  }
}

const deletingSubReplyIds = ref(new Set<string>());

async function handleDeleteSubReply(sub: any) {
  const replyId = String(sub?.id ?? '').trim();
  if (!replyId || !isOwn(sub) || deletingSubReplyIds.value.has(replyId) || deletedCommentIds.value.has(replyId)) return;
  const feedId = props.feedId;
  deletingSubReplyIds.value.add(replyId);
  try {
    const confirmed = await requestConfirmation({
      title: '删除回复',
      message: '确定要删除这条回复吗？',
      confirmText: '删除',
      danger: true
    });
    if (!confirmed || !isOwn(sub) || props.feedId !== feedId) return;
    const res = await CoolapkTauriAPI.deleteReply(replyId);
    if (res?.code === 200) {
      // 预览、置顶和分页回复共享同一个删除标记，后到的列表也不会重新显示该回复。
      if (props.feedId === feedId) deletedCommentIds.value.add(replyId);
      showToast('回复已删除');
    } else {
      showToast(res?.message || '删除回复失败', 'error');
    }
  } catch (error) {
    showToast(getErrorMessage(error, '删除回复失败'), 'error');
  } finally {
    deletingSubReplyIds.value.delete(replyId);
  }
}

type LikeState = { liked: boolean; count: number };

const likeStates = ref<Record<string, LikeState>>({});
const likePending = ref<Record<string, boolean>>({});

function itemKey(item: any): string {
  return String(item?.id ?? `${item?.uid ?? 'unknown'}:${item?.dateline ?? item?.infoHtml ?? ''}`);
}

const replyDetails = ref<Record<string, any>>({});
const requestedReplyDetailIds = new Set<string>();
const replyDetailQueue: string[] = [];
let activeReplyDetailRequests = 0;
const MAX_REPLY_DETAIL_CONCURRENCY = 4;

function collectReplyIds(items: any[]): string[] {
  const result: string[] = [];
  const visit = (item: any) => {
    const id = String(item?.id ?? '').trim();
    if (id) result.push(id);
    const children = Array.isArray(item?.replyRows)
      ? item.replyRows
      : Array.isArray(item?.rlist)
        ? item.rlist
        : [];
    children.forEach(visit);
  };
  items.forEach(visit);
  return [...new Set(result)];
}

// 缓存的评论详情仅用于补齐设备、属地、长正文等静态元数据，不能拿旧相对时间文案或旧互动计数覆盖最新列表。
const REPLY_DETAIL_SKIP_KEYS = new Set([
  'dateline_text',
  'infoHtml',
]);
const REPLY_DETAIL_PRESERVE_LIVE_KEYS = new Set([
  'likenum',
  'likeNum',
  'like_num',
  'replynum',
  'replyNum',
  'replyRows',
  'replyRowsCount',
  'replyRowsMore',
  'rlist',
  'userAction',
  'isTop',
  'is_top',
]);
const REPLY_DETAIL_TIMESTAMP_KEYS = new Set([
  'dateline',
  'createTime',
  'created_at',
  'lastupdate',
  'lastUpdate',
]);

function hasMeaningfulReplyField(value: unknown): boolean {
  return value !== undefined
    && value !== null
    && value !== ''
    && value !== 0
    && (!Array.isArray(value) || value.length > 0);
}

function mergeReplyDetail(item: any): any {
  const detail = replyDetails.value[String(item?.id ?? '')];
  if (!detail) return item;

  const merged = { ...item };
  Object.entries(detail).forEach(([key, value]) => {
    if (REPLY_DETAIL_SKIP_KEYS.has(key)) return;
    if (!hasMeaningfulReplyField(value)) return;
    if (REPLY_DETAIL_PRESERVE_LIVE_KEYS.has(key) && item?.[key] !== undefined && item?.[key] !== null) return;
    if (REPLY_DETAIL_TIMESTAMP_KEYS.has(key) && hasMeaningfulReplyField(item?.[key])) return;
    merged[key] = value;
  });
  return merged;
}

function pumpReplyDetailQueue() {
  while (activeReplyDetailRequests < MAX_REPLY_DETAIL_CONCURRENCY && replyDetailQueue.length > 0) {
    const replyId = replyDetailQueue.shift();
    if (!replyId) continue;
    activeReplyDetailRequests += 1;
    void CoolapkTauriAPI.getReplyDetail(replyId, { preferLocal: true })
      .then((response: any) => {
        if (!response?.data) return;
        replyDetails.value = {
          ...replyDetails.value,
          [replyId]: response.data,
        };
      })
      .catch(() => {
        // 补充元数据失败不影响评论正文、点赞和回复等主要功能。
      })
      .finally(() => {
        activeReplyDetailRequests -= 1;
        pumpReplyDetailQueue();
      });
  }
}

function scheduleReplyDetails(ids: string[]) {
  ids.forEach((id) => {
    if (requestedReplyDetailIds.has(id)) return;
    requestedReplyDetailIds.add(id);
    replyDetailQueue.push(id);
  });
  pumpReplyDetailQueue();
}

watch(
  () => isWebBuild ? '' : collectReplyIds([...props.pinnedComments, ...props.comments]).join(','),
  (ids) => { if (ids) scheduleReplyDetails(collectReplyIds([...props.pinnedComments, ...props.comments])); },
  { immediate: true },
);

function initialLikeState(item: any): LikeState {
  const like = item?.userAction?.like;
  const count = Number(item?.likenum ?? item?.likeNum ?? item?.like_num ?? 0);
  return {
    liked: like === 1 || like === '1' || like === true,
    count: Number.isFinite(count) ? Math.max(0, count) : 0,
  };
}

function getLikeState(item: any): LikeState {
  const key = itemKey(item);
  return likeStates.value[key] || initialLikeState(item);
}

function isLiked(item: any): boolean {
  return getLikeState(item).liked;
}

function getLikeCount(item: any): number {
  return getLikeState(item).count;
}

function isLikePending(item: any): boolean {
  return likePending.value[itemKey(item)] === true;
}

function formatLikeCount(count: number): string {
  if (count >= 10000) return `${(count / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(count);
}

async function toggleLike(item: any) {
  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }

  const id = item?.id;
  if (id === undefined || id === null || String(id).trim() === '') return;

  const key = itemKey(item);
  if (isLikePending(item)) return;

  const previous = getLikeState(item);
  const next: LikeState = {
    liked: !previous.liked,
    count: Math.max(0, previous.count + (previous.liked ? -1 : 1)),
  };
  triggerHapticFeedback(next.liked ? 'medium' : 'light');
  likeStates.value = { ...likeStates.value, [key]: next };
  likePending.value = { ...likePending.value, [key]: true };

  try {
    if (next.liked) {
      await CoolapkTauriAPI.likeReply(String(id));
    } else {
      await CoolapkTauriAPI.unlikeReply(String(id));
    }
  } catch (error) {
    likeStates.value = { ...likeStates.value, [key]: previous };
    console.error('Failed to toggle comment like', error);
    // 与动态点赞一致：失败必须显式反馈，否则按钮只是悄悄回弹。
    showToast(getErrorMessage(error, '点赞失败'), 'error');
  } finally {
    const pending = { ...likePending.value };
    delete pending[key];
    likePending.value = pending;
  }
}

type SubReplyState = {
  items: any[];
  nextPage: number;
  lastItem: string;
  hasMore: boolean;
  loaded: boolean;
  loading: boolean;
  error: string;
};

const expandedFloorIds = ref<Set<string>>(new Set());
const subReplyStates = ref<Record<string, SubReplyState>>({});

function subReplyFloorId(floor: any): string {
  return String(floor?.id ?? '').trim();
}

function getEmbeddedSubReplies(floor: any): any[] {
  if (Array.isArray(floor?.replyRows)) return floor.replyRows;
  if (Array.isArray(floor?.rlist)) return floor.rlist;
  return [];
}

function getPositiveNumber(value: unknown): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function getSubReplyTotal(floor: any): number | null {
  const embedded = getEmbeddedSubReplies(floor);
  // replynum 是楼中楼总数，replyRowsCount 是当前动态内嵌的条数；不能把
  // replyRowsMore 当成具体数量，它只是 APK 用来表示“还有更多”的标记。
  const replyNum = getPositiveNumber(floor?.replynum ?? floor?.replyNum);
  if (replyNum !== null) return Math.max(embedded.length, replyNum);

  const embeddedCount = getPositiveNumber(floor?.replyRowsCount);
  return embeddedCount !== null ? Math.max(embedded.length, embeddedCount) : null;
}

function hasExplicitSubReplyMore(floor: any): boolean {
  return getPositiveNumber(floor?.replyRowsMore) !== null;
}

function mergeSubReplyRows(embedded: any[], fetched: any[]): any[] {
  // 尚未加载完整会话时合并本地新增回复；完整分页不经过此预览合并。
  return mergeReplies(fetched, embedded).map(mergeReplyDetail);
}

function getSubReplyRows(floor: any): any[] {
  const floorId = subReplyFloorId(floor);
  const state = floorId ? subReplyStates.value[floorId] : undefined;
  // 完整会话只显示已返回的分页，不能把预览中的末尾回复提前接在第一页后面。
  const rows = state?.loaded
    ? state.items.map(mergeReplyDetail)
    : mergeSubReplyRows(getEmbeddedSubReplies(floor), state?.items || []);
  const visibleRows = rows.filter(item => !deletedCommentIds.value.has(String(item.id)) && !hiddenReplyIds.value.has(String(item.id)));
  return authorOnly.value && !props.preserveApiOrder ? collectAuthorReplies(visibleRows) : visibleRows;
}

function ensureSubReplyState(floor: any): SubReplyState | null {
  const floorId = subReplyFloorId(floor);
  if (!floorId) return null;
  const existing = subReplyStates.value[floorId];
  if (existing) return existing;

  const embedded = getEmbeddedSubReplies(floor);
  const total = getSubReplyTotal(floor);
  const state: SubReplyState = {
    items: [],
    nextPage: 1,
    lastItem: '',
    hasMore: total === null
      ? hasExplicitSubReplyMore(floor)
      : embedded.length < total || hasExplicitSubReplyMore(floor),
    loaded: false,
    loading: false,
    error: '',
  };
  subReplyStates.value = { ...subReplyStates.value, [floorId]: state };
  return state;
}

function updateSubReplyState(floorId: string, patch: Partial<SubReplyState>) {
  const current = subReplyStates.value[floorId];
  if (!current) return;
  subReplyStates.value = {
    ...subReplyStates.value,
    [floorId]: { ...current, ...patch },
  };
}

function hasSubReplyMore(floor: any): boolean {
  const floorId = subReplyFloorId(floor);
  const rows = getSubReplyRows(floor);
  const total = getSubReplyTotal(floor);
  const state = floorId ? subReplyStates.value[floorId] : undefined;
  if (state?.loaded) return state.hasMore;
  if (total !== null && rows.length < total) return true;

  return hasExplicitSubReplyMore(floor) || (state ? state.hasMore : false);
}

function canExpandSubReplies(floor: any): boolean {
  return hasSubReplyMore(floor) || getSubReplyRows(floor).length > getEmbeddedSubReplies(floor).length;
}

function getVisibleSubReplies(floor: any): any[] {
  if (commentSearchTerms.value.length) return searchMatches.value.get(floor) ?? [];
  const rows = getSubReplyRows(floor);
  const floorId = subReplyFloorId(floor);
  const state = floorId ? subReplyStates.value[floorId] : undefined;
  // APK 直接渲染 replyRows；这里不能再固定截断成前两条。只有点击“展开更多”
  // 后拿到的远端分页数据，才由 expandedFloorIds 控制是否显示。
  if (expandedFloorIds.value.has(floorId) || !state?.loaded) return rows;
  return getEmbeddedSubReplies(floor);
}

function getSubReplyLoading(floor: any): boolean {
  const floorId = subReplyFloorId(floor);
  return floorId ? subReplyStates.value[floorId]?.loading === true : false;
}

function getSubReplyError(floor: any): string {
  const floorId = subReplyFloorId(floor);
  return floorId ? subReplyStates.value[floorId]?.error || '' : '';
}

function toggleExpandedFloor(floorId: string) {
  const nextSet = new Set(expandedFloorIds.value);
  if (nextSet.has(floorId)) nextSet.delete(floorId);
  else nextSet.add(floorId);
  expandedFloorIds.value = nextSet;
}

async function toggleExpandSub(floor: any) {
  const floorId = subReplyFloorId(floor);
  if (!floorId) return;
  if (expandedFloorIds.value.has(floorId)) {
    toggleExpandedFloor(floorId);
    return;
  }

  toggleExpandedFloor(floorId);
  const state = ensureSubReplyState(floor);
  if (state && !state.loaded && hasSubReplyMore(floor)) await loadSubReplies(floor, true);
}

async function loadSubReplies(floor: any, reset: boolean) {
  const floorId = subReplyFloorId(floor);
  const feedId = String(props.feedId || '').trim();
  if (!floorId || !feedId) return;

  const state = ensureSubReplyState(floor);
  if (!state || state.loading) return;
  if (!reset && !state.hasMore) return;

  const page = reset ? 1 : state.nextPage;
  const requestedFeedId = feedId;
  updateSubReplyState(floorId, { loading: true, error: '' });

  try {
    const response: any = await CoolapkTauriAPI.getSubReplies(feedId, floorId, page, {
      lastItem: reset ? '' : state.lastItem,
    });
    if (String(props.feedId || '').trim() !== requestedFeedId) return;
    const pageRows = Array.isArray(response?.data) ? response.data : [];
    const previousRows = reset ? [] : state.items;
    const fetchedRows = reset ? pageRows : mergeReplies(state.items, pageRows);
    const total = getSubReplyTotal(floor);
    const cursor = getReplyPageCursor(pageRows);
    const hasMore = hasMoreReplyPages(pageRows, previousRows, fetchedRows, total);

    updateSubReplyState(floorId, {
      items: fetchedRows,
      nextPage: page + 1,
      lastItem: cursor.lastItem || state.lastItem,
      hasMore,
      loaded: true,
      loading: false,
      error: '',
    });
    if (!isWebBuild) scheduleReplyDetails(collectReplyIds(pageRows));
  } catch (error) {
    if (String(props.feedId || '').trim() !== requestedFeedId) return;
    updateSubReplyState(floorId, {
      loading: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function loadMoreSubReplies(floor: any) {
  if (!expandedFloorIds.value.has(subReplyFloorId(floor))) return;
  void loadSubReplies(floor, false);
}

function retrySubReplies(floor: any) {
  const floorId = subReplyFloorId(floor);
  const state = floorId ? subReplyStates.value[floorId] : undefined;
  void loadSubReplies(floor, !state || state.nextPage <= 1);
}

watch(
  () => String(props.feedId || ''),
  () => {
    expandedFloorIds.value = new Set();
    subReplyStates.value = {};
    deletedCommentIds.value = new Set();
  },
);

// 会话页只显示所选评论与它后续的回复，沿用原有楼中楼分页。
watch(() => props.comments[0], floor => {
  if (!props.conversationReplyId || String(floor?.id) !== props.conversationReplyId) return;
  expandedFloorIds.value.add(props.conversationReplyId);
  if (!ensureSubReplyState(floor)?.loaded) void loadSubReplies(floor, true);
}, { immediate: true });

let emojiInsertionRange: Range | null = null;
function toggleEmojiPicker() {
  const selection = window.getSelection();
  // 收起键盘前保存光标，连续选表情仍插入原编辑位置。
  emojiInsertionRange = selection?.rangeCount && inputRef.value?.contains(selection.anchorNode) ? selection.getRangeAt(0).cloneRange() : null;
  showEmojiPicker.value = !showEmojiPicker.value;
  // 移动端用表情面板替代软键盘，插入表情时不主动唤起键盘。
  if (showEmojiPicker.value && (isTouchMobilePlatform() || isCoarsePointer())) inputRef.value?.blur();
  if (showEmojiPicker.value && props.asideLayout && !floatingComposer.value) {
    void nextTick(() => inlineEmojiPanelRef.value?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }));
  }
}

function handleEditorPointerDown() {
  // 移动端浮层收起表情时会移动输入框，等输入框获得焦点再改变布局。
  if (floatingComposer.value && (isTouchMobilePlatform() || isCoarsePointer())) return;
  showEmojiPicker.value = false;
}

function handleEditorFocus() {
  // 软键盘出现前收起表情；桌面端插入表情后的程序聚焦保留面板。
  if (isTouchMobilePlatform() || isCoarsePointer()) showEmojiPicker.value = false;
}

function insertEmoji(name: string) {
  addRecent(name);
  const filename = EMOJI_MAP[name];
  const el = inputRef.value;
  const emojiCode = isSystemEmoji(name) ? name : `[${name}]`;
  if (!el) {
    inputMsg.value += emojiCode;
    return;
  }

  const mobileInput = isTouchMobilePlatform() || isCoarsePointer();
  if (!mobileInput) el.focus({ preventScroll: true });
  const sel = window.getSelection();
  const range = emojiInsertionRange && el.contains(emojiInsertionRange.startContainer) ? emojiInsertionRange : sel?.rangeCount && el.contains(sel.anchorNode) ? sel.getRangeAt(0) : null;
  const img = isSystemEmoji(name) ? document.createTextNode(name) : createEmojiImg(name, filename);

  if (range) {
    range.deleteContents();
    range.insertNode(img);

    const newRange = document.createRange();
    newRange.setStartAfter(img);
    newRange.setEndAfter(img);
    // 移动端只更新保存的光标，修改 Selection 会再次聚焦编辑器并弹出键盘。
    if (!mobileInput && sel) { sel.removeAllRanges(); sel.addRange(newRange); }
    emojiInsertionRange = newRange.cloneRange();
  } else {
    el.appendChild(img);
  }

  inputMsg.value = getEditorText(el);
}

function triggerImageSelect() {
  showEmojiPicker.value = false;
  if (images.value.length >= MAX_IMAGES) {
    showToast(`最多只能添加 ${MAX_IMAGES} 张配图`, 'warning');
    return;
  }
  imageInputRef.value?.click();
}

function selectFavoritePicture(picture: EmojiPicture) {
  if (sending.value) return;
  if (images.value.some(image => image.url === picture.url)) { showToast('已经添加了', 'info'); return; }
  if (images.value.length >= MAX_IMAGES) { showToast(`最多只能添加 ${MAX_IMAGES} 张配图`, 'warning'); return; }
  images.value.push({ url: picture.url, preview: picture.url });
}

function appendImageFiles(files: File[]) {
  if (!files.length) return;
  const remain = MAX_IMAGES - images.value.length;
  if (remain <= 0) {
    showToast(`最多只能添加 ${MAX_IMAGES} 张配图`, 'warning');
    return;
  }
  if (files.length > remain) {
    showToast(`最多只能添加 ${MAX_IMAGES} 张配图，已截取前 ${remain} 张`, 'warning');
  }
  files.slice(0, remain).forEach((file) => {
    const reader = new FileReader();
    reader.onload = () => {
      images.value.push({ file, preview: String(reader.result) });
    };
    reader.readAsDataURL(file);
  });
}

function handleImageSelected(e: Event) {
  const target = e.target as HTMLInputElement;
  const files = target.files ? Array.from(target.files) : [];
  target.value = '';
  if (files.length === 0) return;
  appendImageFiles(files);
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

  if (imageFiles.length > 0) {
    e.preventDefault();
    appendImageFiles(imageFiles);
    return;
  }

  const text = clipboardData.getData('text/plain');
  if (text) {
    e.preventDefault();
    const el = inputRef.value;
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
    inputMsg.value = getEditorText(el);
  }
}

function removeImage(index: number) {
  if (sending.value) return;
  images.value.splice(index, 1);
}

function handleCollapse() {
  flushDraft();
  emit('collapse');
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    handleSend();
  } else if (e.key === 'Escape') {
    e.preventDefault();
    if (props.standaloneTarget) {
      closeComposer();
    } else if (replyTargetUser.value) {
      clearReplyTarget();
    } else if (!props.hideCollapseButton) {
      handleCollapse();
    }
  }
}

function resolveUploadedUrl(data: any): string {
  let url = '';
  if (typeof data === 'string') {
    url = data;
  } else if (data && typeof data === 'object') {
    url = data.url || data.pic || data.path || data.filename || '';
  }
  if (!url) throw new Error('上传图片失败：服务端未返回图片地址');
  if (url.startsWith('//')) url = `https:${url}`;
  else if (url.startsWith('/')) url = `https://image.coolapk.com${url}`;
  return url;
}

function buildFinalMessage(text: string): string {
  const base = text.trim();
  if (
    settingsStore.settings.publishDeviceSignature &&
    settingsStore.settings.deviceSignature &&
    base.length > 0
  ) {
    return `${base}\n来自 ${settingsStore.settings.deviceSignature.trim()}`;
  }
  return base;
}

function setReplyTarget(username?: string, replyId?: string | number) {
  if (repliesClosed.value) { showToast('动态已关闭回复'); return; }
  if (!username) return;
  // 桌面回复使用浮层输入，避免浏览器把顶部编辑框滚入视口。
  if (!props.officialDetail && !floatingReplyComposer.value) {
    inlineComposerHeight.value = sectionRef.value?.querySelector<HTMLElement>('.inline-composer-layer')?.getBoundingClientRect().height || 0;
    floatingReplyComposer.value = true;
  }
  composerOpen.value = true;
  replyTargetUser.value = username;
  replyTargetId.value = replyId ? String(replyId) : '';
  nextTick(() => {
    inputRef.value?.focus({ preventScroll: true });
  });
}

const composerBackdropPressed = ref(false);

function handleComposerBackdropClick() {
  // 软键盘切换会移动浮层，只有从遮罩开始的点击才能关闭编辑框。
  if (!composerBackdropPressed.value) return;
  closeComposer();
}

function closeComposer() {
  composerBackdropPressed.value = false;
  if (props.standaloneTarget) {
    if (!sending.value) emit('close-composer');
    return;
  }
  composerOpen.value = false;
  clearReplyTarget();
}

function clearReplyTarget() {
  // 收起输入框/取消回复目标时，把仍在防抖窗口内的草稿立即落盘。
  flushDraft();
  if (floatingReplyComposer.value) { floatingReplyComposer.value = false; composerOpen.value = false; }
  replyTargetUser.value = '';
  replyTargetId.value = '';
}

/** 只合并回复所属楼层，不清空主评论和已加载的楼中楼分页。 */
async function updateRepliedFloor(feedId: string, replyId: string, returnedReply: any) {
  if (String(props.feedId) !== feedId) return;
  const floor = nestedComments.value.find(item => String(item.id) === replyId || getSubReplyRows(item).some(sub => String(sub.id) === replyId));
  if (!floor) return;
  const floorId = subReplyFloorId(floor);
  try {
    const hasReplyData = returnedReply && !Array.isArray(returnedReply) && returnedReply.id;
    const rows = hasReplyData ? [returnedReply] : getReplyData(await CoolapkTauriAPI.getSubReplies(feedId, floorId, 1, { lastItem: '' }));
    if (String(props.feedId) !== feedId) return;
    const state = ensureSubReplyState(floor);
    if (!state) return;
    // 成功返回的回复直接追加；接口未返回回复内容时，仅补取当前楼层第一页。
    updateSubReplyState(floorId, { items: mergeReplies(state.items, rows).map(mergeReplyDetail) });
    expandedFloorIds.value = new Set([...expandedFloorIds.value, floorId]);
  } catch (error) {
    logDiagnostic('warn', 'comment', 'reply_floor_refresh_failed', summarizeDiagnosticError(error));
  }
}

function handleClickOutside(event: MouseEvent) {
  if (showEmojiPicker.value && emojiContainerRef.value && !emojiContainerRef.value.contains(event.target as Node) && !inlineEmojiPanelRef.value?.contains(event.target as Node)) {
    showEmojiPicker.value = false;
  }
}

function handleContextReplyComment(event: Event) {
  const detail = (event as CustomEvent<{ feedId?: string | number; username?: string; commentId?: string | number }>).detail;
  if (String(detail?.feedId || '') !== String(props.feedId || '')) return;
  setReplyTarget(detail?.username || '酷友', detail?.commentId);
}

function bindGlobalListeners() {
  // 捕获阶段先判断面板外部点击，避免评论卡片的 @click.stop 阻断关闭。
  window.addEventListener('click', handleClickOutside, true);
  document.addEventListener('visibilitychange', handleRelativeTimeVisibilityChange);
  if (!props.standaloneTarget) window.addEventListener('coolapk-context-reply-comment', handleContextReplyComment);
}

function unbindGlobalListeners() {
  window.removeEventListener('click', handleClickOutside, true);
  document.removeEventListener('visibilitychange', handleRelativeTimeVisibilityChange);
  window.removeEventListener('coolapk-context-reply-comment', handleContextReplyComment);
}

onMounted(() => {
  sectionActive = true;
  bindGlobalListeners();
  startRelativeTimeTicker();
  if (inputRef.value) {
    Object.defineProperty(inputRef.value, 'value', {
      get() {
        return inputMsg.value;
      },
      set(val: string) {
        inputMsg.value = String(val ?? '');
        syncMsgToEditor(String(val ?? ''));
      },
      configurable: true,
    });
  }
  void restoreDraft();
  if (props.standaloneTarget) inputRef.value?.focus({ preventScroll: true });
  void nextTick(refreshLoadMoreObserver);
});

function handleActivated() {
  sectionActive = true;
  bindGlobalListeners();
  startRelativeTimeTicker();
  void nextTick(refreshLoadMoreObserver);
}

function handleDeactivated() {
  sectionActive = false;
  stopRelativeTimeTicker();
  unbindGlobalListeners();
  disconnectLoadMoreObserver();
}

onActivated(handleActivated);
onDeactivated(handleDeactivated);
onUnmounted(() => {
  sectionActive = false;
  stopRelativeTimeTicker();
  unbindGlobalListeners();
  disconnectLoadMoreObserver();
});

function handleCommentTextClick(e: MouseEvent, c: any) {
  // 选中文本准备复制时不触发点击回复；抖动形成的选区会清掉后照常点击。
  const pointerStart = consumeCommentPointerStart();
  if (shouldSkipClickForSelection(e, pointerStart)) return;
  // 点中了评论内的链接则交给统一链接处理，否则视为点击评论（设置为回复对象）
  if ((e.target as HTMLElement).closest('a')) {
    if (handleCommentMoreClick(e, c)) return;
    handleAnchorClick(router, e);
    return;
  }
  setReplyTarget(c.username || c.userInfo?.username, c.id);
}

function handleSubReplyTextClick(e: MouseEvent, sub: any) {
  if (!handleCommentMoreClick(e, sub)) handleAnchorClick(router, e);
}

function handleCommentMoreClick(e: MouseEvent, comment: any): boolean {
  const anchor = (e.target as HTMLElement).closest('a');
  if (!anchor?.textContent?.trim().includes('查看更多')) return false;
  e.preventDefault();
  e.stopPropagation();
  const replyId = String(comment?.id ?? '').trim();
  const feedId = String(props.feedId ?? '').trim();
  // 只记录所属动态和评论 ID，便于从用户诊断日志定位原文章，不记录正文。
  logDiagnostic('info', 'comment', 'expand_requested', `feed_id=${feedId} reply_id=${replyId}`);
  if (!replyId) return true;
  // 评论的“查看更多”指向评论 ID，必须读取评论详情，不能作为动态 ID 打开。
  void CoolapkTauriAPI.getReplyDetail(replyId).then((response: any) => {
    const message = response?.data?.message;
    if (typeof message !== 'string' || !message.trim() || hasFeedMoreSuffix(message)) throw new Error('评论详情没有返回完整正文');
    replyDetails.value = { ...replyDetails.value, [replyId]: { ...replyDetails.value[replyId], ...response.data } };
    logDiagnostic('info', 'comment', 'expand_succeeded', `feed_id=${feedId} reply_id=${replyId}`);
  }).catch((error: unknown) => {
    logDiagnostic('warn', 'comment', 'expand_failed', `feed_id=${feedId} reply_id=${replyId} reason=${summarizeDiagnosticError(error)}`);
    showToast('加载完整评论失败，请稍后重试', 'error');
  });
  return true;
}

function openCommentUser(comment: any) {
  const uid = normalizeUserUid(comment.uid || comment.fromUid || comment.userId || comment.userInfo?.uid);
  if (uid) void router.push(`/user/${encodeURIComponent(uid)}`);
}

function handleSubReplyClick(e: MouseEvent, sub: any, floor: any) {
  // 选中文本准备复制时不触发点击回复；抖动形成的选区会清掉后照常点击。
  const pointerStart = consumeCommentPointerStart();
  if (shouldSkipClickForSelection(e, pointerStart)) return;
  const target = e.target as HTMLElement;
  if (target.closest('a') || target.closest('button') || target.closest('.comment-image-grid')) return;
  setReplyTarget(sub.username || sub.fromUserName, sub.id || floor.id);
}

/**
 * 判断是否为原动态作者 (楼主)
 */
function isAuthor(commentItem: any) {
  const authorUid = String(props.feedUid || '');
  const authorName = String(props.feedUsername || '');
  const itemUid = getCommentUid(commentItem);
  const itemName = String(commentItem.username || commentItem.userInfo?.username || '');

  if ([commentItem.isAuthor, commentItem.is_author, commentItem.isFeedAuthor].some(value => Number(value) === 1)) {
    return true;
  }

  if (authorUid && itemUid) return authorUid === itemUid;
  if (authorName && itemName && authorName === itemName) return true;
  return false;
}

function collectAuthorReplies(items: any[]): any[] {
  const result: any[] = [];
  items.forEach((item) => {
    const children = Array.isArray(item?.replyRows) ? item.replyRows : [];
    if (isAuthor(item)) {
      const authorChildren = collectAuthorReplies(children);
      result.push({ ...item, replyRows: authorChildren, replyRowsCount: authorChildren.length });
    } else {
      result.push(...collectAuthorReplies(children));
    }
  });
  return result;
}

function filterAuthorOnlyComments(comments: any[]): any[] {
  const result: any[] = [];
  comments.forEach((floor) => {
    const authorReplies = collectAuthorReplies(getSubReplyRows(floor));
    if (isAuthor(floor)) {
      result.push({ ...floor, replyRows: authorReplies, replyRowsCount: authorReplies.length });
    } else if (authorReplies.length > 0) {
      result.push({ ...floor, replyRows: authorReplies, replyRowsCount: authorReplies.length, authorOnlyContext: true });
    }
  });
  return result;
}

const sectionRef = ref<HTMLElement | null>(null);
const targetComments = ref<any[]>([]);
const targetReplyError = ref('');
const deletedCommentIds = ref<Set<string>>(new Set());
const locallyPinnedReplies = ref<any[] | null>(null);
const releasedPinnedReplies = ref<any[]>([]);
const pinnedReplies = computed(() => locallyPinnedReplies.value ?? props.pinnedComments);
watch(() => props.pinnedComments, () => { locallyPinnedReplies.value = null; });
const pinnedCommentIds = computed(() => new Set(pinnedReplies.value.map(item => String(item.id))));
function isPinnedComment(comment: any): boolean {
  return pinnedCommentIds.value.has(String(comment.id));
}

const canManageReplies = computed(() => Boolean(props.feedId && props.feedUid && authStore.isLoggedIn && String(props.feedUid) === String(authStore.user?.uid)));
const forwardReply = ref<{ row: any; link: string } | null>(null);
const privateReply = ref<{ row: any; link: string } | null>(null);
const replyManagePending = ref(false);
const hiddenReplyIds = ref(new Set<string>());
const hiddenRepliesOpen = ref(false);
const hiddenReplies = ref<any[]>([]);
const hiddenRepliesLoading = ref(false);
const hiddenRepliesDone = ref(false);
const hiddenRepliesError = ref('');
let hiddenRepliesPage = 1;
let replyContextVersion = 0;
let hiddenRepliesRequest = 0;

function handleReplyAction(event: Event, row: any, canPin: boolean) {
  if (!props.feedId || !row.id || replyManagePending.value) return;
  const action = (event as CustomEvent<string>).detail;
  if (action === 'forward' || action === 'private') {
    if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
    const link = buildCoolapkReplyLink(props.feedId, row.id);
    if (action === 'forward') forwardReply.value = { row, link };
    else privateReply.value = { row, link };
  } else if ((action === 'pin' && canPin) || (action === 'hide' && !isOwn(row))) {
    void manageReply(action, row);
  }
}

function openHiddenReplies() {
  hiddenRepliesOpen.value = true;
  hiddenReplies.value = [];
  hiddenRepliesDone.value = false;
  hiddenRepliesLoading.value = false;
  hiddenRepliesPage = 1;
  void loadHiddenReplies();
}

async function loadHiddenReplies() {
  if (!canManageReplies.value || hiddenRepliesLoading.value || hiddenRepliesDone.value) return;
  const request = ++hiddenRepliesRequest;
  const feedId = String(props.feedId);
  hiddenRepliesLoading.value = true;
  hiddenRepliesError.value = '';
  try {
    const rows = getReplyData(await CoolapkTauriAPI.getHiddenReplies(feedId, hiddenRepliesPage));
    if (request !== hiddenRepliesRequest) return;
    const merged = mergeReplies(hiddenReplies.value, rows);
    hiddenRepliesDone.value = merged.length === hiddenReplies.value.length;
    hiddenReplies.value = merged;
    hiddenRepliesPage++;
  } catch (error) {
    if (request === hiddenRepliesRequest) hiddenRepliesError.value = getErrorMessage(error, '请稍后重试');
  } finally {
    if (request === hiddenRepliesRequest) hiddenRepliesLoading.value = false;
  }
}

function applyPinnedReplies(rows: any[]) {
  // 置顶区可能独立于普通分页。取消或替换后保留旧置顶回复，避免楼层凭空消失。
  releasedPinnedReplies.value = mergeReplies(releasedPinnedReplies.value, pinnedReplies.value.filter(reply => !rows.some(row => String(row.id) === String(reply.id))));
  locallyPinnedReplies.value = rows;
  emit('pinned-comments-change', rows);
}

async function manageReply(action: 'pin' | 'hide' | 'restore', row: any) {
  const replyId = String(row?.id ?? '');
  if (!replyId || !canManageReplies.value || replyManagePending.value) return;
  const context = replyContextVersion;
  const feedId = String(props.feedId);
  const top = !isPinnedComment(row);
  replyManagePending.value = true;
  try {
    if (action === 'pin' && top) {
      const confirmed = await requestConfirmation({ title: '置顶回复', message: '确定置顶这条回复吗？已有的置顶回复会被替换。', confirmText: '置顶' });
      if (!confirmed) return;
    }
    if (action === 'hide') {
      const confirmed = await requestConfirmation({ title: '隐藏回复', message: '隐藏后会减少这条回复的曝光，之后可以在「隐藏的回复」中恢复。', confirmText: '隐藏' });
      if (!confirmed) return;
    }
    if (context !== replyContextVersion || !canManageReplies.value) return;
    if (action === 'pin') await CoolapkTauriAPI.setFeedReplyTop(feedId, replyId, top);
    else await CoolapkTauriAPI.setFeedReplyHidden(feedId, replyId, action === 'hide');
    if (context !== replyContextVersion) return;
    if (action === 'pin') applyPinnedReplies(top ? [row] : []);
    if (action === 'hide') hiddenReplyIds.value.add(replyId);
    if (action === 'restore') {
      hiddenReplyIds.value.delete(replyId);
      if (hiddenRepliesOpen.value) openHiddenReplies();
      emit('retry-comments');
    }
    showToast(action === 'pin' ? (top ? '回复已置顶' : '已取消置顶') : action === 'hide' ? '回复已隐藏' : '已取消隐藏');
  } catch (error) {
    if (context === replyContextVersion) showToast(getErrorMessage(error, '回复操作失败'), 'error');
  } finally {
    if (context === replyContextVersion) replyManagePending.value = false;
  }
}

function closeReplyOverlays() {
  forwardReply.value = null;
  privateReply.value = null;
  hiddenRepliesOpen.value = false;
}

watch([() => props.feedId, () => authStore.user?.uid, () => authStore.isLoggedIn], () => {
  replyContextVersion++;
  hiddenRepliesRequest++;
  replyManagePending.value = false;
  locallyPinnedReplies.value = null;
  releasedPinnedReplies.value = [];
  hiddenReplyIds.value = new Set();
  closeReplyOverlays();
});
onDeactivated(closeReplyOverlays);
let targetRequest = 0;
let scrolledTarget = '';
let stopTargetAnchor: (() => void) | undefined;

const commentSearchOpen = ref(false);
const commentSearchInput = ref<HTMLInputElement>();
const commentSearchQuery = ref('');
const commentSearchTerms = computed(() => commentSearchQuery.value.toLowerCase().split(/\s+/).filter(Boolean));
const commentSearchLoading = ref(false);
const commentSearchComplete = ref(false);
const commentSearchError = ref('');
const searchFloors = ref<any[]>([]);
let searchController: AbortController | undefined;

/**
 * 自动树形构建算法 (Tree Aggregation)：
 * 将平铺的回复数组聚合成真实的【一级楼层 -> 二级楼中楼 (replyRows)】嵌套树！
 */
const nestedComments = computed(() => {
  // 官方 topReplyRows 独立于普通分页；置顶优先、按 ID 去重。
  const pinned = pinnedReplies.value.filter(item => !authorOnly.value || isAuthor(item));
  const local = mergeReplies(mergeReplies(props.comments || [], targetComments.value), releasedPinnedReplies.value);
  const comments = mergeReplies(pinned, commentSearchTerms.value.length ? mergeReplies(local, searchFloors.value) : local)
    .filter(item => !deletedCommentIds.value.has(String(item.id)) && !hiddenReplyIds.value.has(String(item.id)));
  if (!comments.length) return [];

  const topMap = new Map<string, any>();
  const topList: any[] = [];
  const orphanSubs: any[] = [];

  // 第一遍扫描：识别一级楼层与已有 replyRows
  const feedIdStr = String(props.feedId || '');

  comments.forEach((rawItem) => {
    const enrichedItem = mergeReplyDetail(rawItem);
    const item = {
      ...enrichedItem,
      replyRows: Array.isArray(rawItem.replyRows)
        ? rawItem.replyRows.map(mergeReplyDetail)
        : Array.isArray(rawItem.rlist)
          ? rawItem.rlist.map(mergeReplyDetail)
          : [],
    };

    const ridStr = String(item.rid || '0');
    const rridStr = String(item.rrid || '0');

    // 只有当 rid/rrid 既不为 '0' 也不等于原动态 feedId 时，才是楼中楼二层回复
    const isSub = Boolean(
      (rridStr !== '0' && rridStr !== feedIdStr) ||
      (ridStr !== '0' && ridStr !== feedIdStr)
    );

    if (!isSub) {
      topMap.set(String(item.id), item);
      topList.push(item);
    } else {
      orphanSubs.push(item);
    }
  });

  // 第二遍扫描：将游离的二级回复按 parent ID (rid/rrid) 挂载到父级楼层中
  orphanSubs.forEach((subItem) => {
    const parentId = String(subItem.rrid || subItem.rid || '');
    if (parentId && topMap.has(parentId)) {
      const parent = topMap.get(parentId);
      parent.replyRows = mergeReplies(parent.replyRows, [subItem]);
    } else {
      // 如果找不到父级，自身升格为楼层，但内嵌其回复关系
      topList.push({
        ...subItem,
        replyRows: subItem.replyRows || []
      });
    }
  });

  // 保留原预览；完整分页由 getSubReplyRows 读取，避免展开污染收起后的显示。

  return topList;
});

const sortedComments = computed(() => {
  // 应用页通过官方 listType 请求排序，不能再按全局评论设置重排。
  const visibleComments = authorOnly.value ? filterAuthorOnlyComments(nestedComments.value) : nestedComments.value;
  // APK 的楼主筛选由 fromFeedAuthor=1 决定顺序，不叠加当前排序按钮的本地排序。
  const rows = props.preserveApiOrder ? nestedComments.value
    : authorOnly.value ? visibleComments : sortComments(visibleComments, commentSortMode.value);
  // 切换最新/热门时，仍保留官方置顶区，普通楼层保持各自排序。
  const pinned = nestedComments.value.filter(item => isPinnedComment(item));
  const visibleById = new Map(rows.map(item => [String(item.id), item]));
  return [...pinned.filter(item => visibleById.has(String(item.id))).map(item => visibleById.get(String(item.id))),
    ...rows.filter(item => !isPinnedComment(item))];
});

function closeCommentSearch() {
  commentSearchOpen.value = false;
  commentSearchQuery.value = '';
  commentSearchComplete.value = false;
  commentSearchLoading.value = false;
  commentSearchError.value = '';
  searchFloors.value = [];
  searchController?.abort();
}

async function toggleCommentSearch() {
  if (commentSearchOpen.value) return closeCommentSearch();
  commentSearchOpen.value = true;
  await nextTick();
  commentSearchInput.value?.focus();
}

watch(() => props.feedId, closeCommentSearch);
onDeactivated(closeCommentSearch);
onUnmounted(() => searchController?.abort());

async function loadAllCommentsForSearch() {
  if (commentSearchLoading.value) return;
  const signal = (searchController = new AbortController()).signal;
  commentSearchLoading.value = true;
  commentSearchError.value = '';
  try {
    await loadStatisticsReplies({ id: props.feedId, replynum: Number(props.totalCommentCount) || undefined, topReplyRows: pinnedReplies.value }, signal, (_, floors) => { searchFloors.value = floors; });
    if (!signal.aborted) commentSearchComplete.value = true;
  } catch (error) {
    if (!signal.aborted) commentSearchError.value = error instanceof Error ? error.message : '评论加载失败';
  } finally {
    if (!signal.aborted) commentSearchLoading.value = false;
  }
}

const searchMatches = computed(() => {
  const terms = commentSearchTerms.value;
  const matches = new Map<any, any[]>();
  if (!terms.length) return matches;
  const fetchedById = new Map(searchFloors.value.map(floor => [String(floor.id), floor]));
  function match(item: any) {
    const name = item.username || item.fromUserName || item.userInfo?.username || '';
    const text = `${name} ${htmlToPlainText(getCommentText(item), true, ' ')}`.toLowerCase();
    return terms.every(term => text.includes(term));
  }
  // 命中楼中楼时保留父评论，并用原列表渲染匹配的回复。
  for (const floor of sortedComments.value) {
    const fetched = fetchedById.get(String(floor.id));
    const extra = fetched ? getEmbeddedSubReplies(fetched) : [];
    const children = mergeReplies(getSubReplyRows(floor), extra)
      .filter(reply => !deletedCommentIds.value.has(String(reply.id)) && (!authorOnly.value || isAuthor(reply)));
    const matchingChildren = children.filter(match);
    if (match(floor) || matchingChildren.length) matches.set(floor, matchingChildren);
  }
  return matches;
});
const visibleComments = computed(() => commentSearchTerms.value.length ? [...searchMatches.value.keys()] : sortedComments.value);

// 同一回复可能同时出现在楼中楼预览和完整楼层中，只突出更紧凑的楼中楼目标。
const hasInlineTargetReply = computed(() => Boolean(props.targetReplyId) && sortedComments.value.some(
  floor => getVisibleSubReplies(floor).some(reply => String(reply.id) === props.targetReplyId),
));

async function loadTargetReply() {
  stopTargetAnchor?.();
  stopTargetAnchor = undefined;
  const request = ++targetRequest;
  const replyId = props.targetReplyId;
  const feedId = String(props.feedId || '');
  targetComments.value = [];
  targetReplyError.value = '';
  scrolledTarget = '';
  if (!replyId || !feedId) return;
  try {
    const response = await CoolapkTauriAPI.getReplyDetail(replyId);
    if (request !== targetRequest) return;
    const reply = response?.data;
    if (String(reply?.id || '') !== replyId) throw new Error('这条评论不存在或已被删除');
    const replyFeedId = String(reply.feedId || reply.feed_id || '');
    if (replyFeedId && replyFeedId !== feedId) throw new Error('这条评论不属于当前动态');
    // rrid 表示根楼层，rid 表示被回复的评论；根楼层不在首屏时单独补齐。
    const parentId = String(reply.rrid && String(reply.rrid) !== '0' ? reply.rrid : reply.rid || '');
    let parent: any = null;
    if (parentId && parentId !== '0' && parentId !== feedId && parentId !== replyId) {
      const parentResponse = await CoolapkTauriAPI.getReplyDetail(parentId);
      if (request !== targetRequest) return;
      parent = parentResponse?.data;
      if (String(parent?.id || '') !== parentId) throw new Error('评论所在楼层不存在或已被删除');
      expandedFloorIds.value = new Set([...expandedFloorIds.value, parentId]);
    }
    authorOnly.value = false;
    targetComments.value = parent ? [parent, reply] : [reply];
  } catch (error) {
    // Tauri 的后端错误可能直接以字符串返回，保留具体原因供用户判断和重试。
    if (request === targetRequest) targetReplyError.value = error instanceof Error ? error.message : typeof error === 'string' && error.trim() ? error : '目标评论加载失败';
  }
}

watch([() => props.feedId, () => props.targetReplyId], () => { void loadTargetReply(); }, { immediate: true });
onUnmounted(() => { targetRequest++; stopTargetAnchor?.(); });
onDeactivated(() => { stopTargetAnchor?.(); stopTargetAnchor = undefined; });

async function scrollToTargetReply() {
  const key = `${props.feedId}:${props.targetReplyId}`;
  if (routeNavigationIsHistory.value || !props.targetReplyId || props.loading || scrolledTarget === key) return;
  await nextTick();
  const target = sectionRef.value?.querySelector<HTMLElement>('.notification-comment-target');
  if (!target) return;
  target.scrollIntoView?.({ block: 'center', behavior: 'auto' });
  // 正文、图片和楼层高度随后变化时保持目标可见，用户开始操作后不再拉回。
  stopTargetAnchor?.();
  stopTargetAnchor = trackInitialScrollAnchor(target, () => target.scrollIntoView?.({ block: 'center', behavior: 'auto' }));
  scrolledTarget = key;
}
watch([sortedComments, () => props.loading, () => props.error], () => { void scrollToTargetReply(); }, { flush: 'post' });
onActivated(() => { scrolledTarget = ''; void scrollToTargetReply(); });

const commentCount = computed(() => {
  const total = props.totalCommentCount;
  if (total !== undefined && total !== null && total !== '') {
    const parsed = Number(total);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return nestedComments.value.length;
});

watch(
  [
    () => props.hasMoreComments,
    () => props.loadingMoreComments,
    () => props.loadMoreError,
    () => sortedComments.value.length,
    loadMoreSentinel,
  ],
  () => {
    void nextTick(refreshLoadMoreObserver);
  },
  { flush: 'post' },
);

async function handleSend() {
  if (repliesClosed.value) return;
  const rawMsg = inputMsg.value.trim();
  if (!rawMsg && images.value.length === 0) return;
  if (sending.value) return;

  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }

  const currentFeedId = props.feedId;
  const draftAccount = currentDraftAccount();
  if (!currentFeedId) {
    emit('send-comment', rawMsg);
    inputMsg.value = '';
    images.value = [];
    clearReplyTarget();
    return;
  }

  const proceedSubmit = async () => {
    if (sending.value) return;
    sending.value = true;
    imageUploadTotal.value = images.value.filter(image => !image.url && image.file).length;
    uploadingImages.value = imageUploadTotal.value > 0;
    uploadedCount.value = 0;

    try {
      // 在查询设备 ID 前占用提交状态，连续点击只允许进入一次发送流程。
      if (!settingsStore.settings.deviceFingerprint.deviceId?.trim() && !(await hasActiveShuzilmDeviceId())) {
        openShuzilmGuide({ reason: 'missing_id', onConfirmContinue: () => { void proceedSubmit(); } });
        return;
      }
      let pic = '';
      if (images.value.length > 0) {
        const urls: string[] = [];
        for (const img of images.value) {
          if (img.url) { urls.push(img.url); continue; }
          if (!img.file) throw new Error('评论图片尚未准备好');
          const bytes = new Uint8Array(await img.file.arrayBuffer());
          const contentType = img.file.type || 'image/jpeg';
          const res = await CoolapkTauriAPI.uploadImage(bytes, img.file.name, contentType, 'feed');
          img.url = resolveUploadedUrl(res?.data);
          urls.push(img.url);
          uploadedCount.value += 1;
        }
        pic = urls.join(',');
      }

      // 官方 ReplyActivity 为纯图片回复补上 [图片]，服务端不接受空正文。
      const finalMessage = buildFinalMessage(rawMsg || (pic ? '[图片]' : ''));
      const targetRid = replyTargetId.value || props.conversationReplyId || undefined;
      const executeReply = async (postToken?: string) => {
        if (props.standaloneTarget && (!authStore.isLoggedIn || currentDraftAccount() !== draftAccount)) {
          throw new Error('登录账号已切换，请重新打开回复');
        }
        if (postToken) {
          return await CoolapkTauriAPI.replyFeed(
            String(currentFeedId),
            finalMessage,
            targetRid,
            pic || undefined,
            postToken
          );
        }
        return await CoolapkTauriAPI.replyFeed(
          String(currentFeedId),
          finalMessage,
          targetRid,
          pic || undefined
        );
      };

      let res: any;
      try {
        res = await executeReply();
      } catch (err: any) {
        const captchaParams = extractCaptchaParamsFromResponse(err);
        if (captchaParams?.captchaId) {
          showToast('正在调起安全滑块验证...', 'info');
          const token = await verifyWithCaptcha(captchaParams.captchaId);
          res = await executeReply(token);
        } else if (isRiskControlError(err)) {
          showToast('酷安服务端风控拦截（需官方设备认证），发表失败', 'error');
          openShuzilmGuide({
            reason: 'risk_controlled',
            message: '请求被酷安服务端拦截。请到设备信息设置粘贴手机官方酷安复制的设备日志，保存后重试。',
            onConfirmContinue: () => {
              void proceedSubmit();
            },
          });
          return;
        } else {
          throw err;
        }
      }

      if (res && res.code !== 200) {
        const captchaParams = extractCaptchaParamsFromResponse(res);
        if (captchaParams?.captchaId) {
          showToast('正在调起安全滑块验证...', 'info');
          const token = await verifyWithCaptcha(captchaParams.captchaId);
          res = await executeReply(token);
        } else if (isRiskControlError(res)) {
          showToast('酷安服务端风控拦截（需官方设备认证），发表失败', 'error');
          openShuzilmGuide({
            reason: 'risk_controlled',
            message: '请求被酷安服务端拦截。请到设备信息设置粘贴手机官方酷安复制的设备日志，保存后重试。',
            onConfirmContinue: () => {
              void proceedSubmit();
            },
          });
          return;
        }
      }

      if (res && res.code === 200) {
      // 发表成功后草稿已作废：先丢弃待写入的防抖任务，避免旧正文被写回。
      cancelPendingDraft();
      await clearCommentDraft(props.standaloneTarget ? draftAccount : currentDraftAccount(), currentFeedId, targetRid);
      inputMsg.value = '';
      if (inputRef.value) {
        inputRef.value.innerHTML = '';
      }
      images.value = [];
      if (!props.standaloneTarget) clearReplyTarget();
      if (props.officialDetail) composerOpen.value = false;
      showEmojiPicker.value = false;
      showToast('评论发表成功');
      emit('send-comment', rawMsg);
      if (props.standaloneTarget) return;
      // 楼中楼回复只补齐当前楼层，保留主评论分页和已展开的楼层；
      // 主评论把接口返回的新评论交给宿主就地插入，不再 emit retry-comments 整页重拉。
      const createdComment = res.data && typeof res.data === 'object'
        ? (Array.isArray(res.data) ? res.data[0] : res.data)
        : undefined;
      if (targetRid) {
        await updateRepliedFloor(String(currentFeedId), targetRid, res.data);
        emit('comment-created', { comment: createdComment, replyId: String(targetRid) });
      } else {
        emit('comment-created', { comment: createdComment });
        // 兼容只监听 retry-comments 的老宿主（详情页/话题/商品等），否则新评论要手动刷新才出现。
        if (!hasCommentCreatedListener()) emit('retry-comments');
      }
    } else {
      showToast(res?.message || '评论发表失败', 'error');
    }
  } catch (err: any) {
    showToast(getErrorMessage(err, '发表评论异常'), 'error');
  } finally {
    uploadingImages.value = false;
    sending.value = false;
  }
  };

  await proceedSubmit();
}
</script>

<style scoped>
.reply-closed-note { padding: 12px 0; color: var(--text-secondary); }
.hidden-replies { max-height: min(520px, 52dvh); overflow: auto; }
.hidden-reply { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--border-light); }
.hidden-reply-copy { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.hidden-reply-copy p { margin: 4px 0 0; color: var(--text-secondary); white-space: pre-wrap; }

.notification-comment-target {
  background: var(--primary-light, rgba(0, 190, 100, 0.1));
  outline: 2px solid var(--primary-color, #00b968);
  outline-offset: -2px;
  border-radius: 8px;
  scroll-margin-block: 80px;
  animation: notificationCommentPulse 1.5s cubic-bezier(0.22, 1, 0.36, 1);
}

@keyframes notificationCommentPulse {
  0% {
    background: var(--primary-light, rgba(0, 190, 100, 0.24));
    box-shadow: 0 0 0 6px color-mix(in srgb, var(--primary-color, #00b968) 20%, transparent);
  }
  50% {
    background: var(--primary-light, rgba(0, 190, 100, 0.16));
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--primary-color, #00b968) 10%, transparent);
  }
  100% {
    background: var(--primary-light, rgba(0, 190, 100, 0.1));
    box-shadow: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .notification-comment-target {
    animation: none;
  }
}
.official-detail-comments { margin: 0 !important; padding: 0 16px 16px !important; border: 0 !important; border-radius: 0 !important; background: var(--surface) !important; }
.official-detail-comments .comment-toolbar { position: sticky; top: 60px; z-index: 5; align-items: center; gap: 8px; margin-bottom: 8px; background: var(--surface); padding: 6px 0 8px; border: 0; scroll-margin-top: 70px; }
.official-detail-comments .comment-toolbar-main { gap: 6px 10px; }
.official-detail-comments .comment-toolbar-main:not(:last-child) .comment-title,
.official-detail-comments .comment-title { font-size: 14px; font-weight: 400; line-height: 1.4; white-space: nowrap; }
.official-detail-comments .comment-sort {
  display: inline-flex;
  border-radius: var(--radius-pill, 999px);
  padding: 2px;
  gap: 1px;
  background-color: var(--detail-control-fill, var(--surface-hover));
  background-image: var(--detail-control-gradient, none);
  border-color: var(--detail-control-border, var(--border-light));
  box-shadow: var(--detail-control-shadow, none);
  -webkit-backdrop-filter: blur(10px) saturate(140%);
  backdrop-filter: blur(10px) saturate(140%);
}
.official-detail-comments .comment-sort-button {
  min-width: 0;
  font-size: 12px;
  line-height: 16px;
  padding: 3px 10px;
  border: 0;
  border-radius: var(--radius-pill, 999px);
  background: transparent;
  box-shadow: none;
  color: var(--text-secondary);
  font-weight: 400;
}
.official-detail-comments .comment-sort-button.is-active {
  background-color: var(--detail-control-active-fill, var(--surface));
  background-image: var(--detail-control-active-gradient, none);
  box-shadow: var(--detail-control-active-shadow, none);
  color: var(--text-primary);
  font-weight: 600;
}
.official-detail-comments .comment-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  box-shadow: none;
}
.official-detail-comments .comment-hidden-trigger > span {
  display: none;
}
.official-detail-comments .comment-toolbar-action {
  width: 28px;
  height: 28px;
  min-width: 28px;
  min-height: 28px;
  padding: 0;
  border: 1px solid var(--detail-control-border, var(--border-light));
  border-radius: var(--radius-pill, 999px);
  background-color: var(--detail-control-fill, var(--surface-hover));
  background-image: var(--detail-control-gradient, none);
  box-shadow: var(--detail-control-shadow, none);
  color: var(--text-secondary);
  font-size: 12px;
  -webkit-backdrop-filter: blur(10px) saturate(140%);
  backdrop-filter: blur(10px) saturate(140%);
}
.official-detail-comments .comment-toolbar-action:hover,
.official-detail-comments .comment-search-trigger[aria-expanded='true'] {
  color: var(--brand-primary);
  background-color: var(--brand-soft);
  background-image: var(--detail-control-active-gradient, none);
}
.official-detail-comments .comment-row { padding: 10px 0 16px; border: 0; gap: 10px; background: transparent; }
.official-detail-comments .comment-main { display: grid; grid-template-columns: minmax(0, 1fr) auto; min-width: 0; gap: 0; }
.official-detail-comments .comment-meta { grid-row: 1; grid-column: 1 / -1; }
.official-detail-comments .comment-username { color: var(--brand-primary); font-size: 14px; font-weight: 400; }
.official-detail-comments .level-tag, .official-detail-comments .verify-tag { display: none; }
.official-detail-comments .comment-text { grid-row: 2; grid-column: 1 / -1; font-size: 15px; line-height: 1.65; margin: 4px 0 10px; }
.official-detail-comments .comment-image-grid { grid-row: 3; grid-column: 1 / -1; }
.official-detail-comments .comment-detail-row { grid-row: 4; grid-column: 1; color: var(--text-tertiary); font-size: 11px; align-self: center; }
.official-detail-comments .comment-actions { grid-row: 4; grid-column: 2; justify-content: flex-end; margin: 0; gap: 14px; }
.official-detail-comments .comment-actions button { font-size: 11px; color: var(--text-tertiary); }
/* 已点赞状态优先于详情按钮的默认灰色，图标与计数一起沿用主题色。 */
.official-detail-comments .comment-like-btn.is-liked { color: var(--brand-primary); }
.official-detail-comments .comment-actions i { font-size: 18px; }
.official-detail-comments .sub-reply-thread { grid-row: 5; grid-column: 1 / -1; margin: 12px 0 0; }
.official-detail-comments .sub-reply-thread { border: 0; padding: 8px; border-radius: 8px; background: var(--surface-hover); }
.official-detail-comments .sub-reply-row { display: block; padding: 2px 0; }
.official-detail-comments .sub-reply-avatar, .official-detail-comments .sub-reply-row .user-hover-trigger:has(.sub-reply-avatar), .official-detail-comments .sub-reply-actions { display: none; }
.official-detail-comments .sub-reply-main { display: block; }
.official-detail-comments .sub-reply-meta { display: inline; font-size: 14px; line-height: 1.65; }
.official-detail-comments .sub-reply-meta :deep(.user-hover-trigger) { display: inline; }
.official-detail-comments .sub-target-user { color: var(--brand-primary); }
.official-detail-comments .sub-user { color: var(--brand-primary); font-weight: 400; }
.official-detail-comments .sub-reply-text { display: inline; font-size: 14px; line-height: 1.65; }
.official-detail-comments .sub-reply-text::before { content: '：'; }
.inline-composer-layer { display: contents; }
/* 挂在 body 上，避免帖子容器的变换/裁切和桌面侧栏遮挡；使用键盘上方的可视视口。 */
.official-composer-layer { position: fixed; left: 0; right: 0; top: var(--app-viewport-top, 0px); height: var(--app-viewport-height, 100dvh); z-index: 1100; display: flex; flex-direction: column; justify-content: flex-end; pointer-events: none; }
.official-composer-layer .comment-composer-box { position: relative; z-index: 1; flex-shrink: 0; display: flex; flex-direction: column; width: 100%; box-sizing: border-box; margin: 0; max-height: calc(100% - 16px); overflow-y: auto; border-radius: 18px 18px 0 0; padding: 30px max(16px, var(--app-safe-area-right)) max(16px, var(--app-safe-area-bottom)) max(16px, var(--app-safe-area-left)); background: var(--surface); box-shadow: 0 -4px 28px #0002; pointer-events: auto; }
.official-composer-layer .comment-composer-toolbar { flex-shrink: 0; }
.official-composer-layer .comment-rich-editor { flex-shrink: 0; min-height: 52px; max-height: min(120px, calc(var(--app-viewport-height, 100dvh) * .2)); }
.official-composer-layer .comment-media-preview { flex-shrink: 0; max-height: 76px; overflow-y: auto; }
.official-composer-emoji,
.aside-composer-emoji { height: min(320px, calc(var(--app-viewport-height, 100dvh) * .4)); min-height: 0; flex-shrink: 1; margin-top: 8px; border: 1px solid var(--border); border-radius: 12px; overflow: hidden; }
.official-composer-emoji :deep(.categorized-emoji-panel),
.aside-composer-emoji :deep(.categorized-emoji-panel) { height: 100%; }
.desktop-reply-composer .comment-composer-box { width: min(640px, 100%); align-self: center; }
.official-composer-backdrop { position: absolute; inset: 0; background: #0006; pointer-events: auto; }
.official-composer-close { position: absolute; right: 10px; top: 4px; width: 30px; height: 30px; border: 0; background: transparent; color: var(--text-secondary); font-size: 18px; }
.feed-comment-section {
  container: comment-panel / inline-size;
  margin-top: 14px;
  padding: 14px;
  background: var(--background);
  border-radius: var(--radius-card);
  border: 1px solid var(--border-light);
}

/* 话题与分栏详情复用同一套侧栏评论间距和背景。 */
.feed-comment-section.aside-comments { margin-top: 0; padding: 0; background: transparent; border: none; box-shadow: none; }

.comment-inline-search { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin: 0 0 12px; color: var(--text-secondary); font-size: 12px; }
.comment-search-field { display: flex; align-items: center; flex: 1 1 220px; gap: 8px; min-width: 0; padding-inline: 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-hover); }
.comment-search-field:focus-within { border-color: var(--text-secondary); }
.comment-search-field input { flex: 1; min-width: 0; min-height: 36px; border: 0; outline: none; background: transparent; color: var(--text-primary); font: inherit; font-size: 14px; }
.comment-inline-search button { min-height: 36px; padding-inline: 9px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text-primary); font: inherit; cursor: pointer; }
.comment-inline-search button:disabled { opacity: 0.55; cursor: wait; }
.feed-comment-section :deep(mark.search-highlight) { padding-inline: 1px; border-radius: 3px; background: color-mix(in srgb, #eab308 34%, var(--surface)); color: var(--text-primary); }
.comment-toolbar {
  --comment-toolbar-action-size: 30px;
  --comment-toolbar-action-inset: 4px;
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 12px;
}

.comment-toolbar-main {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  align-items: center;
  min-width: 0;
  gap: 8px 12px;
}

/* 排序换行时先留出操作按钮的高度，让按钮与标题保持对齐。 */
.comment-toolbar-main:not(:last-child) .comment-title {
  line-height: calc(var(--comment-toolbar-action-size) + var(--comment-toolbar-action-inset) + var(--comment-toolbar-action-inset));
}

.comment-toolbar-actions {
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  gap: 2px;
  padding: calc(var(--comment-toolbar-action-inset) - 1px);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-pill, 999px);
  background: var(--surface-muted, var(--surface));
}

.comment-toolbar-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: var(--comment-toolbar-action-size);
  min-height: var(--comment-toolbar-action-size);
  padding-inline: 8px;
  border: 0;
  border-radius: var(--radius-pill, 999px);
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.78rem;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.comment-toolbar-action:hover,
.comment-search-trigger[aria-expanded='true'] {
  color: var(--brand-primary);
  background: var(--brand-soft);
}

.comment-title {
  color: var(--text-primary);
  font-size: 0.95rem;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
}

.comment-title span {
  color: var(--text-tertiary);
  font-size: 0.78rem;
  font-weight: 500;
}

.comment-sort {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 3px;
  padding: 3px;
  border-radius: 999px;
  background: var(--surface-muted, var(--surface));
  border: 1px solid var(--border-light);
  overflow-x: auto;
  scrollbar-width: none;
  /* 换行后可使用评论区的整行宽度。 */
  max-width: 100%;
  max-width: 100cqi;
}

/* 窄窗口和侧栏收起操作文案，保留按钮的点击面积。 */
@container comment-panel (max-width: 430px) {
  .comment-toolbar { --comment-toolbar-action-size: 36px; }
  .comment-toolbar-collapse-btn span { display: none; }
}

@media (pointer: coarse) {
  .comment-toolbar { --comment-toolbar-action-size: 40px; }
}

.comment-sort-button {
  border: 0;
  border-radius: 999px;
  padding: 5px 12px;
  color: var(--text-secondary);
  background: transparent;
  font-size: 0.78rem;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  line-height: 1.4;
  transition: color var(--duration-fast), background var(--duration-fast), box-shadow var(--duration-fast);
}

.comment-sort-button:hover {
  color: var(--text-primary);
}

.comment-sort-button.is-active {
  color: var(--brand-primary);
  background: var(--surface);
  box-shadow: var(--shadow-sm);
  font-weight: 600;
}

/* 输入框与评论发布工具栏 */
.comment-composer-box {
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card, 12px);
  padding: 10px 12px;
  margin-bottom: 14px;
  /* 键盘弹出时给编辑框下方留出键盘高度，保证表情/图片/发送按钮不被遮挡。 */
  scroll-margin-bottom: calc(var(--keyboard-inset, 0px) + 16px);
  transition: border-color var(--duration-fast), box-shadow var(--duration-fast);
}

/* 绿色聚焦边框只用于内联输入框，浮层保留自身的普通边框和阴影。 */
.inline-composer-layer .comment-composer-box:focus-within {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 2px var(--brand-soft);
}

.comment-reply-target-bar {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  padding: 3px 8px;
  background: var(--brand-soft);
  color: var(--brand-primary);
  border-radius: var(--radius-xs, 4px);
  font-size: 0.78rem;
  margin-bottom: 6px;
}

.comment-reply-target-bar .reply-target-text {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.comment-reply-target-bar .reply-target-name {
  font-weight: 600;
}

.reply-target-clear-btn {
  border: none;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  padding: 0 2px;
  font-size: 0.75rem;
  display: inline-flex;
  align-items: center;
  transition: color var(--duration-fast);
}

.reply-target-clear-btn:hover {
  color: var(--danger, #f04444);
}

.comment-textarea {
  width: 100%;
  border: none;
  outline: none;
  resize: vertical;
  min-height: 52px;
  max-height: 160px;
  background: transparent;
  font-size: 0.88rem;
  line-height: 1.55;
  color: var(--text-primary);
  font-family: inherit;
}

.comment-textarea::placeholder {
  color: var(--text-tertiary);
}

/* 媒体缩略图预览 */
.comment-media-preview {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: 8px;
  margin-bottom: 4px;
}

.comment-media-thumb {
  position: relative;
  width: 60px;
  height: 60px;
  border-radius: var(--radius-sm, 6px);
  overflow: hidden;
  border: 1px solid var(--border-light);
  background: var(--background);
}

.comment-media-thumb :deep(.app-image-container), .comment-media-thumb :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.comment-media-remove-btn {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.65);
  color: #fff;
  border: none;
  font-size: 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: background var(--duration-fast);
}

.comment-media-remove-btn:hover:not(:disabled) {
  background: rgba(220, 38, 38, 0.85);
}

.comment-media-remove-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.comment-uploading-tip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 0.78rem;
  color: var(--text-secondary);
  align-self: center;
}

/* 工具栏 */
.comment-composer-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--border-light);
  position: relative;
}

.composer-tools-left {
  display: flex;
  align-items: center;
  gap: 6px;
}

.composer-tool-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: none;
  border-radius: var(--radius-control, 6px);
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.8rem;
  cursor: pointer;
  transition: color var(--duration-fast), background var(--duration-fast);
}

.composer-tool-btn:hover,
.composer-tool-btn.is-active {
  color: var(--brand-primary);
  background: var(--brand-soft);
}

.composer-tool-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.emoji-picker-container {
  position: relative;
}

.emoji-picker-popover {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  z-index: 120;
  width: min(360px, calc(100vw - 32px));
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card, 12px);
  box-shadow: var(--shadow-lg, 0 10px 25px rgba(0, 0, 0, 0.15));
  padding: 0;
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
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 2px;
  border: none;
  border-radius: var(--radius-xs, 4px);
  background: transparent;
  cursor: pointer;
  transition: background var(--duration-fast), transform var(--duration-fast);
}

.emoji-item-btn:hover {
  background: var(--surface-hover, rgba(0, 0, 0, 0.05));
  transform: scale(1.15);
}

.emoji-item-btn img {
  width: 24px;
  height: 24px;
  object-fit: contain;
  pointer-events: none;
}

.composer-tools-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.comment-word-count {
  font-size: 0.75rem;
  color: var(--text-tertiary);
}

/* 加载与空提示 */
.comment-loading,
.comment-error,
.comment-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 20px 0;
  font-size: 0.82rem;
  color: var(--text-secondary);
}

.comment-error { gap: 8px; color: var(--danger); }
.comment-error button { padding: 4px 10px; color: var(--brand-primary); background: var(--brand-soft); border: 0; border-radius: var(--radius-control); cursor: pointer; }

.empty-icon {
  font-size: 1.1rem;
}

.text-green {
  color: var(--brand-primary);
}

/* 评论列表 */
.comment-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.comment-load-more {
  min-height: 42px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 0 2px;
  color: var(--text-tertiary);
  font-size: 0.8rem;
}

.comment-loading-more {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.comment-load-more-hint,
.comment-load-more-error {
  color: var(--text-tertiary);
}

.comment-load-more-error {
  border: 0;
  padding: 4px 10px;
  background: var(--brand-soft);
  border-radius: var(--radius-control);
  cursor: pointer;
}

.comment-row {
  display: flex;
  gap: 12px;
  align-items: flex-start;
}

.comment-avatar {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  cursor: pointer;
}

.comment-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.comment-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 0.82rem;
}

.comment-username {
  font-weight: 700;
  color: var(--text-primary);
  cursor: pointer;
}

.comment-username:hover {
  color: var(--brand-primary);
}

/* 楼主 Badge 标签 (微博/酷安 风格高亮) */
.badge-author {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.68rem;
  background: var(--brand-primary);
  color: var(--text-inverse, #ffffff);
  padding: 1px 6px;
  border-radius: var(--radius-xs);
  font-weight: 600;
  line-height: 1.3;
}

.author-filter-context-label {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-xs);
  color: var(--text-tertiary);
  background: var(--background-secondary);
  font-size: 0.68rem;
  line-height: 1.3;
}

.badge-author.sub-badge {
  font-size: 0.65rem;
  padding: 0 4px;
  margin-right: 4px;
}

.badge-identity {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  padding: 1px 5px;
  border: 1px solid currentColor;
  border-radius: var(--radius-xs);
  color: var(--brand-primary);
  font-size: 0.68rem;
  font-weight: 600;
  line-height: 1.3;
}

.badge-identity.sub-badge {
  padding: 0 4px;
  font-size: 0.65rem;
}

.badge-pinned {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  color: var(--brand-primary);
  border: 1px solid currentColor;
  border-radius: var(--radius-xs);
  padding: 0 4px;
  font-size: 0.68rem;
  line-height: 1.3;
}

.level-tag {
  font-size: 0.68rem;
  background: var(--background-secondary);
  color: var(--text-secondary);
  padding: 1px 5px;
  border-radius: 4px;
  font-weight: 600;
}

.verify-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: min(280px, 45vw);
  padding: 1px 7px;
  border-radius: 999px;
  background: #fff6e8;
  color: #d87a00;
  font-size: 0.68rem;
  font-weight: 600;
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.comment-detail-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 9px;
  min-height: 18px;
}

.sub-detail-row {
  margin-top: 1px;
}

.comment-time-button,
.comment-device,
.comment-secondary-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.76rem;
  color: var(--text-tertiary);
}

.comment-time-button {
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  transition: color var(--duration-fast);
}

.comment-meta > .comment-time-button,
.sub-reply-meta > .comment-time-button {
  white-space: nowrap;
}

.comment-time-button:hover {
  color: var(--brand-primary);
}

.comment-device {
  max-width: min(210px, 40vw);
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 0.72rem;
  opacity: 0.82;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color var(--duration-fast), opacity var(--duration-fast);
}

.comment-device:hover {
  color: var(--text-secondary);
  opacity: 1;
}

.comment-device i {
  font-size: 0.68rem;
}

.comment-image-grid {
  align-self: flex-start;
}

.sub-comment-images {
  max-width: 360px;
}

.comment-text {
  font-size: 0.88rem;
  color: var(--text-primary);
  line-height: 1.6;
  word-break: break-word;
  cursor: pointer;
  user-select: text;
}

.comment-text *,
.sub-reply-text,
.sub-reply-text * {
  user-select: text;
}

.comment-text :deep(a.coolapk-user-link),
.sub-reply-text :deep(a.coolapk-user-link) {
  color: var(--brand-primary);
  font-weight: 400;
}

.comment-actions,
.sub-reply-actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 5px;
}

.comment-like-btn,
.comment-reply-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 0.75rem;
  line-height: 1.4;
  cursor: pointer;
  transition: color 0.15s ease, transform 0.15s ease;
}

.comment-like-btn:hover,
.comment-reply-btn:hover,
.comment-like-btn.is-liked {
  color: var(--brand-primary);
}

.comment-delete-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--text-tertiary);
  font-size: 0.75rem;
  line-height: 1.4;
  cursor: pointer;
  transition: color 0.15s ease;
}

.comment-delete-btn:hover {
  color: var(--danger);
}

.sub-delete-btn {
  font-size: 0.7rem;
}

.comment-like-btn.is-liked i {
  animation: comment-like-pop 0.25s ease;
}

.comment-like-btn:disabled {
  cursor: wait;
  opacity: 0.7;
}

.sub-reply-actions {
  margin-top: 3px;
}

.sub-like-btn,
.sub-reply-actions .comment-reply-btn {
  font-size: 0.7rem;
}

@keyframes comment-like-pop {
  0% { transform: scale(1); }
  50% { transform: scale(1.3); }
  100% { transform: scale(1); }
}

/* 竖线多层级楼中楼 (Threaded Sub-replies) */
.sub-reply-thread {
  margin-top: 8px;
  margin-left: 4px;
  padding-left: 14px;
  border-left: 2px solid var(--border);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sub-reply-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 8px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: var(--duration-fast);
}

.sub-reply-row:hover {
  background: var(--surface-hover);
}

.sub-reply-avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
  margin-top: 2px;
}

.sub-reply-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sub-reply-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 0.8rem;
}

.sub-user {
  font-weight: 700;
  color: var(--text-primary);
}

.sub-reply-to {
  color: var(--text-tertiary);
  margin: 0 2px;
}

.sub-target-user {
  color: var(--text-primary);
  font-weight: 400;
}

.sub-reply-text {
  font-size: 0.85rem;
  color: var(--text-primary);
  line-height: 1.55;
  word-break: break-word;
}

.sub-more-btn-wrap {
  margin-top: 4px;
  padding-left: 4px;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.sub-reply-status,
.sub-reply-error {
  margin: 4px 0 0 4px;
  font-size: 0.78rem;
  color: var(--text-tertiary);
}

.sub-reply-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

/* 可点击的展开/收起按钮样式 */
.sub-more-btn {
  border: 0;
  background: transparent;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 0.78rem;
  color: var(--brand-primary);
  font-weight: 600;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: var(--duration-fast);
}

.sub-more-btn:hover {
  background: var(--brand-soft);
}

.sub-collapse-btn {
  color: var(--text-tertiary);
  font-weight: 500;
}

.icon-arrow {
  font-size: 0.7em;
}

.icon-arrow {
  font-size: 0.7em;
}

:deep(.coolapk-emoji),
.comment-text :deep(.coolapk-emoji),
.sub-reply-text :deep(.coolapk-emoji) {
  width: 22px !important;
  height: 22px !important;
  max-width: 22px !important;
  max-height: 22px !important;
  min-width: 22px !important;
  min-height: 22px !important;
  display: inline-block !important;
  vertical-align: -4px !important;
  margin: 0 2px !important;
  object-fit: contain !important;
}

.comment-rich-editor {
  min-height: 52px;
  max-height: 180px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-word;
  user-select: text;
  cursor: text;
  box-sizing: border-box;
}

.comment-rich-editor:empty:before,
.comment-rich-editor:empty::before {
  content: attr(data-placeholder);
  color: var(--text-tertiary, #969ba3) !important;
  pointer-events: none;
}

.comment-rich-editor :deep(.coolapk-emoji),
.comment-rich-editor img.coolapk-emoji {
  width: 22px !important;
  height: 22px !important;
  vertical-align: -4px !important;
  margin: 0 2px !important;
  display: inline-block !important;
  user-select: all !important;
  cursor: default;
}
</style>
