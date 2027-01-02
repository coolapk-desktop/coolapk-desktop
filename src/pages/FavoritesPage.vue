<template>
  <div v-pull-refresh="{ refresh: refreshMobilePage, disabled: mobileRefreshBusy }" data-resource-scroll-root data-reading-scroll class="page-container custom-scrollbar" @scroll.passive="handleScroll">
    <!-- 分类快捷标签栏与操作栏 -->
    <div v-if="authStore.isLoggedIn" class="category-toolbar">
      <div class="category-tabs">
        <div class="cat-tab active" aria-current="page">
          <i class="fas fa-folder-open"></i>
          <span>收藏单</span>
          <span v-if="collections.length" class="tab-badge">{{ collections.length }}</span>
        </div>
      </div>

      <div v-if="!activeCollectionId" class="toolbar-actions">
        <!-- 搜索筛选框 -->
        <div v-if="collections.length > 3" class="filter-search-wrap">
          <i class="fas fa-search search-icon"></i>
          <input
            v-model.trim="collectionFilterKeyword"
            type="text"
            placeholder="搜索收藏单..."
            class="filter-search-input"
          />
          <button
            v-if="collectionFilterKeyword"
            class="search-clear-btn"
            title="清空搜索"
            @click="collectionFilterKeyword = ''"
          >
            <i class="fas fa-times"></i>
          </button>
        </div>

        <button class="btn-create-collection" @click="openCollectionEditor()">
          <i class="fas fa-plus"></i>
          <span>新建收藏单</span>
        </button>

        <button class="favorite-search-trigger" type="button" @click="favoriteSearchOpen = true">
          <i class="fas fa-search" aria-hidden="true"></i>
          <span>搜索全部收藏</span>
        </button>

        <button class="favorite-export-trigger" type="button" @click="openFavoriteExport">
          <i class="fas fa-file-export"></i>
          <span>导出收藏</span>
        </button>

        <div class="collection-display-toolbar" aria-label="收藏单显示设置">
          <div class="collection-view-switch" role="group" aria-label="收藏单视图">
            <button
              v-for="mode in collectionViewModes"
              :key="mode.key"
              type="button"
              :class="['collection-view-btn', { active: collectionViewMode === mode.key }]"
              :title="mode.label"
              @click="setCollectionViewMode(mode.key)"
            >
              <i :class="mode.icon"></i>
              <span>{{ mode.label }}</span>
            </button>
          </div>
          <div ref="collectionSortPickerRef" class="collection-sort-picker">
            <div class="collection-sort-group">
              <button
                type="button"
                class="collection-sort-trigger"
                title="选择排序字段"
                aria-haspopup="listbox"
                :aria-expanded="collectionSortMenuOpen === 'mode'"
                @click.stop="toggleCollectionSortMenu('mode')"
                @keydown.esc="closeCollectionSortMenu"
              >
                <i class="fas fa-sort-amount-down"></i>
                <span>{{ currentCollectionSortLabel }}</span>
                <i :class="['fas', collectionSortMenuOpen === 'mode' ? 'fa-chevron-up' : 'fa-chevron-down', 'collection-sort-arrow']"></i>
              </button>
              <transition name="menu-pop">
                <div v-if="collectionSortMenuOpen === 'mode'" class="collection-sort-menu" role="listbox" aria-label="收藏单排序方式" @click.stop>
                  <button
                    v-for="mode in collectionSortModes"
                    :key="mode.key"
                    type="button"
                    role="option"
                    :aria-selected="collectionSortMode === mode.key"
                    :class="['collection-sort-option', { active: collectionSortMode === mode.key }]"
                    @click="selectCollectionSortMode(mode.key)"
                  >
                    <span>{{ mode.label }}</span>
                    <i v-if="collectionSortMode === mode.key" class="fas fa-check"></i>
                  </button>
                </div>
              </transition>
            </div>

            <div class="collection-sort-group">
              <button
                type="button"
                class="collection-sort-trigger collection-sort-direction-trigger"
                title="切换排序方向"
                aria-haspopup="listbox"
                :aria-expanded="collectionSortMenuOpen === 'direction'"
                @click.stop="toggleCollectionSortMenu('direction')"
                @keydown.esc="closeCollectionSortMenu"
              >
                <i :class="['fas', collectionSortDirection === 'asc' ? 'fa-arrow-up' : 'fa-arrow-down']"></i>
                <span>{{ currentCollectionSortDirectionLabel }}</span>
                <i :class="['fas', collectionSortMenuOpen === 'direction' ? 'fa-chevron-up' : 'fa-chevron-down', 'collection-sort-arrow']"></i>
              </button>
              <transition name="menu-pop">
                <div v-if="collectionSortMenuOpen === 'direction'" class="collection-sort-menu collection-sort-menu--direction" role="listbox" aria-label="收藏单排序方向" @click.stop>
                  <button
                    v-for="direction in collectionSortDirections"
                    :key="direction.key"
                    type="button"
                    role="option"
                    :aria-selected="collectionSortDirection === direction.key"
                    :class="['collection-sort-option', { active: collectionSortDirection === direction.key }]"
                    @click="selectCollectionSortDirection(direction.key)"
                  >
                    <span>{{ direction.label }}</span>
                    <i v-if="collectionSortDirection === direction.key" class="fas fa-check"></i>
                  </button>
                </div>
              </transition>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 云端收藏：未登录状态 -->
    <template v-if="!authStore.isLoggedIn && !(authStore.isWebDemo && activeCollectionId)">
      <DemoLoginState v-if="authStore.isWebDemo" />
      <div v-else class="empty-wrapper">
        <EmptyState title="登录后查看云端收藏" description="登录酷安账号后，此处将同步展示您在酷安上真实收藏的动态" />
        <div class="login-hint">
          <AppButton variant="primary" size="sm" @click="authStore.openLoginModal()">立即登录</AppButton>
        </div>
      </div>
    </template>

    <template v-else>
      <!-- 收藏单内容视图 (详情页) -->
      <div v-if="activeCollectionId" class="collection-detail">
        <!-- 面包屑导航 -->
        <div class="collection-breadcrumb">
          <button class="breadcrumb-back-btn" @click="backToCollections">
            <i class="fas fa-arrow-left"></i>
            <span>返回收藏单列表</span>
          </button>
          <span class="breadcrumb-divider">/</span>
          <span class="breadcrumb-title">{{ collectionDetail.title || activeCollectionTitle }}</span>
        </div>

        <!-- 收藏单 Hero 信息卡 -->
        <div class="collection-hero-card">
          <div class="hero-cover-container">
            <AppImage
              v-if="collectionCover(collectionDetail)"
              :src="collectionCover(collectionDetail)"
              class="hero-cover"
              fit="cover"
              :alt="collectionDetail.title || activeCollectionTitle"
            />
            <div
              v-else
              class="hero-cover hero-cover-fallback"
              :style="{ background: getCollectionGradient(collectionDetail.title || activeCollectionTitle) }"
            >
              <i class="fas fa-folder-open"></i>
            </div>
          </div>

          <div class="hero-main-content">
            <div class="hero-title-row">
              <h2 class="hero-title">{{ collectionDetail.title || activeCollectionTitle }}</h2>
              <span v-if="isDefaultCollection(collectionDetail)" class="hero-tag tag-default">
                <i class="fas fa-crown"></i> 默认收藏单
              </span>
              <span v-else-if="collectionDetail.isOpen === 1 || collectionDetail.isOpen === true" class="hero-tag tag-public">
                <i class="fas fa-globe"></i> 公开
              </span>
              <span v-else-if="collectionDetail.isOpen === 0 || collectionDetail.isOpen === false" class="hero-tag tag-private">
                <i class="fas fa-lock"></i> 私密
              </span>
            </div>

            <p v-if="collectionDetail.description" class="hero-desc">{{ collectionDetail.description }}</p>

            <div class="hero-stats">
              <div class="stat-pill">
                <i class="fas fa-layer-group"></i>
                <span class="stat-value">{{ collectionItemNum }}</span>
                <span class="stat-label">内容</span>
              </div>
              <div class="stat-pill">
                <i class="fas fa-heart"></i>
                <span class="stat-value">{{ collectionFavnum }}</span>
                <span class="stat-label">收藏</span>
              </div>
              <div class="stat-pill">
                <i class="fas fa-user-plus"></i>
                <span class="stat-value">{{ collectionFollownum }}</span>
                <span class="stat-label">关注</span>
              </div>
            </div>
          </div>

          <div class="hero-actions-toolbar">
            <!-- 关注操作 -->
            <button
              type="button"
              :class="['toolbar-btn', 'btn-follow', { 'is-active': collectionFollowed }]"
              v-if="authStore.isLoggedIn"
              :disabled="collectionFollowPending"
              @click="toggleFollowCollection"
            >
              <i v-if="collectionFollowPending" class="fas fa-spinner fa-spin"></i>
              <i v-else :class="collectionFollowed ? 'fas fa-check' : 'fas fa-plus'"></i>
              <span>{{ collectionFollowed ? '已关注' : '关注' }}</span>
            </button>

            <!-- 点赞操作 -->
            <button
              type="button"
              :class="['toolbar-btn', 'btn-like', { 'is-active': collectionLiked }]"
              v-if="authStore.isLoggedIn"
              :disabled="collectionLikePending"
              @click="toggleLikeCollection"
            >
              <i v-if="collectionLikePending" class="fas fa-spinner fa-spin"></i>
              <i v-else :class="collectionLiked ? 'fas fa-thumbs-up' : 'far fa-thumbs-up'"></i>
              <span>{{ collectionLiked ? '已点赞' : '点赞' }}</span>
            </button>

            <!-- 编辑操作：仅非默认且有管理权限的收藏单展示 -->
            <button
              v-if="canManageCollection(collectionDetail)"
              type="button"
              class="toolbar-btn btn-edit"
              title="编辑收藏单"
              @click="openCollectionEditor(collectionDetail)"
            >
              <i class="fas fa-pen"></i>
              <span>编辑</span>
            </button>

            <!-- 多选操作：本人收藏单（含默认收藏单）均支持批量复制、移动与移出 -->
            <button
              v-if="isOwnerCollection(collectionDetail) && !collectionMultiSelectMode"
              type="button"
              class="toolbar-btn btn-multi-select"
              title="批量选择内容"
              :disabled="!!collectionPinRequest"
              @click="enterCollectionMultiSelect"
            >
              <i class="fas fa-check-double"></i>
              <span>多选</span>
            </button>

            <!-- 方案 B：更多操作下拉菜单 (···) -->
            <div v-if="hasCollectionMoreActions" class="hero-more-menu-wrap">
              <button
                type="button"
                :class="['toolbar-btn', 'btn-more', { 'is-active': collectionMoreMenuOpen }]"
                title="更多操作"
                aria-label="更多操作"
                @click.stop="collectionMoreMenuOpen = !collectionMoreMenuOpen"
              >
                <i class="fas fa-ellipsis-h"></i>
              </button>

              <!-- 遮罩：点击外部收起下拉菜单 -->
              <div
                v-if="collectionMoreMenuOpen"
                class="hero-menu-backdrop"
                @click.stop="collectionMoreMenuOpen = false"
              ></div>

              <!-- 下拉气泡菜单 -->
              <transition name="menu-pop">
                <div v-if="collectionMoreMenuOpen" class="hero-dropdown-menu" @click.stop>
                  <button
                    type="button"
                    class="dropdown-menu-item"
                    @click="handleShareCollection"
                  >
                    <i class="fas fa-share-nodes"></i>
                    <span>分享收藏单</span>
                  </button>

                  <button
                    v-if="authStore.isLoggedIn"
                    type="button"
                    class="dropdown-menu-item"
                    @click="handleMenuExportCollection"
                  >
                    <i class="fas fa-file-export"></i>
                    <span>导出此收藏单</span>
                  </button>

                  <template v-if="isOwnerCollection(collectionDetail)">
                    <div class="dropdown-menu-divider"></div>
                    <button
                      type="button"
                      class="dropdown-menu-item"
                      :disabled="collectionCleanupPending"
                      @click="handleMenuCleanup"
                    >
                      <i v-if="collectionCleanupPending" class="fas fa-spinner fa-spin"></i>
                      <i v-else class="fas fa-broom"></i>
                      <span>清理失效内容</span>
                    </button>
                  </template>

                  <template v-if="canManageCollection(collectionDetail)">
                    <div class="dropdown-menu-divider"></div>
                    <button
                      type="button"
                      class="dropdown-menu-item is-danger"
                      :disabled="collectionActionLoading"
                      @click="handleMenuDelete"
                    >
                      <i v-if="collectionActionLoading" class="fas fa-spinner fa-spin"></i>
                      <i v-else class="fas fa-trash-alt"></i>
                      <span>删除收藏单</span>
                    </button>
                  </template>
                </div>
              </transition>
            </div>
          </div>
        </div>

        <div class="collection-content-search">
          <div class="filter-search-wrap collection-content-search-input">
            <i class="fas fa-search search-icon"></i>
            <input v-model.trim="collectionContentSearchKeyword" type="text" placeholder="搜索此收藏单内容..." class="filter-search-input" @keydown.esc="collectionContentSearchKeyword = ''" />
            <button v-if="collectionContentSearchKeyword" class="search-clear-btn" title="清空收藏单搜索" @click="collectionContentSearchKeyword = ''">
              <i class="fas fa-times"></i>
            </button>
          </div>
          <span v-if="collectionContentSearchKeyword" class="collection-content-search-hint">
            <i v-if="collectionContentSearchLoading" class="fas fa-spinner fa-spin"></i>
            <span v-else>已匹配 {{ filteredCollectionItems.length }} 条已加载内容</span>
          </span>
        </div>

        <div v-if="collectionMultiSelectMode" class="collection-multi-select-bar">
          <button
            type="button"
            class="multi-select-toggle-all"
            :disabled="collectionMultiSelectTotal === 0"
            @click="toggleAllCollectionItems"
          >
            <i :class="allCollectionItemsSelected ? 'fas fa-times-circle' : 'fas fa-check-circle'"></i>
            <span>{{ allCollectionItemsSelected ? '取消全选' : ('全选 ' + collectionMultiSelectTotal + ' 条') }}</span>
          </button>
          <span class="multi-select-bar-count">已加载 {{ collectionMultiSelectTotal }} 条</span>
        </div>

        <div v-if="collectionItemsLoading && collectionItems.length === 0" class="loading-wrapper">
          <LoadingState text="正在获取收藏单内容..." />
        </div>

        <div v-else-if="collectionItemsError && collectionItems.length === 0" class="error-wrapper">
          <ErrorState title="内容加载失败" :message="collectionItemsError" @retry="fetchCollectionItems(true)" />
        </div>

        <div v-else-if="collectionItems.length === 0 && !collectionItemsLoading" class="empty-wrapper">
          <EmptyState title="收藏单暂无内容" description="在此收藏单中收藏的动态将显示在这里" />
        </div>

        <div v-else-if="collectionContentSearchKeyword && filteredCollectionItems.length === 0" class="empty-wrapper">
          <EmptyState title="此收藏单中未找到匹配内容" description="可继续下滑加载更多内容，或清空搜索词" />
        </div>

        <div v-else class="feed-list">
          <div
            v-for="(item, index) in filteredCollectionItems"
            :key="collectionItemId(item) || favoriteFeedCursorId(item) || index"
            :class="['collection-feed-item', { 'has-quick-action': Boolean(collectionItemId(item)) && !collectionMultiSelectMode, 'is-pinned-item': isCollectionItemTop(item) }]"
          >
            <!-- 多选模式：遮罩整张卡片，点击即勾选/取消，且不会触发卡片自身跳转 -->
            <div
              v-if="collectionMultiSelectMode && collectionItemId(item)"
              class="multi-select-hitbox"
              role="checkbox"
              :aria-checked="collectionSelectedIds.has(collectionItemId(item))"
              :class="{ 'is-selected': collectionSelectedIds.has(collectionItemId(item)) }"
              @click.stop="toggleCollectionItemSelect(item)"
            >
              <i class="multi-select-checkbox" :class="collectionSelectedIds.has(collectionItemId(item)) ? 'fas fa-check-square' : 'far fa-square'"></i>
              <span>{{ collectionSelectedIds.has(collectionItemId(item)) ? '已选' : '未选' }}</span>
            </div>
            <RatingCard
              v-if="isRatingFeedEntity(item)"
              :feed="item"
              cloud-favorite
              :highlight-keyword="collectionContentSearchKeyword"
              @favorite-changed="handleFavoriteChanged"
            />
            <FeedCard
              v-else
              :feed="item"
              cloud-favorite
              :highlight-keyword="collectionContentSearchKeyword"
              @deleted="handleFeedDeleted"
              @favorite-changed="handleFavoriteChanged"
            />
            <div v-if="collectionItemId(item) && !collectionMultiSelectMode" class="collection-item-quick-action">
              <span v-if="isRatingFeedEntity(item) && isCollectionItemTop(item)" class="collection-item-top-label"><i class="fas fa-thumbtack" aria-hidden="true"></i> 已置顶</span>
              <button
                v-if="canPinCollectionItem(item)"
                type="button"
                :class="['btn-pin-collection-item', { 'is-active': isCollectionItemTop(item) }]"
                :aria-pressed="isCollectionItemTop(item)"
                :disabled="!!collectionPinRequest || !!collectionItemActionId || collectionItemsLoading"
                @click.stop="toggleCollectionItemTop(item)"
              >
                <i :class="collectionPinRequest?.itemId === collectionItemId(item) ? 'fas fa-spinner fa-spin' : 'fas fa-thumbtack'" aria-hidden="true"></i>
                <span>{{ isCollectionItemTop(item) ? '取消置顶' : '置顶' }}</span>
              </button>
              <button
                type="button"
                class="btn-remove-collection-item"
                title="从当前收藏单移除"
                :disabled="collectionItemActionId === collectionItemId(item) || !!collectionPinRequest"
                @click.stop="removeCollectionItem(item)"
              >
                <i v-if="collectionItemActionId === collectionItemId(item)" class="fas fa-spinner fa-spin"></i>
                <i v-else class="fas fa-folder-minus"></i>
                <span>移出收藏单</span>
              </button>
            </div>
          </div>
          <div class="pagination-footer">
            <LoadingState v-if="collectionItemsLoadingMore" text="加载更多中..." />
            <div v-else-if="collectionItemsNoMore" class="no-more">没有更多内容了</div>
          </div>
        </div>

        <!-- 多选模式：底部固定操作条 -->
        <div v-if="collectionMultiSelectMode" class="collection-multi-select-actionbar">
          <span class="multi-select-selected-count">已选 {{ collectionSelectedIds.size }} 项</span>
          <AppButton size="sm" variant="secondary" :disabled="!collectionSelectedIds.size || collectionBatchRemoving || collectionTransferBusy || !transferTargets.length" @click="openCollectionTransfer('copy')">复制到</AppButton>
          <AppButton size="sm" variant="secondary" :disabled="!collectionSelectedIds.size || collectionBatchRemoving || collectionTransferBusy || !transferTargets.length" @click="openCollectionTransfer('move')">移动到</AppButton>
          <button
            type="button"
            class="btn-batch-remove"
            :disabled="collectionSelectedIds.size === 0 || collectionBatchRemoving || collectionTransferBusy"
            @click="removeSelectedCollectionItems"
          >
            <i v-if="collectionBatchRemoving" class="fas fa-spinner fa-spin"></i>
            <i v-else class="fas fa-folder-minus"></i>
            <span>移出收藏单</span>
          </button>
          <button
            type="button"
            class="btn-batch-cancel"
            :disabled="collectionBatchRemoving || collectionTransferBusy"
            @click="exitCollectionMultiSelect"
          >
            取消
          </button>
        </div>
      </div>


      <!-- 收藏单列表视图 (卡片网格) -->
      <div v-else class="collection-grid-view">
        <div v-if="collectionsLoading" class="loading-wrapper">
          <LoadingState text="正在获取收藏单..." />
        </div>

        <div v-else-if="collections.length === 0" class="empty-wrapper">
          <EmptyState title="暂无收藏单" description="在酷安上创建的收藏单会显示在这里" />
        </div>

        <div v-else-if="filteredCollections.length === 0" class="empty-wrapper">
          <EmptyState
            title="未找到匹配的收藏单"
            :description="`没有找到包含 “${collectionFilterKeyword}” 的收藏单`"
          />
        </div>

        <div v-else :class="['collection-cards', `collection-cards--${collectionViewMode}`]">
          <div
            v-for="collection in filteredCollections"
            :key="collection.id"
            :class="['collection-card', `collection-card--${collectionViewMode}`]"
            @click="openCollection(collection)"
          >
            <div v-if="collectionViewMode !== 'no-image'" class="collection-cover-wrapper">
              <AppImage
                v-if="collectionCover(collection)"
                :src="collectionCover(collection)"
                class="collection-cover-img"
                fit="cover"
                :alt="collection.title"
              />
              <div
                v-else
                class="collection-cover-fallback"
                :style="{ background: getCollectionGradient(collection.title || collection.id) }"
              >
                <div class="fallback-glass-icon">
                  <i class="fas fa-folder-open"></i>
                </div>
              </div>

              <!-- 封面状态角标 (左上角) -->
              <div class="cover-badge-group">
                <span v-if="isDefaultCollection(collection)" class="cover-badge badge-default">
                  <i class="fas fa-crown"></i> 默认
                </span>
                <span v-else-if="collection.isOpen === 1 || collection.isOpen === true" class="cover-badge badge-public">
                  <i class="fas fa-globe"></i> 公开
                </span>
                <span v-else-if="collection.isOpen === 0 || collection.isOpen === false" class="cover-badge badge-private">
                  <i class="fas fa-lock"></i> 私密
                </span>
              </div>

              <!-- 封面条目数角标 (右下角) -->
              <div class="cover-count-pill">
                <i class="fas fa-layer-group"></i>
                <span>{{ getCollectionItemCount(collection) }}</span>
              </div>

              <!-- 悬浮操作按钮组 (右上角，悬停浮现) -->
              <div v-if="canManageCollection(collection)" class="collection-card-actions">
                <button
                  type="button"
                  class="collection-action-btn"
                  title="编辑收藏单"
                  @click.stop="openCollectionEditor(collection)"
                >
                  <i class="fas fa-pen"></i>
                </button>
                <button
                  type="button"
                  class="collection-action-btn is-danger"
                  title="删除收藏单"
                  @click.stop="deleteCollection(collection)"
                >
                  <i class="fas fa-trash-alt"></i>
                </button>
              </div>
            </div>

            <!-- 卡片信息区 -->
            <div class="collection-info">
              <div class="collection-title-wrap">
                <span class="collection-title" :title="collection.title">{{ collection.title }}</span>
              </div>

              <!-- 无图模式下的状态徽章 (行内) -->
              <div v-if="collectionViewMode === 'no-image'" class="collection-inline-status">
                <span v-if="isDefaultCollection(collection)" class="inline-status is-default">
                  <i class="fas fa-crown"></i> 默认
                </span>
                <span v-else-if="collection.isOpen === 1 || collection.isOpen === true" class="inline-status is-public">
                  <i class="fas fa-globe"></i> 公开
                </span>
                <span v-else-if="collection.isOpen === 0 || collection.isOpen === false" class="inline-status is-private">
                  <i class="fas fa-lock"></i> 私密
                </span>
              </div>

              <p v-if="collection.description" class="collection-desc" :title="collection.description">
                {{ collection.description }}
              </p>

              <div class="collection-meta-row">
                <!-- 仅在无图模式下展示条目数，其他模式封面右下角已有角标 -->
                <span v-if="collectionViewMode === 'no-image'" class="meta-item meta-item--items">
                  <i class="fas fa-layer-group"></i>
                  <span>{{ getCollectionItemCount(collection) }} 条内容</span>
                </span>
                <!-- 关注数：大图、单栏、双栏、无图下均展示 -->
                <span v-if="hasCollectionFollowers(collection)" class="meta-item meta-item--followers">
                  <i class="fas fa-user-plus"></i>
                  <span>{{ getCollectionFollowerCount(collection) }} 关注</span>
                </span>
                <!-- 收藏数：有收藏数时展示 -->
                <span v-if="hasCollectionFavorites(collection)" class="meta-item meta-item--favorites">
                  <i class="fas fa-heart"></i>
                  <span>{{ getCollectionFavoriteCount(collection) }} 收藏</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

    </template>

    <AppDialog :is-open="collectionTransferMode !== null" :title="collectionTransferMode === 'move' ? '移动到收藏单' : '复制到收藏单'" :width="440" :close-on-backdrop="!collectionTransferBusy" @close="closeCollectionTransfer">
      <div class="collection-transfer-body">
        <p class="collection-transfer-hint">
          将选中的 <strong>{{ collectionSelectedIds.size }}</strong> 项{{ collectionTransferMode === 'move' ? '移动到其他收藏单（移出当前收藏单）' : '复制到其他收藏单' }}
        </p>
        <label class="collection-transfer-target">
          <span class="collection-transfer-label">目标收藏单</span>
          <select v-model="collectionTransferTarget" class="collection-transfer-select" :disabled="collectionTransferBusy">
            <option value="" disabled>请选择目标收藏单</option>
            <option v-for="item in transferTargets" :key="collectionId(item)" :value="collectionId(item)">{{ item.title }}</option>
          </select>
        </label>
        <p v-if="collectionTransferError" class="collection-transfer-error" role="alert">
          <i class="fas fa-circle-exclamation" aria-hidden="true"></i>
          <span>{{ collectionTransferError }}</span>
        </p>
      </div>
      <template #footer>
        <AppButton variant="secondary" :disabled="collectionTransferBusy" @click="closeCollectionTransfer">取消</AppButton>
        <AppButton :loading="collectionTransferBusy" :disabled="!collectionTransferTarget" @click="transferSelectedCollectionItems">{{ collectionTransferMode === 'move' ? '移动' : '复制' }}</AppButton>
      </template>
    </AppDialog>

    <!-- 编辑/新建收藏单弹窗 -->
    <AppDialog :is-open="collectionEditorOpen" :title="editingCollectionId ? '编辑收藏单' : '新建收藏单'" :width="500" :close-on-backdrop="!collectionActionLoading" @close="closeCollectionEditor">
      <form class="collection-form" @submit.prevent="saveCollection">
        <div class="form-item">
          <label class="form-label">标题 <span class="required-star">*</span></label>
          <input
            v-model.trim="collectionForm.title"
            required
            maxlength="80"
            placeholder="给收藏单起个名字"
            class="form-input"
          />
        </div>

        <div class="form-item">
          <label class="form-label">描述</label>
          <textarea
            v-model.trim="collectionForm.description"
            maxlength="300"
            rows="3"
            placeholder="可选，介绍这个收藏单的内容"
            class="form-textarea"
          ></textarea>
        </div>

        <div class="form-item">
          <label class="collection-visibility-toggle">
            <input v-model="collectionForm.isOpen" type="checkbox" />
            <div class="toggle-text">
              <span class="toggle-title">公开收藏单</span>
              <span class="toggle-subtitle">其他人可以查看和关注该收藏单</span>
            </div>
          </label>
        </div>

        <div class="form-item">
          <label class="form-label">封面</label>
          <div class="cover-upload-section">
            <div v-if="collectionForm.cover" class="cover-preview-wrapper">
              <AppImage :src="collectionForm.cover" class="collection-form-cover" fit="cover" alt="收藏单封面预览" />
              <button type="button" class="btn-remove-cover" title="清除封面" @click="collectionForm.cover = ''">
                <i class="fas fa-times"></i>
              </button>
            </div>
            <div class="upload-btn-wrap">
              <label class="btn-upload-file">
                <i v-if="collectionCoverUploading" class="fas fa-spinner fa-spin"></i>
                <i v-else class="fas fa-cloud-arrow-up"></i>
                <span>{{ collectionForm.cover ? '更换封面' : '上传封面' }}</span>
                <input type="file" accept="image/*" :disabled="collectionActionLoading || collectionCoverUploading" @change="uploadCollectionCover" />
              </label>
              <span class="form-hint">支持 JPG、PNG 格式，不超过 10MB</span>
            </div>
          </div>
        </div>

        <p v-if="collectionActionError" class="form-error">{{ collectionActionError }}</p>
        <div class="dialog-actions">
          <AppButton variant="secondary" type="button" :disabled="collectionActionLoading" @click="closeCollectionEditor">取消</AppButton>
          <AppButton variant="primary" type="submit" :loading="collectionActionLoading">保存</AppButton>
        </div>
      </form>
    </AppDialog>
    <FavoriteSearchDialog v-if="favoriteSearchOpen && favoriteAccountId()" :account-id="favoriteAccountId()" @close="favoriteSearchOpen = false" />
    <FavoriteExportDialog
      :is-open="favoriteExportOpen"
      mode="collections"
      :collections="favoriteExportSourceCollections"
      @close="favoriteExportOpen = false"
    />
  </div>
