<template>
  <!-- 卡片保留正常布局，离屏子树由 useViewportContent 回收，避免绘制跳过与高度测量反复影响滚动位置。 -->
  <article
    ref="cardRef"
    :style="viewportPlaceholderStyle"
    @click.capture="retainViewportContent"
    @pointerdown.capture="retainPointerContent"
    @pointerdown="recordClickPointerStart"
    @selectstart.capture="retainViewportContent"
    @keydown.capture="retainViewportContent"
    @focusin="retainViewportContent"
    @contextmenu.capture="retainViewportContent"
    :class="['feed-card', { 'is-detail-mode': detailMode, 'is-official-mobile-detail': officialMobileDetail, 'has-user-cover': !!userCoverUrl, 'is-question-card': isQuestionCard, 'is-answer-card': isAnswerCard }]"
    :data-feed-id="feed.id"
    :data-feed-text="feed.message || feed.message_raw_output || ''"
    :data-feed-images="JSON.stringify(feedImages)"
    @click="handleCardClick"
  >
    <template v-if="renderViewportContent">
    <!-- 卡片顶部沉浸式个性空间背景图 -->
    <div v-if="!officialMobileDetail && userCoverUrl && !feedPluginUrl" class="card-cover-backdrop" aria-hidden="true">
      <AppImage :src="userCoverUrl" image-class="card-cover-image" fit="cover" />
      <div class="card-cover-mask"></div>
    </div>

    <AppImage v-if="!officialMobileDetail && feedPluginUrl" :src="feedPluginUrl" class="feed-plugin-decoration" fit="contain" aria-hidden="true" />

    <div v-if="isPinnedFeed" class="feed-pinned-label"><i class="fas fa-thumbtack" aria-hidden="true"></i><span>置顶</span></div>
    <!-- targetType 是关联标的标题，由下方关联卡片展示；头部只显示明确的推荐来源。 -->
    <div
      :class="{ 'official-detail-author': officialMobileDetail }"
      :inert="(officialMobileDetail && detailHeaderHidden) || undefined"
      :aria-hidden="(officialMobileDetail && detailHeaderHidden) || undefined"
    >
    <button v-if="officialMobileDetail" class="official-back" type="button" aria-label="返回" @click.stop="navigateBack(router)"><i class="fas fa-arrow-left"></i></button>
    <FeedHeader
      :uid="authorUid"
      :avatar="feed.userAvatar || feed.userInfo?.userAvatar"
      :plugin-url="(feed.userInfo as any)?.avatar_plugin_url || (feed as any).avatar_plugin_url || (feed as any).userAvatarPluginUrl"
      :feed-plugin-url="feedPluginUrl"
      :username="feed.username || feed.userInfo?.username"
      :level="feed.userInfo?.level || feed.level"
      :gender="(feed.userInfo as any)?.gender ?? (feed as any).gender"
      :gender-title="(feed.userInfo as any)?.gender_title ?? (feed as any).gender_title ?? (feed.userInfo as any)?.age_group ?? (feed as any).age_group"
      :ip-location="(feed as any).ip_location || (feed as any).ipLocation || (feed as any).location || (feed as any).city || (feed as any).province || (feed.userInfo as any)?.ip_location || (feed.userInfo as any)?.city"
      :verify-title="feed.userInfo?.verify_title || feed.verifyTitle"
      :dateline="feed.dateline || feed.infoHtml"
      :device="feed.device_title || feed.deviceTitle"
      :self-only="Number(feed.publishStatus ?? feed.publish_status) === 1"
      :read-num="[feed.readNum, feed.read_num, feed.viewnum, feed.hitnum].find((count) => Number(count) > 0)"
      :rank-index="rankIndex"
      :recommend-source="feed.recommendSource"
      :show-device-info="showDeviceInfo"
      :entity-type="feed.entityType"
      :entity-id="feed.entityId || feed.id"
      :question-mode="isQuestionCard || isAnswerCard"
      :is-edited="isEdited"
      :show-edit-status="!officialMobileDetail"
      @more="toggleMoreMenu"
      @edit-history="openHistoryDialog"
    >
      <template v-if="officialMobileDetail" #actions><button class="official-follow-author" :disabled="authorFollowPending" @click.stop="toggleAuthorFollow">{{ authorFollowing ? '已关注' : '关注' }}</button><button class="official-more" aria-label="更多选项" @click.stop="toggleMoreMenu"><i class="fas fa-ellipsis-vertical"></i></button></template>
    </FeedHeader>
    </div>

    <Teleport to="body" :disabled="officialMobileDetail">
    <div v-if="moreMenuOpen" class="more-menu-backdrop" :class="{ 'is-floating': !officialMobileDetail }" @click.stop="moreMenuOpen = false"></div>
    <div v-if="moreMenuOpen" ref="moreMenuRef" class="more-menu" :class="{ 'official-share-sheet': officialMobileDetail, 'is-floating': !officialMobileDetail }" :style="officialMobileDetail ? undefined : moreMenuStyle" @click.stop>
      <template v-if="officialMobileDetail">
        <div class="official-share-handle" aria-hidden="true"></div>
        <div class="official-share-tools">
          <button @click="copyFeed(false)"><span><i class="far fa-clone"></i></span>复制</button>
          <button v-if="!replyMode" @click="moreMenuOpen = false; toggleFav()"><span><i class="far fa-star"></i></span>{{ isFav ? '取消收藏' : '收藏' }}</button>
          <button @click="reportOfficialFeed"><span><i class="far fa-bell"></i></span>举报</button>
          <button v-if="!replyMode" type="button" @click="moreMenuOpen = false; statisticsOpen = true"><span><i class="fas fa-chart-column"></i></span>动态统计</button>
        </div>
        <div class="official-share-destinations">
          <button @click="moreMenuOpen = false; openForwardDialog()"><span><i class="far fa-pen-to-square"></i></span>动态</button>
          <button @click="openSharePrivate"><span><i class="far fa-envelope"></i></span>私信</button>
          <button @click="handleShareImage"><span><i class="far fa-image"></i></span>生成分享图</button>
          <button @click="openShareDyh"><span><i class="fas fa-circle-dot"></i></span>看看号</button>
          <button @click="copyFeed(true)"><span><i class="fas fa-link"></i></span>复制链接</button>
        </div>
      </template>
      <div v-else class="desktop-share-tools">
        <button @click="copyFeed(false)"><i class="far fa-copy"></i>复制</button>
        <button v-if="!replyMode" @click="moreMenuOpen = false; toggleFav()"><i class="far fa-star"></i>{{ isFav ? '取消收藏' : '收藏' }}</button>
        <button @click="reportOfficialFeed"><i class="fas fa-flag"></i>举报</button>
        <button @click="moreMenuOpen = false; openForwardDialog()"><i class="fas fa-retweet"></i>动态</button>
        <button @click="openSharePrivate"><i class="far fa-envelope"></i>私信</button>
        <button @click="openShareDyh"><i class="fas fa-circle-dot"></i>看看号</button>
        <button @click="copyFeed(true)"><i class="fas fa-link"></i>复制链接</button>
        <button v-if="!replyMode" type="button" @click="moreMenuOpen = false; statisticsOpen = true"><i class="fas fa-chart-column"></i>动态统计</button>
      </div>
      <button v-if="!officialMobileDetail" class="more-menu-item" @click="handleShareImage">
        <i class="fas fa-image"></i> 生成长图
      </button>
      <button v-if="isMyFeed && !replyMode && !secondHandInfo" class="more-menu-item" :disabled="!canEditFeed" :title="canEditFeed ? '重新编辑动态' : '此动态当前不能编辑'" @click="handleEditFeed">
        <i class="fas fa-pen"></i> 重新编辑
      </button>
      <template v-if="isMyFeed && !replyMode && secondHandInfo && !secondHandClosed">
        <button type="button" class="more-menu-item" :disabled="!canEditFeed || secondHandClosing" :title="canEditFeed ? '修改交易价格' : '此交易当前不能修改价格'" @click="openSecondHandPrice"><i class="fas fa-pen" aria-hidden="true"></i> 修改价格</button>
        <button type="button" class="more-menu-item" :disabled="secondHandClosing" @click="closeSecondHandTrade"><i class="fas fa-lock" aria-hidden="true"></i> 结束交易</button>
      </template>
      <button v-if="isMyFeed && !replyMode" class="more-menu-item" @click="openFeedManagement('visibility')"><i class="far fa-eye"></i> 谁可以看</button>
      <button v-if="isMyFeed && !replyMode && Number(feed.canDisallowReply ?? feed.can_disallow_reply ?? 1) === 1" class="more-menu-item" @click="openFeedManagement('reply')"><i class="far fa-comment-dots"></i> 回复控制</button>
      <button v-if="canPinFeed" class="more-menu-item" :disabled="pinPending" @click="handlePinFeed">
        <i class="fas fa-thumbtack"></i> {{ isMemberPinned ? '取消置顶' : '置顶' }}
      </button>
      <button v-if="isMyFeed" class="more-menu-item is-danger" @click="handleDeleteFeed">
        <i class="fas fa-trash-alt"></i> {{ replyMode ? '删除回复' : '删除动态' }}
      </button>
      <div v-if="!officialMobileDetail" class="more-menu-divider"></div>
      <!-- 点赞和转发列表入口放在省略号菜单末尾。 -->
      <button v-if="!officialMobileDetail && !replyMode" class="more-menu-item" @click="openInteractionListFromMoreMenu('likes')">
        <i class="far fa-heart"></i> 查看点赞用户
      </button>
      <button v-if="!officialMobileDetail && !replyMode" class="more-menu-item" @click="openInteractionListFromMoreMenu('forwards')">
        <i class="fas fa-retweet"></i> 查看转发列表
      </button>
      <button v-if="officialMobileDetail" class="official-share-cancel" @click="moreMenuOpen = false">取消</button>
    </div>
    </Teleport>

    <OfficialRatingDetailBody v-if="isRatingDetail" :feed="feed" />
    <FeedArticleBody
      v-else-if="useArticleBody"
      :feed-id="feed.id"
      :title="feedContentTitle"
      :username="feed.username || feed.userInfo?.username"
      :segments="articleSegments"
      :all-images="feedImages"
      :highlight-keyword="highlightKeyword"
      :question-mode="isQuestionCard"
      :answer-mode="isAnswerCard"
      :content-type="replyMode ? 'reply' : 'feed'"
      :variant="replyMode ? 'comment' : 'feed'"
      @open-link="openSharedLink"
    />
    <FeedContent v-else
      :feed-id="feed.id"
      :title="feedContentTitle"
      :message="feedContentMessage"
      :username="feed.username || feed.userInfo?.username"
      :force-expanded="detailMode"
      :max-lines="maxLines"
      :highlight-keyword="highlightKeyword"
      :question-mode="isQuestionCard"
      :answer-mode="isAnswerCard"
      @detail-loaded="handleExpandedDetail"
    />

    <!-- 闲置价格不依赖外链；外部商品链接保留为显式按钮。 -->
    <div v-if="secondHandPrice || secondHandLink || secondHandClosed" class="secondhand-link-card" :class="{ 'is-closed': secondHandClosed }">
      <div class="secondhand-link-copy">
        <strong v-if="secondHandPrice" class="secondhand-price">{{ secondHandPrice }}</strong>
        <span v-if="!secondHandClosed && secondHandLink" class="secondhand-link-source"><i class="fas fa-link"></i>{{ secondHandLinkSource }}链接</span>
        <span v-if="secondHandLink && !secondHandClosed" class="secondhand-link-description">查看闲置商品详情</span>
      </div>
      <span v-if="secondHandClosed" class="secondhand-closed-badge"><i class="fas fa-lock" aria-hidden="true"></i> 交易已结束</span>
      <button v-else-if="secondHandLink" type="button" class="secondhand-link-button" @click.stop="openSecondHandLink"><i class="fas fa-arrow-up-right-from-square"></i>打开</button>
    </div>
    <SecondHandRecoveryPrice v-if="detailMode && isMyFeed && !replyMode && secondHandRecoveryConfigId" :config-id="secondHandRecoveryConfigId" class="feed-recovery-price" />

    <VoteCard v-if="feed.vote" :feed-id="feed.id" :vote="feed.vote" />

    <FeedVideoCard :feed="feed" />

    <FeedImageGrid
      v-if="!useArticleBody || !hasInlineArticleImages"
      v-model:image-ratios="feedImageRatios"
      :images="feedImages"
      :content-id="feed.id"
      :content-type="replyMode ? 'reply' : 'feed'"
      :variant="replyMode ? 'comment' : 'feed'"
    />

    <a
      v-for="(link, index) in sharedLinks"
      :key="`${link.url}-${index}`"
      :href="link.url"
      class="shared-link-card"
      :title="link.url"
      @click.stop.prevent="openSharedLink(link)"
    >
      <AppImage v-if="link.image" :src="link.image" image-class="shared-link-image" alt="" fit="cover" />
      <i v-else class="fas fa-link shared-link-image" aria-hidden="true"></i>
      <span class="shared-link-copy">
        <span class="shared-link-title">{{ link.title }}</span>
        <span class="shared-link-description">{{ link.description }}</span>
      </span>
    </a>

    <!-- 1. 被回复/转发的原动态 -->
    <div
      v-if="isTargetFeed && targetRow"
      class="quoted-feed-box"
      @click.stop="openQuotedFeed"
    >
      <div class="quoted-header" v-if="quotedAuthor">
        <span class="quoted-author">@{{ quotedAuthor }}</span>
      </div>
      <div
        v-if="formattedQuotedMessage"
        class="quoted-message"
        v-html="formattedQuotedMessage"
      ></div>
      <FeedImageGrid
        v-model:image-ratios="quotedImageRatios"
        v-if="quotedImages.length"
        :images="quotedImages"
        :content-id="targetRow?.id || targetRow?.entityId"
        :content-type="isTargetFeed ? 'feed' : 'reply'"
        variant="comment"
      />
    </div>

    <!-- 2. 关联的标的卡片（如机型“华为Pura70 Pro+”、应用、话题） -->
    <div v-if="targetObjectRows.length" class="feed-target-wrapper">
      <template v-for="(target, index) in targetObjectRows" :key="getTargetKey(target, index)">
      <OfficialFeedProductCard v-if="officialMobileDetail && isProductTarget(target)" :target="target" @open="openTarget" />
      <div
        v-else
        class="feed-target-chip" :class="{ 'rating-detail-target': isRatingDetail }"
        @click.stop="openTarget(target)"
        :title="getTargetTitle(target)"
      >
        <div class="target-chip-media" v-if="getTargetImage(target)">
          <AppImage
            :src="getTargetImage(target)"
            :alt="getTargetTitle(target)"
            image-class="target-chip-logo"
            fit="contain"
          />
        </div>
        <div v-else class="target-chip-icon">
          <i :class="targetIconClass(target)"></i>
        </div>
        <div class="target-chip-text">
          <span class="target-chip-title"><span v-if="isRatingDetail && !isProductTarget(target)" class="rating-target-type">话题</span>{{ getTargetTitle(target) || '关联内容' }}</span>
          <span v-if="getTargetSubtitle(target)" class="target-chip-subtitle">{{ getTargetSubtitle(target) }}</span>
        </div>
        <div v-if="isRatingDetail && Number(target.star_average_score) > 0" class="rating-target-score"><strong>{{ Number(target.star_average_score).toFixed(1) }}</strong><span><i v-for="value in 5" :key="value" class="fas fa-star" :class="{ active: value <= topicScoreStars(Number(target.star_average_score)) }"></i></span></div>
        <i v-else class="fas fa-chevron-right target-chip-arrow"></i>
      </div>
      </template>
    </div>

    <button v-if="!detailMode && mobileOfficialEnabled && officialHotReply" class="official-hot-reply" @click.stop="openOfficialDetail"><span class="hot-reply-likes">{{ officialHotReply.likenum || 0 }}赞</span><span class="hot-reply-copy"><span class="hot-reply-user">{{ officialHotReply.username || officialHotReply.userInfo?.username }}: </span><span v-html="formatRichText(String(officialHotReply.message || ''))"></span></span></button>
    <div v-if="hasQuestionStats" class="question-stats" aria-label="问答统计">
      <span><i class="fas fa-comment-dots" aria-hidden="true"></i>{{ questionAnswerCount }}人回答</span>
      <span aria-hidden="true">·</span>
      <span><i class="fas fa-user-group" aria-hidden="true"></i>{{ questionFollowCount }}人关注</span>
    </div>

    <p v-if="officialMobileDetail && (publishedLocation || isEdited)" class="official-published-location">
      <span v-if="publishedLocation">发布于{{ publishedLocation }}</span><span v-if="publishedLocation && isEdited"> · </span><button v-if="isEdited" type="button" class="official-edited-status" @click.stop="openHistoryDialog">已编辑</button>
    </p>
    <!-- 移动详情底栏脱离路由动画的 transform 和滚动裁剪，首屏即可固定在视口底部。 -->
    <Teleport to="body" :disabled="!officialMobileDetail">
      <FeedActionBar
        ref="actionBarRef"
        v-show="!officialMobileDetail || (componentActive && pageVisible && !hasBlockingOverlay)"
        :official-detail="officialMobileDetail"
        :reply-mode="replyMode"
        :reply-id="actionReplyId"
        :allow-fav="!replyMode"
        @write-comment="writeMobileComment"
        :feed-id="actionFeedId"
        :likenum="feed.likenum"
        :replynum="feedReplyCount"
        :favnum="replyMode ? 0 : favnum"
        :sharenum="feed.sharenum"
        :favorited="isFav"
        :user-action="feed.userAction"
        @like-changed="handleLikeChanged"
        @share-changed="handleShareChanged"
        @open-comment="officialMobileDetail ? scrollToMobileComments() : toggleComments()"
        @toggle-fav="toggleFav"
        @forward="openForwardDialog"
        @open-like-list="openLikeList"
        @open-forward-list="openForwardList"
      />
    </Teleport>

    <slot name="after-content" />

    <div v-if="showComments" class="inline-comment-wrapper" @click.stop="touchActiveComments(feed.id)">
      <FeedCommentSection
        ref="commentSectionRef"
        :target-reply-id="targetReplyId"
        :official-detail="officialMobileDetail"        :feed-id="feed.id"
        :feed-uid="authorUid"
        :reply-control="feed.replyControl ?? feed.disallow_reply ?? feed.disallowReply"
        :feed-username="feed.username"
        :default-sort-mode="commentsSortMode"
        :total-comment-count="feedReplyCount"
        :comments="comments"
        :pinned-comments="feed.topReplyRows || []"
        @pinned-comments-change="feed.topReplyRows = $event"
        :loading="commentsLoading"
        :error="commentsError"
        :has-more-comments="hasMoreComments"
        :loading-more-comments="commentsLoadingMore"
        :load-more-error="commentsLoadMoreError"
        :normalize-img="normalizeImg"
        :format-rich-text="formatRichText"
        @collapse="handleCollapseComments"
        @delete-comment="removeComment"
        @comment-created="handleCommentCreated"
        @retry-comments="openComments(true)"
        @load-more-comments="loadMoreComments"
        @retry-more-comments="loadMoreComments"
        @comment-sort-change="handleCommentSortChange"
        @send-comment="handleSendComment"
      />
      <!-- 评论区右下角固定悬浮收起按钮（评论滑动时按钮固定在视口右下角纹丝不动） -->
      <Teleport to="body">
        <Transition name="floating-collapse-fade">
          <div
            v-if="isCommentsFloatingVisible"
            class="global-floating-comment-collapse"
            :style="floatingCollapseStyle"
            @click.stop="handleCollapseComments"
          >
            <button
              type="button"
              class="btn-floating-collapse"
              title="收起评论区"
            >
              <i class="fa-solid fa-chevron-up"></i>
              <span>收起评论</span>
            </button>
          </div>
        </Transition>
      </Teleport>
    </div>

    <FeedDyhShareDialog :is-open="dyhShareOpen" :feed-id="String(feed.id)" @close="dyhShareOpen = false" />
    <PrivateShareDialog v-if="privateShareOpen" :open="privateShareOpen" :title="replyMode ? '分享回复到私信' : '分享动态到私信'" :link="privateShareLink" :card="replyMode ? createPrivateReplyCard(feed, privateShareLink) : createPrivateFeedCard(feed, feedImages)" @close="privateShareOpen = false" />
    <SecondHandPriceDialog
      v-if="secondHandPriceOpen && secondHandInfo"
      :key="feed.id"
      :feed-id="String(feed.id)"
      :initial-price="String(secondHandInfo.product_price ?? '')"
      :initial-price-type="Number(secondHandInfo.is_face_deal) === 1 ? 3 : Number(secondHandInfo.exchange_price_type || 0)"
      :exchange="Number(secondHandInfo.deal_type) === 2"
      :recovery-config-id="detailMode ? undefined : secondHandRecoveryConfigId"
      @close="secondHandPriceOpen = false"
      @saved="applySecondHandPrice"
    />
    <FeedManagementDialog v-if="feedManagementMode" :feed="feed" :mode="feedManagementMode" @close="feedManagementMode = null" />
    <ForwardDialog v-model:show="forwardOpen" :feed="feed" :reply-link="forwardReplyLink" @success="handleForwardSuccess" />

    <FeedShareImageDialog v-model:show="shareImageOpen" :feed="feed" :images="feedImages" />
    <FeedStatisticsDialog v-if="statisticsOpen" :feed="feed" @close="statisticsOpen = false" />

    <FeedInteractionListDialog
      :show="interactionMode !== null"
      :mode="interactionMode || 'likes'"
      :feed-id="feed.id"
      :feed-type="interactionFeedType"
      @update:show="closeInteractionDialog"
    />

    <AppDialog :is-open="historyDialogOpen" title="编辑记录" :width="680" @close="historyDialogOpen = false">
      <div class="history-dialog" @click.stop>
        <p class="history-description">动态每次修改的内容都会保留，当前版本显示在最上方。</p>
        <LoadingState v-if="historyLoading" text="正在加载编辑记录..." />
        <div v-else-if="historyError" class="history-status">
          <span>{{ historyError }}</span>
          <button type="button" @click="loadHistory">重试</button>
        </div>
        <div v-else-if="!historyList.length" class="history-status">暂无编辑记录</div>
        <div v-else class="history-list">
          <article v-for="(item, index) in historyList" :key="item.entityId || item.id || item.dateline || index" class="history-item">
            <div class="history-version-row">
              <div class="history-version-left">
                <span :class="['history-version', { 'is-current': isCurrentHistory(item, index) }]">
                  {{ formatHistoryVersion(item, index) }}
                </span>
                <span
                  v-if="getHistoryDiffBadge(item, index)"
                  :class="['history-diff-badge', `is-${getHistoryDiffBadge(item, index)?.type}`]"
                >
                  {{ getHistoryDiffBadge(item, index)?.text }}
                </span>
              </div>
              <div class="history-version-right">
                <time class="history-time">{{ formatHistoryDate(item) }}</time>
                <AppButton v-if="!isCurrentHistory(item, index) && historyVersionId(item)" size="sm" variant="secondary" class="history-version-open" @click.stop="openHistoryVersion(item, index)">查看此版本</AppButton>
              </div>
            </div>
            <h4 v-if="getHistoryTitle(item)" class="history-title">{{ getHistoryTitle(item) }}</h4>
            <div class="history-text diff-content-container" v-html="getHistoryDiffHtml(item, index)"></div>
            <FeedImageGrid :images="getHistoryImages(item)" />
          </article>
        </div>
      </div>
    </AppDialog>
    <AppDialog :is-open="!!historyVersionTarget" :title="historyVersionTarget?.title || '历史版本'" :width="680" @close="closeHistoryVersion">
      <LoadingState v-if="historyVersionLoading" text="正在加载历史版本…" />
      <ErrorState v-else-if="historyVersionError" title="历史版本加载失败" :message="historyVersionError" @retry="loadHistoryVersion" />
      <article v-else-if="historyVersion" class="history-version-detail">
        <div class="history-version-meta">
          <time v-if="historyVersionTarget?.date" class="history-time"><i class="far fa-clock" aria-hidden="true"></i> {{ historyVersionTarget.date }}</time>
          <span class="history-snapshot-badge">历史快照 · 只读</span>
        </div>
        <h3 v-if="getHistoryTitle(historyVersion)" class="history-title">{{ getHistoryTitle(historyVersion) }}</h3>
        <div class="history-text" v-html="formatHistoryHtml(historyVersion)" @click="handleAnchorClick(router, $event)"></div>
        <FeedImageGrid :images="extractFeedImageInputs(historyVersion)" />
      </article>
    </AppDialog>

    <FeedCollectionPickerDialog
      :is-open="collectionPickerOpen"
      :collections="collectionOptions"
      :selected-ids="collectionInitialSelectedIds"
      :loading="collectionPickerLoading"
      :submitting="collectionPickerSubmitting"
      :allow-empty-selection="favoritePickerOnRemove"
      @close="closeCollectionPicker"
      @confirm="confirmCollectionSelection"
    />
    </template>
  </article>
