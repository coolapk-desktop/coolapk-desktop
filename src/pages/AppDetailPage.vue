<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: loading || followLoading || discussionsLoading || commentsLoading || versionsLoading || discoverersLoading || giftsLoading || relatedAppsLoading || relatedAlbumsLoading }" data-resource-scroll-root class="page-container custom-scrollbar" @scroll.passive="handlePageScroll">
    <!-- 当前应用标题 -->
    <div class="detail-nav-bar">
      <span v-if="appTitle" class="nav-app-name">{{ appTitle }}</span>
    </div>

    <div v-if="loading" class="loading-wrapper">
      <LoadingState text="正在加载应用详情..." />
    </div>

    <div v-else-if="!appInfo" class="empty-wrapper">
      <EmptyState title="未找到该应用信息" description="该应用可能已被下架或包名不正确" />
    </div>

    <div v-else class="app-detail-content">
      <!-- 头部应用主信息卡片 (所有 Tab 共享) -->
      <div class="app-header-card">
        <div class="app-logo-wrapper">
          <AppImage :src="logoUrl" alt="App Logo" image-class="app-large-icon" />
        </div>

        <div class="app-main-meta">
          <!-- 标题与版本、包名行 -->
          <div class="title-row">
            <h1 class="app-title">{{ appTitle }}</h1>
            <span v-if="appVersion" class="version-tag">v{{ appVersion }}</span>
            <button
              v-if="packageName"
              class="package-tag-btn"
              :title="`点击复制包名: ${packageName}`"
              @click="copyPackageName"
            >
              <i :class="isCopied ? 'fas fa-check text-success' : 'far fa-copy'"></i>
              <span class="package-name-text">{{ packageName }}</span>
            </button>
          </div>

          <!-- 开发者、大小、更新时间行 -->
          <div class="sub-row">
            <RouterLink v-if="developerName" class="developer-link" :to="{ name: 'DeveloperApps', params: { developer: developerName } }">
              <i class="far fa-building" aria-hidden="true"></i><span>{{ developerName }}</span><i class="fas fa-chevron-right developer-arrow" aria-hidden="true"></i>
            </RouterLink>
            <span class="apk-size"><i class="fas fa-file-arrow-down meta-icon"></i>{{ apkSize }}</span>
            <span class="dot-divider">•</span>
            <span class="update-time"><i class="far fa-clock meta-icon"></i>{{ updateTime }}</span>
          </div>

          <!-- 核心指标卡片组（评分 + 5 颗星、下载量、分类） -->
          <div class="metrics-cards-row">
            <!-- 应用有正式 ID 时，评分卡进入评分用户明细。 -->
            <component :is="followersApkId ? 'button' : 'div'" class="metric-card rating-card" v-bind="followersApkId ? { type: 'button', 'aria-label': '查看应用评分明细' } : {}" @click="followersApkId && (ratingUsersOpen = true)">
              <span class="metric-card-top">
                <span class="rating-score-num">{{ ratingScore }}</span>
                <span v-if="ratingScore !== '—'" class="stars-track" aria-hidden="true">
                  <span
                    v-for="(star, index) in starList"
                    :key="index"
                    :class="['star-unit', `star-${star}`]"
                  >
                    <i v-if="star === 'full'" class="fas fa-star"></i>
                    <i v-else-if="star === 'half'" class="fas fa-star-half-stroke"></i>
                    <i v-else class="far fa-star"></i>
                  </span>
                </span>
              </span>
              <span class="metric-card-sub rating-card-meta"><span>{{ ratingCount === null ? '评分' : ratingCount + ' 人评分' }}</span><i v-if="followersApkId" class="fas fa-chevron-right" aria-hidden="true"></i></span>
            </component>

            <!-- 下载量卡片 -->
            <div class="metric-card download-card">
              <div class="metric-card-top">
                <span class="metric-big-num">{{ downloadCount }}</span>
              </div>
              <span class="metric-card-sub">累计下载量</span>
            </div>

            <!-- 分类与属性卡片 -->
            <div class="metric-card category-card">
              <div class="metric-card-top">
                <span class="metric-tag-text"><i class="fas fa-layer-group tag-icon"></i>{{ appCategory }}</span>
              </div>
              <span class="metric-card-sub">官方安全应用</span>
            </div>
          </div>
        </div>

        <!-- 右侧操作区：主次分明的分层网格 -->
        <div class="header-actions">
          <!-- 核心主下载按钮：仅下载到本地，不执行安装 -->
          <AppButton
            variant="primary"
            size="md"
            icon="fas fa-download"
            class="primary-download-btn"
            :loading="downloadLoading"
            @click="handleDownload"
          >
            下载到本地
          </AppButton>

          <!-- 关注与收藏并排行 -->
          <div class="secondary-actions-row">
            <AppButton
              :variant="isFollowed ? 'secondary' : 'soft'"
              size="sm"
              :icon="isFollowed ? 'fas fa-check' : 'fas fa-plus'"
              class="action-half-btn"
              :loading="followLoading"
              :disabled="loading"
              @click="toggleFollow"
            >
              {{ isFollowed ? '已关注' : '关注应用' }}
            </AppButton>
            <AppButton
              :variant="isFavorited ? 'secondary' : 'soft'"
              size="sm"
              :icon="isFavorited ? 'fas fa-star text-gold' : 'far fa-star'"
              class="action-half-btn"
              :loading="favoriteLoading"
              :disabled="loading"
              @click="toggleFavorite"
            >
              {{ isFavorited ? '已收藏' : '收藏应用' }}
            </AppButton>
          </div>

          <!-- 辅助工具：二维码仍用于手机端查看 -->
          <div class="utility-actions-row">
            <AppButton
              variant="secondary"
              size="sm"
              icon="fas fa-qrcode"
              class="action-half-btn"
              :loading="qrLoading"
              @click="handleShowQr"
            >
              二维码
            </AppButton>
            <AppButton v-if="followersApkId" variant="secondary" size="sm" icon="fas fa-users" class="action-half-btn" @click="followersOpen = true">关注者</AppButton>
            <AppButton variant="secondary" size="sm" icon="fas fa-layer-group" class="action-half-btn" @click="openAlbumPicker">加入应用集</AppButton>
            <AppButton v-if="privateAppCard" variant="secondary" size="sm" icon="far fa-envelope" class="action-half-btn" @click="openPrivateShare">分享到私信</AppButton>
          </div>
        </div>
      </div>

      <!-- 二维码弹层 -->
      <AppDialog :is-open="!!qrImageUrl" title="手机扫码下载" :width="360" @close="closeQrModal">
        <div class="qr-modal-body">
          <AppImage :src="qrImageUrl" alt="下载二维码" image-class="qr-image" />
          <p class="qr-hint">使用手机扫码即可下载安装该应用</p>
        </div>
      </AppDialog>
      <AppRatingUsersDialog v-if="ratingUsersOpen && followersApkId" :key="followAccount ?? ''" :apk-id="followersApkId" :score="ratingScore" :count="ratingCount" :my-rating="myRating" @close="ratingUsersOpen = false" @rated="applyAppRating" />
      <NodeFollowersDialog v-if="followersOpen && followersApkId" kind="apk" :target="followersApkId" @close="followersOpen = false" />

      <AddAppToAlbumDialog v-if="albumPickerOpen" :package-name="packageName" :title="appTitle" :logo="logoUrl" @close="albumPickerOpen = false" @saved="refreshRelatedAlbumsAfterSave" />

      <PrivateShareDialog v-if="privateShareOpen && privateAppCard" :open="true" title="分享应用到私信" :link="'https://www.coolapk.com' + privateAppCard.url" :card="privateAppCard" @close="privateShareOpen = false" />

      <!-- Tab 导航 -->
      <div class="detail-tabs">
        <button
          v-for="tab in detailTabs"
          :key="tab.key"
          :class="['detail-tab-item', { 'is-active': activeDetailTab === tab.key }]"
          @click="selectDetailTab(tab.key)"
        >
          <span>{{ tab.label }}</span>
          <span v-if="activeDetailTab === tab.key" class="tab-indicator"></span>
        </button>
      </div>

      <!-- Tab: 应用详情 -->
      <template v-if="activeDetailTab === 'detail'">
        <!-- 应用截图列表横滑区域 -->
        <div v-if="screenshots.length > 0" class="section-card">
          <h3 class="section-title"><i class="fas fa-images icon"></i> 应用截图</h3>
          <div class="screenshot-carousel custom-scrollbar">
            <div
              v-for="(img, idx) in screenshots"
              :key="idx"
              class="screenshot-item"
              :data-context-image-url="img"
              @click="openViewer(idx, $event)"
            >
              <AppImage :src="img" image-class="screenshot-img" />
            </div>
          </div>
        </div>

        <!-- 应用简介描述 -->
        <div class="section-card">
          <h3 class="section-title"><i class="fas fa-align-left icon"></i> 应用简介</h3>
          <div class="description-body" v-html="formattedDescription" @click="handleAnchorClick(router, $event)"></div>
        </div>

        <!-- 更新日志 -->
        <div v-if="formattedChangeLog" class="section-card">
          <h3 class="section-title"><i class="fas fa-clock-rotate-left icon"></i> 新版更新日志</h3>
          <div class="changelog-body" v-html="formattedChangeLog" @click="handleAnchorClick(router, $event)"></div>
        </div>

        <!-- 相关推荐 -->
        <div class="section-card">
          <h3 class="section-title"><i class="fas fa-thumbs-up icon"></i> 相关推荐</h3>

          <div v-if="recommendLoading" class="loading-wrapper">
            <LoadingState text="正在加载推荐..." />
          </div>

          <div v-else-if="recommendError" class="error-wrapper">
            <ErrorState title="加载推荐失败" :message="recommendError" @retry="loadRecommendations()" />
          </div>

          <EmptyState v-else-if="recommendList.length === 0" title="暂无相关推荐" description="暂时没有更多相关应用推荐" />

          <div v-else class="recommend-grid">
            <div
              v-for="app in recommendList"
              :key="app.packageName || app.title || app.appName"
              class="recommend-card"
              @click="goApp(app)"
            >
              <AppImage :src="recommendIcon(app)" alt="App Logo" image-class="recommend-icon" />
              <div class="recommend-info">
                <span class="recommend-name">{{ recommendName(app) }}</span>
                <span v-if="recommendMeta(app)" class="recommend-meta">{{ recommendMeta(app) }}</span>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- Tab: 版本历史 -->
      <template v-if="activeDetailTab === 'versions'">
        <div v-if="versionsLoading && versionsList.length === 0" class="loading-wrapper">
          <LoadingState text="正在加载版本历史..." />
        </div>

        <div v-else-if="versionsError && versionsList.length === 0" class="error-wrapper">
          <ErrorState title="加载版本历史失败" :message="versionsError" @retry="loadVersions()" />
        </div>

        <div v-else-if="versionsList.length === 0" class="empty-wrapper">
          <EmptyState title="暂无版本记录" description="该应用暂时没有历史版本信息" />
        </div>

        <div v-else class="versions-list">
          <div v-if="versionsList.length > 1" class="version-compare-toolbar">
            <AppButton size="sm" variant="secondary" icon="fas fa-code-compare" @click="openVersionCompare">对比版本</AppButton>
          </div>
          <div v-for="(ver, idx) in versionsList" :key="idx" class="version-card">
            <div class="version-card-main">
              <span class="version-name">{{ versionName(ver) }}</span>
              <span v-if="versionSize(ver)" class="version-size">{{ versionSize(ver) }}</span>
              <!-- 历史版本直接下载：用该版本自己的 versionCode/apkId 入队，而不是当前 appInfo 的版本 -->
              <AppButton
                variant="secondary"
                size="sm"
                icon="fas fa-download"
                class="version-download-btn"
                @click="handleVersionDownload(ver)"
              >
                下载
              </AppButton>
            </div>
            <span v-if="versionDate(ver)" class="version-date">{{ versionDate(ver) }}</span>
            <div v-if="versionLog(ver)" class="version-log">{{ versionLog(ver) }}</div>
          </div>
        </div>
      </template>

      <AppDialog v-if="versionCompareOpen && versionsList.length > 1" :is-open="true" title="对比应用版本" :width="740" @close="versionCompareOpen = false">
        <div class="version-comparison">
          <section v-for="(selected, column) in comparisonSelection" :key="column" class="version-comparison-column">
            <label class="version-compare-field">
              <span class="version-compare-label">{{ column === 0 ? '版本一' : '版本二' }}</span>
              <select v-model.number="comparisonSelection[column]" class="version-compare-select" :aria-label="column === 0 ? '选择版本一' : '选择版本二'">
                <option v-for="(item, index) in versionsList" :key="index" :value="index" :disabled="index === comparisonSelection[1 - column]">{{ versionName(item) }}{{ versionCodeOf(item) ? ' · ' + versionCodeOf(item) : '' }}</option>
              </select>
            </label>
            <template v-if="versionsList[selected]">
              <dl class="version-compare-meta">
                <dt>版本号</dt>
                <dd :class="{ 'is-diff': versionCompareDiffs.code }">{{ versionCodeOf(versionsList[selected]) || '—' }}</dd>
                <dt>发布日期</dt>
                <dd :class="{ 'is-diff': versionCompareDiffs.date }">{{ versionDate(versionsList[selected]) || '—' }}</dd>
                <dt>包体大小</dt>
                <dd :class="{ 'is-diff': versionCompareDiffs.size }">{{ versionSize(versionsList[selected]) || '—' }}</dd>
              </dl>
              <div class="version-compare-changelog">
                <h4>更新说明</h4>
                <p :class="{ 'is-empty': !versionLog(versionsList[selected]) }">{{ versionLog(versionsList[selected]) || '暂无更新说明' }}</p>
              </div>
            </template>
          </section>
        </div>
      </AppDialog>

      <!-- Tab: 发现者 -->
      <template v-if="activeDetailTab === 'discoverers'">
        <div v-if="discoverersLoading && discoverersList.length === 0" class="loading-wrapper">
          <LoadingState text="正在加载发现者..." />
        </div>

        <div v-else-if="discoverersError && discoverersList.length === 0" class="error-wrapper">
          <ErrorState title="加载发现者失败" :message="discoverersError" @retry="loadDiscoverers(true)" />
        </div>

        <div v-else-if="discoverersList.length === 0" class="empty-wrapper">
          <EmptyState title="暂无发现者" description="还没有人发现过该应用" />
        </div>

        <div v-else class="discoverer-list">
          <div
            v-for="user in discoverersList"
            :key="user.uid || user.username"
            class="discoverer-item"
            @click="goUser(user)"
          >
            <AppImage :src="user.userAvatar || ''" alt="头像" image-class="discoverer-avatar" />
            <span class="discoverer-name">{{ user.username || user.uid || '酷安用户' }}</span>
            <i class="fas fa-chevron-right discoverer-arrow"></i>
          </div>

          <div class="pagination-footer">
            <LoadingState v-if="discoverersLoading && discoverersPage > 1" text="加载更多中..." />
            <div v-else-if="discoverersNoMore" class="no-more">没有更多发现者了</div>
          </div>
        </div>
      </template>

      <!-- Tab: 礼包 -->
      <template v-if="activeDetailTab === 'gifts'">
        <nav class="gift-entries" aria-label="礼包入口">
          <RouterLink class="my-gifts-entry" to="/gifts">
            <i class="fas fa-gift" aria-hidden="true"></i>
            <span>礼包中心</span>
            <i class="fas fa-chevron-right entry-chevron" aria-hidden="true"></i>
          </RouterLink>
          <RouterLink class="my-gifts-entry" to="/my-gifts">
            <i class="fas fa-ticket" aria-hidden="true"></i>
            <span>我的礼包</span>
            <i class="fas fa-chevron-right entry-chevron" aria-hidden="true"></i>
          </RouterLink>
        </nav>
        <div v-if="giftsLoading && giftsList.length === 0" class="loading-wrapper">
          <LoadingState text="正在加载礼包..." />
        </div>

        <div v-else-if="giftsError && giftsList.length === 0" class="error-wrapper">
          <ErrorState title="加载礼包失败" :message="giftsError" @retry="loadGifts(true)" />
        </div>

        <div v-else-if="giftsList.length === 0" class="empty-wrapper">
          <EmptyState title="暂无礼包" description="该应用暂时没有可领取的礼包" />
        </div>

        <div v-else class="gift-list">
          <div v-for="gift in giftsList" :key="gift.id || gift.title || gift.giftName || gift.name" class="gift-card">
            <AppImage v-if="giftLogo(gift)" :src="giftLogo(gift)" alt="礼包图片" image-class="gift-logo" />
            <div class="gift-info">
              <span class="gift-title">{{ giftTitle(gift) }}</span>
              <span v-if="giftDesc(gift)" class="gift-desc">{{ giftDesc(gift) }}</span>
              <span v-if="giftStockInfo(gift)" class="gift-stock-badge" :class="{ 'is-empty': giftStockInfo(gift)!.remaining === 0 }">
                {{ giftStockInfo(gift)!.remaining ? `剩余 ${giftStockInfo(gift)!.remaining} 份` : '已领完' }}
              </span>
            </div>
            <GiftClaimButton :gift="gift" :title="giftTitle(gift)" :remaining="giftStockInfo(gift)?.remaining ?? null" @claimed="handleAppGiftClaimed(gift)" />
          </div>

          <div class="pagination-footer">
            <LoadingState v-if="giftsLoading && giftsPage > 1" text="加载更多中..." />
            <div v-else-if="giftsNoMore" class="no-more">没有更多礼包了</div>
          </div>
        </div>
      </template>

      <!-- Tab: 应用评论；使用 /v6/apk/commentList 与 /v6/apk/comment，区别于动态讨论接口 -->
      <template v-if="activeDetailTab === 'comments'">
        <div class="app-feed-sort" role="group" aria-label="应用评论排序">
          <button v-for="option in appFeedSortOptions" :key="option.value" type="button"
            :aria-pressed="commentsSort === option.value" :disabled="commentsLoading"
            @click="selectCommentsSort(option.value)">{{ option.label }}</button>
        </div>
        <div v-if="commentsLoading && apkComments.length === 0" class="loading-wrapper">
          <LoadingState text="正在加载应用评论..." />
        </div>

        <div v-else-if="commentsError && apkComments.length === 0" class="error-wrapper">
          <ErrorState title="加载应用评论失败" :message="commentsError" @retry="loadApkComments(true)" />
        </div>

        <div v-else class="app-comments-panel">
          <FeedCommentSection
            :feed-id="''"
            :feed-uid="String(appInfo?.creatoruid || '')"
            :comments="apkComments"
            preserve-api-order
            search-loaded-comments-only
            :loading="false"
            @send-comment="sendAppComment"
          />

          <div class="pagination-footer">
            <LoadingState v-if="commentsLoading" text="加载更多评论..." />
            <button v-else-if="commentsError" class="retry-inline" @click="loadApkComments(false)">加载失败，点击重试</button>
            <div v-else-if="commentsNoMore && apkComments.length > 0" class="no-more">没有更多评论了</div>
          </div>
        </div>
      </template>

      <!-- Tab: 讨论 -->
      <template v-if="activeDetailTab === 'discussions'">
        <div class="app-feed-sort" role="group" aria-label="应用讨论排序">
          <button v-for="option in appFeedSortOptions" :key="option.value" type="button"
            :aria-pressed="discussionsSort === option.value" :disabled="discussionsLoading"
            @click="selectDiscussionsSort(option.value)">{{ option.label }}</button>
        </div>
        <div v-if="discussionsLoading && discussionFeeds.length === 0" class="loading-wrapper">
          <LoadingState text="正在加载讨论..." />
        </div>

        <div v-else-if="discussionsError && discussionFeeds.length === 0" class="error-wrapper">
          <ErrorState title="加载讨论失败" :message="discussionsError" @retry="loadDiscussions(false)" />
        </div>

        <div v-else-if="discussionFeeds.length === 0" class="empty-wrapper">
          <EmptyState title="暂无讨论" description="快来发布第一条讨论吧" />
        </div>

        <div v-else class="feed-list">
          <FeedCard v-for="item in discussionFeeds" :key="item.id" :feed="item" @deleted="handleFeedDeleted" />

          <div class="pagination-footer">
            <LoadingState v-if="discussionsLoading && discussionsPage > 1" text="加载更多中..." />
            <div v-else-if="discussionsNoMore" class="no-more">没有更多讨论了</div>
          </div>
        </div>
      </template>

      <!-- Tab: 权限；权限申请列表来自应用详情接口返回的 permissions 字段 -->
      <template v-if="activeDetailTab === 'permissions'">
        <div v-if="permissionEntries.length === 0" class="empty-wrapper">
          <EmptyState title="暂无权限信息" description="该应用详情未返回权限申请列表" />
        </div>

        <div v-else class="section-card">
          <h3 class="section-title"><i class="fas fa-shield-halved icon"></i> 权限申请（{{ permissionEntries.length }}）</h3>
          <div class="permission-list">
            <div v-for="(perm, idx) in permissionEntries" :key="idx" class="permission-item">
              <i class="fas fa-shield-halved permission-icon"></i>
              <div class="permission-info">
                <span class="permission-name">{{ permissionName(perm) }}</span>
                <span v-if="permissionDesc(perm)" class="permission-desc">{{ permissionDesc(perm) }}</span>
              </div>
            </div>
          </div>
        </div>
      </template>

      <!-- Tab: 相关应用；数据来源 GET /v6/apk/search?searchType=related -->
      <template v-if="activeDetailTab === 'relatedApps'">
        <div v-if="relatedAppsLoading && relatedAppsList.length === 0" class="loading-wrapper">
          <LoadingState text="正在加载相关应用..." />
        </div>

        <div v-else-if="relatedAppsError && relatedAppsList.length === 0" class="error-wrapper">
          <ErrorState title="加载相关应用失败" :message="relatedAppsError" @retry="loadRelatedApps(true)" />
        </div>

        <div v-else-if="relatedAppsList.length === 0" class="empty-wrapper">
          <EmptyState title="暂无相关应用" description="暂时没有更多相关应用" />
        </div>

        <div v-else class="related-apps-wrap">
          <div class="recommend-grid">
            <div
              v-for="app in relatedAppsList"
              :key="app.packageName || app.id || app.title || app.appName"
              class="recommend-card"
              @click="goApp(app)"
            >
              <AppImage :src="recommendIcon(app)" alt="App Logo" image-class="recommend-icon" />
              <div class="recommend-info">
                <span class="recommend-name">{{ recommendName(app) }}</span>
                <span v-if="recommendMeta(app)" class="recommend-meta">{{ recommendMeta(app) }}</span>
              </div>
            </div>
          </div>

          <div class="pagination-footer">
            <LoadingState v-if="relatedAppsLoading && relatedAppsPage > 1" text="加载更多中..." />
            <div v-else-if="relatedAppsNoMore" class="no-more">没有更多相关应用了</div>
          </div>
        </div>
      </template>

      <!-- Tab: 相关专辑；官方客户端经 /v6/album/search 按包名检索收录该应用的应用集 -->
      <template v-if="activeDetailTab === 'relatedAlbums'">
        <div v-if="relatedAlbumsLoading && relatedAlbumsList.length === 0" class="loading-wrapper">
          <LoadingState text="正在加载相关专辑..." />
        </div>

        <div v-else-if="relatedAlbumsError && relatedAlbumsList.length === 0" class="error-wrapper">
          <ErrorState title="加载相关专辑失败" :message="relatedAlbumsError" @retry="loadRelatedAlbums(true)" />
        </div>

        <div v-else-if="relatedAlbumsList.length === 0" class="empty-wrapper">
          <EmptyState title="暂无相关专辑" description="暂时没有收录该应用的应用集" />
        </div>

        <div v-else class="related-albums-grid">
          <div
            v-for="(item, idx) in relatedAlbumsList"
            :key="albumIdOf(item) || idx"
            class="album-card"
            @click="goAlbum(item)"
          >
            <div class="album-cover-wrapper">
              <AppImage
                v-if="albumCoverOf(item)"
                :src="albumCoverOf(item)"
                class="album-cover"
                fit="cover"
                :alt="albumTitleOf(item)"
              />
              <div v-else class="album-cover-fallback">
                <i class="fas fa-layer-group"></i>
              </div>
            </div>

            <div class="album-card-info">
              <span class="album-card-title" :title="albumTitleOf(item)">{{ albumTitleOf(item) }}</span>
              <div v-if="albumAuthorOf(item)" class="album-card-author">
                <i class="far fa-user"></i>
                <span class="album-author-name">{{ albumAuthorOf(item) }}</span>
              </div>
              <div class="album-card-meta">
                <span class="album-count"><i class="fas fa-cubes"></i> {{ formatAlbumCount(albumAppCountOf(item)) }} 应用</span>
              </div>
              <p v-if="albumDescOf(item)" class="album-card-desc">{{ albumDescOf(item) }}</p>
            </div>
          </div>

          <div class="pagination-footer">
            <LoadingState v-if="relatedAlbumsLoading && relatedAlbumsPage > 1" text="加载更多中..." />
            <div v-else-if="relatedAlbumsNoMore" class="no-more">没有更多相关专辑了</div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { vPullRefresh } from '../directives/pullRefresh';
