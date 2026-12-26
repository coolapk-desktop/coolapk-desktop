import { readFileSync, writeFileSync, mkdtempSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse, compileStyle } from '@vue/compiler-sfc';
import postcss from 'postcss';

// 真实浏览器验证话题页右下角发布加号按钮在 Android 安全区（虚拟导航键）与阅读收起下的几何定位。
const browser = process.env.LAYOUT_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
if (!existsSync(browser)) throw new Error('请通过 LAYOUT_BROWSER 指定 Chromium 浏览器路径');

const artifacts = mkdtempSync(join(tmpdir(), 'coolapk-topic-fab-'));
const baseCss = ['tokens.css', 'themes.css', 'reset.css']
  .map(file => readFileSync(`src/styles/${file}`, 'utf8'))
  .join('\n');

function compileVueStyles(filePath, id) {
  const { descriptor } = parse(readFileSync(filePath, 'utf8'));
  return descriptor.styles
    .map(style => compileStyle({ source: style.content, filename: filePath, id, scoped: style.scoped }).code)
    .join('\n');
}

const css = [
  baseCss,
  compileVueStyles('src/components/layout/AppShell.vue', 'data-v-shell'),
  compileVueStyles('src/components/layout/MobileTopBar.vue', 'data-v-topbar'),
  compileVueStyles('src/pages/TopicsHubPage.vue', 'data-v-hub'),
  compileVueStyles('src/pages/TopicPage.vue', 'data-v-topic'),
].join('\n');