</template>
<script setup lang="ts">
import DemoLoginState from '../components/common/DemoLoginState.vue';
import { vPullRefresh } from '../directives/pullRefresh';
import { ref, computed, watch, onMounted, onActivated, onDeactivated, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import FeedCard from '../components/feed/FeedCard.vue';
import RatingCard from '../components/feed/RatingCard.vue';
import AppButton from '../components/common/AppButton.vue';
import AppDialog from '../components/common/AppDialog.vue';
import AppImage from '../components/common/AppImage.vue';
import LoadingState from '../components/common/LoadingState.vue';
import EmptyState from '../components/common/EmptyState.vue';
import ErrorState from '../components/common/ErrorState.vue';
import FavoriteExportDialog from '../components/favorites/FavoriteExportDialog.vue';
import FavoriteSearchDialog from '../components/favorites/FavoriteSearchDialog.vue';
import { useAuthStore } from '../stores/auth';
import { isRatingFeedEntity } from '../utils/rating';
import { favoriteFeedCursorId } from '../utils/favoriteFeeds';
import { syncFavoriteContentIndexIfNeeded } from '../utils/favoriteContentIndex';
import {
  canManageCollectionForUser,
  collectionCover,
  collectionId,
  collectionItemId,
  getCollectionFavoriteCount,
  getCollectionFollowerCount,
  getCollectionGradient,
  getCollectionItemCount,
  hasCollectionFavorites,
  hasCollectionFollowers,
  isCollectionItemTop,
  isDefaultCollection,
  isOwnerCollectionForUser,
} from './favorites/favoriteCollectionHelpers';
import { useFavoriteCollections } from './favorites/useFavoriteCollections';
import { useFavoriteCollectionDetail } from './favorites/useFavoriteCollectionDetail';

const authStore = useAuthStore();
const route = useRoute();
const router = useRouter();
const props = defineProps<{ collectionQuery?: typeof route.query }>();
// RouterView 只更新当前实例的参数，后台收藏页继续保留各自的内容和阅读位置。
const collectionQuery = computed(() => props.collectionQuery ?? (route.path === '/favorites' ? route.query : {}));

const isOwnerCollection = (collection: any) => isOwnerCollectionForUser(collection, authStore.user?.uid);
const canManageCollection = (collection: any) => canManageCollectionForUser(collection, authStore.user?.uid);

const collections = ref<any[]>([]);
const activeCollectionId = ref('');
const activeCollectionTitle = ref('');
const collectionDetail = ref<any>({});
const collectionItemNum = ref(0);
const collectionMoreMenuOpen = ref(false);

const collectionsMgr = useFavoriteCollections({
  route,
  router,
  collections,
  activeCollectionId,
  activeCollectionTitle,
  collectionDetail,
  collectionItemNum,
  collectionMoreMenuOpen,
  fetchCollectionDetail: () => detailMgr.fetchCollectionDetail(),
  resetCollectionState: () => detailMgr.resetCollectionState(),
});

const {
  favoriteAccountId,
  favoriteExportOpen,
  favoriteSearchOpen,
  favoriteExportSourceCollections,
  openFavoriteExport,
  handleMenuExportCollection,
  collectionsLoading,
  collectionFilterKeyword,
  collectionViewModes,
  collectionSortModes,
  collectionSortDirections,
  collectionViewMode,
  collectionSortMode,
  collectionSortDirection,
  currentCollectionSortLabel,
  currentCollectionSortDirectionLabel,
  collectionSortMenuOpen,
  collectionSortPickerRef,
  setCollectionViewMode,
  toggleCollectionSortMenu,
  closeCollectionSortMenu,
  handleSortMenuOutsideClick,
  selectCollectionSortMode,
  selectCollectionSortDirection,
  filteredCollections,
  collectionEditorOpen,
  editingCollectionId,
  collectionActionLoading,
  collectionCoverUploading,
  collectionActionError,
  collectionForm,
  backToCollections,
  fetchCollections,
  openCollectionEditor,
  closeCollectionEditor,
  uploadCollectionCover,
  saveCollection,
  deleteCollection,
  handleShareCollection,
  openCollection,
} = collectionsMgr;

const detailMgr = useFavoriteCollectionDetail({
  collections,
  activeCollectionId,
  activeCollectionTitle,
  collectionDetail,
  collectionItemNum,
  collectionMoreMenuOpen,
  favoriteAccountId,
  fetchCollections,
  deleteCollection,
});

const {
  collectionItems,
  collectionItemsLoading,
  collectionItemsLoadingMore,
  collectionItemsError,
  collectionItemsNoMore,
  collectionContentSearchKeyword,
  collectionContentSearchLoading,
  filteredCollectionItems,
  collectionFavnum,
  collectionFollownum,
  collectionFollowed,
  collectionLiked,
  collectionFollowPending,
  collectionLikePending,
  collectionCleanupPending,
  collectionItemActionId,
  collectionPinRequest,
  collectionMultiSelectMode,
  collectionSelectedIds,
  collectionBatchRemoving,
  collectionTransferMode,
  collectionTransferTarget,
  collectionTransferBusy,
  collectionTransferError,
  transferTargets,
  hasCollectionMoreActions,
  collectionMultiSelectTotal,
  allCollectionItemsSelected,
  scheduleCollectionContentSearch,
  clearContentSearchTimer,
  handleFeedDeleted,
  handleFavoriteChanged,
  clearCollectionMultiSelect,
  enterCollectionMultiSelect,
  exitCollectionMultiSelect,
  toggleCollectionItemSelect,
  toggleAllCollectionItems,
  canPinCollectionItem,
  toggleCollectionItemTop,
  handleMenuCleanup,
  handleMenuDelete,
  removeCollectionItem,
  removeSelectedCollectionItems,
  openCollectionTransfer,
  closeCollectionTransfer,
  transferSelectedCollectionItems,
  toggleFollowCollection,
  toggleLikeCollection,
  fetchCollectionItems,
  activateCollection,
  resetCollectionState,
  handleScroll,
  mobileRefreshBusy,
  refreshMobilePage,
} = detailMgr;

watch(
  collectionQuery,
  (query) => {
    const value = query.collectionId;
    const collectionIdValue = Array.isArray(value) ? value[0] : value;
    if (!collectionIdValue) {
      if (activeCollectionId.value) resetCollectionState();
      return;
    }
    if (activeCollectionId.value === String(collectionIdValue)) return;

    const titleValue = query.collectionTitle;
    const collectionTitle = Array.isArray(titleValue) ? titleValue[0] : titleValue;
    const source = collections.value.find(item => collectionId(item) === String(collectionIdValue)) || {
      id: String(collectionIdValue),
      title: collectionTitle || '收藏单',
    };
    activateCollection(source);
  },
  { immediate: true },
);

watch(
  () => authStore.user?.uid,
  () => {
    collectionPinRequest.value = null;
    clearCollectionMultiSelect();
    if (authStore.isLoggedIn) {
      void fetchCollections();
    }
  },
);

watch(collectionContentSearchKeyword, () => scheduleCollectionContentSearch());

let activatedOnce = false;
let sortMenuOutsideBound = false;

function bindSortMenuOutsideListener() {
  if (sortMenuOutsideBound) return;
  document.addEventListener('click', handleSortMenuOutsideClick);
  sortMenuOutsideBound = true;
}

function unbindSortMenuOutsideListener() {
  if (!sortMenuOutsideBound) return;
  document.removeEventListener('click', handleSortMenuOutsideClick);
  sortMenuOutsideBound = false;
}

onMounted(() => {
  bindSortMenuOutsideListener();
  if (authStore.isLoggedIn) {
    void fetchCollections();
    // 回填历史收藏的正文索引并剪枝已移除内容：24h 门控 + 内部增量补齐，重复进入页面不产生请求风暴。
    void syncFavoriteContentIndexIfNeeded(favoriteAccountId()).catch((error) => console.warn('收藏正文索引同步失败:', error));
  }
});

onActivated(() => {
  bindSortMenuOutsideListener();
  if (!activatedOnce) {
    activatedOnce = true;
    return;
  }
  // KeepAlive 多实例下（列表页与详情页各自缓存），回到收藏单时刷新收藏单列表，避免新建/删除收藏单后转存目标过期。
  if (authStore.isLoggedIn && !collectionsLoading.value) {
    void fetchCollections();
  }
});

onDeactivated(() => {
  unbindSortMenuOutsideListener();
  collectionMoreMenuOpen.value = false;
  closeCollectionSortMenu();
  clearContentSearchTimer();
  if (!collectionTransferBusy.value) collectionTransferMode.value = null;
});

onBeforeUnmount(() => {
  unbindSortMenuOutsideListener();
  collectionPinRequest.value = null;
  clearContentSearchTimer();
});
</script>

<style scoped>
.collection-transfer-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 13.5px;
}
.collection-transfer-hint {
  margin: 0;
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 1.5;
}
.collection-transfer-hint strong {
  color: var(--brand-primary);
  font-weight: 600;
}
.collection-transfer-target {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.collection-transfer-label {
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
}
.collection-transfer-select {
  width: 100%;
  height: 38px;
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
:global([data-theme="dark"] .collection-transfer-select) {
  color-scheme: dark;
}
.collection-transfer-select:focus {
  border-color: var(--brand-primary);
  background: var(--surface);
  box-shadow: 0 0 0 2px var(--brand-soft, rgba(15, 157, 88, 0.12));
}
.collection-transfer-error {
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(239, 68, 68, 0.1);
  color: var(--danger, #dc2626);
  font-size: 12.5px;
  line-height: 1.45;
}
.page-container {
  width: 100%;
  max-width: 100%;
  height: 100%;
  overflow-y: auto;
  padding: var(--space-5);
  margin: 0;
}

/* 顶部工具栏与选项卡 */
.category-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
  margin-bottom: var(--space-5);
}

.category-tabs {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.cat-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 18px;
  border-radius: var(--radius-pill);
  background-color: var(--surface);
  border: 1px solid var(--border);
  font-size: var(--font-size-sub);
  font-weight: 550;
  color: var(--text-secondary);
  cursor: default;
  transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.02);
}

.cat-tab.active {
  background-color: var(--brand-soft);
  color: var(--brand-primary);
  border-color: var(--brand-primary);
  font-weight: 600;
  box-shadow: 0 2px 8px rgba(16, 183, 104, 0.12);
}

.tab-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 1px 7px;
  font-size: 11.5px;
  font-weight: 600;
  border-radius: var(--radius-pill);
  background: rgba(16, 183, 104, 0.15);
  color: var(--brand-primary);
}