import { ref, computed, onDeactivated, onMounted, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isWebBuild, renewSession } from '../api/runtime';
import { CoolapkTauriAPI } from '../api/coolapk';
import { triggerHapticFeedback } from '../utils/haptics';
import { useAppStore } from '../stores/app';
import { useAuthStore } from '../stores/auth';
import { useDownloadStore, type EnqueueResult } from '../stores/downloads';
import AppButton from '../components/common/AppButton.vue';
import AppImage from '../components/common/AppImage.vue';
import AppDialog from '../components/common/AppDialog.vue';
import NodeFollowersDialog from '../components/user/NodeFollowersDialog.vue';
import AddAppToAlbumDialog from '../components/app/AddAppToAlbumDialog.vue';
import AppRatingUsersDialog from '../components/app/AppRatingUsersDialog.vue';
import GiftClaimButton from '../components/app/GiftClaimButton.vue';
import { getGiftStock } from '../utils/gameGifts';
import PrivateShareDialog from '../components/feed/PrivateShareDialog.vue';
import { parsePrivateFeedCard } from '../utils/privateFeedCard';
import FeedCard from '../components/feed/FeedCard.vue';
import FeedCommentSection from '../components/feed/FeedCommentSection.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import { renderCoolapkRichText } from '../utils/richText';
import { handleAnchorClick } from '../utils/anchorClick';
import { getErrorMessage } from '../utils/errors';
import { showToast } from '../utils/toast';
import { captureImageViewerAnchor } from '../utils/imageViewerTransform';
import type { RelatedApp, RelatedAlbum } from '../types/appDetail';
import { usePageTabTitle } from '../composables/usePageTabTitle';

