<script setup>
import { nextTick, ref } from 'vue';
import AppIcon from './AppIcon.vue';
import { guideHref } from '../navigation.js';
import { productName } from '../brand.js';

defineProps({ busy: Boolean, ready: Boolean, error: String });
const emit = defineEmits(['authenticate', 'clear-error']);
const registering = ref(false);
const username = ref('');
const usernameField = ref(null);
const name = ref('');
const password = ref('');
const confirmation = ref('');
const revealed = ref(false);
const validation = ref('');

async function switchMode() {
  registering.value = !registering.value;
  username.value = '';
  name.value = '';
  password.value = '';
  confirmation.value = '';
  revealed.value = false;
  validation.value = '';
  emit('clear-error');
  await nextTick();
  usernameField.value?.focus();
}

function submit() {
  validation.value = '';
  emit('clear-error');
  if (registering.value && !name.value.trim()) {
    validation.value = '请输入显示名称。';
    return;
  }
  if (registering.value && password.value !== confirmation.value) {
    validation.value = '两次输入的密码不一致。';
    return;
  }
  revealed.value = false;
  const body = { username: username.value.trim(), password: password.value };
  if (registering.value) body.name = name.value.trim();
  emit('authenticate', registering.value ? 'register' : 'login', body);
}
</script>

<template>
  <main class="signin-view">
    <div class="signin-motif" aria-hidden="true">
      <div class="signin-orbit"></div>
      <div class="signin-columns"><i></i><i></i><i></i><i></i><i></i></div>
    </div>
    <section class="signin-overview" aria-label="工作台功能">
      <p class="signin-overview-name">{{ productName }}</p>
      <p class="signin-overview-lead">从行为记录，看到用户偏好</p>
      <ul>
        <li><AppIcon name="Upload" /><span>导入浏览、收藏、加购和购买记录</span></li>
        <li><AppIcon name="ChartNoAxesCombined" /><span>查看活跃时段、转化和用户画像</span></li>
        <li><AppIcon name="Sparkles" /><span>生成推荐，查看依据与模型版本</span></li>
      </ul>
    </section>
    <section class="signin-card" aria-labelledby="signin-title">
      <div class="signin-brand">
        <span><AppIcon name="ChartNoAxesCombined" :size="21" /></span>
        {{ productName }}
      </div>
      <h1 id="signin-title">{{ registering ? '注册新账号' : '登录分析工作台' }}</h1>
      <p class="signin-description">{{ registering ? '注册后即可导入自己的数据，查看分析和推荐。' : '登录后可管理数据集、查看分析与推荐。' }}</p>
      <form :aria-busy="busy" @submit.prevent="submit">
        <div class="signin-field">
          <label for="login-username">账号</label>
          <input
            id="login-username"
            ref="usernameField"
            v-model="username"
            autocomplete="username"
            placeholder="请输入账号"
            maxlength="30"
            :pattern="registering ? '[a-z][a-z0-9_\\x2d]{2,29}' : undefined"
            :aria-describedby="registering ? 'register-username-hint' : undefined"
            autocapitalize="none"
            :spellcheck="false"
            required
            :disabled="busy || !ready"
          />
          <small v-if="registering" id="register-username-hint">以小写字母开头，共 3–30 位，可用小写字母、数字、下划线和短横线。</small>
        </div>
        <label v-if="registering" class="signin-field" for="register-name">显示名称
          <input id="register-name" v-model="name" autocomplete="nickname" maxlength="40" required :disabled="busy || !ready" />
        </label>
        <div class="signin-field">
          <label for="login-password">密码</label>
          <div class="signin-secret">
            <input
              id="login-password"
              v-model="password"
              :type="revealed ? 'text' : 'password'"
              :autocomplete="registering ? 'new-password' : 'current-password'"
              :minlength="registering ? 10 : undefined"
              :aria-describedby="registering ? 'register-password-hint' : undefined"
              maxlength="128"
              required
              :disabled="busy || !ready"
            />
            <button
              type="button"
              :aria-label="revealed ? '隐藏密码' : '显示密码'"
              aria-controls="login-password"
              :disabled="busy || !ready"
              @click="revealed = !revealed"
            >{{ revealed ? '隐藏' : '显示' }}</button>
          </div>
          <small v-if="registering" id="register-password-hint">至少 10 个字符。</small>
        </div>
        <label v-if="registering" class="signin-field" for="register-confirmation">确认密码
          <input id="register-confirmation" v-model="confirmation" type="password" autocomplete="new-password" maxlength="128" required :disabled="busy || !ready" />
        </label>
        <p v-if="validation || error" class="error-message" role="alert">{{ validation || error }}</p>
        <button type="submit" class="signin-submit" :disabled="busy || !ready">
          <template v-if="!ready">正在连接…</template>
          <template v-else-if="busy">{{ registering ? '正在注册…' : '正在登录…' }}</template>
          <template v-else>{{ registering ? '注册并登录' : '登录工作台' }}</template>
        </button>
      </form>
      <p class="signin-switch">
        <span>{{ registering ? '已经有账号？' : '首次使用？' }}</span>
        <button type="button" :disabled="busy || !ready" @click="switchMode">{{ registering ? '返回登录' : '注册新账号' }}</button>
      </p>
      <div class="signin-support">
        <a class="signin-guide" :href="guideHref">
          <AppIcon name="CircleHelp" :size="17" />使用教程
          <AppIcon name="ArrowUpRight" :size="14" />
        </a>
        <details v-if="!registering" class="signin-help">
          <summary>首次登录帮助</summary>
          <p>首次部署时，可在本机 <code>backend/instance/first-admin.txt</code> 查找初始管理员凭据。</p>
        </details>
      </div>
    </section>
  </main>