.toolbar-actions {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  flex-wrap: wrap;
}

.filter-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  width: 200px;
}

.filter-search-wrap .search-icon {
  position: absolute;
  left: 11px;
  color: var(--text-tertiary);
  font-size: 12.5px;
  pointer-events: none;
}

.filter-search-input {
  width: 100%;
  height: 34px;
  padding: 0 28px 0 32px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  background-color: var(--surface);
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
  transition: all 0.18s ease;
}

.filter-search-input:focus {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.filter-search-input::-webkit-search-cancel-button,
.filter-search-input::-webkit-search-decoration {
  -webkit-appearance: none;
  appearance: none;
  display: none;
}

.search-clear-btn {
  position: absolute;
  right: 8px;
  border: none;
  background: transparent;
  color: var(--text-tertiary);
  cursor: pointer;
  padding: 4px;
  font-size: 11px;
}

.search-clear-btn:hover {
  color: var(--text-primary);
}

.favorite-search-trigger,
.favorite-export-trigger,
.btn-create-collection {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 13px;
  border: 1px solid var(--border);
  border-radius: var(--radius-pill);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12.5px;
  cursor: pointer;
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;
}

.favorite-search-trigger:hover,
.favorite-export-trigger:hover,
.btn-create-collection:hover {
  background: var(--brand-soft);
  border-color: var(--brand-primary);
  color: var(--brand-primary);
}

.btn-create-collection:active {
  transform: translateY(0);
}

/* 收藏单工具栏：视图切换与排序选择 */
.collection-display-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.collection-view-switch {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  background: var(--surface);
}

.collection-view-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border: none;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.16s ease;
}