</template>

<script setup lang="ts">
import { createPrivateFeedCard, createPrivateReplyCard } from '../../utils/privateFeedCard';
import { htmlToPlainText } from '../../utils/htmlText';
import { isFeedEdited } from '../../utils/feedEditStatus';
import { handleAnchorClick } from '../../utils/anchorClick';
import AppButton from '../common/AppButton.vue';
import ErrorState from '../common/ErrorState.vue';
import { computed, ref, watch, onMounted, nextTick, onUnmounted, onActivated, onDeactivated, inject } from 'vue';
import { useViewportContent } from '../../composables/useViewportContent';
import { feedPageVisibleKey, feedPageRenderKey } from '../../utils/feedPageVisibility';
import { useRouter } from 'vue-router';
import type { FeedItem } from '../../types/feed';
import { navigateBack } from '../../utils/navigation';
import { getNotificationFeedId, getNotificationReplyId } from '../../utils/notificationNavigation';
import { useOfficialMobileFeedDetail, useMobileLayout } from '../../composables/useOfficialMobileFeedDetail';
import { useNoImageMode } from '../../composables/useNoImageMode';
import { openDesktopFeedCommentsKey } from '../../utils/desktopFeedComments';
import OfficialFeedProductCard from './OfficialFeedProductCard.vue';
import FeedHeader from './FeedHeader.vue';
import FeedContent from './FeedContent.vue';
import FeedArticleBody from './FeedArticleBody.vue';
import OfficialRatingDetailBody from './OfficialRatingDetailBody.vue';
import {
  extractArticleImages,
  extractArticleSegments,
  extractFeedSharedLinks,
  type FeedSharedLink,
} from '../../utils/articleContent';
import { topicScoreStars } from '../../utils/topicRating';
import VoteCard from './VoteCard.vue';
import FeedImageGrid from './FeedImageGrid.vue';
import FeedVideoCard from './FeedVideoCard.vue';
import FeedActionBar from './FeedActionBar.vue';
import FeedCollectionPickerDialog from './FeedCollectionPickerDialog.vue';
import FeedCommentSection from './FeedCommentSection.vue';
import FeedManagementDialog from './FeedManagementDialog.vue';
import SecondHandPriceDialog from './SecondHandPriceDialog.vue';
import SecondHandRecoveryPrice from './SecondHandRecoveryPrice.vue';
import { getSecondHandRecoveryConfigId } from '../../utils/secondHandPublish';
import PrivateShareDialog from './PrivateShareDialog.vue';
import FeedInteractionListDialog from './FeedInteractionListDialog.vue';
import FeedStatisticsDialog from './FeedStatisticsDialog.vue';
import ForwardDialog from '../overlays/ForwardDialog.vue';
import FeedShareImageDialog from '../overlays/FeedShareImageDialog.vue';
import LoadingState from '../common/LoadingState.vue';
import AppDialog from '../common/AppDialog.vue';
import FeedDyhShareDialog from './FeedDyhShareDialog.vue';
import { useAndroidBackButton } from '../../utils/androidBackButton';
import AppImage from '../common/AppImage.vue';
import { CoolapkTauriAPI } from '../../api/coolapk';
import { preloadUserProfile, reactiveUserProfileMap } from '../../utils/userProfilePreloader';
import { renderCoolapkRichText } from '../../utils/richText';
import { generateTextDiffHtml, getDiffSummary } from '../../utils/textDiff';
import {
  getCommentReplyRequestOptions,
  getExpectedCommentCount,
  // 复用 commentList 的统一标识：楼中楼/游标/合并共用同一优先级，避免宿主各自实现互相矛盾
  getReplyEntityId as commentRowId,
  getReplyData,
  getReplyPageCursor,
  hasMoreReplyPages,
  mergeReplies,
  type CommentSortMode,
  type CommentSortSelection,
} from '../../utils/commentList';
import { useAppStore } from '../../stores/app';
import { useAuthStore } from '../../stores/auth';
import { useSettingsStore } from '../../stores/settings';
import { useUserRelationsStore } from '../../stores/userRelations';
import { registerOpenComments, touchActiveComments, isCommentHostVisible } from '../../utils/activeCommentTracker';
import { showToast } from '../../utils/toast';
import { requestConfirmation } from '../../utils/confirm';
import { getErrorMessage } from '../../utils/errors';
import { extractFeedImageInputs, type FeedImageInput } from '../../utils/livePhoto';
import { normalizeCoolapkNativeRoute, normalizeCoolapkPageRoute, normalizeCoolapkRoute } from '../../utils/coolapkRoute';
import { buildCoolapkReplyLink } from '../../utils/feedNavigation';
import { isAnswerSearchEntity } from '../../utils/searchEntities';
import { getQuestionAnswerCount, getQuestionFeedId, getQuestionFollowCount, isQuestionFeedEntity } from '../../utils/question';
import {
  getFeedRelationImage,
  getFeedRelationKey,
  getFeedRelationRows,
  getFeedRelationSubtitle,
  getFeedRelationTitle,
  getFeedRelationType,
} from '../../utils/feedRelations';
import { getUserUid } from '../../utils/userRoute';
import { getFeedInteractionType } from '../../utils/feedInteractions';
import { recordSelectionPointerStart, shouldSkipClickForSelection, type SelectionDragStart } from '../../utils/selection';
import { queueFavoriteContentIndexEntry, removeFavoriteContentIndexEntry } from '../../utils/favoriteContentIndex';
import { syncFavoriteToFeed as writeFavoriteToFeed } from '../../utils/feedFavorite';
import { getFeedFavoriteState, setFeedFavoriteState } from '../../stores/feedFavorites';
import { captureRouteTransitionAnchor } from '../../utils/containerTransform';
import { triggerHapticFeedback } from '../../utils/haptics';
import { mobileDetailActionsHiddenKey } from '../../composables/useMobileReadingNavigation';