</template>

<style scoped>
.signin-view {
  --signin-accent: #147476;
  --signin-ink: #173342;
  --signin-muted: #48616e;
  display: grid;
  place-items: center;
  position: relative;
  isolation: isolate;
  min-height: 100svh;
  padding: clamp(20px, 5vw, 56px);
  background: radial-gradient(ellipse at 45% 35%, #f7fafb 10%, #edf3f6 70%, #e6eef3);
  color: var(--signin-ink);
}

.signin-motif {
  position: absolute;
  z-index: -1;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.signin-orbit {
  position: absolute;
  top: -96px;
  right: -48px;
  width: clamp(220px, 34vw, 480px);
  aspect-ratio: 1;
  border: 1px solid #6e9ea057;
  border-radius: 50%;
  background: repeating-radial-gradient(circle, transparent 0 24px, #90b4bd2b 25px 26px);
}

.signin-orbit::before {
  content: '';
  position: absolute;
  inset: 23%;
  border: 20px solid #2b7f8629;
  border-radius: 50%;
}

.signin-orbit::after {
  content: '';
  position: absolute;
  top: 54%;
  left: 22%;
  width: 16px;
  aspect-ratio: 1;
  border: 3px solid #edf3f6;
  border-radius: 50%;
  background: #bd955c;
}

.signin-columns {
  position: absolute;
  left: max(20px, 8vw);
  bottom: max(20px, 8vh);
  display: flex;
  align-items: end;
  gap: clamp(8px, 1.55vw, 22px);
  width: clamp(160px, 27vw, 350px);
  height: clamp(110px, 22vw, 230px);
  padding: 0 clamp(15px, 3vw, 40px) clamp(16px, 2vw, 28px);
  border: 1px solid #8faeb535;
  border-radius: 24px;
  background: repeating-linear-gradient(to top, transparent 0 27px, #6d9ca225 28px 29px);
}

.signin-columns i {
  flex: 1;
  height: 27%;
  border-radius: 6px 6px 1px 1px;
  background: linear-gradient(180deg, #74a8ad82, #74a8ad2b);
}

.signin-columns i:nth-child(2) { height: 46%; }
.signin-columns i:nth-child(3) { height: 36%; }
.signin-columns i:nth-child(4) { height: 72%; }
.signin-columns i:nth-child(5) {
  height: 85%;
  background: linear-gradient(180deg, #bc975e85, #bc975e20);
}

.signin-card {
  width: min(100%, 434px);
  padding: clamp(24px, 5vw, 40px);
  border: 1px solid #d6e4e9;
  border-radius: 18px;
  background: #fff;
  box-shadow: 0 20px 56px #17334217, 0 2px 6px #17334208;
}

.signin-brand {
  display: flex;
  align-items: center;
  gap: 9px;
  color: #285365;
  font-size: 14px;
  font-weight: 650;
}

.signin-brand > span {
  display: grid;
  place-items: center;
  width: 37px;
  height: 37px;
  border: 1px solid #cce3e5;
  border-radius: 9px;
  background: #eaf6f5;
  color: var(--signin-accent);
}

.signin-card h1 {
  margin: 23px 0 8px;
  font-size: clamp(23px, 4vw, 28px);
  line-height: 1.25;
  letter-spacing: -.035em;
}

.signin-description {
  margin: 0;
  color: var(--signin-muted);
  font-size: 14px;
  line-height: 1.65;
}

.signin-card form { display: grid; gap: 15px; margin-top: 25px; }
.signin-field { display: grid; gap: 6px; font-size: 14px; font-weight: 600; }
.signin-field small { color: var(--signin-muted); font-size: 12px; font-weight: 400; line-height: 1.45; }
.signin-field input {
  width: 100%;
  min-height: 44px;
  padding-inline: 12px;
  border: 1px solid #c7d9e0;
  border-radius: 8px;
  color: var(--signin-ink);
  font-size: 16px;
  font-weight: 400;
}
.signin-field input:focus-visible { border-color: var(--signin-accent); }
.signin-secret { position: relative; }
.signin-secret input { padding-right: 59px; }
.signin-secret button {
  position: absolute;
  top: 2px;
  right: 2px;
  bottom: 2px;
  min-width: 48px;
  border: 0;
  border-radius: 5px;
  background: #fff;
  color: var(--signin-accent);
  font-size: 14px;
}

.signin-secret button:hover:not(:disabled) { background: #eef7f7; }
.signin-card :is(button, input, summary):focus-visible { outline-color: #31878c; }
.signin-submit {
  min-height: 45px;
  margin-top: 2px;
  border: 1px solid var(--signin-accent);
  border-radius: 8px;
  background: var(--signin-accent);
  color: #fff;
  font-size: 15px;
  font-weight: 650;
}

.signin-submit:hover:not(:disabled) { background: #115d61; }
.signin-card .error-message { margin: 0; font-size: 13px; }
.signin-switch { display: flex; justify-content: center; align-items: center; gap: 3px; margin: 14px 0 0; color: var(--signin-muted); font-size: 14px; }
.signin-switch button { min-height: 36px; padding: 3px 8px; border: 0; border-radius: 6px; background: transparent; color: var(--signin-accent); font-weight: 650; }
.signin-switch button:hover:not(:disabled) { background: #eef7f7; }
.signin-support {
  margin-top: 12px;
  padding-top: 14px;
  border-top: 1px solid #e4edf0;
  color: var(--signin-muted);
  font-size: 13px;
  line-height: 1.65;
}
.signin-guide {
  display: inline-flex;
  min-height: 34px;
  align-items: center;
  gap: 6px;
  color: #125e62;
  font-size: 14px;
  font-weight: 650;
  text-decoration: none;
}
.signin-guide:hover { text-decoration: underline; }
.signin-guide:focus-visible { outline: 2px solid var(--signin-accent); outline-offset: 3px; }
.signin-help { margin-top: 5px; }
.signin-help summary { width: fit-content; cursor: pointer; color: #315b68; }
.signin-help p { margin: 8px 0 0; overflow-wrap: anywhere; }
.signin-overview { display: none; }
@media (min-width: 1200px) {
  .signin-view { grid-template-columns: minmax(320px, 515px) minmax(360px, 435px); justify-content: center; column-gap: clamp(40px, 7vw, 135px); }
  .signin-overview { display: block; position: relative; padding: 22px 0; }
  .signin-overview-name { color: var(--primary-dark); font-size: 15px; font-weight: 700; margin: 0 0 18px; }
  .signin-overview-lead { font-size: clamp(36px, 3.4vw, 62px); line-height: 1.17; letter-spacing: -.025em; margin: 0 0 26px; max-width: 9em; font-weight: 740; }
  .signin-overview ul { display: grid; gap: 16px; list-style: none; padding: 0; margin: 0; color: var(--signin-muted); }
  .signin-overview li { display: flex; align-items: center; gap: 12px; }
  .signin-overview li svg { color: var(--primary-dark); flex: none; }
}

@media (max-width: 580px) {
  .signin-orbit { top: -94px; right: -82px; }
  .signin-columns { left: -44px; bottom: 16px; opacity: .65; }
  .signin-card h1 { margin-top: 18px; }
  .signin-card form { margin-top: 20px; }
}
</style>
