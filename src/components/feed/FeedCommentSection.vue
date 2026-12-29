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
import { ref, computed, watch, onMounted, onUnmounted, onActivated, onDeactivated, getCurrentInstance } from 'vue';
import { useRouter } from 'vue-router';
import { htmlToPlainText } from '../../utils/htmlText';
import { highlightRenderedHtml } from '../../utils/sanitizeHtml';
import { normalizeUserUid } from '../../utils/userRoute';
import { useDeviceModelNames } from '../../utils/deviceModelNames';
import { usePlatformShortcuts } from '../../utils/shortcuts';
import { useShortcutHints } from '../../composables/useShortcutHints';
import AppAvatar from '../common/AppAvatar.vue';
import UserHoverCard from '../user/UserHoverCard.vue';
import Button from '../ui/Button.vue';
import FeedImageGrid from './FeedImageGrid.vue';
import { useAuthStore } from '../../stores/auth';
import ForwardDialog from '../overlays/ForwardDialog.vue';
import AppButton from '../common/AppButton.vue';
import AppDialog from '../common/AppDialog.vue';
import ErrorState from '../common/ErrorState.vue';
import LoadingState from '../common/LoadingState.vue';
import PrivateShareDialog from './PrivateShareDialog.vue';
import { createPrivateReplyCard } from '../../utils/privateFeedCard';
import { useSettingsStore } from '../../stores/settings';
import EmojiPanel from '../common/EmojiPanel.vue';
import AppImage from '../common/AppImage.vue';
import { handleAnchorClick } from '../../utils/anchorClick';
import { renderCoolapkRichText } from '../../utils/richText';
import { recordSelectionPointerStart, shouldSkipClickForSelection, type SelectionDragStart } from '../../utils/selection';
import {
  COMMENT_SORT_OPTIONS,
  getCommentDeviceTitle,
  getCommentImages,
  getCommentLocation,
  getCommentUserLevel,
  getCommentVerifyTitle,
  type CommentSortMode,
  type CommentSortSelection,
} from '../../utils/commentList';
import {
  formatLikeCount,
  getCommentAvatar,
  getCommentDeviceTooltip,
  getCommentFloor,
  getCommentPluginUrl,
  getCommentText,
  getCommentUid,
  getSubReplyTotal,
} from './comments/commentDisplayHelpers';
import { useCommentReplyDetails } from './comments/useCommentReplyDetails';
import { useCommentLikes } from './comments/useCommentLikes';
import { useCommentManagement } from './comments/useCommentManagement';
import { useCommentSubReplies } from './comments/useCommentSubReplies';
import { useCommentTreeAndSearch } from './comments/useCommentTreeAndSearch';
import { useCommentComposer, type CommentCreatedPayload } from './comments/useCommentComposer';

const displayDeviceName = useDeviceModelNames();
const router = useRouter();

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
const settingsStore = useSettingsStore();
const { formatShortcut } = usePlatformShortcuts();
const showShortcutHints = useShortcutHints();

const sectionRef = ref<HTMLElement | null>(null);
const repliesClosed = computed(() => Number(props.replyControl) === 1);
const myUid = computed(() => (authStore.isLoggedIn ? String(authStore.user?.uid ?? '').trim() : ''));

function isOwn(item: any): boolean {
  const uid = getCommentUid(item);
  return !!uid && !!myUid.value && uid === myUid.value;
}

/** 判断是否为原动态作者 (楼主) */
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

const commentSortMode = ref<CommentSortMode>(props.defaultSortMode ?? settingsStore.settings.commentDefaultSortMode);
const authorOnly = ref(props.defaultAuthorOnly);
const commentSortOptions = COMMENT_SORT_OPTIONS;

watch([() => props.defaultSortMode, () => props.defaultAuthorOnly], ([sortMode, authorFilter]) => {
  if (sortMode) commentSortMode.value = sortMode;
  authorOnly.value = authorFilter;
});

watch(() => settingsStore.settings.commentDefaultSortMode, (sortMode) => {
  commentSortMode.value = sortMode;
  authorOnly.value = false;
});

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

const {
  mergeReplyDetail,
  scheduleReplyDetails,
  handleCommentMoreClick,
} = useCommentReplyDetails({
  feedId: () => props.feedId,
  comments: () => props.comments,
  pinnedComments: () => props.pinnedComments,
});

const {
  isLiked,
  getLikeCount,
  isLikePending,
  toggleLike,
} = useCommentLikes();

const {
  deletedCommentIds,
  deletingSubReplyIds,
  pinnedReplies,
  releasedPinnedReplies,
  isPinnedComment,
  canManageReplies,
  forwardReply,
  privateReply,
  replyManagePending,
  hiddenReplyIds,
  hiddenRepliesOpen,
  hiddenReplies,
  hiddenRepliesLoading,
  hiddenRepliesDone,
  hiddenRepliesError,
  handleDeleteComment,
  handleDeleteSubReply,
  handleReplyAction,
  openHiddenReplies,
  loadHiddenReplies,
  manageReply,
  closeReplyOverlays,
} = useCommentManagement({
  feedId: () => props.feedId,
  feedUid: () => props.feedUid,
  pinnedComments: () => props.pinnedComments,
  isOwn,
  onDeleteComment: (id) => emit('delete-comment', id),
  onPinnedCommentsChange: (rows) => emit('pinned-comments-change', rows),
  onRetryComments: () => emit('retry-comments'),
});