const settingsStore = useSettingsStore();
const detailHeaderHidden = inject(mobileDetailActionsHiddenKey, ref(false));
const appStore = useAppStore();
const userRelations = useUserRelationsStore();
const router = useRouter();
const mobileOfficialEnabled = useOfficialMobileFeedDetail();
const mobileLayout = useMobileLayout();
const openDesktopFeedComments = inject(openDesktopFeedCommentsKey, null);
/**
 * 点击卡片是否应跳详情页，而不是就地展开评论。
 *
 * 移动端布局由既有开关 `officialMobileFeedDetail` 决定（行为不变，且优先于宿主）；
 * 桌面布局则由新开关 `desktopFeedDetailOnClick` 决定。
 *
 * 话题页三栏模式下宿主会传 `disableInlineComments`，要求点击卡片时
 * emit('open-comment') 交给宿主在右栏显示评论 —— 这是该模式下唯一能
 * 更新右栏的路径。此时新开关不参与判断，宿主约定优先。
 */
const opensDetailOnClick = computed(() =>
  mobileOfficialEnabled.value
  || (!mobileLayout.value && !props.disableInlineComments && settingsStore.settings.desktopFeedDetailOnClick)
);
const commentSectionRef = ref<InstanceType<typeof FeedCommentSection> | null>(null);
// 转发成功后由操作栏统一更新它自己的计数（与 feed.sharenum 保持同一份数据）。
const actionBarRef = ref<InstanceType<typeof FeedActionBar> | null>(null);
const showDeviceInfo = computed(() => settingsStore.settings.showDeviceInfo);

const props = defineProps<{
  feed: FeedItem;
  rankIndex?: number;
  profileUid?: string | number;
  detailMode?: boolean;
  officialMobileDetail?: boolean;
  autoOpenComments?: boolean;
  targetReplyId?: string;
  cloudFavorite?: boolean;
  favoritePickerOnRemove?: boolean;
  maxLines?: number;
  highlightKeyword?: string;
  disableInlineComments?: boolean;
  /** 分栏详情页用：点赞/转发列表交给宿主渲染（右栏），本组件不弹窗。 */
  externalInteractionLists?: boolean;
  questionMode?: boolean;
  answerMode?: boolean;
  /** 我的回复等列表中的记录 ID 属于评论，点击时需先定位所属动态。 */
  replyMode?: boolean;
}>();

/**
 * 操作栏的目标 id：我的回复/评论列表里 feed.id 是评论 id，
 * 真实动态 id 在 feedId/feed_id 上，不能混用（否则点赞会打到评论 id 的动态）。
 */
const actionFeedId = computed(() => {
  if (!props.replyMode) return String(props.feed.id ?? '');
  return String((props.feed as any).feedId ?? (props.feed as any).feed_id ?? '');
});
/** 回复列表里的评论 id；回复点赞只能用它。 */
const actionReplyId = computed(() => (props.replyMode ? String(props.feed.id ?? '') : ''));

// 接口返回值只在 store 无缓存时兜底，保证列表/详情/个人页的关注状态一致。
const authorFollowFallback = ref(Number((props.feed.userAction as any)?.followAuthor) === 1);
watch(() => (props.feed.userAction as any)?.followAuthor, value => { authorFollowFallback.value = Number(value) === 1; });
const authorFollowing = computed(() => {
  const uid = authorUid.value;
  const cached = uid ? userRelations.getRelation(uid) : undefined;
  return cached ? cached.isFollow : authorFollowFallback.value;
});
const authorFollowPending = computed(() => (authorUid.value ? userRelations.isPending(authorUid.value) : false));

// 搜索结果可能用字符串返回评论数；缺失值仍由评论区按已加载条数显示。
const feedReplyCount = computed(() => {
  const raw = props.feed.replynum;
  if (raw == null || String(raw).trim() === '') return undefined;
  const count = Number(raw);
  return Number.isFinite(count) && count >= 0 ? count : undefined;
});
const officialHotReply = computed(() => { const rows = (props.feed as any).hotReplyRows; if (!Array.isArray(rows)) return null; return rows.flatMap(row => row?.entities || [row]).find(row => row && row.message && (row.username || row.userInfo?.username)) || null; });
const publishedLocation = computed(() => String((props.feed as any).ip_location || (props.feed as any).ipLocation || (props.feed as any).location || '').replace(/^发布于/, '').trim());
function isProductTarget(target: any) { return /product|device/.test(String(target.targetType || target.target_type || target.entityType)) || /^\/product\//.test(String(target.url || '')); }
async function toggleAuthorFollow() {
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  if (authorFollowPending.value || !authorUid.value) return;
  // 关注关系写入 store（乐观更新 + 并发去重 + 失败回滚 toast），卡片只读 store 值。
  await userRelations.toggle(String(authorUid.value), authorFollowing.value);
}
function navigateToOfficialDetail(scrollTo: 'top' | 'comments') {
  appStore.setFeedDetailContext(String(props.feed.id), props.feed);
  captureRouteTransitionAnchor(cardRef.value, `feed:${props.feed.id}`, router.currentRoute?.value?.path || '');
  void router.push({ path: `/feed/${props.feed.id}`, query: { scrollTo } });
}
function openOfficialDetail() { navigateToOfficialDetail('top'); }
let openingReplyDetail = false;
async function openReplyDetail() {
  if (openingReplyDetail) return;
  openingReplyDetail = true;
  try {
    const reply = { ...props.feed, entityType: 'reply' };
    const replyId = actionReplyId.value || getNotificationReplyId(reply);
    if (!replyId) throw new Error('缺少评论标识，无法打开这条回复');
    let feedId = getNotificationFeedId(reply);
    if (!feedId) {
      const response = await CoolapkTauriAPI.getReplyDetail(replyId);
      feedId = getNotificationFeedId(response?.data);
    }
    if (!feedId) throw new Error('无法获取这条回复所属的动态，请稍后重试');
    captureRouteTransitionAnchor(cardRef.value, `feed:${feedId}`, router.currentRoute?.value?.path || '');
    await router.push({ path: `/feed/${feedId}`, query: { replyId } });
  } catch (error) {
    showToast(getErrorMessage(error, '打开回复失败，请稍后重试'), 'error');
  } finally { openingReplyDetail = false; }
}
async function scrollToMobileComments() { void openComments(); await nextTick(); cardRef.value?.querySelector('.comment-toolbar')?.scrollIntoView({ block: 'start', behavior: settingsStore.settings.reduceMotion ? 'auto' : 'smooth' }); }
async function writeMobileComment() { if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; } void openComments(); await nextTick(); commentSectionRef.value?.openComposer(); }
const isAnswerCard = computed(() => Boolean(props.answerMode) || isAnswerSearchEntity(props.feed as any));
const noImageMode = useNoImageMode();
const feedContentMessage = computed(() => {
  const raw = String(props.feed.message || props.feed.message_raw_output || '');
  if (!raw || !props.replyMode || noImageMode.value || feedImages.value.length === 0) return raw;
  return raw.replace(/\[\s*图片\s*\]/gi, '').trim();
});
const feedContentTitle = computed(() => {
  const feed = props.feed;
  const title = feed.title || feed.message_title || feed.messageTitle;
  const voteTitle = feed.vote?.message_title || feed.vote?.title;
  return title && voteTitle && String(title).trim() === String(voteTitle).trim() ? '' : title;
});

const isRatingDetail = computed(() => {
  const feed = props.feed as any;
  return props.detailMode && (/^(rating|ratingFeed)$/i.test(String(feed.feedType || feed.entityType || ''))
    || Number(feed.rating_score ?? feed.ratingScore) > 0
    || (Array.isArray(feed.rating_item_info ?? feed.ratingItemInfo) && (feed.rating_item_info ?? feed.ratingItemInfo).length > 0));
});
// FeedCard 同时用于话题和普通动态列表，不能用搜索结果里的 questionId 推断问答；这里只接受明确的问答实体标记。
const isQuestionCard = computed(() => !isAnswerCard.value && (Boolean(props.questionMode) || isQuestionFeedEntity(props.feed)));
const hasQuestionStats = computed(() => {
  if (!isQuestionCard.value) return false;
  const feed = props.feed as any;
  return ['question_answer_num', 'questionAnswerNum', 'question_follow_num', 'questionFollowNum']
    .some((key) => feed[key] !== undefined && feed[key] !== null);
});
const questionAnswerCount = computed(() => getQuestionAnswerCount(props.feed));
const questionFollowCount = computed(() => getQuestionFollowCount(props.feed));

const authorUid = computed(() => {
  return getUserUid(props.feed);
});

const userCoverUrl = computed(() => {
  // 背景单独控制；关闭时不挂载图片节点，也不保留背景专用样式。
  if (!settingsStore.settings.showFeedBackground) return '';
  const preloaded = authorUid.value ? reactiveUserProfileMap[authorUid.value] : null;
  const info = props.feed.userInfo as any;
  const feedAny = props.feed as any;
  return (
    feedAny.userCover ||
    feedAny.cover ||
    info?.cover ||
    info?.userCover ||
    preloaded?.cover ||
    ''
  );
});

onMounted(() => {
  if (authorUid.value) preloadUserProfile(authorUid.value);
});

watch(authorUid, (newUid) => {
  if (newUid) preloadUserProfile(newUid);
});

const expandedDetail = ref<Record<string, unknown> | null>(null);
watch(() => props.feed.id, () => { expandedDetail.value = null; });
const effectiveFeed = computed<FeedItem & Record<string, unknown>>(() => (
  expandedDetail.value
    ? ({ ...props.feed, ...expandedDetail.value } as FeedItem & Record<string, unknown>)
    : (props.feed as FeedItem & Record<string, unknown>)
));

function handleExpandedDetail(detail: Record<string, unknown>) {
  expandedDetail.value = detail;
}

const articleSegments = computed(() => extractArticleSegments(effectiveFeed.value));
const hasInlineArticleImages = computed(() => articleSegments.value.some((segment) => segment.type === 'images'));
const hasInlineArticleLinks = computed(() => articleSegments.value.some((segment) => segment.type === 'shareUrl'));
const useArticleBody = computed(() => !isRatingDetail.value
  && !props.replyMode
  && (props.detailMode || Boolean(expandedDetail.value))
  && (hasInlineArticleLinks.value || hasInlineArticleImages.value));

const feedImages = computed<FeedImageInput[]>(() => {
  const articleImages = extractArticleImages(effectiveFeed.value);
  if (articleImages.length) return articleImages;
  return extractFeedImageInputs(effectiveFeed.value);
});

const secondHandInfo = computed<Record<string, any> | null>(() => {
  const raw = (props.feed as any).ershou_info || (props.feed as any).ershouInfo || (props.feed as any).second_hand_info || (props.feed as any).secondHandInfo;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
});

const secondHandLink = computed(() => {
  const rawUrl = secondHandInfo.value?.link_url || secondHandInfo.value?.linkUrl || secondHandInfo.value?.url || secondHandInfo.value?.link;
  const url = String(rawUrl || '').trim();
  return /^https?:\/\//i.test(url) ? url : '';
});

const secondHandRecoveryConfigId = computed(() => secondHandInfo.value ? getSecondHandRecoveryConfigId(secondHandInfo.value) : '');

const secondHandPrice = computed(() => {
  const info = secondHandInfo.value;
  if (!info) return '';
  if (Number(info.is_face_deal) === 1) return '价格面议';
  const rawPrice = info.product_price;
  if (typeof rawPrice !== 'string' && typeof rawPrice !== 'number') return '';
  const price = String(rawPrice).trim();
  return price ? `¥${price}` : '';
});

const secondHandClosed = computed(() => Number(secondHandInfo.value?.ershou_status ?? secondHandInfo.value?.ershouStatus) < 0);
const secondHandPriceOpen = ref(false);
const secondHandClosing = ref(false);

function openSecondHandPrice() {
  if (!isMyFeed.value || !canEditFeed.value || secondHandClosed.value) return;
  secondHandPriceOpen.value = true;
  moreMenuOpen.value = false;
}

function applySecondHandUpdate(data: unknown, fallback: Record<string, unknown>) {
  const returned = data as Record<string, any> | null;
  const info = returned?.ershou_info || returned?.ershouInfo || returned?.second_hand_info || returned?.secondHandInfo;
  const updated = info && typeof info === 'object' && !Array.isArray(info) ? info : {};
  Object.assign(props.feed, { ershou_info: { ...secondHandInfo.value, ...fallback, ...updated } });
}

function applySecondHandPrice(data: unknown, price: string, priceType: number) {
  if (!isMyFeed.value) return;
  applySecondHandUpdate(data, { product_price: priceType === 3 ? '' : price, is_face_deal: priceType === 3 ? 1 : 0, exchange_price_type: priceType });
  showToast('价格已更新', 'success');
}

async function closeSecondHandTrade() {
  if (!isMyFeed.value || secondHandClosed.value || secondHandClosing.value) return;
  const id = String(props.feed.id);
  const uid = String(authStore.user?.uid);
  secondHandClosing.value = true;
  moreMenuOpen.value = false;
  try {
    const confirmed = await requestConfirmation({ title: '结束交易', message: '结束后无法重新开启这笔交易。', confirmText: '结束交易', danger: true });
    if (!confirmed || id !== String(props.feed.id) || uid !== String(authStore.user?.uid)) return;
    const response = await CoolapkTauriAPI.closeSecondHandListing(id);
    if (response?.code !== 200) throw new Error(response?.message || '结束交易失败');
    if (id !== String(props.feed.id)) return;
    applySecondHandUpdate(response.data, { ershou_status: -1 });
    showToast('交易已结束', 'success');
  } catch (error) {
    showToast(getErrorMessage(error, '结束交易失败'), 'error');
  } finally {
    secondHandClosing.value = false;
  }
}

const secondHandLinkSource = computed(() => String(secondHandInfo.value?.link_source || secondHandInfo.value?.linkSource || '闲鱼').trim() || '闲鱼');

function openSecondHandLink() {
  if (secondHandLink.value) void CoolapkTauriAPI.openUrl(secondHandLink.value, 'internal');
}

const sharedLinks = computed<FeedSharedLink[]>(() => {
  if (useArticleBody.value && hasInlineArticleLinks.value) return [];
  return extractFeedSharedLinks(effectiveFeed.value);
});

function openSharedLink(link: FeedSharedLink) {
  const { url } = link;
  const route = normalizeCoolapkRoute(url);
  if (route) void router.push(route);
  else void CoolapkTauriAPI.openUrl(url, settingsStore.settings.externalLinkMode);
}