const route = useRoute();
const router = useRouter();
const appStore = useAppStore();
const authStore = useAuthStore();
const downloadStore = useDownloadStore();
// 每个完整路径对应独立缓存实例，固定本实例的路由参数，避免页面隐藏后响应其他路由。
const packageName = ref((route.params.packageName as string) || '');


const loading = ref(false);
const appInfo = ref<any>(null);
const followersOpen = ref(false);
const ratingUsersOpen = ref(false);
const albumPickerOpen = ref(false);
const privateShareOpen = ref(false);

function openPrivateShare() {
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  privateShareOpen.value = true;
}

function openAlbumPicker() {
  if (!authStore.isLoggedIn) { authStore.openLoginModal(); return; }
  albumPickerOpen.value = true;
}

function refreshRelatedAlbumsAfterSave() {
  if (activeDetailTab.value === 'relatedAlbums') void loadRelatedAlbums(true);
}
const followersApkId = computed(() => String(appInfo.value?.apkId || appInfo.value?.apkid || appInfo.value?.aid || appInfo.value?.id || '').match(/^[1-9]\d*$/)?.[0] || '');
watch(packageName, () => { followersOpen.value = false; ratingUsersOpen.value = false; albumPickerOpen.value = false; privateShareOpen.value = false; });
const isFollowed = ref(false);
const followLoading = ref(false);
const followAccount = computed(() => authStore.isLoggedIn ? String(authStore.user?.uid ?? '') : null);
let detailRequest = 0;
const isFavorited = ref(false);
const favoriteLoading = ref(false);

