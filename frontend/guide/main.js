import { createApp } from 'vue';
import GuidePage from './GuidePage.vue';
import './guide.css';

createApp(GuidePage).mount('#guide-app');

if (location.hash) {
  requestAnimationFrame(() => {
    const heading = [...document.querySelectorAll('[id]')].find(
      (element) => `#${encodeURIComponent(element.id)}` === location.hash,
    );
    heading?.scrollIntoView();
  });
}