const emit = defineEmits<{
  (e: 'deleted', id: string | number): void;
  (e: 'pin-changed'): void;
  (e: 'favorite-changed', payload: { id: string | number; favorited: boolean }): void;
  (e: 'open-comment', feed: FeedItem): void;
  (e: 'open-like-list'): void;
  (e: 'open-forward-list'): void;
}>();

const authStore = useAuthStore();
watch([() => props.feed.id, () => authStore.user?.uid], () => { secondHandPriceOpen.value = false; });
const feedPluginUrl = computed(() => {
  if (!settingsStore.settings.showFeedBackground) return '';
  if (String(authStore.user?.uid) === authorUid.value && authStore.user?.feedPluginUrl !== undefined) return authStore.user.feedPluginUrl;
  const info = props.feed.userInfo as any;
  const preloaded = authorUid.value ? reactiveUserProfileMap[authorUid.value] : null;
  return (props.feed as any).feed_plugin_url || info?.feed_plugin_url || preloaded?.feed_plugin_url || '';
});
const shareImageOpen = ref(false);

const isMyFeed = computed(() => {
  if (!authStore.isLoggedIn || !authStore.user) return false;
  return !!authorUid.value && authorUid.value === String(authStore.user.uid);
});

const isMemberPinned = computed(() => Number(props.feed.isStickTop) === 1);
const isPinnedFeed = computed(() => isMemberPinned.value || Number(props.feed.is_editor_title_top) === 1 || Number(props.feed.collectionItem?.is_top) === 1);
const canPinFeed = computed(() => isMyFeed.value && !props.replyMode && String(props.profileUid || '') === String(authStore.user?.uid));
const pinPending = ref(false);
async function handlePinFeed() {
  if (!canPinFeed.value || pinPending.value) return;
  pinPending.value = true;
  try {
    const top = !isMemberPinned.value;
    if (top && !await requestConfirmation({ title: '置顶动态', message: '将此动态置顶到个人主页；如果已有置顶动态，将替换原来的置顶。是否继续？', confirmText: '置顶' })) return;
    const response = await CoolapkTauriAPI.setUserFeedTop(String(props.profileUid), String(props.feed.id), top);
    if (response?.code !== 200) throw new Error(response?.message || '设置置顶失败');
    props.feed.isStickTop = top ? 1 : 0;
    moreMenuOpen.value = false;
    showToast(top ? '动态已置顶' : '已取消置顶');
    emit('pin-changed');
  } catch (error) {
    showToast(getErrorMessage(error, '设置置顶失败'), 'error');
  } finally { pinPending.value = false; }
}

const canEditFeed = computed(() => {
  const value = (props.feed as any).enableModify ?? (props.feed as any).enable_modify;
  return value === undefined || Number(value) === 1;
});

const isEdited = computed(() => isFeedEdited(props.feed));

const baseTargetRow = computed<any>(() =>
  (props.feed as any).forwardSourceFeed ||
  (props.feed as any).forward_source_feed ||
  props.feed.targetRow ||
  (props.feed as any).target_row ||
  (props.feed as any).targetFeed ||
  (props.feed as any).replyFeed ||
  (props.feed as any).feedInfo ||
  (props.feed as any).feed ||
  null
);

const targetRows = computed<any[]>(() => {
  const candidates = [baseTargetRow.value, ...getFeedRelationRows(props.feed)].filter((row) => row && typeof row === 'object' && !Array.isArray(row));
  const seen = new Set<string>();
  return candidates.filter((row, index) => {
    const key = getFeedRelationKey(row, index);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
});

const targetRow = computed<any>(() => targetRows.value[0] || null);

function isTargetFeedRow(target: any): boolean {
  if (!target) return false;
  const type = String(target.entityType || target.entity_type || target.type || '').toLowerCase();
  if (type === 'feed' || type === 'feed_reply' || type === 'feedreply' || type === 'article') return true;
  return Boolean((target.username || target.userName || target.userInfo?.username) && (target.message || target.message_raw_output || target.content || target.text));
}

const isTargetFeed = computed(() => {
  const target = targetRow.value;
  return isTargetFeedRow(target);
});

const targetObjectRows = computed<any[]>(() => targetRows.value.filter((target) => {
  if (isTargetFeedRow(target)) return false;
  const type = getFeedRelationType(target);
  return Boolean(getFeedRelationTitle(target) || getFeedRelationImage(target) || target.id || target.entityId || target.url || type);
}));

const quotedAuthor = computed(() => {
  const t = targetRow.value;
  if (!t) return '';
  return t.username || t.userName || t.displayUserName || t.userInfo?.username || '';
});

const formattedQuotedMessage = computed(() => {
  const t = targetRow.value;
  if (!t) return '原动态内容';
  const raw = String(t.message || t.content || t.text || t.title || '');
  if (raw && !noImageMode.value && quotedImages.value.length > 0) {
    const cleaned = raw.replace(/\[\s*图片\s*\]/gi, '').trim();
    return cleaned ? renderCoolapkRichText(cleaned) : '';
  }
  const text = raw || (quotedImages.value.length > 0 && !noImageMode.value ? '' : '原动态内容');
  return text ? renderCoolapkRichText(text) : '';
});

const quotedImages = computed<FeedImageInput[]>(() => {
  const t = targetRow.value;
  if (!t) return [];
  return extractFeedImageInputs(t);
});

function targetIconClass(target: any): string {
  if (!target) return 'fas fa-tag';
  const type = getFeedRelationType(target);
  const title = getFeedRelationTitle(target).toLowerCase();
  if (type.includes('product') || type.includes('device') || title.includes('pro') || title.includes('ultra') || title.includes('phone') || title.includes('mate') || title.includes('pura')) return 'fas fa-mobile-screen';
  if (type.includes('apk') || type.includes('app')) return 'fas fa-cubes';
  if (type.includes('topic') || type.includes('node') || type.includes('tag') || title.includes('os') || title.includes('ui')) return 'fas fa-hashtag';
  if (type.includes('goods') || type.includes('mall')) return 'fas fa-bag-shopping';
  return 'fas fa-tag';
}

function getTargetTitle(target: any): string {
  return getFeedRelationTitle(target);
}

function getTargetSubtitle(target: any): string {
  return getFeedRelationSubtitle(target);
}

function getTargetImage(target: any): string {
  return getFeedRelationImage(target);
}

function getTargetKey(target: any, index: number): string {
  return getFeedRelationKey(target, index);
}

function openTarget(target: any) {
  if (!target) return;
  const targetUrl = target.url || target.targetUrl || target.target_url || target.webUrl || target.web_url;
  if (typeof targetUrl === 'string' && targetUrl) {
    const normalizedRoute = normalizeCoolapkRoute(targetUrl);
    if (normalizedRoute && !/^\/page(?:\?|$)/i.test(normalizedRoute)) {
      void router.push(normalizedRoute);
      return;
    }
    const pageRoute = normalizeCoolapkPageRoute(targetUrl);
    if (pageRoute) {
      const pageUrl = new URL(pageRoute, 'https://www.coolapk.com');
      void router.push({
        path: '/page',
        query: {
          url: pageUrl.searchParams.get('url') || '',
          title: getTargetTitle(target),
        },
      });
      return;
    }
    if (normalizedRoute) void router.push(normalizedRoute);
    else if (targetUrl.startsWith('/')) void router.push(normalizeCoolapkNativeRoute(targetUrl) || targetUrl);
    else void CoolapkTauriAPI.openUrl(targetUrl);
    return;
  }
  const type = getFeedRelationType(target);
  const id = target.id || target.entityId || target.entity_id || target.targetId || target.target_id;
  const packageName = target.packageName || target.package_name || target.apkName || target.apkname;
  const topicTag = target.tag || target.topicTag || target.topic_tag || target.title || target.name || id;
  if (packageName && (type.includes('apk') || type.includes('app') || type.includes('game'))) {
    const appRoute = normalizeCoolapkNativeRoute(`/apk/${String(packageName)}`);
    if (appRoute) void router.push(appRoute);
    return;
  }
  if (type.includes('topic') || type.includes('node') || type.includes('tag')) {
    const normalizedTopicTag = String(topicTag || '').trim();
    if (normalizedTopicTag) void router.push(`/topic/${encodeURIComponent(normalizedTopicTag)}`);
    return;
  }
  if (id) {
    if (type.includes('apk') || type.includes('app')) {
      const appRoute = normalizeCoolapkNativeRoute(`/apk/${String(id)}`);
      if (appRoute) void router.push(appRoute);
    } else if (type.includes('product') || type.includes('device')) {
      void router.push(`/product/${id}`);
    }
  }
}

function openQuotedFeed() {
  const target = targetRow.value;
  const feedId = target?.id || target?.feed_id || target?.entityId || props.feed.replyRows?.[0]?.id;
  if (feedId) {
    void router.push(`/feed/${feedId}`);
  }
}

const dyhShareOpen = ref(false);
function openShareDyh() { moreMenuOpen.value = false; if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; } dyhShareOpen.value = true; }
const privateShareOpen = ref(false);
const privateShareLink = ref('');
const feedManagementMode = ref<'visibility' | 'reply' | null>(null);
function openFeedManagement(mode: 'visibility' | 'reply') {
  moreMenuOpen.value = false;
  feedManagementMode.value = mode;
}
async function resolveShareLink(): Promise<string> {
  if (!props.replyMode) return `https://www.coolapk.com/feed/${props.feed.id}`;
  const reply = { ...props.feed, entityType: 'reply' };
  const replyId = actionReplyId.value || getNotificationReplyId(reply);
  if (!replyId) throw new Error('缺少回复 ID');
  const feedId = getNotificationFeedId(reply) || getNotificationFeedId((await CoolapkTauriAPI.getReplyDetail(replyId))?.data);
  if (!feedId) throw new Error('无法获取这条回复所属的动态');
  return buildCoolapkReplyLink(feedId, replyId);
}
async function copyFeed(link: boolean) {
  try {
    const text = link ? await resolveShareLink() : htmlToPlainText(String(props.feed.message || ''));
    await navigator.clipboard.writeText(text);
    moreMenuOpen.value = false;
    showToast('已复制');
  } catch (error) { showToast(getErrorMessage(error, '复制失败，请检查剪贴板权限'), 'error'); }
}
function reportOfficialFeed() { moreMenuOpen.value = false; void CoolapkTauriAPI.openUrl(`https://m.coolapk.com/mp/do?c=feed&m=report&type=feed&id=${encodeURIComponent(String(props.feed.id))}`, 'internal'); }
async function openSharePrivate() {
  moreMenuOpen.value = false;
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  const target = props.feed.id;
  const account = authStore.user?.uid;
  try {
    const link = await resolveShareLink();
    if (props.feed.id !== target || authStore.user?.uid !== account || !authStore.isLoggedIn) return;
    privateShareLink.value = link;
    privateShareOpen.value = true;
  } catch (error) { showToast(getErrorMessage(error, '无法分享到私信'), 'error'); }
}
const forwardOpen = ref(false);
const forwardReplyLink = ref('');
const interactionMode = ref<'likes' | 'forwards' | null>(null);
const moreMenuOpen = ref(false);
const moreMenuRef = ref<HTMLElement | null>(null);
const moreMenuStyle = ref({ top: '8px', left: '8px', maxHeight: 'calc(100dvh - 16px)' });

function positionMoreMenu() {
  if (!moreMenuOpen.value || props.officialMobileDetail || !cardRef.value || !moreMenuRef.value) return;
  const card = cardRef.value.getBoundingClientRect();
  const menu = moreMenuRef.value.getBoundingClientRect();
  const width = window.innerWidth;
  const height = window.innerHeight;
  const menuHeight = Math.min(Math.max(menu.height, moreMenuRef.value.scrollHeight + 2), Math.max(0, height - 16));
  const top = Math.max(8, Math.min(card.top + 40, height - menuHeight - 8));
  moreMenuStyle.value = {
    top: `${top}px`,
    left: `${Math.max(8, Math.min(card.right - menu.width - 12, width - menu.width - 8))}px`,
    maxHeight: `${Math.max(0, height - 16)}px`,
  };
}

function closeMenuOnScroll(event: Event) {
  // 菜单内滚动保留浮层；页面滚动时关闭，避免与动态卡片脱离。
  if (event.target instanceof Node && moreMenuRef.value?.contains(event.target)) return;
  moreMenuOpen.value = false;
}

watch(moreMenuOpen, async (open) => {
  window.removeEventListener('resize', positionMoreMenu);
  window.removeEventListener('scroll', closeMenuOnScroll, true);
  if (!open || props.officialMobileDetail) return;
  await nextTick();
  if (!moreMenuOpen.value || !moreMenuRef.value || !cardRef.value) return;
  positionMoreMenu();
  window.addEventListener('resize', positionMoreMenu);
  window.addEventListener('scroll', closeMenuOnScroll, { capture: true, passive: true });
});
onUnmounted(() => {
  window.removeEventListener('resize', positionMoreMenu);
  window.removeEventListener('scroll', closeMenuOnScroll, true);
});
const historyDialogOpen = ref(false);
const statisticsOpen = ref(false);
watch([() => props.feed.id, () => authStore.user?.uid], () => {
  statisticsOpen.value = false;
  if (forwardReplyLink.value) forwardOpen.value = false;
});
const historyLoading = ref(false);
const historyError = ref('');
const historyList = ref<any[]>([]);
const historyLoaded = ref(false);
const historyVersionTarget = ref<{ id: string; title: string; date: string } | null>(null);
const historyVersion = ref<Record<string, unknown> | null>(null);
const historyVersionLoading = ref(false);
const historyVersionError = ref('');
let historyVersionRevision = 0;
let historyListRevision = 0;

watch([() => props.feed.id, () => authStore.user?.uid], () => {
  ++historyListRevision;
  historyDialogOpen.value = historyLoaded.value = historyLoading.value = false;
  historyList.value = [];
  historyError.value = '';
  closeHistoryVersion();
});
onUnmounted(() => { ++historyListRevision; ++historyVersionRevision; });

function historyVersionId(item: any) {
  return [item?.historyId, item?.history_id, item?.id, item?.entityId].map(value => String(value ?? '')).find(id => /^[1-9]\d*$/.test(id)) || '';
}

function openHistoryVersion(item: any, index: number) {
  const id = historyVersionId(item);
  if (!id) return;
  historyVersionTarget.value = { id, title: formatHistoryVersion(item, index), date: formatHistoryDate(item) };
  void loadHistoryVersion();
}

function closeHistoryVersion() {
  ++historyVersionRevision;
  historyVersionTarget.value = null;
  historyVersion.value = null;
}

async function loadHistoryVersion() {
  const target = historyVersionTarget.value;
  if (!target) return;
  const request = ++historyVersionRevision;
  historyVersionLoading.value = true;
  historyVersionError.value = '';
  historyVersion.value = null;
  try {
    const result = await CoolapkTauriAPI.getFeedHistoryVersion(target.id);
    if (request !== historyVersionRevision) return;
    const body = result?.data;
    if (result?.code !== 200 || !body || typeof body !== 'object' || Array.isArray(body)) throw new Error(result?.message || '未找到历史版本');
    historyVersion.value = body;
  } catch (failure) {
    if (request === historyVersionRevision) historyVersionError.value = getErrorMessage(failure, '读取历史版本失败');
  } finally { if (request === historyVersionRevision) historyVersionLoading.value = false; }
}

const interactionFeedType = computed(() => getFeedInteractionType(props.feed));

async function openForwardDialog() {
  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }
  if (props.replyMode) {
    const target = props.feed.id;
    const account = authStore.user?.uid;
    try {
      const link = await resolveShareLink();
      if (props.feed.id !== target || authStore.user?.uid !== account || !authStore.isLoggedIn) return;
      forwardReplyLink.value = link;
      forwardOpen.value = true;
    } catch (error) { showToast(getErrorMessage(error, '无法转发这条回复'), 'error'); }
    return;
  }
  forwardReplyLink.value = '';
  forwardOpen.value = true;
}