const downloadLoading = ref(false);
const qrLoading = ref(false);
const qrImageUrl = ref('');

const activeDetailTab = ref('detail');
const detailTabs = [
  { key: 'detail', label: '应用详情' },
  { key: 'versions', label: '版本历史' },
  { key: 'discoverers', label: '发现者' },
  { key: 'discussions', label: '讨论' },
  { key: 'comments', label: '评论' },
  { key: 'gifts', label: '礼包' },
  { key: 'permissions', label: '权限' },
  { key: 'relatedApps', label: '相关应用' },
  { key: 'relatedAlbums', label: '相关专辑' },
];

const discussionFeeds = ref<any[]>([]);
type AppFeedSort = 'lastupdate_desc' | 'dateline_desc' | 'popular';
const appFeedSortOptions: { value: AppFeedSort; label: string }[] = [
  { value: 'lastupdate_desc', label: '最近回复' },
  { value: 'dateline_desc', label: '最新发布' },
  { value: 'popular', label: '热门' },
];
const discussionsSort = ref<AppFeedSort>('lastupdate_desc');
const commentsSort = ref<AppFeedSort>('dateline_desc');
const apkComments = ref<any[]>([]);
const commentsPage = ref(1);
const commentsLoading = ref(false);
const commentsNoMore = ref(false);
const commentsError = ref('');
const commentSubmitting = ref(false);

function handleFeedDeleted(id: string | number) {
  discussionFeeds.value = discussionFeeds.value.filter((f: any) => String(f.id) !== String(id));
}
const discussionsPage = ref(1);
const discussionsLoading = ref(false);
const discussionsNoMore = ref(false);
const discussionsError = ref('');

const versionsList = ref<any[]>([]);
const versionCompareOpen = ref(false);
const comparisonSelection = ref([0, 1]);
const versionCompareDiffs = computed(() => {
  const left = versionsList.value[comparisonSelection.value[0]];
  const right = versionsList.value[comparisonSelection.value[1]];
  if (!left || !right) return { code: false, date: false, size: false };
  return {
    code: versionCodeOf(left) !== versionCodeOf(right),
    date: versionDate(left) !== versionDate(right),
    size: versionSize(left) !== versionSize(right),
  };
});

function openVersionCompare() {
  // 沿用版本历史里的条目，按索引区分同名但版本号不同的更新包。
  comparisonSelection.value = [0, 1];
  versionCompareOpen.value = true;
}
watch(versionsList, () => { versionCompareOpen.value = false; });
const versionsLoading = ref(false);
const versionsError = ref('');

const discoverersList = ref<any[]>([]);
const discoverersPage = ref(1);
const discoverersLoading = ref(false);
const discoverersNoMore = ref(false);
const discoverersError = ref('');

const giftsList = ref<any[]>([]);
const giftsPage = ref(1);
let giftsFirstItem = '';
let giftsLastItem = '';
const giftsLoading = ref(false);
let giftsRequest = 0;
const giftsNoMore = ref(false);
const giftsError = ref('');

const relatedAppsList = ref<RelatedApp[]>([]);
const relatedAppsPage = ref(1);
const relatedAppsLoading = ref(false);
const relatedAppsNoMore = ref(false);
const relatedAppsError = ref('');

const relatedAlbumsList = ref<RelatedAlbum[]>([]);
const relatedAlbumsPage = ref(1);
const relatedAlbumsLoading = ref(false);
const relatedAlbumsNoMore = ref(false);
const relatedAlbumsError = ref('');

const recommendList = ref<any[]>([]);
const recommendLoading = ref(false);
const recommendError = ref('');

const logoUrl = computed(() => appInfo.value?.apkRomIcon || appInfo.value?.logo || appInfo.value?.icon || '');
const appTitle = computed(() => appInfo.value?.title || appInfo.value?.shorttitle || packageName.value);
const privateAppCard = computed(() => parsePrivateFeedCard({ type: 'apk', url: '/apk/' + packageName.value, pic: logoUrl.value, title: appTitle.value, sub_title: '酷安应用' }));
usePageTabTitle(appTitle);
const appVersion = computed(() => appInfo.value?.apkversionname || appInfo.value?.versionName || appInfo.value?.version || '');
const developerName = computed(() => String(appInfo.value?.developername || appInfo.value?.developerName || '').trim());
const apkSize = computed(() => appInfo.value?.apksize || appInfo.value?.apkSizeFormatted || appInfo.value?.size || '未知大小');
const updateTime = computed(() => {
  const raw = appInfo.value?.lastupdate || appInfo.value?.lastUpdateFormatted || appInfo.value?.update_time;
  if (typeof raw === 'number') {
    const d = new Date(raw * 1000);
    if (!isNaN(d.getTime())) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
  }
  return raw || '近期更新';
});

const ratingScore = computed(() => {
  const score = String(appInfo.value?.score ?? appInfo.value?.rating ?? '').trim();
  return score && Number.isFinite(Number(score)) ? score : '—';
});
const ratingCount = computed(() => {
  const count = appInfo.value?.votenum ?? appInfo.value?.score_count ?? appInfo.value?.rating_count;
  return count !== undefined && count !== null && count !== '' && Number.isFinite(Number(count)) ? Number(count) : null;
});
const myRating = computed(() => {
  const value = Number(appInfo.value?.userAction?.rating);
  return Number.isInteger(value) && value >= 1 && value <= 5 ? value : 0;
});

function applyAppRating(value: number, data?: { score?: string; votenum?: string }) {
  if (!appInfo.value) return;
  const info = appInfo.value;
  info.userAction = { ...info.userAction, rating: value };
  if (data?.score != null) info.score = data.score;
  if (data?.votenum != null) info.votenum = data.votenum;
}
const downloadCount = computed(() => appInfo.value?.downCount || appInfo.value?.downCountFormatted || appInfo.value?.down_count || '10万+');

// 归一化为 5 星制评分 (0.0 ~ 5.0)
const starScore = computed(() => {
  const raw = parseFloat(String(ratingScore.value)) || 0;
  if (raw > 5) return Number((raw / 2).toFixed(1));
  return Number(raw.toFixed(1));
});

// 计算 5 颗星每颗星的类型：full / half / empty
const starList = computed(() => {
  const score = starScore.value;
  const stars: ('full' | 'half' | 'empty')[] = [];
  for (let i = 1; i <= 5; i++) {
    if (score >= i) {
      stars.push('full');
    } else if (score >= i - 0.7) {
      stars.push('half');
    } else {
      stars.push('empty');
    }
  }
  return stars;
});

const appCategory = computed(() => {
  return (
    appInfo.value?.category_title
    || appInfo.value?.category
    || appInfo.value?.tag
    || appInfo.value?.apk_type_title
    || '精选应用'
  );
});

const isCopied = ref(false);
async function copyPackageName() {
  if (!packageName.value) return;
  try {
    await navigator.clipboard.writeText(packageName.value);
    isCopied.value = true;
    showToast('包名已复制到剪贴板');
    setTimeout(() => {
      isCopied.value = false;
    }, 2000);
  } catch {
    showToast(`包名: ${packageName.value}`);
  }
}

