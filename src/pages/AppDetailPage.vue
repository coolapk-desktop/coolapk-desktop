<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: loading || followLoading || discussionsLoading || commentsLoading || versionsLoading || discoverersLoading || giftsLoading || relatedAppsLoading || relatedAlbumsLoading }" data-resource-scroll-root data-reading-scroll class="page-container custom-scrollbar" @scroll.passive="handlePageScroll">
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
import { ref, onDeactivated, onMounted, onUnmounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { isWebBuild } from '../api/runtime';
import { useDownloadStore } from '../stores/downloads';
import AppButton from '../components/common/AppButton.vue';
import AppImage from '../components/common/AppImage.vue';
import AppDialog from '../components/common/AppDialog.vue';
import NodeFollowersDialog from '../components/user/NodeFollowersDialog.vue';
import AddAppToAlbumDialog from '../components/app/AddAppToAlbumDialog.vue';
import AppRatingUsersDialog from '../components/app/AppRatingUsersDialog.vue';
import GiftClaimButton from '../components/app/GiftClaimButton.vue';
import PrivateShareDialog from '../components/feed/PrivateShareDialog.vue';
import FeedCard from '../components/feed/FeedCard.vue';
import FeedCommentSection from '../components/feed/FeedCommentSection.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import { handleAnchorClick } from '../utils/anchorClick';
import { usePageTabTitle } from '../composables/usePageTabTitle';
import {
  albumAppCountOf,
  albumAuthorOf,
  albumCoverOf,
  albumDescOf,
  albumIdOf,
  albumTitleOf,
  formatAlbumCount,
  giftDesc,
  giftLogo,
  giftStockInfo,
  giftTitle,
  permissionDesc,
  permissionName,
  recommendIcon,
  recommendMeta,
  recommendName,
  versionCodeOf,
  versionDate,
  versionLog,
  versionName,
  versionSize,
} from './appDetail/appDetailFormatters';
import { useAppDetailMetadata } from './appDetail/useAppDetailMetadata';
import { useAppDetailTabs } from './appDetail/useAppDetailTabs';

const route = useRoute();
const router = useRouter();
const downloadStore = useDownloadStore();
// 每个完整路径对应独立缓存实例，固定本实例的路由参数，避免页面隐藏后响应其他路由。
const packageName = ref((route.params.packageName as string) || '');
const loading = ref(false);
const appInfo = ref<any>(null);

const meta = useAppDetailMetadata({
  router,
  packageName,
  loading,
  appInfo,
  onShouldLoadRecommendations: () => tabs.loadRecommendationsIfEmpty(),
  onFollowAccountChanged: () => tabs.resetGiftsForAccountSwitch(),
});

const {
  followersOpen,
  ratingUsersOpen,
  albumPickerOpen,
  privateShareOpen,
  followersApkId,
  isFollowed,
  followLoading,
  followAccount,
  isFavorited,
  favoriteLoading,
  downloadLoading,
  qrLoading,
  qrImageUrl,
  isCopied,
  logoUrl,
  appTitle,
  privateAppCard,
  appVersion,
  developerName,
  apkSize,
  updateTime,
  ratingScore,
  ratingCount,
  myRating,
  downloadCount,
  starList,
  appCategory,
  screenshots,
  formattedDescription,
  formattedChangeLog,
  permissionEntries,
  openPrivateShare,
  openAlbumPicker,
  applyAppRating,
  copyPackageName,
  fetchAppDetail,
  openViewer,
  handleDownload,
  handleVersionDownload,
  handleShowQr,
  closeQrModal,
  toggleFavorite,
  toggleFollow,
  goApp,
  goUser,
  goAlbum,
  resetDialogsOnDeactivated,
  cleanupMetadataTimers,
} = meta;

usePageTabTitle(appTitle);

const tabs = useAppDetailTabs({
  packageName,
  loading,
  appInfo,
  followersApkId,
});

const {
  activeDetailTab,
  detailTabs,
  appFeedSortOptions,
  discussionFeeds,
  discussionsSort,
  discussionsPage,
  discussionsLoading,
  discussionsNoMore,
  discussionsError,
  commentsSort,
  apkComments,
  commentsLoading,
  commentsNoMore,
  commentsError,
  versionsList,
  versionCompareOpen,
  comparisonSelection,
  versionCompareDiffs,
  versionsLoading,
  versionsError,
  discoverersList,
  discoverersPage,
  discoverersLoading,
  discoverersNoMore,
  discoverersError,
  giftsList,
  giftsPage,
  giftsLoading,
  giftsNoMore,
  giftsError,
  relatedAppsList,
  relatedAppsPage,
  relatedAppsLoading,
  relatedAppsNoMore,
  relatedAppsError,
  relatedAlbumsList,
  relatedAlbumsPage,
  relatedAlbumsLoading,
  relatedAlbumsNoMore,
  relatedAlbumsError,
  recommendList,
  recommendLoading,
  recommendError,
  handleFeedDeleted,
  openVersionCompare,
  refreshRelatedAlbumsAfterSave,
  loadDiscussions,
  loadApkComments,
  selectDiscussionsSort,
  selectCommentsSort,
  sendAppComment,
  loadVersions,
  loadDiscoverers,
  handleAppGiftClaimed,
  loadGifts,
  loadRelatedApps,
  loadRelatedAlbums,
  loadRecommendations,
  selectDetailTab,
  handlePageScroll,
  refreshActiveDetailTab,
} = tabs;

onMounted(() => {
  if (route.query.tab === 'comments') selectDetailTab('comments');
  if (!isWebBuild) void downloadStore.initialize();
  void fetchAppDetail();
});

onDeactivated(() => {
  resetDialogsOnDeactivated();
  versionCompareOpen.value = false;
});

onUnmounted(() => {
  cleanupMetadataTimers();
});

// 下拉更新当前详情与当前栏目，保留筛选和排序。
async function refreshMobilePage() {
  await fetchAppDetail();
  await refreshActiveDetailTab();
}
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