// 模拟旧版 Android WebView 不支持 max() 的场景。
const legacyStyles = postcss.parse(css);
legacyStyles.walkAtRules('supports', rule => { if (/\bmax\(/.test(rule.params)) rule.remove(); });
legacyStyles.walkDecls(declaration => { if (!declaration.prop.startsWith('--') && /\bmax\(/.test(declaration.value)) declaration.remove(); });

// 覆盖 Android 竖屏虚拟导航栏（含 vivo 2376x1080 @ 3x -> 360x792）、旧内核、横屏右侧导航栏与无安全区场景。
const cases = [
  { name: 'android-portrait-nav-bar', width: 360, height: 792, top: 36, right: 0, bottom: 48, left: 0, android: true, legacy: false },
  { name: 'android-portrait-nav-bar-legacy', width: 360, height: 792, top: 36, right: 0, bottom: 48, left: 0, android: true, legacy: true },
  { name: 'android-landscape-right-nav', width: 792, height: 360, top: 0, right: 48, bottom: 0, left: 28, android: true, legacy: false },
  { name: 'desktop-narrow-no-inset', width: 390, height: 700, top: 0, right: 0, bottom: 0, left: 0, android: false, legacy: false },
];

const scopeTags = (html, attr) => html.replace(/<([a-zA-Z][\w-]*)(?=[\s>])/g, `<$1 ${attr}`);

const frames = cases.map(scenario => {
  const safeAreaRule = scenario.android
    ? `:root { --android-safe-area-top: ${scenario.top}px; --android-safe-area-right: ${scenario.right}px; --android-safe-area-bottom: ${scenario.bottom}px; --android-safe-area-left: ${scenario.left}px; }`
    : '';
  const standaloneTopicHtml = scopeTags(
    `<div class="page-container has-topic-publish">
      <div class="topic-official-hero"><div class="topic-header-card">三星键盘</div></div>
      <div class="feed-list"><article class="feed-card" style="height:960px">动态列表</article><div class="pagination-footer"><div class="no-more">没有更多动态了</div></div></div>
      <button class="topic-publish-fab" type="button" aria-label="发布">+</button>
    </div>`,
    'data-v-topic'
  );
  const embeddedTopicHtml = scopeTags(
    `<div class="topics-page"><div class="topics-split-layout columns-1"><main class="split-center-main has-topic-top-nav"><nav class="single-column-top-nav">三星键盘</nav>${scopeTags(
      `<div class="page-container is-embedded has-topic-publish">
        <div class="feed-list"><article class="feed-card" style="height:960px">嵌入动态列表</article></div>
        <button class="topic-publish-fab" type="button" aria-label="发布">+</button>
      </div>`,
      'data-v-topic'
    )}</main></div></div>`,
    'data-v-hub'
  );
  const shellHtml = scopeTags(
    `<div class="app-shell${scenario.android ? ' is-android' : ''} has-topic-navigation">
      <div class="mobile-reading-topbar"><div class="mobile-reading-topbar-content"><div class="mobile-reading-topbar-stack">${scopeTags('<header class="mobile-top-bar">话题详情</header>', 'data-v-topbar')}</div></div></div>
      <div class="app-body"><div class="app-content-column"><main class="app-main-content"><div class="app-page-content">${standaloneTopicHtml}</div></main></div></div>
    </div>`,
    'data-v-shell'
  );

  const html = `<!doctype html><html><head><style>${scenario.legacy ? legacyStyles.toString() : css}
    html,body,#app{width:100%;height:100%;margin:0;padding:0;}
    #app{transform-origin:top left;transform:scale(1);}
    ${safeAreaRule}
    </style></head><body><div id="app">${shellHtml}</div>
    <script>(async()=>{
      const scenario = ${JSON.stringify(scenario)};
      const embeddedMarkup = ${JSON.stringify(embeddedTopicHtml)};
      const settle = () => new Promise(resolve => { void document.body.offsetHeight; setTimeout(() => { document.getAnimations().forEach(a => a.finish()); resolve(); }, 260); });
      const measureFab = () => {
        const rect = document.querySelector('.topic-publish-fab').getBoundingClientRect();
        return {
          top: Math.round(rect.top * 10) / 10,
          right: Math.round(rect.right * 10) / 10,
          bottom: Math.round(rect.bottom * 10) / 10,
          left: Math.round(rect.left * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        };
      };
      await settle();
      const standalone = measureFab();
      const page = document.querySelector('.page-container');
      page.scrollTop = page.scrollHeight;
      const lastFooter = document.querySelector('.pagination-footer').getBoundingClientRect();
      const pagePaddingBottom = parseFloat(getComputedStyle(page).paddingBottom);
      const navTop = innerHeight - scenario.bottom;
      const navLeft = innerWidth - scenario.right;
      const overlapBottomPx = Math.max(0, Math.round((standalone.bottom - navTop) * 10) / 10);
      const overlapRightPx = Math.max(0, Math.round((standalone.right - navLeft) * 10) / 10);

      // 切换为话题聚合页内嵌模式并验证正常位置与阅读隐藏位移。
      const shell = document.querySelector('.app-shell');
      shell.classList.remove('has-topic-navigation');
      shell.classList.add('has-topic-hub-detail', 'has-page-toolbar');
      document.querySelector('.app-page-content').innerHTML = embeddedMarkup;
      await settle();
      const embedded = measureFab();
      const splitMain = document.querySelector('.split-center-main');
      splitMain.classList.add('topic-reading-hidden');
      await settle();
      const embeddedHidden = measureFab();

      const checks = {
        aboveBottomNavBar: standalone.bottom <= navTop - 16 + 0.5,
        exactBottomGap: Math.abs((navTop - standalone.bottom) - 16) <= 0.5,
        clearOfRightNavBar: standalone.right <= navLeft - 16 + 0.5,
        exactRightGap: Math.abs((navLeft - standalone.right) - 16) <= 0.5,
        scrollBottomClearsFab: lastFooter.bottom <= standalone.top + 0.5,
        noDoubleSafePadding: Math.abs(pagePaddingBottom - 76) <= 0.5,
        embeddedAboveBottomNavBar: embedded.bottom <= navTop - 16 + 0.5,
        embeddedExactBottomGap: Math.abs((navTop - embedded.bottom) - 16) <= 0.5,
        embeddedHiddenBelowViewport: embeddedHidden.top >= innerHeight - 0.5,
      };
      parent.postMessage({ name: scenario.name, scenario, checks, metrics: { innerWidth, innerHeight, navTop, navLeft, overlapBottomPx, overlapRightPx, pagePaddingBottom, standalone, embedded, embeddedHidden } }, '*');
    })();</script></body></html>`;

  return `<iframe style="width:${scenario.width}px;height:${scenario.height}px;border:0" srcdoc="${html.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></iframe>`;
});

const fixture = join(artifacts, 'topic-fab.html');
writeFileSync(
  fixture,
  `<!doctype html><html><body><script>const results=[];addEventListener('message',event=>{results.push(event.data);document.body.dataset.results=encodeURIComponent(JSON.stringify(results));});</script>${frames.join('')}</body></html>`,
);

const result = spawnSync(
  browser,
  ['--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${join(artifacts, 'profile')}`, '--window-size=1600,1200', '--virtual-time-budget=4000', '--dump-dom', pathToFileURL(fixture).href],
  { windowsHide: true, encoding: 'utf8', timeout: 25000, maxBuffer: 10 * 1024 * 1024 },
);
if (result.error) throw result.error;
const encoded = result.stdout.match(/data-results="([^"]+)"/)?.[1];
if (!encoded) throw new Error(`浏览器未返回结果：${result.stderr.slice(-500)}`);
const results = JSON.parse(decodeURIComponent(encoded));
console.log(JSON.stringify({ results, artifacts }, null, 2));
if (results.length !== cases.length || results.some(({ checks }) => Object.values(checks).some(v => !v))) {
  throw new Error('话题发布按钮安全区布局验证失败');
}