const screenshots = computed<string[]>(() => {
  const raw = appInfo.value?.screenList || appInfo.value?.screenshots || appInfo.value?.screenArr || appInfo.value?.screenshot || appInfo.value?.screen || [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') return raw.split(',').filter(Boolean);
  return [];
});

const formattedDescription = computed(() => {
  const text = appInfo.value?.description || appInfo.value?.intro || '暂无应用简介描述。';
  // 应用简介/更新日志是开发者可控内容，必须走安全化渲染（去标签防注入）
  return renderCoolapkRichText(text);
});

const formattedChangeLog = computed(() => {
  const text = appInfo.value?.changeLog || appInfo.value?.changelog || '';
  return renderCoolapkRichText(text);
});

async function fetchAppDetail() {
  if (!packageName.value) return;
  const account = followAccount.value;
  const request = ++detailRequest;
  loading.value = true;
  try {
    const res = await CoolapkTauriAPI.getAppDetail(packageName.value);
    if (request !== detailRequest || account !== followAccount.value) return;
    const data = res?.data || res;
    if (data) {
      appInfo.value = data;
      isFollowed.value = account !== null && Number(data.userAction?.follow ?? 0) > 0;
      // 实测旧 follow 字段不会随收藏单同步，重新进入页面必须查询真实归属。
      isFavorited.value = false;
      if (authStore.isLoggedIn && data.id) {
        const status = await CoolapkTauriAPI.getApkCollectionStatus(String(data.id));
        if (request !== detailRequest || account !== followAccount.value) return;
        isFavorited.value = Array.isArray(status?.data) && status.data.some((collection: any) => [true, 1, '1'].includes(collection.isBeCollected ?? collection.is_be_collected));
      }
      if (recommendList.value.length === 0 && !recommendLoading.value) {
        loadRecommendations();
      }
    }
  } catch (err) {
    console.warn('App detail fetch error', err);
  } finally {
    if (request === detailRequest) loading.value = false;
  }
}

async function loadDiscussions(reset: boolean = false) {
  if (!packageName.value || discussionsLoading.value) return;
  if (!reset && discussionsNoMore.value) return;

  if (reset) {
    discussionsPage.value = 1;
    discussionsNoMore.value = false;
    discussionFeeds.value = [];
    discussionsError.value = '';
  }

  discussionsLoading.value = true;

  try {
    const res = await CoolapkTauriAPI.getApkFeeds(packageName.value, discussionsSort.value, discussionsPage.value);
    const data = res?.data || [];
    const items = Array.isArray(data) ? data : [];

    if (items.length === 0) {
      discussionsNoMore.value = true;
    } else {
      if (reset) {
        discussionFeeds.value = items;
      } else {
        discussionFeeds.value.push(...items);
      }
      discussionsPage.value++;
    }
  } catch (err: any) {
    discussionsError.value = err?.message || '加载讨论失败';
  } finally {
    discussionsLoading.value = false;
  }
}

async function loadApkComments(reset: boolean = false) {
  if (!packageName.value || commentsLoading.value) return;
  if (!reset && commentsNoMore.value) return;

  if (reset) {
    commentsPage.value = 1;
    commentsNoMore.value = false;
    apkComments.value = [];
    commentsError.value = '';
  }

  commentsLoading.value = true;
  try {
    const res = await CoolapkTauriAPI.getApkComments(packageName.value, commentsSort.value, commentsPage.value);
    const data = res?.data || [];
    const items = Array.isArray(data) ? data : [];
    if (items.length === 0) {
      commentsNoMore.value = true;
    } else {
      apkComments.value.push(...items);
      commentsPage.value += 1;
    }
  } catch (err: any) {
    commentsError.value = getErrorMessage(err, '应用评论加载失败');
  } finally {
    commentsLoading.value = false;
  }
}

function selectDiscussionsSort(sort: AppFeedSort) {
  if (discussionsLoading.value || discussionsSort.value === sort) return;
  discussionsSort.value = sort;
  void loadDiscussions(true);
}

function selectCommentsSort(sort: AppFeedSort) {
  if (commentsLoading.value || commentsSort.value === sort) return;
  commentsSort.value = sort;
  void loadApkComments(true);
}

async function sendAppComment(message: string) {
  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }
  if (!packageName.value || commentSubmitting.value) return;

  commentSubmitting.value = true;
  try {
    // 应用评论写接口要求应用数字 ID；详情接口同时返回 packageName 与 id，不能把包名直接当 id 提交。
    const appId = String(appInfo.value?.id || appInfo.value?.aid || appInfo.value?.entityId || packageName.value);
    await CoolapkTauriAPI.commentApk(appId, message.trim());
    await loadApkComments(true);
    showToast('应用评论发表成功');
  } catch (err: any) {
    showToast(getErrorMessage(err, '应用评论发表失败'), 'error');
  } finally {
    commentSubmitting.value = false;
  }
}

async function loadVersions() {
  if (!packageName.value || versionsLoading.value) return;
  versionsLoading.value = true;
  versionsError.value = '';
  try {
    const res = await CoolapkTauriAPI.getDownloadVersionList(packageName.value);
    const data = res?.data || [];
    versionsList.value = Array.isArray(data) ? data : [];
  } catch (err: any) {
    versionsError.value = err?.message || '加载版本历史失败';
  } finally {
    versionsLoading.value = false;
  }
}

async function loadDiscoverers(reset: boolean = false) {
  if (!packageName.value || discoverersLoading.value) return;
  if (!reset && discoverersNoMore.value) return;

  if (reset) {
    discoverersPage.value = 1;
    discoverersNoMore.value = false;
    discoverersList.value = [];
    discoverersError.value = '';
  }

  discoverersLoading.value = true;

  try {
    const res = await CoolapkTauriAPI.getApkDiscoverers(packageName.value, discoverersPage.value);
    const data = res?.data || [];
    const items = Array.isArray(data) ? data : [];

    if (items.length === 0) {
      discoverersNoMore.value = true;
    } else {
      if (reset) {
        discoverersList.value = items;
      } else {
        discoverersList.value.push(...items);
      }
      discoverersPage.value++;
    }
  } catch (err: any) {
    discoverersError.value = err?.message || '加载发现者失败';
  } finally {
    discoverersLoading.value = false;
  }
}

function giftStockInfo(gift: any) {
  return gift && typeof gift === 'object' ? getGiftStock(gift) : null;
}

function handleAppGiftClaimed(gift: any) {
  gift.isGet = 1;
  const stock = giftStockInfo(gift);
  if (stock && stock.remaining > 0) {
    gift.useCount = String(stock.used + 1);
  }
}

async function loadGifts(reset: boolean = false) {
  const targetApkId = followersApkId.value || (!loading.value ? packageName.value : '');
  if (!targetApkId || giftsLoading.value) return;
  if (!reset && giftsNoMore.value) return;

  if (reset) {
    giftsPage.value = 1;
    giftsFirstItem = '';
    giftsLastItem = '';
    giftsNoMore.value = false;
    giftsList.value = [];
    giftsError.value = '';
  }

  giftsLoading.value = true;
  const request = ++giftsRequest;

  try {
    // 官方 /v6/apk/giftList 使用应用数字 apkId 并带首尾游标翻页。
    const res = await CoolapkTauriAPI.getApkGiftList(targetApkId, giftsPage.value, giftsFirstItem, giftsLastItem);
    if (request !== giftsRequest) return;
    if (res?.code !== 200 || !Array.isArray(res.data)) throw new Error(res?.message || '加载礼包失败');
    const items = res.data;

    if (items.length === 0) {
      giftsNoMore.value = true;
    } else {
      const existingIds = new Set(reset ? [] : giftsList.value.map(item => String(item?.id ?? item?.entityId ?? '')));
      const fresh = items.filter((item: any) => {
        const key = String(item?.id ?? item?.entityId ?? '');
        if (!key) return true;
        if (existingIds.has(key)) return false;
        existingIds.add(key);
        return true;
      });
      const nextLast = String(items.at(-1)?.id ?? items.at(-1)?.entityId ?? '');
      if (!giftsFirstItem && items[0]) giftsFirstItem = String(items[0]?.id ?? items[0]?.entityId ?? '');
      const progressed = fresh.length > 0 && (!nextLast || nextLast !== giftsLastItem);
      if (nextLast) giftsLastItem = nextLast;
      if (reset) {
        giftsList.value = fresh;
      } else {
        giftsList.value.push(...fresh);
      }
      if (!progressed) {
        giftsNoMore.value = true;
      } else {
        giftsPage.value++;
      }
    }
  } catch (err: any) {
    if (request === giftsRequest) giftsError.value = err?.message || '加载礼包失败';
  } finally {
    if (request === giftsRequest) giftsLoading.value = false;
  }
}

watch(followersApkId, (nextId, prevId) => {
  if (nextId && nextId !== prevId && activeDetailTab.value === 'gifts') {
    void loadGifts(true);
  }
});

async function loadRelatedApps(reset: boolean = false) {
  if (!packageName.value || relatedAppsLoading.value) return;
  if (!reset && relatedAppsNoMore.value) return;

  if (reset) {
    relatedAppsPage.value = 1;
    relatedAppsNoMore.value = false;
    relatedAppsList.value = [];
    relatedAppsError.value = '';
  }

  relatedAppsLoading.value = true;

  try {
    const res = await CoolapkTauriAPI.getApkRelatedApps(packageName.value, relatedAppsPage.value);
    const data = res?.data || [];
    const items = Array.isArray(data) ? data : [];

    if (items.length === 0) {
      relatedAppsNoMore.value = true;
    } else {
      if (reset) {
        relatedAppsList.value = items;
      } else {
        relatedAppsList.value.push(...items);
      }
      relatedAppsPage.value++;
    }
  } catch (err: any) {
    relatedAppsError.value = err?.message || '加载相关应用失败';
  } finally {
    relatedAppsLoading.value = false;
  }
}

async function loadRelatedAlbums(reset: boolean = false) {
  if (!packageName.value || relatedAlbumsLoading.value) return;
  if (!reset && relatedAlbumsNoMore.value) return;

  if (reset) {
    relatedAlbumsPage.value = 1;
    relatedAlbumsNoMore.value = false;
    relatedAlbumsList.value = [];
    relatedAlbumsError.value = '';
  }

  relatedAlbumsLoading.value = true;

  try {
    const res = await CoolapkTauriAPI.searchAlbums(packageName.value, relatedAlbumsPage.value);
    const data = res?.data || [];
    const items = Array.isArray(data) ? data : [];

    if (items.length === 0) {
      relatedAlbumsNoMore.value = true;
    } else {
      if (reset) {
        relatedAlbumsList.value = items;
      } else {
        relatedAlbumsList.value.push(...items);
      }
      relatedAlbumsPage.value++;
    }
  } catch (err: any) {
    relatedAlbumsError.value = err?.message || '加载相关专辑失败';
  } finally {
    relatedAlbumsLoading.value = false;
  }
}

async function loadRecommendations() {
  if (recommendLoading.value) return;
  recommendLoading.value = true;
  recommendError.value = '';
  try {
    const res = await CoolapkTauriAPI.getApkRecommendList('1', '推荐', 1);
    const data = res?.data || [];
    const items = Array.isArray(data) ? data : [];
    recommendList.value = items.filter((item: any) => item.packageName || item.title || item.appName);
  } catch (err: any) {
    recommendError.value = err?.message || '加载推荐失败';
  } finally {
    recommendLoading.value = false;
  }
}