function handleForwardSuccess() {
  if (forwardReplyLink.value) return;
  props.feed.sharenum = (Number(props.feed.sharenum) || 0) + 1;
  // 底栏共享同一份计数：让操作栏按实体值更新，避免两处各 +1。
  actionBarRef.value?.notifyShareSuccess();
}

// 操作栏自己先本地 +1 再回抛，宿主以「最大计数」收敛，防止重复累加。
function handleShareChanged(payload: { feedId: string | number; count: number }) {
  if (String(payload.feedId) !== String(props.feed.id)) return;
  const next = Math.max(Number(props.feed.sharenum) || 0, Number(payload.count) || 0);
  props.feed.sharenum = next;
}

function openLikeList() {
  if (props.externalInteractionLists) { emit('open-like-list'); return; }
  interactionMode.value = 'likes';
}

function openForwardList() {
  if (props.externalInteractionLists) { emit('open-forward-list'); return; }
  interactionMode.value = 'forwards';
}

function closeInteractionDialog(show: boolean) {
  if (!show) interactionMode.value = null;
}

function toggleMoreMenu() {
  moreMenuOpen.value = !moreMenuOpen.value;
}

function openInteractionListFromMoreMenu(mode: 'likes' | 'forwards') {
  moreMenuOpen.value = false;
  if (props.externalInteractionLists) {
    if (mode === 'likes') emit('open-like-list');
    else emit('open-forward-list');
    return;
  }
  if (mode === 'likes') openLikeList();
  else openForwardList();
}

function handleShareImage() {
  moreMenuOpen.value = false;
  shareImageOpen.value = true;
}

function handleEditFeed() {
  moreMenuOpen.value = false;
  appStore.openEditFeed(props.feed);
}

async function openHistoryDialog() {
  if (!isEdited.value) return;
  historyDialogOpen.value = true;
  if (!historyLoaded.value) {
    await loadHistory();
  }
}

async function loadHistory() {
  const request = ++historyListRevision;
  historyLoading.value = true;
  historyError.value = '';
  try {
    const response: any = await CoolapkTauriAPI.getFeedChangeHistory(String(props.feed.id));
    if (request !== historyListRevision) return;
    historyList.value = Array.isArray(response?.data) ? response.data : [];
    historyLoaded.value = true;
  } catch (error) {
    if (request !== historyListRevision) return;
    console.warn('加载动态编辑记录失败：', error);
    historyError.value = '编辑记录加载失败';
  } finally {
    if (request === historyListRevision) historyLoading.value = false;
  }
}

function formatHistoryDate(item: any): string {
  const value = item?.last_change_time || item?.lastChangeTime || item?.date || item?.dateline || item?.createTime || item?.create_time;
  if (!value) return '';
  const number = Number(value);
  if (!Number.isFinite(number)) return String(value);
  const date = new Date(number > 9_999_999_999 ? number : number * 1000);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false });
}

function isCurrentHistory(item: any, index: number): boolean {
  return index === 0 && Number(item?.isHistory ?? item?.is_history ?? 0) === 0;
}

function formatHistoryVersion(item: any, index: number): string {
  if (isCurrentHistory(item, index)) return '当前版本';
  const changeCount = Number(item?.change_count ?? item?.changeCount ?? 0);
  return changeCount > 0 ? `第 ${changeCount} 次编辑` : '原始版本';
}

function getHistoryTitle(item: any): string {
  return String(item?.message_title || item?.title || '').trim();
}

function formatHistoryContent(item: any): string {
  if (!item || typeof item !== 'object') return '（无详细内容）';
  return item.message
    || item.message_raw_output
    || item.messageRawOutput
    || item.content
    || item.text
    || item.change_content
    || item.description
    || (item.title ? `标题：${item.title}` : '')
    || '（无详细内容）';
}

function formatHistoryHtml(item: any): string {
  return renderCoolapkRichText(formatHistoryContent(item));
}

function getPreviousHistoryItem(index: number): any | null {
  if (index + 1 < historyList.value.length) {
    return historyList.value[index + 1];
  }
  return null;
}

function getHistoryDiffHtml(item: any, index: number): string {
  const prevItem = getPreviousHistoryItem(index);
  if (!prevItem) {
    return formatHistoryHtml(item);
  }
  const oldText = formatHistoryContent(prevItem);
  const newText = formatHistoryContent(item);
  return generateTextDiffHtml(oldText, newText);
}

function getHistoryDiffBadge(item: any, index: number): { text: string; type: 'diff' | 'same' } | null {
  const prevItem = getPreviousHistoryItem(index);
  if (!prevItem) return null;
  const oldText = formatHistoryContent(prevItem);
  const newText = formatHistoryContent(item);
  const summary = getDiffSummary(oldText, newText);
  if (summary.isSame) {
    return { text: '文本无改动', type: 'same' };
  }
  const parts: string[] = [];
  if (summary.addedChars > 0) parts.push(`+${summary.addedChars}`);
  if (summary.deletedChars > 0) parts.push(`-${summary.deletedChars}`);
  return { text: parts.join(' / '), type: 'diff' };
}

function getHistoryImages(item: any): string[] {
  if (Array.isArray(item?.picArr)) return item.picArr;
  if (Array.isArray(item?.pics)) return item.pics;
  return item?.pic ? [item.pic] : [];
}

async function handleDeleteFeed() {
  const id = props.feed.id;
  const isReply = props.replyMode;
  const kind = isReply ? '回复' : '动态';
  const confirmed = await requestConfirmation({
    title: `删除${kind}`,
    message: `确定要删除这条${kind}吗？删除后无法恢复。`,
    confirmText: '删除',
    danger: true
  });
  if (!confirmed || !isMyFeed.value || props.feed.id !== id || props.replyMode !== isReply) return;
  moreMenuOpen.value = false;
  try {
    const res = isReply ? await CoolapkTauriAPI.deleteReply(String(id)) : await CoolapkTauriAPI.deleteFeed(String(id));
    if (res && res.code === 200) {
      showToast(`${kind}已删除`);
      emit('deleted', id);
    } else {
      showToast(res?.message || `删除${kind}失败`, 'error');
    }
  } catch (err: any) {
    showToast(getErrorMessage(err, `删除${kind}失败`), 'error');
  }
}

function removeComment(id: string | number) {
  const existed = comments.value.some((c: any) => String(c.id) === String(id));
  comments.value = comments.value.filter((c: any) => String(c.id) !== String(id));
  // 删除成功后回减计数，与发表评论时的 +1 对称，避免总评论数只增不减。
  if (existed) props.feed.replynum = Math.max(0, Number(props.feed.replynum) || 0) - 1;
}

/**
 * 操作栏点赞成功后回写实体字段：
 * 列表页与详情页共享同一个 feed 对象，返回列表时不必重新拉取也能显示已赞和一致计数。
 */
function handleLikeChanged(payload: { feedId: string | number; liked: boolean; count: number }) {
  props.feed.userAction = { ...(props.feed.userAction || {}), like: payload.liked ? 1 : 0 };
  props.feed.likenum = Math.max(0, Number(payload.count) || 0);
}

/** 评论发表成功后本地累加计数，标题与底栏立即一致，不做整页重拉。 */
function handleSendComment() {
  props.feed.replynum = Math.max(0, Number(props.feed.replynum) || 0) + 1;
}

/** 后续页回包可能带上刚就地插入的评论，合并时按 id 去重，避免同一评论在下一页重复出现。 */
function dedupeCommentsById(list: any[]): any[] {
  const seen = new Set<string>();
  const result: any[] = [];
  for (const item of list) {
    const id = commentRowId(item);
    if (id) {
      if (seen.has(id)) continue;
      seen.add(id);
    }
    result.push(item);
  }
  return result;
}

/** 本地就地插入过的评论 id：首次拉第 1 页时服务端可能还没带上它，合并时保留在最前。 */
const locallyInsertedCommentIds = new Set<string>();

/** 把本地就地插入、但服务端第 1 页还没返回的评论并回列表最前面。 */
function mergeLocalComments(pageReplies: any[]): any[] {
  const rows = dedupeCommentsById(pageReplies);
  const pageIds = new Set(rows.map(commentRowId));
  const localRows = comments.value.filter((item: any) => {
    const id = commentRowId(item);
    return Boolean(id) && locallyInsertedCommentIds.has(id) && !pageIds.has(id);
  });
  return [...localRows, ...rows];
}

/**
 * 就地插入接口返回的新评论，保留已加载的分页、置顶区和滚动位置。
 * 楼中楼回复（payload.replyId 有值）只更新计数，其楼层由 FeedCommentSection 自行补齐；
 * 排序由 FeedCommentSection 计算（置顶恒在最前，最新/热门各自重排），这里只放到原始列表最前面。
 */
function handleCommentCreated(payload: { comment?: any; replyId?: string } = {}) {
  if (payload?.replyId) return;
  const raw = payload?.comment;
  const row = Array.isArray(raw) ? raw[0] : raw;
  const id = row && typeof row === 'object' ? commentRowId(row) : '';
  if (!row || typeof row !== 'object' || !id) return;
  if (comments.value.some((item: any) => commentRowId(item) === id)) return;
  locallyInsertedCommentIds.add(id);
  comments.value = [row, ...comments.value];
  // 分页游标只由服务端已加载页的首尾 ID 维护，本地插入不参与：
  // 第 1 页还没取过时保持 commentsPage 为 0，展开评论区照常取第 1 页再合并本地评论。
}

// 收藏态读取优先级：cloudFavorite（收藏单入口语义强制已收藏）>
// 全局注册表（任何宿主收藏动作经 syncFavoriteToFeed 广播的跨副本覆盖）>
// feed 实体字段（既有真源）。只做浅层读取，不深 watch props.feed。
function resolveInitialFavorited(): boolean {
  if (props.cloudFavorite === true) return true;
  const override = getFeedFavoriteState(props.feed.id)?.favorited;
  if (override !== undefined) return override;
  return props.feed.userAction?.collect === 1 || props.feed.userAction?.favorite === 1;
}
function resolveInitialFavnum(): number {
  const override = getFeedFavoriteState(props.feed.id)?.favnum;
  if (override !== undefined) return override;
  return Number(props.feed.favnum) || 0;
}
const isFav = ref(resolveInitialFavorited());
const favnum = ref(resolveInitialFavnum());
// feed 对象被父级换成另一份副本（如收藏页切换收藏单）时，按优先级重新取值。
watch(() => props.feed.id, () => {
  isFav.value = resolveInitialFavorited();
  favnum.value = resolveInitialFavnum();
});
// 实体字段变化只在注册表没有覆盖时生效，避免旧副本把新收藏态冲回去。
watch(() => props.feed.favnum, value => {
  if (value === undefined || getFeedFavoriteState(props.feed.id)?.favnum !== undefined) return;
  favnum.value = Number(value) || 0;
});
// 收藏态回写到 feed 实体后，同一个 feed 对象在收藏页/详情页/列表里的其它卡片
// 也要跟着变（避免一处已收藏、另一处显示未收藏）。
watch(
  () => props.feed.userAction?.collect ?? props.feed.userAction?.favorite,
  (value) => {
    if (value === undefined || value === null) return;
    if (props.cloudFavorite === true || getFeedFavoriteState(props.feed.id)?.favorited !== undefined) return;
    isFav.value = Number(value) === 1;
  },
);
// 注册表被其它宿主的收藏动作更新时（跨副本广播），覆盖本地显示值。
watch(
  () => getFeedFavoriteState(props.feed.id),
  (state) => {
    if (!state) return;
    if (state.favorited !== undefined && props.cloudFavorite !== true) isFav.value = state.favorited;
    if (state.favnum !== undefined) favnum.value = state.favnum;
  },
);
const favoritePending = ref(false);
const collectionPickerOpen = ref(false);
const collectionPickerLoading = ref(false);
const collectionPickerSubmitting = ref(false);
const collectionOptions = ref<any[]>([]);
const collectionInitialSelectedIds = ref<string[]>([]);

const showComments = ref(false);
const comments = ref<any[]>([]);
const commentsLoading = ref(false);
const commentsError = ref('');
const commentsPage = ref(0);
const hasMoreComments = ref(false);
const commentsLoadingMore = ref(false);
const commentsLoadMoreError = ref('');
const commentsSortMode = ref<CommentSortMode>(settingsStore.settings.commentDefaultSortMode);
const commentsAuthorOnly = ref(false);
let commentsFirstItem = '';
let commentsLastItem = '';
let commentsRequestVersion = 0;
const hasBlockingOverlay = computed(() => Boolean(dyhShareOpen.value || privateShareOpen.value || feedManagementMode.value || appStore.activeImageViewer || appStore.isSearchOpen || appStore.isPublishOpen || authStore.isLoginModalOpen || forwardOpen.value || interactionMode.value || historyDialogOpen.value || collectionPickerOpen.value || moreMenuOpen.value || statisticsOpen.value));

/** 收藏状态同样回写实体字段，列表与详情不再各自保存一份副本。 */
function syncFavoriteToFeed() {
  writeFavoriteToFeed(props.feed, { favorited: isFav.value, favnum: favnum.value });
}

async function toggleFav() {
  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }
  // 评论记录没有独立收藏语义，不能拿评论 id 去查收藏夹或收藏动态。
  if (props.replyMode) {
    showToast('评论暂不支持收藏');
    return;
  }
  if (favoritePending.value) return;

  const id = String(props.feed.id);
  const target = !isFav.value;
  triggerHapticFeedback('light');
  const feedType = String((props.feed as any).entityType || (props.feed as any).feedType || 'feed');
  const trace = String((props.feed as any).trace || (props.feed as any).extra_key || '');

  if (target || props.favoritePickerOnRemove) {
    await openCollectionPicker(id);
    return;
  }

  favoritePending.value = true;
  try {
    await CoolapkTauriAPI.setFeedCloudFavorite(id, target, feedType, trace);
    isFav.value = target;
    favnum.value = Math.max(0, favnum.value + (target ? 1 : -1));
    // 直接取消收藏不走收藏夹选择器，必须显式把注册表覆盖值同步为最新状态；
    // 否则其它副本卡片初始化时会读到旧的「已收藏」覆盖值，与云端不一致。
    setFeedFavoriteState(id, { favorited: target, favnum: favnum.value });
    if (target) void queueFavoriteContentIndexEntry(authStore.user?.uid || '', props.feed).catch((error) => console.warn('更新收藏正文索引失败:', error));
    else void removeFavoriteContentIndexEntry(authStore.user?.uid || '', id).catch((error) => console.warn('移除收藏正文索引失败:', error));
    showToast(target ? '已收藏到云端' : '已取消云端收藏', 'success');
    syncFavoriteToFeed();
    emit('favorite-changed', { id: props.feed.id, favorited: target });
  } catch (err) {
    showToast(getErrorMessage(err, target ? '收藏失败' : '取消收藏失败'), 'error');
  } finally {
    favoritePending.value = false;
  }
}