.collection-view-btn:hover {
  color: var(--text-primary);
  background: var(--hover-surface, rgba(0, 0, 0, 0.04));
}

.collection-view-btn.active {
  color: #ffffff;
  background: var(--brand-primary);
  font-weight: 600;
  box-shadow: 0 2px 6px rgba(16, 185, 129, 0.25);
}

.collection-sort-picker {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.collection-sort-group {
  position: relative;
  display: inline-flex;
}

.collection-sort-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 34px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12.5px;
  cursor: pointer;
  transition: all 0.16s ease;
}

.collection-sort-trigger:hover {
  color: var(--text-primary);
  border-color: var(--border-hover, var(--brand-primary));
}

.collection-sort-direction-trigger {
  padding: 0 10px;
}

.collection-sort-arrow {
  font-size: 10px;
  opacity: 0.7;
  margin-left: 2px;
}

.collection-sort-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  min-width: 140px;
  padding: 6px;
  border-radius: 12px;
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
  z-index: 100;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.collection-sort-menu--direction {
  left: 0;
  right: auto;
  min-width: 100%;
  width: max-content;
}

.collection-sort-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  padding: 7px 10px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  cursor: pointer;
  text-align: left;
  transition: all 0.14s ease;
}

.collection-sort-option:hover {
  color: var(--text-primary);
  background: var(--hover-surface, rgba(0, 0, 0, 0.04));
}