function selectDetailTab(key: string) {
  activeDetailTab.value = key;
  if (key === 'discussions' && discussionFeeds.value.length === 0) {
    loadDiscussions(true);
  } else if (key === 'versions' && versionsList.value.length === 0) {
    loadVersions();
  } else if (key === 'discoverers' && discoverersList.value.length === 0) {
    loadDiscoverers(true);
  } else if (key === 'gifts' && giftsList.value.length === 0) {
    loadGifts(true);
  } else if (key === 'comments' && apkComments.value.length === 0) {
    loadApkComments(true);
  } else if (key === 'relatedApps' && relatedAppsList.value.length === 0) {
    loadRelatedApps(true);
  } else if (key === 'relatedAlbums' && relatedAlbumsList.value.length === 0) {
    loadRelatedAlbums(true);
  }
}

function handlePageScroll(e: Event) {
  const el = e.target as HTMLElement;
  if (!el) return;
  if (el.scrollHeight - el.scrollTop - el.clientHeight < 200) {
    if (activeDetailTab.value === 'discussions') {
      if (!discussionsLoading.value && !discussionsNoMore.value) {
        loadDiscussions(false);
      }
    } else if (activeDetailTab.value === 'discoverers') {
      if (!discoverersLoading.value && !discoverersNoMore.value) {
        loadDiscoverers(false);
      }
    } else if (activeDetailTab.value === 'gifts') {
      if (!giftsLoading.value && !giftsNoMore.value) {
        loadGifts(false);
      }
    } else if (activeDetailTab.value === 'comments') {
      if (!commentsLoading.value && !commentsNoMore.value) {
        loadApkComments(false);
      }
    } else if (activeDetailTab.value === 'relatedApps') {
      if (!relatedAppsLoading.value && !relatedAppsNoMore.value) {
        loadRelatedApps(false);
      }
    } else if (activeDetailTab.value === 'relatedAlbums') {
      if (!relatedAlbumsLoading.value && !relatedAlbumsNoMore.value) {
        loadRelatedAlbums(false);
      }
    }
  }
}

function openViewer(idx: number, event?: MouseEvent) {
  if (screenshots.value.length > 0) {
    const sourceEl = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    captureImageViewerAnchor(sourceEl, screenshots.value[idx] || '');
    appStore.openImageViewer(screenshots.value, idx);
  }
}

function extractUrl(data: any, keys: string[]): string {
  if (!data) return '';
  if (typeof data === 'string') return data;
  if (typeof data !== 'object') return '';
  for (const key of keys) {
    const v = data[key];
    if (typeof v === 'string' && v) return v;
  }
  return '';
}

async function handleDownload() {
  if (!packageName.value || downloadLoading.value) return;
  downloadLoading.value = true;
  try {
    const download = {
      title: appTitle.value,
      packageName: packageName.value,
      versionName: String(appVersion.value || ''),
      versionCode: appInfo.value?.versioncode || appInfo.value?.versionCode || appInfo.value?.version_code || appInfo.value?.apkversioncode || appInfo.value?.apkVersionCode || appInfo.value?.apk_version_code || '',
      apkId: appInfo.value?.aid || appInfo.value?.id || appInfo.value?.apkid || appInfo.value?.apkId || appInfo.value?.entityId || '',
      logoUrl: logoUrl.value,
      extraAnalysisData: appInfo.value?.extraAnalysisData || appInfo.value?.extra_analysis_data || '',
      total: Number(appInfo.value?.apksize || appInfo.value?.size || 0) || 0,
    };
    if (isWebBuild) {
      // 浏览器直连下载不会走请求层的 401 重试，打开下载链接前重新确认游客会话。
      await renewSession();
      const fileName = `${download.packageName}-${download.versionName || 'latest'}.apk`;
      const query = new URLSearchParams({
        packageName: download.packageName, apkId: String(download.apkId),
        versionCode: String(download.versionCode), fileName,
      });
      const link = document.createElement('a');
      link.href = `/api/download/apk?${query}`;
      link.target = '_blank';
      link.rel = 'noopener';
      document.body.append(link);
      link.click();
      link.remove();
      return;
    }
    const result = downloadStore.enqueue(download);
    showEnqueueToast(result);
  } catch (err: any) {
    alert(`加入下载队列失败：${err?.message || '请检查网络或登录状态'}`);
  } finally {
    downloadLoading.value = false;
  }
}

async function handleShowQr() {
  if (!packageName.value || qrLoading.value) return;
  qrLoading.value = true;
  try {
    const res = await CoolapkTauriAPI.getApkQr(packageName.value);
    const data = res?.data ?? res;
    const imgUrl = extractUrl(data, ['url', 'qrUrl', 'qr_url', 'imageUrl', 'image_url', 'img', 'image']);
    if (!imgUrl) {
      alert('获取二维码失败：接口未返回图片链接');
      return;
    }
    qrImageUrl.value = imgUrl;
  } catch (err: any) {
    alert(`获取二维码失败：${err?.message || '请检查网络或登录状态'}`);
  } finally {
    qrLoading.value = false;
  }
}

function closeQrModal() {
  qrImageUrl.value = '';
}

async function toggleFavorite() {
  if (!authStore.isLoggedIn) {
    authStore.openLoginModal();
    return;
  }
  if (favoriteLoading.value || !packageName.value) return;

  const prev = isFavorited.value;
  triggerHapticFeedback(!prev ? 'medium' : 'light');
  favoriteLoading.value = true;

  try {
    if (prev) {
      await CoolapkTauriAPI.unfavoriteApk(packageName.value);
    } else {
      await CoolapkTauriAPI.favoriteApk(packageName.value);
    }
    // 接口明确成功后再更新，失败时不展示虚假的已收藏状态。
    isFavorited.value = !prev;
  } catch (err: any) {
    isFavorited.value = prev;
    console.error('Toggle favorite failed', err);
    alert(`收藏操作失败：${err?.message || (typeof err === 'string' ? err : '请检查网络或登录状态')}`);
  } finally {
    favoriteLoading.value = false;
  }
}

async function toggleFollow() {
  if (loading.value || followLoading.value) return;
  const account = followAccount.value;
  if (account === null) {
    authStore.openLoginModal();
    return;
  }
  const apkId = String(appInfo.value?.id ?? '').trim();
  if (!apkId) {
    showToast('未获取到应用 ID，请刷新后重试', 'error');
    return;
  }
  const follow = !isFollowed.value;
  triggerHapticFeedback(follow ? 'medium' : 'light');
  followLoading.value = true;
  try {
    await CoolapkTauriAPI.setApkFollow(apkId, follow);
    if (account === followAccount.value) {
      isFollowed.value = follow;
      showToast(follow ? '已关注应用' : '已取消关注', 'success');
    }
  } catch (err) {
    if (account === followAccount.value) {
      showToast(getErrorMessage(err, follow ? '关注应用失败' : '取消关注失败'), 'error');
    }
  } finally {
    followLoading.value = false;
  }
}

watch(followAccount, () => {
  isFollowed.value = false;
  giftsRequest++;
  giftsLoading.value = false;
  giftsList.value = [];
  if (activeDetailTab.value === 'gifts') void loadGifts(true);
  void fetchAppDetail();
});

function versionName(ver: any): string {
  return ver?.versionName || ver?.version_name || ver?.apkversionname || ver?.version || '未知版本';
}

/** 版本历史条目的 versionCode：字段名随接口版本变化，逐一兜底。 */
function versionCodeOf(ver: any): string {
  return String(ver?.versioncode || ver?.apkversioncode || ver?.versionCode || ver?.version_code || ver?.apkVersionCode || ver?.apk_version_code || '');
}

/** 版本历史条目的 apkId：同一应用多来源安装包靠它区分任务。 */
function versionApkIdOf(ver: any): string {
  return String(ver?.aid || ver?.id || ver?.apkid || ver?.apkId || ver?.entityId || '');
}

/** 按任务真实状态给出准确文案，避免复用旧任务时谎报「已加入队列」。 */
function showEnqueueToast(result: EnqueueResult) {
  const { task, reused, resumed } = result;
  let message: string;
  if (resumed) {
    message = `已重新排队下载：${task.title}`;
  } else if (reused && task.status === 'completed') {
    message = '该版本已下载完成';
  } else if (reused && (task.status === 'downloading' || task.status === 'queued')) {
    message = `该版本已在下载队列中：${task.title}`;
  } else {
    message = `已加入下载队列：${task.title}`;
  }
  showToast(message, 'success', 2800, {
    label: '打开下载中心',
    onClick: () => { void router.push('/downloads'); },
  });
}

/** 下载版本历史中的某一条：必须用该版本的 apkId/versionCode 入队。 */
function handleVersionDownload(ver: any) {
  if (!packageName.value) return;
  const versionNameText = String(versionName(ver));
  try {
    const result = downloadStore.enqueue({
      title: appTitle.value,
      packageName: packageName.value,
      versionName: versionNameText,
      versionCode: versionCodeOf(ver),
      apkId: versionApkIdOf(ver),
      logoUrl: logoUrl.value,
      total: Number(ver?.apksize || ver?.size || 0) || 0,
    });
    showEnqueueToast(result);
  } catch (err: any) {
    showToast(`加入下载队列失败：${err?.message || '请检查网络或登录状态'}`, 'error');
  }
}

function versionSize(ver: any): string {
  return ver?.versionSize || ver?.apkSizeFormatted || ver?.apksize || ver?.size || '';
}

function versionDate(ver: any): string {
  const raw = ver?.versionDate || ver?.version_date || ver?.updateTime || ver?.lastupdate;
  if (typeof raw === 'number') {
    const d = new Date(raw * 1000);
    if (!isNaN(d.getTime())) {
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }
  }
  return raw || '';
}