const {
  expandedFloorIds,
  getSubReplyRows,
  hasSubReplyMore,
  canExpandSubReplies,
  getVisibleSubReplies,
  getSubReplyLoading,
  getSubReplyError,
  toggleExpandSub,
  loadMoreSubReplies,
  retrySubReplies,
  updateRepliedFloor,
} = useCommentSubReplies({
  feedId: () => props.feedId,
  firstComment: () => props.comments[0],
  conversationReplyId: () => props.conversationReplyId,
  preserveApiOrder: () => props.preserveApiOrder,
  authorOnly,
  deletedCommentIds,
  hiddenReplyIds,
  mergeReplyDetail,
  scheduleReplyDetails,
  collectAuthorReplies,
  getSearchTerms: () => commentSearchTerms.value,
  getSearchMatches: () => searchMatches.value,
  getNestedComments: () => nestedComments.value,
});

const {
  isAbsoluteTimeVisible,
  displayCommentTime,
  toggleCommentTime,
  handleRelativeTimeVisibilityChange,
  loadMoreSentinel,
  targetComments,
  targetReplyError,
  loadTargetReply,
  commentSearchOpen,
  commentSearchInput,
  commentSearchQuery,
  commentSearchTerms,
  commentSearchLoading,
  commentSearchComplete,
  commentSearchError,
  closeCommentSearch,
  toggleCommentSearch,
  loadAllCommentsForSearch,
  nestedComments,
  searchMatches,
  visibleComments,
  hasInlineTargetReply,
  commentCount,
  mount: mountTree,
  activate: activateTree,
  deactivate: deactivateTree,
  unmount: unmountTree,
} = useCommentTreeAndSearch({
  feedId: () => props.feedId,
  targetReplyId: () => props.targetReplyId,
  preserveApiOrder: () => props.preserveApiOrder,
  comments: () => props.comments,
  pinnedComments: () => props.pinnedComments,
  totalCommentCount: () => props.totalCommentCount,
  loading: () => props.loading,
  error: () => props.error,
  hasMoreComments: () => props.hasMoreComments,
  loadingMoreComments: () => props.loadingMoreComments,
  loadMoreError: () => props.loadMoreError,
  sectionRef,
  commentSortMode,
  authorOnly,
  pinnedReplies,
  releasedPinnedReplies,
  deletedCommentIds,
  hiddenReplyIds,
  expandedFloorIds,
  isAuthor,
  isPinnedComment,
  mergeReplyDetail,
  getSubReplyRows,
  getVisibleSubReplies,
  collectAuthorReplies,
  onLoadMoreComments: () => emit('load-more-comments'),
});

const {
  inputMsg,
  sending,
  inputRef,
  composerOpen,
  floatingReplyComposer,
  inlineComposerHeight,
  floatingComposer,
  composerBackdropPressed,
  replyTargetUser,
  images,
  imageUploadTotal,
  uploadingImages,
  uploadedCount,
  imageInputRef,
  showEmojiPicker,
  emojiContainerRef,
  inlineEmojiPanelRef,
  openComposer,
  setReplyTarget,
  handleComposerBackdropClick,
  closeComposer,
  clearReplyTarget,
  handleEditorInput,
  flushDraft,
  toggleEmojiPicker,
  handleEditorPointerDown,
  handleEditorFocus,
  insertEmoji,
  triggerImageSelect,
  selectFavoritePicture,
  handleImageSelected,
  handlePaste,
  removeImage,
  handleCollapse,
  handleKeydown,
  handleSend,
  handleClickOutside,
  handleContextReplyComment,
  mount: mountComposer,
  unmount: unmountComposer,
} = useCommentComposer({
  feedId: () => props.feedId,
  conversationReplyId: () => props.conversationReplyId,
  officialDetail: () => props.officialDetail,
  asideLayout: () => props.asideLayout,
  hideCollapseButton: () => props.hideCollapseButton,
  standaloneTarget: () => props.standaloneTarget,
  repliesClosed,
  sectionRef,
  hasCommentCreatedListener,
  updateRepliedFloor,
  onSendComment: (text) => emit('send-comment', text),
  onCommentCreated: (payload) => emit('comment-created', payload),
  onRetryComments: () => emit('retry-comments'),
  onCollapse: () => emit('collapse'),
  onCloseComposer: () => emit('close-composer'),
});

defineExpose({ openComposer });

function formatCommentText(text: string): string {
  if (!text) return '';
  const html = props.formatRichText ? props.formatRichText(text) : renderCoolapkRichText(text);
  return highlightRenderedHtml(html, commentSearchTerms.value);
}

function formatSearchName(value: string) {
  const text = String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  return highlightRenderedHtml(text, commentSearchTerms.value);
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
  bindGlobalListeners();
  mountTree();
  mountComposer();
});

onActivated(() => {
  bindGlobalListeners();
  activateTree();
});

onDeactivated(() => {
  closeComposer();
  unbindGlobalListeners();
  closeReplyOverlays();
  deactivateTree();
});

onUnmounted(() => {
  unmountComposer();
  unbindGlobalListeners();
  unmountTree();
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