function collectionId(collection: any): string {
  return String(collection?.id ?? collection?.collectionId ?? collection?.entityId ?? '');
}

function isCollectionSelected(collection: any): boolean {
  const value = collection?.isBeCollected ?? collection?.is_be_collected;
  return value === true || value === 1 || value === '1' || value === 'true';
}

async function openCollectionPicker(feedId: string) {
  if (collectionPickerOpen.value || collectionPickerLoading.value) return;
  favoritePending.value = true;
  collectionPickerLoading.value = true;
  try {
    const options = await CoolapkTauriAPI.getFeedCollectionOptions(feedId);
    const validOptions = options.filter((item: any) => collectionId(item));
    if (validOptions.length === 0) {
      throw new Error('酷安未返回可用收藏夹，请先在酷安创建收藏夹');
    }
    collectionOptions.value = validOptions;
    collectionInitialSelectedIds.value = validOptions
      .filter(isCollectionSelected)
      .map(collectionId);
    collectionPickerOpen.value = true;
  } catch (err) {
    showToast(getErrorMessage(err, '加载收藏夹失败'), 'error');
  } finally {
    collectionPickerLoading.value = false;
    favoritePending.value = false;
  }
}

function closeCollectionPicker() {
  if (collectionPickerSubmitting.value) return;
  collectionPickerOpen.value = false;
  collectionOptions.value = [];
  collectionInitialSelectedIds.value = [];
}

async function confirmCollectionSelection(selectedIds: string[]) {
  if (collectionPickerSubmitting.value) return;
  const ids = Array.from(new Set(selectedIds.filter(Boolean)));
  if (ids.length === 0 && !props.favoritePickerOnRemove) {
    showToast('请至少选择一个收藏夹', 'error');
    return;
  }
  triggerHapticFeedback(ids.length > 0 ? 'medium' : 'light');

  const previousIds = new Set(collectionInitialSelectedIds.value);
  const cancelIds = collectionInitialSelectedIds.value.filter((id) => !ids.includes(id));
  const feedType = String((props.feed as any).entityType || (props.feed as any).feedType || 'feed');
  const trace = String((props.feed as any).trace || (props.feed as any).extra_key || '');
  collectionPickerSubmitting.value = true;
  favoritePending.value = true;
  try {
    await CoolapkTauriAPI.updateFeedCloudCollections(
      String(props.feed.id),
      ids.join(','),
      cancelIds.join(','),
      feedType,
      trace,
    );
    const remainsFavorited = ids.length > 0;
    isFav.value = remainsFavorited;
    if (previousIds.size === 0 && remainsFavorited) {
      favnum.value = Math.max(0, favnum.value + 1);
    } else if (previousIds.size > 0 && !remainsFavorited) {
      favnum.value = Math.max(0, favnum.value - 1);
    }
    if (remainsFavorited) void queueFavoriteContentIndexEntry(authStore.user?.uid || '', props.feed).catch((error) => console.warn('更新收藏正文索引失败:', error));
    else void removeFavoriteContentIndexEntry(authStore.user?.uid || '', props.feed.id).catch((error) => console.warn('移除收藏正文索引失败:', error));
    showToast(remainsFavorited ? '收藏夹已更新' : '已取消全部云端收藏', 'success');
    syncFavoriteToFeed();
    collectionPickerOpen.value = false;
    emit('favorite-changed', { id: props.feed.id, favorited: remainsFavorited });
  } catch (err) {
    showToast(getErrorMessage(err, '收藏失败'), 'error');
  } finally {
    collectionPickerSubmitting.value = false;
    favoritePending.value = false;
  }
}

function isCurrentCommentRequest(requestedFeedId: string, currentRequest: number): boolean {
  return currentRequest === commentsRequestVersion
    && requestedFeedId === String(props.feed.id || '');
}

async function loadCommentPage(
  requestedFeedId: string,
  page: number,
  cursor?: { firstItem?: string; lastItem?: string },
): Promise<any[]> {
  const response = await CoolapkTauriAPI.getFeedReplies(requestedFeedId, page, {
    ...getCommentReplyRequestOptions(commentsSortMode.value, commentsAuthorOnly.value),
    ...cursor,
  });
  return getReplyData(response);
}

function updateCommentCursor(pageReplies: any[], resetFirst = false) {
  const cursor = getReplyPageCursor(pageReplies);
  if (resetFirst || !commentsFirstItem) commentsFirstItem = cursor.firstItem;
  if (cursor.lastItem) commentsLastItem = cursor.lastItem;
}

async function loadMoreComments() {
  if (
    // 用户已收起评论（可能发生在第 1 页请求进行中）就不继续请求和写入隐藏列表，
    // 重新展开时 openComments 会按当前页码继续拉取。
    !showComments.value ||
    !hasMoreComments.value ||
    commentsLoading.value ||
    commentsLoadingMore.value
  ) {
    return;
  }

  const requestedFeedId = String(props.feed.id || '');
  if (!requestedFeedId) return;

  const currentRequest = commentsRequestVersion;
  const page = commentsPage.value + 1;
  commentsLoadingMore.value = true;
  commentsLoadMoreError.value = '';

  try {
    const pageReplies = await loadCommentPage(requestedFeedId, page, {
      firstItem: commentsFirstItem,
      lastItem: commentsLastItem,
    });
    if (!isCurrentCommentRequest(requestedFeedId, currentRequest)) return;

    updateCommentCursor(pageReplies);
    const previousReplies = comments.value;
    // 服务端可能把刚发表的新评论又塞进后续页，按 id 去重后再判断是否有增长。
    const mergedReplies = dedupeCommentsById(mergeReplies(previousReplies, pageReplies));
    if (mergedReplies.length > previousReplies.length) {
      comments.value = mergedReplies;
      commentsPage.value = page;
    }
    hasMoreComments.value = hasMoreReplyPages(
      pageReplies,
      previousReplies,
      mergedReplies,
      getExpectedCommentCount(props.feed.replynum),
    );
  } catch (err) {
    if (isCurrentCommentRequest(requestedFeedId, currentRequest)) {
      console.error('Failed to load more comments', err);
      commentsLoadMoreError.value = err instanceof Error ? err.message : String(err);
    }
  } finally {
    if (isCurrentCommentRequest(requestedFeedId, currentRequest)) {
      commentsLoadingMore.value = false;
    }
  }
}

async function openComments(force = false) {
  showComments.value = true;
  if (
    !force &&
    (commentsLoading.value || commentsLoadingMore.value || commentsPage.value > 0)
  ) {
    return;
  }

  const requestedFeedId = String(props.feed.id || '');
  if (!requestedFeedId) return;

  const currentRequest = ++commentsRequestVersion;
  if (force) {
    comments.value = [];
    // 整页重拉后以服务端结果为准，不再保留本地插入标记。
    locallyInsertedCommentIds.clear();
  }
  commentsPage.value = 0;
  hasMoreComments.value = false;
  commentsFirstItem = '';
  commentsLastItem = '';
  commentsError.value = '';
  commentsLoadMoreError.value = '';
  commentsLoadingMore.value = false;
  commentsLoading.value = true;

  try {
    const pageReplies = await loadCommentPage(requestedFeedId, 1);

    if (!isCurrentCommentRequest(requestedFeedId, currentRequest)) return;

    updateCommentCursor(pageReplies, true);
    comments.value = mergeLocalComments(pageReplies);
    commentsPage.value = comments.value.length > 0 ? 1 : 0;
    hasMoreComments.value = hasMoreReplyPages(
      pageReplies,
      [],
      pageReplies,
      getExpectedCommentCount(props.feed.replynum),
    );

    // 第 1 页返回即结束首屏 loading。若确实还有评论，第 2 页在底部以“加载更多”状态补齐，
    // 不再让用户等待两页请求都完成后才看到第一批评论。
    commentsLoading.value = false;
    if (hasMoreComments.value) void loadMoreComments();
  } catch (err) {
    if (isCurrentCommentRequest(requestedFeedId, currentRequest)) {
      console.error('Failed to load comments', err);
      commentsError.value = err instanceof Error ? err.message : String(err);
    }
  } finally {
    if (isCurrentCommentRequest(requestedFeedId, currentRequest)) {
      commentsLoading.value = false;
    }
  }
}

function handleCommentSortChange(selection: CommentSortSelection) {
  commentsSortMode.value = selection.mode;
  commentsAuthorOnly.value = selection.authorOnly;
  void openComments(true);
}

watch(() => settingsStore.settings.commentDefaultSortMode, (sortMode) => {
  commentsSortMode.value = sortMode;
  commentsAuthorOnly.value = false;
  if (showComments.value) void openComments(true);
});

const cardRef = ref<HTMLElement | null>(null);
const feedImageRatios = ref<Record<string, number>>({});
const quotedImageRatios = ref<Record<string, number>>({});
const pageVisible = inject(feedPageVisibleKey, ref(true));
const { renderViewportContent, viewportPlaceholderStyle, retainViewportContent } = useViewportContent(cardRef, computed(() => Boolean(
  props.detailMode || props.officialMobileDetail || props.autoOpenComments || showComments.value || commentsPage.value > 0
  || moreMenuOpen.value || shareImageOpen.value || forwardOpen.value || dyhShareOpen.value || privateShareOpen.value
  || interactionMode.value || collectionPickerOpen.value || historyDialogOpen.value || statisticsOpen.value || commentsLoading.value || favoritePending.value
)), inject(feedPageRenderKey, pageVisible));
function retainPointerContent(event: PointerEvent) {
  // 鼠标拖动选字需要保留子树；触摸滚动不把途经的所有卡片永久留在内存中。
  if (event.pointerType !== 'touch') retainViewportContent();
}
const componentActive = ref(true);
useAndroidBackButton(() => !!props.officialMobileDetail && componentActive.value && pageVisible.value && moreMenuOpen.value, () => { moreMenuOpen.value = false; });
const isCommentsFloatingVisible = ref(false);
const floatingCollapseStyle = ref<{ bottom: string; right: string }>({ bottom: '32px', right: '32px' });

function updateFloatingCollapse() {
  if (
    !pageVisible.value || !componentActive.value ||
    hasBlockingOverlay.value ||
    !showComments.value ||
    props.detailMode ||
    !cardRef.value ||
    !cardRef.value.isConnected ||
    !comments.value.length
  ) {
    isCommentsFloatingVisible.value = false;
    return;
  }
  const rect = cardRef.value.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    isCommentsFloatingVisible.value = false;
    return;
  }
  const windowHeight = window.innerHeight;
  const windowWidth = window.innerWidth;

  // 只要动态卡片或评论区正在当前视口中展示
  const isInViewport = isCommentHostVisible(cardRef.value) && rect.top < windowHeight - 80 && rect.bottom > 120;

  if (isInViewport) {
    isCommentsFloatingVisible.value = true;
    // 水平对齐到卡片右内侧边缘，当卡片靠右（rightOffset < 96px）时进入右下角回到顶部悬浮球区域，
    // 将收起评论按钮上移到回到顶部上方（bottom: 84px），防止两按钮重叠冲突；空间充足时固定在底部 32px
    const rightOffset = Math.max(28, windowWidth - rect.right + 24);
    const isOverlappingFabZone = rightOffset < 96;
    floatingCollapseStyle.value = {
      bottom: isOverlappingFabZone ? '84px' : '32px',
      right: `${rightOffset}px`,
    };
  } else {
    isCommentsFloatingVisible.value = false;
  }
}

let scrollListenerAttached = false;
let floatingUpdateFrame = 0;
let floatingUpdatePending = false;

function scheduleFloatingCollapseUpdate() {
  if (floatingUpdateFrame) {
    floatingUpdatePending = true;
    return;
  }
  updateFloatingCollapse();
  if (typeof requestAnimationFrame === 'undefined') return;
  floatingUpdateFrame = requestAnimationFrame(() => {
    floatingUpdateFrame = 0;
    if (floatingUpdatePending) {
      floatingUpdatePending = false;
      updateFloatingCollapse();
    }
  });
}

function handleFloatingResize() {
  floatingUpdatePending = false;
  if (floatingUpdateFrame) {
    cancelAnimationFrame(floatingUpdateFrame);
    floatingUpdateFrame = 0;
  }
  updateFloatingCollapse();
}

function bindScrollListener() {
  if (scrollListenerAttached) return;
  scrollListenerAttached = true;
  window.addEventListener('scroll', scheduleFloatingCollapseUpdate, { capture: true, passive: true });
  window.addEventListener('resize', handleFloatingResize, { passive: true });
}

function unbindScrollListener() {
  if (!scrollListenerAttached) return;
  scrollListenerAttached = false;
  floatingUpdatePending = false;
  if (floatingUpdateFrame) {
    cancelAnimationFrame(floatingUpdateFrame);
    floatingUpdateFrame = 0;
  }
  window.removeEventListener('scroll', scheduleFloatingCollapseUpdate, true);
  window.removeEventListener('resize', handleFloatingResize);
}

function findScrollContainer(element: HTMLElement): HTMLElement | null {
  let parent = element.parentElement;
  while (parent) {
    if (parent.classList.contains('feed-scroll-container')) return parent;
    const overflowY = window.getComputedStyle(parent).overflowY;
    if (/(auto|scroll|overlay)/.test(overflowY) && parent.scrollHeight > parent.clientHeight) return parent;
    parent = parent.parentElement;
  }
  return null;
}

function keepCollapsedCardVisible(card: HTMLElement, scrollContainer: HTMLElement | null) {
  const cardRect = card.getBoundingClientRect();
  const viewportTop = scrollContainer ? scrollContainer.getBoundingClientRect().top : 0;
  const viewportBottom = viewportTop + (scrollContainer ? scrollContainer.clientHeight : window.innerHeight);
  if (cardRect.bottom > viewportTop && cardRect.top < viewportBottom) return;

  const currentScrollTop = scrollContainer ? scrollContainer.scrollTop : (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop);
  const targetScrollTop = cardRect.bottom <= viewportTop
    ? currentScrollTop + cardRect.bottom - viewportBottom
    : currentScrollTop + cardRect.top - viewportTop;
  if (scrollContainer) {
    const maxScrollTop = Math.max(0, scrollContainer.scrollHeight - scrollContainer.clientHeight);
    scrollContainer.scrollTop = Math.max(0, Math.min(targetScrollTop, maxScrollTop));
    return;
  }

  const documentHeight = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  const maxScrollTop = Math.max(0, documentHeight - window.innerHeight);
  window.scrollTo({ top: Math.max(0, Math.min(targetScrollTop, maxScrollTop)), behavior: 'auto' });
}

