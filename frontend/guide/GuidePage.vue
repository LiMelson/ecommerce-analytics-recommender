<script setup>
import { ArrowLeft, ChartNoAxesCombined } from '@lucide/vue';
import MarkdownIt from 'markdown-it';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import source from './使用教程.md?raw';

const workspace = import.meta.env.BASE_URL;
const files = import.meta.glob(['./images/*.jpg', './examples/*.csv'], {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
});
const sampleNames = {
  './examples/behavior-demo.csv': '合成演示行为.csv',
  './examples/catalog-demo.csv': '合成商品目录.csv',
};
const imageSizes = {
  './images/register.jpg': [434, 796],
  './images/import.jpg': [748, 741],
  './images/dashboard.jpg': [1006, 987],
  './images/recommendation.jpg': [1006, 839],
};

const markdown = new MarkdownIt({ html: false });
const tokens = markdown.parse(source, {});
const sections = [];

for (const [index, token] of tokens.entries()) {
  if (token.type === 'heading_open' && token.tag === 'h2') {
    const title = tokens[index + 1].content;
    const id = title.replace(/[^\p{L}\p{N}]+/gu, '-');
    token.attrSet('id', id);
    sections.push({ title, id });
  }
  for (const child of token.children || []) {
    if (child.type === 'image') {
      const path = child.attrGet('src');
      if (Object.hasOwn(files, path)) child.attrSet('src', files[path]);
      if (Object.hasOwn(imageSizes, path)) {
        const [width, height] = imageSizes[path];
        child.attrSet('width', String(width));
        child.attrSet('height', String(height));
      }
      child.attrSet('loading', 'lazy');
      child.attrSet('decoding', 'async');
    }
    if (child.type === 'link_open') {
      const path = child.attrGet('href');
      if (!Object.hasOwn(files, path)) continue;
      child.attrSet('href', files[path]);
      if (Object.hasOwn(sampleNames, path)) child.attrSet('download', sampleNames[path]);
      else {
        child.attrSet('target', '_blank');
        child.attrSet('rel', 'noopener');
      }
    }
  }
}

const content = markdown.renderer.render(tokens, markdown.options, {});

const article = ref(null);
const tocScroll = ref(null);
const tocTrack = ref(null);
const activeIndex = ref(0);
const progress = ref(0);
const frameStyle = ref(null);
let headings, chapterLinks, resizeObserver;
let readingLine = 0;
let scrollFrame = 0;

function followActiveChapter() {
  const link = chapterLinks[activeIndex.value];
  if (!link) return;
  const bounds = link.getBoundingClientRect();
  const track = tocTrack.value.getBoundingClientRect();
  const x = bounds.left - track.left;
  const y = bounds.top - track.top;
  frameStyle.value = {
    transform: `translate(${x}px, ${y}px)`,
    width: `${bounds.width}px`,
    height: `${bounds.height}px`,
  };

  const scroller = tocScroll.value;
  const { scrollLeft, clientWidth } = scroller;
  if (x < scrollLeft || x + bounds.width > scrollLeft + clientWidth + 1) {
    scroller.scrollTo({
      left: x - (clientWidth - bounds.width) / 2,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  }
}

function readScrollPosition() {
  scrollFrame = 0;
  const { scrollHeight, clientHeight, scrollTop } = document.scrollingElement;
  const distance = scrollHeight - clientHeight;
  const atEnd = distance > 0 && scrollTop >= distance - 1;
  progress.value = atEnd || distance <= 0 ? 100 : Math.floor(Math.max(0, scrollTop) / distance * 100);
  activeIndex.value = atEnd
    ? headings.length - 1
    : Math.max(0, headings.findLastIndex((heading) => heading.getBoundingClientRect().top <= readingLine));
}

function scheduleRead() {
  if (!scrollFrame) scrollFrame = requestAnimationFrame(readScrollPosition);
}

function refreshLayout() {
  readingLine = Number.parseFloat(getComputedStyle(article.value).scrollMarginTop) + 4;
  followActiveChapter();
  scheduleRead();
}

watch(activeIndex, followActiveChapter, { flush: 'post' });

onMounted(() => {
  headings = [...article.value.querySelectorAll('h2[id]')];
  chapterLinks = [...tocTrack.value.querySelectorAll('a')];
  resizeObserver = new ResizeObserver(refreshLayout);
  resizeObserver.observe(article.value);
  resizeObserver.observe(tocScroll.value);
  window.addEventListener('scroll', scheduleRead, { passive: true });
  window.addEventListener('resize', refreshLayout);
  refreshLayout();
});

onBeforeUnmount(() => {
  window.removeEventListener('scroll', scheduleRead);
  window.removeEventListener('resize', refreshLayout);
  resizeObserver?.disconnect();
  cancelAnimationFrame(scrollFrame);
});
</script>

<template>
  <a class="skip-link" href="#guide-content">跳到教程正文</a>
  <header class="guide-header">
    <div class="guide-header-inner">
      <a :href="workspace" class="guide-brand">
        <span class="guide-mark"><ChartNoAxesCombined :size="20" aria-hidden="true" /></span>
        <span>电商行为分析与推荐</span>
      </a>
      <a :href="workspace" class="guide-return"><ArrowLeft :size="16" aria-hidden="true" />返回工作台</a>
    </div>
  </header>
  <main class="guide-layout">
    <aside class="guide-sidebar">
      <nav aria-label="教程目录">
        <div class="guide-toc-heading">
          <h2>目录</h2>
          <span aria-hidden="true">已阅读 {{ progress }}%</span>
        </div>
        <progress class="guide-reading-progress" aria-label="阅读进度" :value="progress" max="100"></progress>
        <div ref="tocScroll" class="guide-toc-scroll">
          <div ref="tocTrack" class="guide-toc-track">
            <span v-if="frameStyle" class="guide-toc-frame" :style="frameStyle" aria-hidden="true"></span>
            <ul>
              <li v-for="(section, index) in sections" :key="section.id">
                <a :href="`#${section.id}`" :aria-current="index === activeIndex ? 'location' : undefined">{{ section.title }}</a>
              </li>
            </ul>
          </div>
        </div>
      </nav>
    </aside>
    <article id="guide-content" ref="article" class="guide-article" tabindex="-1" v-html="content"></article>
  </main>
</template>