.collection-sort-option.active {
  color: var(--brand-primary);
  font-weight: 600;
  background: var(--brand-soft);
}

/* 收藏单卡片网格与视图模式 */
.collection-grid-view {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.collection-cards {
  display: grid;
  width: 100%;
}

/* 大图视图：每行自适应卡片，更开阔的视觉效果 */
.collection-cards--large {
  grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  gap: 14px;
}

/* 单栏视图：整行横向展示，左侧封面，右侧信息 */
.collection-cards--single {
  grid-template-columns: 1fr;
  gap: 12px;
}

/* 双栏视图：左右对齐横向卡片 */
.collection-cards--double {
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  gap: 12px;
}

/* 无图视图：纯净卡片网格 */
.collection-cards--no-image {
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
}

/* 卡片基础样式与交互 */
.collection-card {
  position: relative;
  background-color: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  overflow: hidden;
  cursor: pointer;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02);
  transition: transform 0.22s cubic-bezier(0.16, 1, 0.3, 1),
              box-shadow 0.22s cubic-bezier(0.16, 1, 0.3, 1),
              border-color 0.22s cubic-bezier(0.16, 1, 0.3, 1);
  display: flex;
  flex-direction: column;
}

.collection-card:hover {
  transform: translateY(-4px);
  border-color: rgba(16, 183, 104, 0.4);
  box-shadow: 0 12px 24px -6px rgba(0, 0, 0, 0.08), 0 4px 10px -2px rgba(0, 0, 0, 0.03);
}