async function toggleComments() {
  // 提问的评论入口实际是回答列表，不调用普通回复接口或右侧评论面板。
  if (openQuestionDetail(true)) return;
  if (!props.detailMode && mobileOfficialEnabled.value && openAnswerDetail('comments')) return;
  if (props.replyMode && !props.detailMode) { await openReplyDetail(); return; }
  if (!props.detailMode && opensDetailOnClick.value && !isQuestionCard.value && !isAnswerCard.value) { navigateToOfficialDetail('comments'); return; }
  if (props.disableInlineComments) {
    emit('open-comment', props.feed);
    return;
  }
  // 详情入口关闭时，普通动态列表也能独立使用右侧评论，不再落到内联展开。
  if (!props.detailMode && !mobileLayout.value && settingsStore.settings.desktopCommentsOnRight && openDesktopFeedComments?.(props.feed)) return;
  if (showComments.value) {
    showComments.value = false;
    return;
  }
  await openComments();
}

function handleCollapseComments() {
  // 收起只改变当前动态的展开状态，保持用户当前视口，下一条动态自然露出。
  const card = cardRef.value;
  const scrollContainer = card ? findScrollContainer(card) : null;
  showComments.value = false;
  isCommentsFloatingVisible.value = false;
  unbindScrollListener();
  if (card) {
    void nextTick(() => keepCollapsedCardVisible(card, scrollContainer));
  }
}

watch(
  () => props.disableInlineComments,
  (disabled) => {
    if (disabled && showComments.value) {
      showComments.value = false;
    }
  },
  { immediate: true }
);

let activeCommentsUnregister: (() => void) | null = null;

watch(
  showComments,
  (isOpen) => {
    if (isOpen) {
      activeCommentsUnregister?.();
      activeCommentsUnregister = registerOpenComments(props.feed.id, handleCollapseComments, () => pageVisible.value && componentActive.value && isCommentHostVisible(cardRef.value));
      if (!props.detailMode) {
        bindScrollListener();
        void nextTick(updateFloatingCollapse);
      }
    } else {
      activeCommentsUnregister?.();
      activeCommentsUnregister = null;
      isCommentsFloatingVisible.value = false;
      unbindScrollListener();
    }
  },
  { immediate: true }
);

watch(hasBlockingOverlay, (isBlocked) => {
  if (isBlocked) {
    isCommentsFloatingVisible.value = false;
  } else if (showComments.value) {
    void nextTick(updateFloatingCollapse);
  }
});

watch(
  () => router?.currentRoute?.value?.fullPath,
  () => {
    // 路由切换时立即隐藏浮动收起按钮
    isCommentsFloatingVisible.value = false;
    unbindScrollListener();
  }
);

onDeactivated(() => {
  moreMenuOpen.value = false;
  statisticsOpen.value = false;
  secondHandPriceOpen.value = false;
  privateShareOpen.value = false;
  feedManagementMode.value = null;
  dyhShareOpen.value = false;
  componentActive.value = false;
  // 页面离开 / 被 keep-alive 缓存休眠时隐藏
  isCommentsFloatingVisible.value = false;
  unbindScrollListener();
});

onActivated(() => {
  componentActive.value = true;
  // 页面重新恢复显示时如果评论仍然打开则重新计算
  if (pageVisible.value && showComments.value && !props.detailMode) {
    bindScrollListener();
    void nextTick(updateFloatingCollapse);
  }
});

watch(pageVisible, (visible) => {
  if (!visible) { isCommentsFloatingVisible.value = false; unbindScrollListener(); }
  else if (componentActive.value && showComments.value && !props.detailMode) { bindScrollListener(); void nextTick(updateFloatingCollapse); }
});

onUnmounted(() => {
  activeCommentsUnregister?.();
  activeCommentsUnregister = null;
  isCommentsFloatingVisible.value = false;
  unbindScrollListener();
});

watch(
  () => props.autoOpenComments,
  (shouldOpen) => {
    // 详情页决定何时具备足够的动态信息；已加载过的评论不会重复请求。
    if (shouldOpen) void openComments();
  },
  { immediate: true }
);

watch(
  () => String(props.feed.id || ''),
  (nextFeedId, previousFeedId) => {
    if (nextFeedId === previousFeedId) return;
    commentsRequestVersion += 1;
    comments.value = [];
    commentsPage.value = 0;
    commentsFirstItem = '';
    commentsLastItem = '';
    commentsLoading.value = false;
    hasMoreComments.value = false;
    commentsLoadingMore.value = false;
    commentsError.value = '';
    commentsLoadMoreError.value = '';
    if (props.autoOpenComments) void openComments();
  }
);

/**
 * 正文（.feed-body）是可选中文本，WebKit 按下到抬起之间抖动 1–2px 就会真的建出一小段选区，
 * 于是整次点击被误判成「正在选字」而丢弃——桌面端点击正文因此进不了详情页。
 * 判定逻辑统一在 `utils/selection.ts` 的 `shouldSkipClickForSelection`（全局只维护一份）。
 */
let clickPointerStart: SelectionDragStart = null;

function recordClickPointerStart(event: PointerEvent) {
  clickPointerStart = recordSelectionPointerStart(event);
}

function handleCardClick(e: MouseEvent) {
  if (props.detailMode) return;
  // 选中文本准备复制时不触发卡片点击（如展开/收起评论）；抖动形成的选区会清掉后照常点击。
  const pointerStart = clickPointerStart;
  clickPointerStart = null;
  if (shouldSkipClickForSelection(e, pointerStart)) return;
  const target = e.target as HTMLElement;
  if (target.closest('a') || target.closest('button') || target.closest('.grid-item') || target.closest('.feed-video-card') || target.closest('.inline-comment-wrapper')) {
    return;
  }

  if (props.replyMode) { void openReplyDetail(); return; }

  if (openQuestionDetail()) return;
  if (openAnswerDetail()) return;

  const entityType = props.feed.entityType;
  if (entityType === 'product') {
    const productId = props.feed.entityId || props.feed.id;
    if (productId) {
      captureRouteTransitionAnchor(cardRef.value, `product:${productId}`, router.currentRoute?.value?.path || '');
      router.push(`/product/${productId}`);
      return;
    }
  }
  if (entityType === 'dyh') {
    const dyhId = props.feed.entityId || props.feed.id;
    if (dyhId) {
      captureRouteTransitionAnchor(cardRef.value, `dyh:${dyhId}`, router.currentRoute?.value?.path || '');
      router.push(`/dyh/${dyhId}`);
      return;
    }
  }
  if (entityType === 'album') {
    const albumId = props.feed.entityId || props.feed.id;
    if (albumId) {
      captureRouteTransitionAnchor(cardRef.value, `album:${albumId}`, router.currentRoute?.value?.path || '');
      router.push(`/album/${albumId}`);
      return;
    }
  }

  if (opensDetailOnClick.value) openOfficialDetail();
  else toggleComments();
}

function openQuestionDetail(atAnswers = false): boolean {
  if (!isQuestionCard.value) return false;
  const questionId = getQuestionFeedId(props.feed);
  if (!questionId) return false;
  appStore.setFeedDetailContext(questionId, props.feed);
  captureRouteTransitionAnchor(cardRef.value, `question:${questionId}`, router.currentRoute?.value?.path || '');
  void router.push(atAnswers ? { path: `/question/${encodeURIComponent(questionId)}`, query: { scrollTo: 'answers' } } : `/question/${encodeURIComponent(questionId)}`);
  return true;
}

function openAnswerDetail(scrollTo?: 'top' | 'comments'): boolean {
  if (!isAnswerCard.value) return false;
  const feed = props.feed as any;
  const answerId = [feed.answerId, feed.answer_id, feed.id, feed.entityId, feed.entity_id, feed.feedId, feed.feed_id]
    .map((value) => String(value ?? '').trim())
    .find(Boolean) || '';
  if (!answerId) return false;
  appStore.setFeedDetailContext(answerId, props.feed);
  captureRouteTransitionAnchor(cardRef.value, `feed:${answerId}`, router.currentRoute?.value?.path || '');
  const path = `/feed/${encodeURIComponent(answerId)}`;
  void router.push(scrollTo ? { path, query: { scrollTo } } : path);
  return true;
}

function normalizeImg(url: string) {
  return url;
}

function formatRichText(text: string) {
  if (!text) return '';
  return renderCoolapkRichText(text);
}

defineExpose({
  refreshComments: () => showComments.value ? openComments(true) : Promise.resolve(),
  toggleComments,
  handleCollapseComments,
  showComments,
});
</script>

<style scoped>
.feed-pinned-label { position: relative; display: flex; align-items: center; gap: 6px; margin-bottom: 10px; color: #f44336; font-size: 12px; }
.feed-target-chip.rating-detail-target { display: flex; width: 100%; max-width: 680px; height: auto; min-height: 80px; border-radius: 10px; padding: 14px; gap: 12px; background: var(--background-secondary); align-items: center; }
.rating-detail-target .target-chip-media { width: 46px; height: 46px; min-width: 46px; max-width: 46px; min-height: 46px; max-height: 46px; }
.rating-detail-target :deep(.target-chip-logo) { width: 46px !important; height: 46px !important; }
.rating-detail-target .target-chip-text { flex: 1; flex-direction: column; align-items: flex-start; gap: 6px; }
.rating-detail-target .target-chip-title,.rating-detail-target .target-chip-subtitle { max-width: 100%; }
.rating-detail-target .target-chip-title { display: flex; gap: 6px; align-items: center; font-size: 16px; }
.rating-target-type { border: 1px solid var(--brand-primary); color: var(--brand-primary); border-radius: 4px; padding: 1px 4px; font-size: 12px; }
.rating-target-score { display: flex; flex-direction: column; align-items: center; gap: 4px; flex-shrink: 0; }
.rating-target-score strong { font-size: 28px; line-height: 1; }
.rating-target-score > span { display: flex; gap: 3px; }
.rating-target-score i { display: grid; place-items: center; width: 12px; height: 12px; font-size: 8px; border-radius: 2px; background: var(--border-color); color: white; }
.rating-target-score i.active { background: #ffb900; }
.official-hot-reply { position: relative; display: block; width: 100%; border: 0; border-radius: 9px; margin-top: 12px; padding: 28px 10px 12px; background: var(--surface-hover); text-align: left; color: var(--text-primary); font: inherit; }
.hot-reply-likes { position: absolute; top: 0; left: 0; background: var(--brand-primary); color: white; border-radius: 9px 0 7px 0; padding: 2px 10px; font-size: 11px; }
.hot-reply-copy { font-size: 14px; line-height: 1.7; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.hot-reply-user { color: var(--brand-primary); }
.is-official-mobile-detail { transform: none !important; padding: 0 16px 16px !important; border: 0 !important; background: var(--surface); }
.official-detail-author { position: sticky; top: 0; z-index: 20; display: flex; align-items: center; gap: 8px; margin: 0 -16px 12px; padding: 6px 8px; min-height: 60px; background: var(--surface); border-bottom: 1px solid var(--border-light); }
.official-detail-author :deep(.feed-header) { flex: 1; min-width: 0; margin: 0; }
.official-back, .official-more { flex: 0 0 32px; border: 0; background: transparent; color: var(--text-primary); font-size: 20px; min-height: 40px; }
@media (max-width: 720px) {
  .official-detail-author {
    padding-top: calc(6px + var(--app-safe-area-top, 0px));
    padding-left: max(8px, env(safe-area-inset-left, 0px));
    padding-right: max(8px, env(safe-area-inset-right, 0px));
  }
  .official-back { flex-basis: 44px; min-height: 44px; }
}
.official-follow-author {
  border: 1px solid var(--detail-control-border, var(--border-light));
  color: var(--text-primary);
  background-color: var(--detail-control-fill, var(--surface-hover));
  background-image: var(--detail-control-gradient, none);
  box-shadow: var(--detail-control-shadow, none);
  border-radius: var(--radius-pill);
  padding: 4px 12px;
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  -webkit-backdrop-filter: blur(10px) saturate(140%);
  backdrop-filter: blur(10px) saturate(140%);
}
.official-follow-author:active { background-color: var(--surface-active); }
.official-detail-author :deep(.user-level), .official-detail-author :deep(.verify-badge), .official-detail-author :deep(.ip-badge), .official-detail-author :deep(.read-count), .official-detail-author :deep(.edited-badge), .official-detail-author :deep(.recommend-source-badge), .official-detail-author :deep(.header-feed-plugin) { display: none; }
.official-detail-author :deep(.username) { font-weight: 400; font-size: 16px; }
.official-detail-author :deep(.device-badge) { background: transparent; border: 0; padding: 0; }
.official-detail-author :deep(.meta-row) { flex-wrap: nowrap; font-size: 11px; overflow: hidden; }
.is-official-mobile-detail :deep(.feed-content) { font-size: 16px; line-height: 1.9; }
.official-published-location { color: var(--text-tertiary); font-size: 12px; margin: 14px 0 24px; }
.official-edited-status { border:0; padding:0; background:transparent; color:inherit; font:inherit; cursor:pointer; }
.is-official-mobile-detail .feed-target-wrapper { display: block; margin-top: 28px; }
.is-official-mobile-detail .inline-comment-wrapper { margin: 24px -16px 0; }
.is-official-mobile-detail .more-menu { position: fixed; top: calc(70px + var(--app-safe-area-top, 0px)); right: 12px; z-index: 70; }
 .is-official-mobile-detail .more-menu-backdrop { z-index: 65; background: #0009; }
.is-official-mobile-detail .official-share-sheet { top: auto; bottom: 0; left: 0; right: 0; border-radius: 14px 14px 0 0; border: 0; max-height: 75vh; overflow-y: auto; padding: 12px 0 0; background: var(--surface); }
.official-share-handle { width: 32px; height: 4px; margin: 0 auto 20px; border-radius: 3px; background: var(--border); }
.official-share-tools, .official-share-destinations { display: flex; gap: 0; padding: 0 12px; }
.official-share-tools { margin-bottom: 36px; }
.official-share-destinations { overflow-x: auto; margin-bottom: 30px; }
.official-share-tools button, .official-share-destinations button { flex: 0 0 20%; min-width: 0; display: flex; flex-direction: column; gap: 10px; align-items: center; border: 0; padding: 0; background: transparent; color: var(--text-primary); font: inherit; font-size: 11px; white-space: nowrap; cursor: pointer; }
.official-share-tools span, .official-share-destinations span { width: 48px; height: 48px; display: grid; place-items: center; border-radius: 50%; background: var(--surface-hover); color: var(--text-secondary); }
.official-share-destinations button:not(:last-child) span { background: var(--brand-soft); color: var(--brand-primary); }
.official-share-tools i, .official-share-destinations i { font-size: 22px; }
.official-share-cancel { width: 100%; border: 0; padding: 18px 0 max(18px, env(safe-area-inset-bottom)); background: var(--background-secondary); color: var(--text-primary); font: inherit; font-size: 16px; cursor: pointer; }
.desktop-share-tools { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; width: min(280px, calc(100vw - 48px)); padding: 8px; border-bottom: 1px solid var(--border-light); }
.desktop-share-tools button { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 4px; border: 0; border-radius: 8px; background: transparent; color: var(--text-primary); font: inherit; font-size: 12px; cursor: pointer; }
.desktop-share-tools button:hover { background: var(--surface-hover); color: var(--brand-primary); }
.desktop-share-tools i { font-size: 20px; }
.feed-card {
  --feed-card-padding-bottom: var(--feed-card-padding, 16px);
  position: relative;
  background-color: var(--surface);
  border-radius: var(--radius-card, 14px);
  border: 1px solid var(--border);
  padding: var(--feed-card-padding, 16px) 18px var(--feed-card-padding-bottom);
  margin-bottom: var(--feed-card-gap, 12px);
  transition: background-color 0.2s ease, border-color 0.2s ease;
  cursor: pointer;
  overflow: hidden;
}

.feed-card:not(.is-official-mobile-detail) > :deep(.feed-action-bar:last-child) {
  margin-bottom: calc(-1 * var(--feed-card-padding-bottom));
}

.feed-card > :deep(.feed-action-bar + .feed-related-links) {
  margin-top: 0;
}

@media (hover: none) and (pointer: coarse) {
  .feed-card:not(.is-detail-mode) {
    transition: transform 150ms cubic-bezier(0.2, 0.9, 0.25, 1), background-color 0.2s ease, border-color 0.2s ease;
  }

  :root:not([data-reduce-motion='true']) .feed-card:not(.is-detail-mode):active {
    transform: scale(0.985);
  }
}

.feed-plugin-decoration { position: absolute; top: 0; right: 0; width: 50%; height: 48px; pointer-events: none; z-index: 0; background: transparent; content-visibility: auto; }
:deep(.feed-plugin-decoration img) { object-position: right top; }
@media (min-width: 721px) {
  .feed-plugin-decoration { display: none; }
}

/* 右上角作者个性空间背景图氛围层 */
.card-cover-backdrop {
  content-visibility: auto;
  position: absolute;
  top: 0;
  right: 0;
  width: 58%;
  max-width: 480px;
  height: 86px;
  pointer-events: none;
  z-index: 0;
  overflow: hidden;
  opacity: 0.9;
  transition: opacity 0.3s ease;
  mask-image: linear-gradient(to left, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.85) 40%, rgba(0, 0, 0, 0.25) 75%, transparent 100%),
              linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.9) 45%, rgba(0, 0, 0, 0.2) 80%, transparent 100%);
  -webkit-mask-image: linear-gradient(to left, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.85) 40%, rgba(0, 0, 0, 0.25) 75%, transparent 100%),
                      linear-gradient(to bottom, rgba(0, 0, 0, 1) 0%, rgba(0, 0, 0, 0.9) 45%, rgba(0, 0, 0, 0.2) 80%, transparent 100%);
  mask-composite: intersect;
  -webkit-mask-composite: destination-in;
}