function versionLog(ver: any): string {
  return ver?.changeLog || ver?.changelog || ver?.title || ver?.message || '';
}

function recommendIcon(app: any): string {
  return app?.logo || app?.apkRomIcon || app?.icon || app?.pic || 'https://c2.coolapk.com/coolmarket/apk/default_avatar.png';
}

function recommendName(app: any): string {
  return app?.appName || app?.title || app?.shorttitle || '推荐应用';
}

function recommendMeta(app: any): string {
  return app?.apkSizeFormatted || app?.apkSize || app?.size || app?.downCountFormatted || app?.downCount || '';
}

function goApp(app: any) {
  const pkg = app?.packageName || app?.id || app?.appId;
  if (pkg) {
    router.push(`/app/${pkg}`);
  }
}

function goUser(user: any) {
  const uid = user?.uid || user?.uidStr;
  if (uid) {
    router.push(`/user/${uid}`);
  }
}

function giftLogo(gift: any): string {
  return gift?.logo || gift?.pic || gift?.icon || gift?.giftPic || '';
}

function giftTitle(gift: any): string {
  return gift?.title || gift?.giftName || gift?.name || '酷安礼包';
}

function giftDesc(gift: any): string {
  return gift?.description || gift?.desc || gift?.content || '';
}

// === 权限（来自应用详情接口返回的 permissions 字段，官方客户端由系统 PackageManager 本地解析，桌面端直接展示原始列表） ===
const permissionEntries = computed<any[]>(() => {
  const raw = appInfo.value?.permissions || appInfo.value?.permissionList || [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') return raw.split(',').map((s: string) => s.trim()).filter(Boolean);
  return [];
});

function permissionName(perm: any): string {
  if (typeof perm === 'string') return perm;
  if (perm && typeof perm === 'object') {
    return perm.label || perm.name || perm.permissionName || perm.sourceString || perm.title || '';
  }
  return '';
}

function permissionDesc(perm: any): string {
  if (perm && typeof perm === 'object') {
    return perm.description || perm.desc || perm.subTitle || '';
  }
  return '';
}

// === 相关专辑辅助 ===
function albumIdOf(item: any): string {
  return String(item?.id ?? item?.albumId ?? item?.album_id ?? item?.entityId ?? '');
}

function albumCoverOf(item: any): string {
  return item?.pic || item?.cover || item?.logo || item?.icon || '';
}

function albumTitleOf(item: any): string {
  return item?.title || item?.name || item?.albumName || '未命名专辑';
}

function albumAuthorOf(item: any): string {
  return item?.username || item?.userInfo?.username || '';
}

function albumAppCountOf(item: any): number {
  const n = Number(item?.apkCount ?? item?.apk_count ?? item?.apknum ?? 0);
  return isNaN(n) ? 0 : n;
}

function albumDescOf(item: any): string {
  return item?.description || item?.intro || '';
}

function formatAlbumCount(num: number): string {
  if (num >= 10000) return (num / 10000).toFixed(1) + '万';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'k';
  return num.toString();
}

function goAlbum(item: any) {
  const id = albumIdOf(item);
  if (id) router.push(`/album/${id}`);
}

onMounted(() => {
  if (route.query.tab === 'comments') selectDetailTab('comments');
  if (!isWebBuild) void downloadStore.initialize();
  void fetchAppDetail();
});

onDeactivated(() => {
  followersOpen.value = false;
  ratingUsersOpen.value = false;
  albumPickerOpen.value = false;
  privateShareOpen.value = false;
  versionCompareOpen.value = false;
  qrImageUrl.value = '';
});

// 下拉更新当前详情与当前栏目，保留筛选和排序。
async function refreshMobilePage() { await fetchAppDetail(); if (activeDetailTab.value === 'discussions') await loadDiscussions(true); else if (activeDetailTab.value === 'comments') await loadApkComments(true); else if (activeDetailTab.value === 'versions') await loadVersions(); else if (activeDetailTab.value === 'discoverers') await loadDiscoverers(true); else if (activeDetailTab.value === 'gifts') await loadGifts(true); else if (activeDetailTab.value === 'relatedApps') await loadRelatedApps(true); else if (activeDetailTab.value === 'relatedAlbums') await loadRelatedAlbums(true); }
</script>

<style scoped>
.gift-entries {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.my-gifts-entry {
  display: inline-flex;
  align-items: center;
  min-height: 32px;
  padding: 0 12px;
  gap: 6px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-light, var(--border));
  background: var(--surface);
  color: var(--brand-primary);
  font-size: 13px;
  font-weight: 500;
  text-decoration: none;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.my-gifts-entry:hover {
  border-color: var(--brand-primary);
  background: var(--brand-soft);
}

.entry-chevron {
  font-size: 10px;
  opacity: 0.7;
}

.gift-stock-badge {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  margin-top: 2px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-tertiary);
}

.gift-stock-badge.is-empty {
  color: var(--text-tertiary);
  opacity: 0.8;
}
.app-feed-sort {
  display: flex;
  align-items: center;
  width: fit-content;
  height: 32px;
  box-sizing: border-box;
  padding: 2px;
  border: 1px solid var(--border, rgba(0, 0, 0, 0.08));
  border-radius: 16px;
  background: var(--surface, #ffffff);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);
  margin-bottom: 12px;
}

.app-feed-sort button {
  height: 26px;
  line-height: 26px;
  padding: 0 12px;
  border: none;
  border-radius: 13px;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--text-secondary, #64748b);
  background: transparent;
  cursor: pointer;
  transition: all 0.15s ease;
  white-space: nowrap;
  user-select: none;
}

.app-feed-sort button:hover {
  color: var(--text-primary, #0f172a);
}

.app-feed-sort button[aria-pressed='true'] {
  background: var(--brand-primary, #10b981);
  color: #ffffff;
  font-weight: 600;
  box-shadow: 0 1px 4px rgba(16, 185, 129, 0.3);
}

.app-feed-sort button:disabled {
  opacity: 0.6;
  cursor: wait;
}

.page-container {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  height: 100%;
  overflow-y: auto;
  padding: var(--space-5);
  margin: 0 auto;
}

.detail-nav-bar {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.nav-app-name {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-bold);
  color: var(--text-secondary);
}

.app-detail-content {

  display: flex;
  flex-direction: column;
  gap: var(--space-5);
}

.app-header-card {
  display: flex;
  align-items: center;
  gap: var(--space-6, 24px);
  background-color: var(--surface);
  border-radius: 18px;
  border: 1px solid var(--border);
  padding: 24px 28px;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.04);
}

.app-logo-wrapper {
  flex-shrink: 0;
}

.app-large-icon {
  width: 92px;
  height: 92px;
  border-radius: 20px;
  border: 1px solid var(--border-light);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
  display: block;
}

.app-main-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}

.app-title {
  font-size: 22px;
  font-weight: 800;
  color: var(--text-primary);
  margin: 0;
  line-height: 1.2;
}

.version-tag {
  font-size: 12px;
  font-weight: 700;
  color: var(--brand-primary);
  background-color: var(--brand-soft);
  padding: 3px 9px;
  border-radius: 20px;
  border: 1px solid rgba(16, 185, 129, 0.2);
}

.package-tag-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--text-tertiary);
  background-color: var(--surface-hover);
  border: 1px solid var(--border-light);
  padding: 3px 8px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s ease;
  max-width: 220px;
}

.package-tag-btn:hover {
  color: var(--brand-primary);
  border-color: var(--brand-primary);
  background-color: var(--brand-soft);
}

.package-name-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sub-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--text-secondary);
}

.meta-icon {
  margin-right: 4px;
  color: var(--text-tertiary);
}

.developer-link {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  min-width: 0;
  max-width: 100%;
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-active);
  color: color-mix(in srgb, var(--brand-active) 88%, var(--text-primary));
  text-decoration: none;
}

.developer-link span {
  overflow-wrap: anywhere;
}

.developer-link:hover {
  background: var(--brand-soft-hover);
}

.developer-link:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}

.developer-arrow { font-size: 9px; }

.dot-divider {
  color: var(--border-light);
}

/* 核心指标卡片组 */
.metrics-cards-row {
  display: flex;
  align-items: stretch;
  gap: 10px;
  margin-top: 6px;
}

.metric-card {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 8px 14px;
  border-radius: 12px;
  background-color: var(--background);
  border: 1px solid var(--border-light);
  min-width: 100px;
}

button.rating-card {
  font: inherit;
  align-items: stretch;
  text-align: start;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}
button.rating-card:hover {
  border-color: var(--brand-primary);
  background-color: var(--surface-hover);
}
button.rating-card:focus-visible {
  outline: 2px solid var(--brand-primary);
  outline-offset: 2px;
}
.rating-card-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.rating-card-meta i {
  font-size: 10px;
  color: var(--text-tertiary);
  transition: transform var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default);
}
button.rating-card:hover .rating-card-meta i {
  color: var(--brand-primary);
  transform: translateX(2px);
}

.metric-card-top {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 2px;
}

.rating-score-num {
  font-size: 18px;
  font-weight: 800;
  color: #f59e0b;
  line-height: 1;
}