/* 单栏与双栏的横向布局 */
.collection-card--single {
  flex-direction: row;
  align-items: stretch;
}

.collection-card--double {
  flex-direction: row;
  align-items: stretch;
}

.collection-card--no-image {
  flex-direction: column;
}

/* 封面容器尺寸 */
.collection-cover-wrapper {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 10;
  background-color: var(--background-secondary);
  overflow: hidden;
  border-bottom: 1px solid var(--border-light);
}

.collection-card--large .collection-cover-wrapper {
  width: 100%;
  aspect-ratio: 16 / 10;
  max-height: 150px;
}

.collection-card--single .collection-cover-wrapper {
  width: 180px;
  flex: 0 0 180px;
  aspect-ratio: unset;
  min-height: 128px;
  border-bottom: none;
  border-right: 1px solid var(--border-light);
}

.collection-card--double .collection-cover-wrapper {
  width: 140px;
  flex: 0 0 140px;
  aspect-ratio: unset;
  min-height: 120px;
  border-bottom: none;
  border-right: 1px solid var(--border-light);
}

.collection-cover-img {
  width: 100%;
  height: 100%;
  transition: transform 0.35s cubic-bezier(0.16, 1, 0.3, 1);
}

.collection-card:hover .collection-cover-img {
  transform: scale(1.04);
}

.collection-cover-fallback {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.35s cubic-bezier(0.16, 1, 0.3, 1);
}

.collection-card:hover .collection-cover-fallback {
  transform: scale(1.04);
}

.fallback-glass-icon {
  width: 52px;
  height: 52px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.22);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 24px;
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
}

.cover-badge-group {
  position: absolute;
  top: 9px;
  left: 9px;
  display: flex;
  gap: 6px;
  z-index: 1;
}

.cover-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 600;
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
}

.cover-badge.badge-default {
  background: rgba(16, 185, 129, 0.85);
  color: #ffffff;
}

.cover-badge.badge-public {
  background: rgba(0, 0, 0, 0.45);
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.2);
}

.cover-badge.badge-private {
  background: rgba(0, 0, 0, 0.55);
  color: #fcd34d;
  border: 1px solid rgba(252, 211, 77, 0.3);
}

.cover-count-pill {
  position: absolute;
  bottom: 8px;
  right: 8px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 550;
  color: #ffffff;
  background: rgba(0, 0, 0, 0.48);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  border: 1px solid rgba(255, 255, 255, 0.15);
  z-index: 1;
}

.collection-card-actions {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  gap: 6px;
  opacity: 0;
  transform: translateY(-3px);
  transition: opacity 0.2s ease, transform 0.2s ease;
  z-index: 2;
}

.collection-card:hover .collection-card-actions {
  opacity: 1;
  transform: translateY(0);
}

.collection-action-btn {
  width: 30px;
  height: 30px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  color: #ffffff;
  cursor: pointer;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2);
  transition: all 0.16s ease;
  font-size: 12px;
}

.collection-action-btn:hover {
  background: var(--brand-primary);
  border-color: var(--brand-primary);
  transform: scale(1.08);
}

.collection-action-btn.is-danger:hover {
  background: var(--danger);
  border-color: var(--danger);
  transform: scale(1.08);
}

/* 卡片信息区 */
.collection-info {
  padding: 14px 16px;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.collection-title-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}

.collection-title {
  font-size: 15.5px;
  font-weight: 650;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  line-height: 1.35;
  transition: color 0.15s ease;
}

.collection-card:hover .collection-title {
  color: var(--brand-primary);
}

.collection-inline-status {
  display: flex;
  gap: 6px;
  align-items: center;
  margin-bottom: 2px;
}

.inline-status {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: var(--radius-pill);
  font-weight: 600;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.inline-status.is-default {
  background: rgba(16, 185, 129, 0.12);
  color: var(--brand-primary);
}

.inline-status.is-public {
  background: var(--background-secondary);
  color: var(--text-secondary);
}

.inline-status.is-private {
  background: rgba(245, 158, 11, 0.12);
  color: #d97706;
}

.collection-desc {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-secondary);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 统计胶囊徽章（Capsule Pill） */
.collection-meta-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: auto;
  flex-wrap: wrap;
  padding-top: 4px;
}