:deep(.card-cover-image) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center 25%;
}

.card-cover-mask {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to bottom,
    transparent 0%,
    rgba(255, 255, 255, 0.15) 60%,
    var(--surface) 100%
  );
}

:root[data-theme='dark'] .card-cover-backdrop,
.theme-dark .card-cover-backdrop {
  opacity: 0.82;
}

:root[data-theme='dark'] .card-cover-mask,
.theme-dark .card-cover-mask {
  background: linear-gradient(
    to bottom,
    transparent 0%,
    rgba(15, 23, 42, 0.3) 60%,
    var(--surface) 100%
  );
}

.feed-card:hover {
  background-color: var(--surface);
  border-color: var(--border);
}

.feed-card.is-detail-mode {
  cursor: default;
}

.feed-card.is-detail-mode:hover {
  background-color: var(--surface);
  border-color: var(--border);
}

.question-stats {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 2px 0 10px;
  color: var(--text-tertiary);
  font-size: var(--font-size-caption, 12px);
}

.question-stats span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.question-stats i {
  color: var(--brand-primary);
}

.shared-link-card {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  max-width: 680px;
  padding: 6px 12px;
  margin: 8px 0;
  border-radius: 8px;
  background: var(--background-secondary);
  color: var(--text-primary);
  text-decoration: none;
}

.shared-link-card:hover {
  background: var(--surface-hover);
}

.shared-link-image {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border-radius: 4px;
}

.shared-link-copy {
  display: flex;
  flex-direction: column;
  min-width: 0;
  font-size: 12px;
}

.shared-link-title,
.shared-link-description {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shared-link-description {
  color: var(--text-secondary);
}

.quoted-feed-box {
  background: var(--background-secondary, rgba(0, 0, 0, 0.03));
  border: 1px solid var(--border-light, rgba(0, 0, 0, 0.06));
  border-radius: 8px;
  padding: 10px 14px;
  margin: 8px 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
  cursor: pointer;
  transition: background-color 0.2s ease, border-color 0.2s ease;
}

.quoted-feed-box:hover {
  background: var(--surface-hover, rgba(0, 0, 0, 0.05));
  border-color: var(--border);
}

.quoted-author {
  font-weight: 600;
  color: var(--brand-primary, #10b981);
}

.quoted-message {
  color: var(--text-secondary);
  line-height: 1.55;
  font-size: 13.5px;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.quoted-message :deep(a) {
  color: var(--brand-primary, #10b981);
  font-weight: 500;
  text-decoration: none;
  padding: 0 2px;
}

.quoted-message :deep(a):hover {
  text-decoration: underline;
}

.quoted-message :deep(.coolapk-emoji) {
  display: inline-block;
  vertical-align: -3px;
  width: 18px;
  height: 18px;
  margin: 0 2px;
}

/* 标的卡片（如机型“华为Pura70 Pro+”、产品、话题、应用等）精致胶囊 */
.feed-target-wrapper {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  width: 100%;
  margin: 6px 0 8px 0;
}

.feed-target-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  width: fit-content;
  height: 30px;
  padding: 0 10px 0 5px;
  border-radius: 15px;
  background: var(--background-secondary, rgba(0, 0, 0, 0.04));
  border: 1px solid var(--border-light, rgba(0, 0, 0, 0.06));
  cursor: pointer;
  transition: background-color 0.18s ease, border-color 0.18s ease, transform 0.18s cubic-bezier(0.22, 1, 0.36, 1);
  user-select: none;
  box-sizing: border-box;
}

.feed-target-chip:hover {
  background: var(--surface-hover, var(--background-secondary));
  border-color: rgba(16, 185, 129, 0.35);
  transform: translateY(-1px);
}

.target-chip-media {
  width: 20px;
  height: 20px;
  min-width: 20px;
  max-width: 20px;
  min-height: 20px;
  max-height: 20px;
  border-radius: 4px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.target-chip-logo {
  width: 20px !important;
  height: 20px !important;
  border-radius: 4px;
  background: transparent !important;
}

.target-chip-logo :deep(img) {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 4px;
}

.target-chip-icon {
  width: 20px;
  height: 20px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(16, 185, 129, 0.1);
  color: #10b981;
  font-size: 11px;
  flex-shrink: 0;
}

.target-chip-text {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
}

.target-chip-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 240px;
}

.target-chip-subtitle {
  font-size: 11px;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 140px;
}

.target-chip-arrow {
  font-size: 10px;
  color: var(--text-tertiary);
  opacity: 0.5;
  margin-left: 2px;
  transition: transform 0.2s ease;
  flex-shrink: 0;
}

.feed-target-chip:hover .target-chip-arrow {
  transform: translateX(2px);
  color: #10b981;
  opacity: 1;
}

.inline-comment-wrapper {
  position: relative;
  margin-top: 0;
  border-top: 1px solid var(--border-light);
  padding-top: 4px;
  cursor: default;
}

/* 全局固定悬浮收起按钮（Fixed 定位在视口右下角，评论滚动时静止不动） */
.global-floating-comment-collapse {
  position: fixed;
  z-index: 900;
  pointer-events: auto;
}

.btn-floating-collapse {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 15px;
  background: var(--surface, #ffffff);
  border: 1px solid var(--border, rgba(0, 0, 0, 0.12));
  border-radius: 22px;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14), 0 1px 4px rgba(0, 0, 0, 0.06);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease;
}

.btn-floating-collapse:hover {
  background: var(--brand-primary, #10b981);
  border-color: var(--brand-primary, #10b981);
  color: #ffffff;
  transform: translateY(-2px) scale(1.04);
  box-shadow: 0 8px 24px rgba(16, 185, 129, 0.35);
}

.btn-floating-collapse:active {
  transform: translateY(0) scale(0.98);
}

.btn-floating-collapse i {
  font-size: 11px;
}

.floating-collapse-fade-enter-active,
.floating-collapse-fade-leave-active {
  will-change: transform, opacity;
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.18s ease;
}

.floating-collapse-fade-enter-from,
.floating-collapse-fade-leave-to {
  opacity: 0;
  transform: translate3d(0, 12px, 0) scale3d(0.94, 0.94, 1);
}

.history-dialog {
  min-height: 160px;
  cursor: default;
}

.history-description {
  margin: 0 0 18px;
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.history-list {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-left: 20px;
}

.history-list::before {
  content: '';
  position: absolute;
  top: 14px;
  bottom: 14px;
  left: 5px;
  width: 1px;
  background-color: var(--border);
}

.history-item {
  position: relative;
  padding: 14px 16px;
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  background-color: var(--background-secondary);
}
.history-version-detail { display: flex; flex-direction: column; gap: 12px; }
.history-version-meta { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; padding: 8px 12px; border: 1px solid var(--border-light); border-radius: var(--radius-control); background-color: var(--background-secondary); }
.history-version-meta .history-time { display: inline-flex; align-items: center; gap: 6px; }
.history-snapshot-badge { padding: 2px 8px; border-radius: var(--radius-pill); background: var(--surface-hover); color: var(--text-tertiary); font-size: 11px; font-weight: 500; }
.history-version-detail .history-title { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.45; }
.history-version-detail .history-text { margin: 0; font-size: var(--font-size-body, 15px); line-height: 1.75; }
.history-version-open { flex-shrink: 0; }

.history-item::before {
  content: '';
  position: absolute;
  top: 18px;
  left: -20px;
  width: 11px;
  height: 11px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background-color: var(--text-tertiary);
  box-shadow: 0 0 0 1px var(--border);
}

.history-item:first-child::before {
  background-color: var(--brand-primary);
}

.history-version-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  margin-bottom: 9px;
}

.history-version-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  margin-left: auto;
}

.history-version {
  color: var(--text-secondary);
  font-size: var(--font-size-caption);
  font-weight: var(--font-weight-semibold);
  white-space: nowrap;
}

.history-version.is-current {
  padding: 2px 8px;
  border-radius: 999px;
  color: var(--brand-primary);
  background-color: var(--brand-soft);
}

.history-time {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.history-title {
  margin: 0 0 6px;
  color: var(--text-primary);
  font-size: var(--font-size-sub);
  line-height: 1.5;
}

.history-version-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.history-diff-badge {
  display: inline-flex;
  align-items: center;
  font-size: 11px;
  font-weight: 600;
  padding: 1px 7px;
  border-radius: 10px;
  letter-spacing: 0.2px;
}

.history-diff-badge.is-diff {
  background: var(--brand-soft, rgba(16, 185, 129, 0.12));
  color: var(--brand-primary, #10b981);
  border: 1px solid rgba(16, 185, 129, 0.2);
}

.history-diff-badge.is-same {
  background: var(--background-secondary, rgba(0, 0, 0, 0.05));
  color: var(--text-tertiary, #999999);
}

.history-text {
  color: var(--text-primary);
  font-size: var(--font-size-sub);
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}

.history-text :deep(a) {
  color: var(--brand-primary);
}

/* Diff 标签高亮样式：新增绿底+删除红底删除线 */
.history-text :deep(.diff-tag-insert) {
  background-color: var(--diff-insert-bg, rgba(16, 185, 129, 0.16));
  color: var(--diff-insert-text, #059669);
  text-decoration: none;
  border-bottom: 1.5px solid var(--diff-insert-border, #10b981);
  padding: 1px 4px;
  margin: 0 1px;
  border-radius: 3px;
  font-weight: 600;
  display: inline;
}

.history-text :deep(.diff-tag-delete) {
  background-color: var(--diff-delete-bg, rgba(239, 68, 68, 0.14));
  color: var(--diff-delete-text, #dc2626);
  text-decoration: line-through;
  opacity: 0.85;
  padding: 1px 4px;
  margin: 0 1px;
  border-radius: 3px;
  font-weight: normal;
  display: inline;
}

.history-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 64px;
  color: var(--text-tertiary);
  font-size: var(--font-size-sub);
}

.history-status button {
  color: var(--brand-primary);
}

.secondhand-link-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 0 4px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--brand-primary) 22%, var(--border));
  border-radius: var(--radius-control);
  background: color-mix(in srgb, var(--brand-primary) 7%, var(--surface));
}

.secondhand-link-card.is-closed {
  border-color: var(--border);
  background: var(--background);
}

.feed-recovery-price { margin: 8px 0 4px; }

.secondhand-link-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.secondhand-price {
  color: var(--danger, #ff4848);
  font-size: var(--font-size-title-md);
  font-weight: var(--font-weight-semibold);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.secondhand-link-card.is-closed .secondhand-price {
  color: var(--text-tertiary);
  text-decoration: line-through;
}

.secondhand-closed-badge {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
  font-weight: var(--font-weight-medium);
}

.secondhand-link-source {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--text-primary);
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-semibold);
}

.secondhand-link-source i {
  color: var(--brand-primary);
}

.secondhand-link-description {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.secondhand-link-button {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border: 0;
  border-radius: var(--radius-pill);
  color: var(--text-inverse);
  background: var(--brand-primary);
  font-size: var(--font-size-caption);
  cursor: pointer;
}

.secondhand-link-button:hover {
  filter: brightness(0.94);
}

.more-menu-backdrop {
  position: fixed;
  inset: 0;
  z-index: 20;
}

.more-menu {
  position: absolute;
  top: 40px;
  right: 12px;
  z-index: 21;
  min-width: 132px;
  padding: var(--space-1);
  background-color: var(--surface-elevated);
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  box-shadow: var(--shadow-dropdown);
  display: flex;
  flex-direction: column;
}

.more-menu-backdrop.is-floating { z-index: 1900; }
.more-menu.is-floating { position: fixed; right: auto; z-index: 1901; max-width: calc(100vw - 16px); min-width: 0; overflow-y: auto; overscroll-behavior: contain; }

.more-menu-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  font-size: var(--font-size-sub);
  color: var(--text-primary);
  text-align: left;
  transition: background-color var(--duration-fast) var(--ease-default);
}

.more-menu-item:hover {
  background-color: var(--surface-hover);
}

.more-menu-divider {
  height: 1px;
  margin: 5px 8px;
  background: var(--border-light);
}

.more-menu-item:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.more-menu-item.is-danger {
  color: var(--danger);
}

.more-menu-item.is-danger:hover {
  background-color: var(--danger);
  color: var(--text-inverse);
}
</style>