.stars-track {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.star-unit {
  font-size: 11px;
  color: #f59e0b;
}

.star-empty {
  color: var(--border);
  opacity: 0.7;
}

.metric-big-num {
  font-size: 16px;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1;
}

.metric-tag-text {
  font-size: 13px;
  font-weight: 600;
  color: var(--brand-primary);
  display: flex;
  align-items: center;
  gap: 4px;
}

.tag-icon {
  font-size: 11px;
}

.metric-card-sub {
  font-size: 11px;
  color: var(--text-tertiary);
}

/* 右侧紧凑分层操作区 */
.header-actions {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 190px;
  flex-shrink: 0;
}

.primary-download-btn {
  width: 100%;
  font-weight: 700 !important;
  box-shadow: 0 4px 12px rgba(16, 185, 129, 0.25) !important;
}

.secondary-actions-row,
.utility-actions-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.utility-actions-row .action-half-btn:nth-child(odd):last-child { grid-column: 1 / -1; }

.action-half-btn {
  width: 100%;
  font-size: 12px !important;
  padding: 6px 4px !important;
  justify-content: center !important;
}

@media (max-width: 860px) {
  .app-header-card {
    flex-direction: column;
    align-items: stretch;
  }
  .header-actions {
    width: 100%;
    margin-top: 12px;
  }
}

@media (max-width: 600px) {
  .app-header-card {
    min-width: 0;
    padding: 16px;
  }

  .metrics-cards-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    min-width: 0;
  }

  .metric-card {
    min-width: 0;
    padding: 8px 10px;
  }

  .metric-card-top {
    min-width: 0;
    gap: 6px;
  }

  .rating-score-num {
    flex-shrink: 0;
    font-size: 16px;
  }

  .stars-track {
    gap: 1px;
  }

  .star-unit {
    font-size: 10px;
  }

  .metric-tag-text {
    min-width: 0;
    font-size: 12px;
  }
}

.qr-modal-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-4) 0;
}

.qr-image {
  width: 240px;
  height: 240px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-light);
  background-color: var(--background);
}

.qr-hint {
  font-size: var(--font-size-sub);
  color: var(--text-secondary);
  margin: 0;
}

.detail-tabs {
  display: flex;
  align-items: center;
  gap: var(--space-6);
  min-height: 42px;
  padding: 0 var(--space-2);
  border-bottom: 1px solid var(--border);
}

.detail-tab-item {
  position: relative;
  height: 42px;
  padding: 0 2px;
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-medium);
  cursor: pointer;
}

@media (max-width: 860px) {
  .detail-tabs {
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }

  .detail-tabs::-webkit-scrollbar {
    display: none;
  }

  .detail-tab-item {
    flex: 0 0 auto;
    white-space: nowrap;
  }
}

.detail-tab-item:hover,
.detail-tab-item.is-active {
  color: var(--brand-primary);
}

.detail-tab-item.is-active {
  font-weight: var(--font-weight-semibold);
}

.tab-indicator {
  position: absolute;
  right: 0;
  bottom: -1px;
  left: 0;
  height: 3px;
  border-radius: var(--radius-pill);
  background: var(--brand-primary);
}

.section-card {
  background-color: var(--surface);
  border-radius: var(--radius-card);
  border: 1px solid var(--border);
  padding: var(--space-5);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.section-title {
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
}

.section-title .icon {
  color: var(--brand-primary);
}

.screenshot-carousel {
  display: flex;
  gap: var(--space-3);
  overflow-x: auto;
  padding-bottom: var(--space-2);
}

.screenshot-item {
  width: 160px;
  height: 280px;
  border-radius: var(--radius-control);
  overflow: hidden;
  border: 1px solid var(--border-light);
  cursor: pointer;
  flex-shrink: 0;
  transition: transform var(--duration-fast);
}

.screenshot-item:hover {
  transform: scale(1.02);
}

.screenshot-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.description-body,
.changelog-body {
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
  color: var(--text-secondary);
}

.recommend-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: var(--space-3);
}

.recommend-card {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-default);
}

.recommend-card:hover {
  border-color: var(--brand-primary);
  background-color: var(--surface-hover);
  transform: translateY(-2px);
}

.recommend-icon {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-light);
  flex-shrink: 0;
}

.recommend-info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.recommend-name {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recommend-meta {
  font-size: 11px;
  color: var(--text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.version-compare-toolbar { display: flex; justify-content: flex-end; margin-bottom: 2px; }
.version-comparison { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; font-size: 13.5px; }
.version-comparison-column {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--border-light, var(--border));
  border-radius: 12px;
  background: var(--surface);
}
.version-compare-field { display: flex; flex-direction: column; gap: 6px; }
.version-compare-label { color: var(--text-secondary); font-size: 12.5px; font-weight: 600; }
.version-compare-select {
  min-width: 0;
  width: 100%;
  height: 36px;
  box-sizing: border-box;
  padding: 0 10px;
  border: 1px solid var(--border);
  border-radius: 8px;
  color: var(--text-primary);
  background: var(--background-secondary);
  font-family: inherit;
  font-size: 13.5px;
  outline: none;
  color-scheme: light;
  transition: border-color var(--duration-fast) var(--ease-default), box-shadow var(--duration-fast) var(--ease-default);
}
:global([data-theme="dark"] .version-compare-select) { color-scheme: dark; }
.version-compare-select:focus {
  border-color: var(--brand-primary);
  background: var(--surface);
  box-shadow: 0 0 0 2px var(--brand-soft, rgba(15, 157, 88, 0.12));
}
.version-compare-meta {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 8px 12px;
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--background-secondary);
  font-size: 13px;
}
.version-compare-meta dt { color: var(--text-secondary); white-space: nowrap; }
.version-compare-meta dd {
  margin: 0;
  text-align: right;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
.version-compare-meta dd.is-diff {
  color: var(--brand-primary);
  font-weight: 600;
}
.version-compare-changelog {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--background-secondary);
}
.version-compare-changelog h4 {
  margin: 0;
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 600;
}
.version-compare-changelog p {
  margin: 0;
  color: var(--text-primary);
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.version-compare-changelog p.is-empty {
  color: var(--text-tertiary);
}
@media (max-width: 720px) { .version-comparison { grid-template-columns: minmax(0, 1fr); } }

.versions-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.version-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  padding: var(--space-4);
}

.version-card-main {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.version-name {
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-bold);
  color: var(--brand-primary);
}

.version-size {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
  background-color: var(--surface-hover);
  padding: 1px 6px;
  border-radius: var(--radius-pill);
}

/* 版本下载按钮靠右，移动端窄屏下保持可点区域 */
.version-download-btn {
  margin-left: auto;
  flex-shrink: 0;
}

.version-date {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}

.version-log {
  font-size: var(--font-size-sub);
  line-height: var(--line-height-body);
  color: var(--text-secondary);
  white-space: pre-wrap;
}

.discoverer-list,
.gift-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.discoverer-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  padding: var(--space-3) var(--space-4);
  cursor: pointer;
  transition: all var(--duration-fast) var(--ease-default);
}

.discoverer-item:hover {
  border-color: var(--brand-primary);
  background-color: var(--surface-hover);
}

.discoverer-avatar {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-light);
  flex-shrink: 0;
}

.discoverer-name {
  flex: 1;
  min-width: 0;
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.discoverer-arrow {
  color: var(--text-tertiary);
  font-size: 12px;
}

.gift-card {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  padding: var(--space-4);
}

.gift-logo {
  width: 56px;
  height: 56px;
  border-radius: var(--radius-control);
  border: 1px solid var(--border-light);
  flex-shrink: 0;
}

.gift-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.gift-title {
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-bold);
  color: var(--text-primary);
}

.gift-desc {
  font-size: var(--font-size-caption);
  line-height: var(--line-height-sub);
  color: var(--text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.related-apps-wrap {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.permission-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.permission-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--border-light);
  border-radius: var(--radius-control);
  background-color: var(--background);
}

.permission-icon {
  flex-shrink: 0;
  font-size: 14px;
  color: var(--brand-primary);
}

.permission-info {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.permission-name {
  font-size: var(--font-size-sub);
  font-weight: var(--font-weight-medium);
  color: var(--text-primary);
  word-break: break-all;
}

.permission-desc {
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}

.related-albums-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: var(--space-4);
  width: 100%;
}

.album-card {
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  overflow: hidden;
  cursor: pointer;
  transition: border-color var(--duration-fast) var(--ease-default), transform var(--duration-fast) var(--ease-default);
}

.album-card:hover {
  border-color: var(--brand-primary);
  transform: translateY(-2px);
}

.album-cover-wrapper {
  width: 100%;
  aspect-ratio: 4 / 3;
  background-color: var(--background);
  border-bottom: 1px solid var(--border-light);
}

.album-cover {
  width: 100%;
  height: 100%;
}

.album-cover-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 34px;
  color: var(--brand-primary);
  background: linear-gradient(135deg, rgba(16, 185, 129, 0.08), rgba(16, 185, 129, 0.2));
}

.album-card-info {
  padding: 12px 14px 14px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.album-card-title {
  font-size: var(--font-size-title-sm);
  font-weight: var(--font-weight-semibold);
  color: var(--text-primary);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.album-card-author {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--font-size-caption);
  color: var(--text-secondary);
}

.album-card-author i {
  font-size: 11px;
  color: var(--text-tertiary);
}

.album-author-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.album-card-meta {
  display: flex;
  align-items: center;
}

.album-count {
  font-size: var(--font-size-caption);
  font-weight: var(--font-weight-medium);
  color: var(--brand-primary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.album-card-desc {
  margin: 0;
  font-size: var(--font-size-caption);
  line-height: var(--line-height-caption);
  color: var(--text-tertiary);
  display: -webkit-box;
  -webkit-line-clamp: 1;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.pagination-footer {
  display: flex;
  justify-content: center;
  padding: var(--space-2) 0;
}

.no-more {
  font-size: var(--font-size-caption);
  color: var(--text-tertiary);
}
</style>