.meta-item {
  font-size: 11.5px;
  font-weight: 550;
  display: inline-flex;
  align-items: center;
  gap: 4.5px;
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-light);
  background: var(--background-secondary);
  color: var(--text-secondary);
  transition: all 0.15s ease;
}

.meta-item--items {
  color: var(--brand-primary);
  background: var(--brand-soft);
  border-color: rgba(16, 185, 129, 0.2);
}

.meta-item--followers {
  color: #3b82f6;
  background: rgba(59, 130, 246, 0.08);
  border-color: rgba(59, 130, 246, 0.18);
}

.meta-item--favorites {
  color: #ef4444;
  background: rgba(239, 68, 68, 0.08);
  border-color: rgba(239, 68, 68, 0.18);
}

.meta-item i {
  font-size: 11px;
}

/* 详情页面包屑与 Hero Header */
.collection-detail {
  display: flex;
  flex-direction: column;
  width: 100%;
}

.collection-content-search {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 var(--space-4);
}

.collection-content-search-input {
  width: min(360px, 100%);
}

.collection-content-search-hint {
  color: var(--text-tertiary);
  font-size: 12px;
}

.collection-breadcrumb {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: var(--space-4);
  font-size: 13.5px;
}

.breadcrumb-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: transparent;
  border: none;
  padding: 4px 8px;
  margin-left: -8px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  cursor: pointer;
  font-size: 13.5px;
  font-weight: 550;
  transition: all 0.16s ease;
}

.breadcrumb-back-btn:hover {
  color: var(--brand-primary);
  background: var(--brand-soft);
}

.breadcrumb-divider {
  color: var(--text-tertiary);
  font-size: 12px;
}

.breadcrumb-title {
  color: var(--text-primary);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 320px;
}

.collection-hero-card {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 18px 24px;
  margin-bottom: var(--space-5);
  background: linear-gradient(135deg, var(--surface) 0%, rgba(16, 185, 129, 0.025) 100%);
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.03);
}

.hero-cover-container {
  flex-shrink: 0;
  width: 84px;
  height: 84px;
  border-radius: 16px;
  overflow: hidden;
  background: linear-gradient(135deg, rgba(16, 185, 129, 0.06), rgba(16, 185, 129, 0.15));
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.05);
  border: 1px solid var(--border);
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.hero-cover {
  width: 100%;
  height: 100%;
}

.hero-cover-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 32px;
  color: #ffffff;
}

.hero-main-content {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hero-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.hero-title {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary);
  line-height: 1.3;
}

.hero-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  font-size: 11px;
  font-weight: 600;
}

.hero-tag.tag-default {
  background: rgba(16, 183, 104, 0.12);
  color: var(--brand-primary);
}

.hero-tag.tag-public {
  background: rgba(47, 128, 237, 0.12);
  color: #2f80ed;
}

.hero-tag.tag-private {
  background: rgba(245, 159, 0, 0.12);
  color: #d97706;
}

.hero-desc {
  margin: 0;
  font-size: 13.5px;
  color: var(--text-secondary);
  line-height: 1.55;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.hero-stats {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 4px;
}

.stat-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 12px;
  border-radius: var(--radius-pill);
  background: var(--background);
  border: 1px solid var(--border-light);
  font-size: 12.5px;
  color: var(--text-secondary);
}

.stat-pill i {
  color: var(--brand-primary);
  font-size: 11.5px;
}

.stat-value {
  font-weight: 650;
  color: var(--text-primary);
}

.stat-label {
  color: var(--text-tertiary);
  font-size: 12px;
}

/* Option B: 主操作突出 + 更多菜单收纳 (···) */
.hero-actions-toolbar {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  position: relative;
}

.toolbar-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 14px;
  border-radius: var(--radius-pill);
  background: var(--background);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  font-size: 13px;
  font-weight: 550;
  cursor: pointer;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02);
  transition: all 0.18s cubic-bezier(0.16, 1, 0.3, 1);
  white-space: nowrap;
}

.toolbar-btn:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--brand-primary);
  border-color: var(--brand-primary);
  transform: translateY(-1px);
}

.toolbar-btn:active:not(:disabled) {
  transform: translateY(0);
}

.toolbar-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

/* 关注按钮高亮 */
.toolbar-btn.btn-follow {
  background: linear-gradient(135deg, var(--brand-primary), #0ea05b);
  border-color: transparent;
  color: #ffffff;
  box-shadow: 0 2px 8px rgba(16, 185, 102, 0.25);
}

.toolbar-btn.btn-follow:hover:not(:disabled) {
  filter: brightness(1.06);
  color: #ffffff;
}

.toolbar-btn.btn-follow.is-active {
  background: var(--brand-soft);
  border-color: rgba(16, 183, 104, 0.3);
  color: var(--brand-primary);
  box-shadow: none;
}

/* 点赞按钮高亮 */
.toolbar-btn.btn-like.is-active {
  background: rgba(16, 183, 104, 0.12);
  border-color: rgba(16, 183, 104, 0.3);
  color: var(--brand-primary);
}

/* 更多按钮 (···) */
.toolbar-btn.btn-more {
  width: 32px;
  height: 32px;
  padding: 0;
  border-radius: 50%;
  font-size: 13px;
}

.toolbar-btn.btn-more.is-active {
  background: var(--brand-soft);
  color: var(--brand-primary);
  border-color: var(--brand-primary);
}

/* 更多菜单容器与遮罩 */
.hero-more-menu-wrap {
  position: relative;
  display: inline-flex;
}

.hero-menu-backdrop {
  position: fixed;
  inset: 0;
  z-index: 99;
  background: transparent;
}

.hero-dropdown-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 100;
  min-width: 156px;
  padding: 6px;
  background: var(--surface-elevated, var(--surface));
  border: 1px solid var(--border);
  border-radius: 12px;
  box-shadow: 0 10px 28px -4px rgba(0, 0, 0, 0.14), 0 4px 10px rgba(0, 0, 0, 0.04);
  display: flex;
  flex-direction: column;
  gap: 2px;
  transform-origin: top right;
}

.dropdown-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 36px;
  padding: 0 12px;
  border: none;
  background: transparent;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  cursor: pointer;
  text-align: left;
  transition: all 0.15s ease;
  white-space: nowrap;
}

.dropdown-menu-item:hover:not(:disabled) {
  background: var(--surface-hover);
  color: var(--brand-primary);
}

.dropdown-menu-item i {
  width: 16px;
  text-align: center;
  font-size: 13px;
  color: var(--text-tertiary);
  transition: color 0.15s ease;
}

.dropdown-menu-item:hover:not(:disabled) i {
  color: var(--brand-primary);
}

.dropdown-menu-item.is-danger {
  color: var(--danger, #ef4444);
}

.dropdown-menu-item.is-danger i {
  color: var(--danger, #ef4444);
}

.dropdown-menu-item.is-danger:hover:not(:disabled) {
  background: rgba(239, 68, 68, 0.08);
  color: var(--danger, #ef4444);
}

.dropdown-menu-item.is-danger:hover:not(:disabled) i {
  color: var(--danger, #ef4444);
}

.dropdown-menu-item:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.dropdown-menu-divider {
  height: 1px;
  background: var(--border-light, var(--border));
  margin: 4px 6px;
}

/* 菜单淡入弹出动效 */
.menu-pop-enter-active,
.menu-pop-leave-active {
  transition: opacity 0.16s cubic-bezier(0.16, 1, 0.3, 1),
              transform 0.16s cubic-bezier(0.16, 1, 0.3, 1);
}

.menu-pop-enter-from,
.menu-pop-leave-to {
  opacity: 0;
  transform: translateY(-6px) scale(0.95);
}

/* 收藏操作与卡片底部无缝衔接，清晰归属每条收藏并避免窄屏遮挡头部信息。 */
.collection-feed-item {
  position: relative;
  width: 100%;
}

.collection-feed-item :deep(.feed-card),
.collection-feed-item :deep(.rating-card) {
  margin-bottom: 0;
}

.collection-feed-item.has-quick-action :deep(.feed-card),
.collection-feed-item.has-quick-action :deep(.rating-card) {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
  border-bottom-color: var(--border-light);
}

.collection-item-quick-action {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 6px;
  padding: 6px 14px;
  border: 1px solid var(--border);
  border-top: 0;
  border-radius: 0 0 var(--radius-card, 10px) var(--radius-card, 10px);
  background: var(--surface-hover);
}

.collection-item-top-label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-inline-end: auto;
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-size: 12px;
  font-weight: 600;
}

.btn-remove-collection-item,
.btn-pin-collection-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 30px;
  padding: 0 10px;
  border: 1px solid transparent;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-default), color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default);
}

.btn-pin-collection-item.is-active {
  background: var(--brand-soft);
  color: var(--brand-primary);
  font-weight: 600;
}

.btn-pin-collection-item:hover:not(:disabled) {
  background: var(--brand-soft);
  color: var(--brand-primary);
}

.btn-remove-collection-item:hover:not(:disabled) {
  background: rgba(240, 68, 68, 0.1);
  color: var(--danger);
}

.collection-item-quick-action button:disabled { opacity: 0.55; cursor: default; }
.collection-item-quick-action button:focus-visible { outline: 2px solid var(--brand-primary); outline-offset: -2px; }
@media (hover: none), (max-width: 600px) {
  .collection-item-quick-action { padding: 6px 10px; }
  .collection-item-quick-action button { min-height: 38px; padding: 0 12px; }
}

/* 弹窗样式 */
.collection-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.form-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-label {
  font-size: var(--font-size-sub);
  font-weight: 600;
  color: var(--text-primary);
}

.required-star {
  color: var(--danger);
}

.form-input,
.form-textarea {
  padding: 9px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-control);
  background: var(--background);
  color: var(--text-primary);
  font: inherit;
  font-size: 14px;
  transition: all 0.16s ease;
}

.form-input:focus,
.form-textarea:focus {
  outline: none;
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 3px var(--brand-soft);
}

.collection-visibility-toggle {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-control);
  background: var(--background);
  border: 1px solid var(--border-light);
  cursor: pointer;
}

.collection-visibility-toggle input {
  margin-top: 3px;
  accent-color: var(--brand-primary);
  width: 16px;
  height: 16px;
}

.toggle-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.toggle-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.toggle-subtitle {
  font-size: 12px;
  color: var(--text-tertiary);
}

.cover-upload-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.cover-preview-wrapper {
  position: relative;
  width: 100%;
  max-height: 160px;
  border-radius: var(--radius-control);
  overflow: hidden;
  border: 1px solid var(--border);
}

.collection-form-cover {
  width: 100%;
  height: 160px;
  object-fit: cover;
}

.btn-remove-cover {
  position: absolute;
  top: 8px;
  right: 8px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.6);
  color: #fff;
  border: none;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  transition: background 0.15s ease;
}

.btn-remove-cover:hover {
  background: var(--danger);
}

.upload-btn-wrap {
  display: flex;
  align-items: center;
  gap: 12px;
}

.btn-upload-file {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: var(--radius-control);
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text-primary);
  font-size: 13px;
  font-weight: 550;
  cursor: pointer;
  transition: all 0.16s ease;
}

.btn-upload-file input[type='file'] {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}

.btn-upload-file:hover {
  border-color: var(--brand-primary);
  color: var(--brand-primary);
  background: var(--brand-soft);
}

.form-hint {
  color: var(--text-tertiary);
  font-size: var(--font-size-caption);
}

.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-3);
}

.login-hint {
  margin-top: var(--space-3);
  text-align: center;
}

.feed-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.pagination-footer {
  padding: 16px 0;
  text-align: center;
}

.no-more {
  color: var(--text-tertiary);
  font-size: 12px;
}

@media (max-width: 720px) {
  .collection-hero-card { display: grid; grid-template-columns: 56px minmax(0, 1fr); align-items: start; gap: 12px; padding: 16px; }
  .hero-cover-container { width: 56px; height: 56px; border-radius: 10px; }
  .hero-title { font-size: 18px; overflow-wrap: anywhere; }
  .hero-title-row { gap: 6px; }
  .hero-stats { gap: 6px; }
  .stat-pill { padding: 4px 8px; white-space: nowrap; }
  .hero-actions-toolbar { grid-column: 1 / -1; display: flex; flex-wrap: wrap; justify-content: flex-end; min-width: 0; }
  .toolbar-btn { min-height: 44px; }
  .toolbar-btn.btn-more { width: 44px; height: 44px; }
  .collection-breadcrumb { min-width: 0; }
  .breadcrumb-back-btn { flex-shrink: 0; min-height: 44px; }
  .breadcrumb-title { min-width: 0; }
  .collection-content-search { flex-wrap: wrap; }
  .collection-content-search-input { width: 100%; min-width: 0; }
}

.loading-wrapper,
.error-wrapper,
.empty-wrapper {
  padding: var(--space-10) 0;
  display: flex;
  flex-direction: column;
  align-items: center;
}

/* 收藏单多选：顶部条 + 卡片勾选遮罩 + 底部操作条 */
.collection-multi-select-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 6px 12px;
  margin-bottom: var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
}

.multi-select-toggle-all {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: none;
  background: transparent;
  color: var(--brand-primary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  min-height: 34px;
  padding: 0 6px;
  border-radius: var(--radius-control);
  transition: background-color var(--duration-fast) var(--ease-default);
}

.multi-select-toggle-all:hover:not(:disabled) {
  background: var(--brand-soft, rgba(15, 157, 88, 0.1));
}

.multi-select-toggle-all:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.multi-select-bar-count {
  font-size: 12.5px;
  color: var(--text-secondary);
}

.collection-feed-item {
  position: relative;
}

.multi-select-hitbox {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 5;
  display: flex;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 6px;
  padding: var(--space-3);
  cursor: pointer;
  border: 1.5px solid transparent;
  border-radius: var(--radius-card);
  background: transparent;
  color: var(--brand-primary);
  font-size: 12.5px;
  font-weight: 600;
  transition: background-color var(--duration-fast) var(--ease-default), border-color var(--duration-fast) var(--ease-default);
}

.multi-select-hitbox > span {
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--surface);
  border: 1px solid var(--border);
  color: var(--text-secondary);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}

.multi-select-hitbox.is-selected {
  border-color: var(--brand-primary);
  background: rgba(16, 185, 129, 0.08);
}

:global([data-theme="dark"] .multi-select-hitbox.is-selected) {
  background: rgba(16, 185, 129, 0.14);
}

.multi-select-hitbox.is-selected > span {
  background: var(--brand-primary);
  border-color: var(--brand-primary);
  color: #fff;
}

.multi-select-checkbox {
  font-size: 20px;
  line-height: 1;
  background: var(--surface);
  border-radius: 4px;
  padding: 1px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
}

.collection-multi-select-actionbar {
  position: sticky;
  bottom: 12px;
  z-index: 10;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 14px;
  margin-top: var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-card);
  background: var(--surface);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.14);
}

.multi-select-selected-count {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
  margin-right: auto;
  white-space: nowrap;
}

.btn-batch-remove,
.btn-batch-cancel {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: none;
  border-radius: var(--radius-control);
  padding: 0 12px;
  height: 32px;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: opacity var(--duration-fast) var(--ease-default), background-color var(--duration-fast) var(--ease-default);
}

.btn-batch-remove {
  background: var(--danger, #e5484d);
  color: #fff;
}

.btn-batch-remove:hover:not(:disabled) {
  opacity: 0.9;
}

.btn-batch-cancel {
  background: var(--background-secondary);
  color: var(--text-primary);
  border: 1px solid var(--border);
}

.btn-batch-cancel:hover:not(:disabled) {
  background: var(--surface-hover);
}

.btn-batch-remove:disabled,
.btn-batch-cancel:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
