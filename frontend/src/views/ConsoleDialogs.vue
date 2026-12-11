<script setup>
import DataTable from '../components/DataTable.vue';
import { computed } from 'vue';
import AppIcon from '../components/AppIcon.vue';
import AppChart from '../components/LazyChart.js';
import ListStatus from '../components/ListStatus.vue';
import { behaviorLabels, formatModelScore, number, dateTime, labelCategory } from '../data/behavior.js';
import { interestOption } from '../data/charts.js';
import ToastMessage from '../components/ToastMessage.vue';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import { useWorkspace } from '../workspaceContext.js';

const {
  loading,
  busy,
  can,
  run,
  personal,
  current,
  toast,
  dismissToast,
  activeDataset,
  recUser,
  dialog,
  modalElement,
  dialogUser,
  dialogLoading,
  dialogError,
  confirming,
  dismissDialog,
  confirmDialog,
  importPreview,
  importFields,
  importMapping,
  importMapReady,
  importMappingValid,
  importInspecting,
  importSettings,
  importSkipInvalid,
  importLimits,
  importLimitsValid,
  importError,
  importName,
  importInput,
  pasteCSV,
  catalogFile,
  catalogError,
  accounts,
  accountError,
  invalidAccountFields,
  accountForm,
  passwordForm,
  closeDialog,
  loadDialogUser,
  recommendForUser,
  checkText,
  readFile,
  applyImport,
  applyCatalog,
  downloadTemplate,
  saveAccount,
  savePassword,
  behaviorText,
  serverFiles,
  serverForm,
  inspectServerSource,
  resetImportPreview,
  applyServerImport,
} = useWorkspace();

const profileChart = computed(() => interestOption(dialogUser.value, activeDataset.value?.is_demo));
const errorAttrs = (field) => invalidAccountFields.value.includes(field)
  ? { 'aria-invalid': 'true', 'aria-describedby': 'modal-form-error' } : {};
const mappedColumns = computed(() => Object.values(importMapping).filter(Boolean));
function mappingError(field) {
  const column = importMapping[field.key];
  if (!column && field.required) return '请选择源列。';
  if (column && mappedColumns.value.filter((mapped) => mapped === column).length > 1)
    return '该源列已映射到多个字段。';
  return '';
}
function dismissBackdrop() {
  if (['import', 'server-import'].includes(dialog.value?.kind) &&
      (importPreview.value || importInspecting.value || pasteCSV.value.trim() || serverForm.relative_path.trim())) return;
  dismissDialog();
}
const categoryLabel = (id) => labelCategory(id, activeDataset.value?.is_demo);
function safeProductImage(url) {
  return typeof url === 'string' && /^https:\/\//i.test(url) ? url : '';
}

function productSource(item) {
  if (/补位/.test(item.reason)) return ['热门补位', 'warning'];
  if (/热门|热度/.test(item.reason)) return ['热门商品', 'warning'];
  return ['个性化推荐', 'progress'];
}

const recommendationReasonLabels = new Map([
  ['依据训练期二值交互的商品余弦相似度推荐', '与用户互动过的商品相似'],
  ['依据购买正反馈训练的BPR用户商品向量内积推荐', '根据购买行为推断用户偏好'],
  ['依据训练期商品购买事件次数推荐', '在样本中购买次数较多'],
]);
</script>

<template>
  <Teleport to="body"
    ><div v-if="dialog" class="modal-backdrop" @click.self="dismissBackdrop">
      <section
        ref="modalElement"
        class="modal"
        :class="{
          'wide-modal': dialog.kind === 'user' || dialog.kind === 'import',
        }"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
      >
        <header class="modal-heading">
          <div>
            <span class="eyebrow">{{
              dialog.kind === 'user' ? 'USER PORTRAIT' : '工作台'
            }}</span>
            <h2 id="modal-title" tabindex="-1">{{ dialog.title }}</h2>
          </div>
          <button
            class="icon-button"
            aria-label="关闭弹窗"
            :disabled="confirming"
            @click="dismissDialog"
          >
            <AppIcon name="X" :size="19" />
          </button>
        </header>
        <div v-if="dialog.kind === 'user'" class="modal-body">
          <template v-if="dialogUser"
            ><div class="user-profile-header">
              <span class="avatar"
                ><AppIcon name="UserRound" :size="25"
              /></span>
              <div>
                <h2>用户 {{ dialogUser.user }}</h2>
                <span class="muted small"
                  >{{ dialogUser.total }} 条行为 ·
                  {{ dialogUser.itemCount }} 件商品</span
                >
              </div>
              <span class="badge teal">{{ dialogUser.segment }}</span>
            </div>
            <div class="profile-behaviors">
              <div v-for="(label, type) in behaviorLabels" :key="type">
                <span>{{ label }}</span
                ><strong>{{ dialogUser.counts[type] }}</strong>
              </div>
            </div>
            <div class="profile-columns">
              <section>
                <h3>兴趣类目分布</h3>
                <AppChart
                  :option="profileChart"
                  :height="245"
                  label="当前用户的类目兴趣分布"
                />
                <details v-if="dialogUser.cats?.length" class="chart-data">
                  <summary>查看兴趣数据</summary>
                  <DataTable caption="用户兴趣类目分布">
                    <thead><tr><th scope="col">类目 / ID</th><th scope="col">事件数</th></tr></thead>
                    <tbody><tr v-for="[id, count] in dialogUser.cats.slice(0, 5)" :key="id"><th scope="row" :title="id">{{ categoryLabel(id) }}</th><td>{{ number(count) }}</td></tr></tbody>
                  </DataTable>
                </details>
              </section>
              <section>
                <h3>最近行为</h3>
                <div class="timeline">
                  <div
                    v-for="event in dialogUser.rows
                      .slice()
                      .sort((a, b) => b.t - a.t)
                      .slice(0, 5)"
                    :key="event.id"
                    class="timeline-row"
                  >
                    <span class="timeline-dot"></span>
                    <div>
                      <strong
                        >商品 {{ event.item
                        }}<span class="badge" :class="event.type">{{
                          behaviorText(event.type)
                        }}</span></strong
                      ><small>{{ dateTime(event.t) }}</small>
                    </div>
                  </div>
                </div>
              </section>
            </div>
            <p class="section-note">
              类目分布按用户行为事件次数汇总；图中展示前 5 类，分母为前 20
              类事件总数。此处是描述性统计，不是推荐模型结果。
            </p></template
          >
          <ListStatus v-else :loading="dialogLoading" :error="dialogError" empty="该用户暂无历史行为。" @retry="loadDialogUser" />
        </div>
        <ConfirmDialog v-else-if="dialog.kind === 'confirm'" :message="dialog.message" :error="dialogError" />
        <div v-else-if="dialog.kind === 'recommendation'" class="modal-body">
          <div class="item-detail-title">
            <span class="rank-badge">TOP {{ dialog.item.rank }}</span>
            <h2>{{ dialog.item.item_name || `商品 ${dialog.item.id}` }}</h2>
            <p>
              商品 ID {{ dialog.item.id }}
              <template v-if="dialog.item.category"> · {{ categoryLabel(dialog.item.category) }}</template>
            </p>
          </div>
          <div class="description-grid">
            <span>目标用户</span><strong>{{ recUser }}</strong
            ><span>模型分数（原值 × 100）</span
            ><strong>{{ formatModelScore(dialog.item.score) }}</strong
            ><span>推荐说明</span><strong>{{ dialog.item.reason }}</strong
            ><span>候选过滤</span><strong>由算法服务按固定配置执行</strong>
          </div>
          <div class="info-strip">
            <AppIcon name="Info" :size="16" /><span
              >个性化分数来自商品相似度，热门分数来自购买次数。请以推荐排名为准。</span
            >
          </div>
        </div>
        <div v-else-if="dialog.kind === 'catalog'" class="modal-body">
          <p class="section-note">
            将 CSV 商品目录关联到 <strong>{{ dialog.dataset.name }}</strong>，推荐卡片将按商品 ID 显示对应的名称和图片。
          </p>
          <label class="form-field">
            商品目录 CSV
            <input type="file" accept=".csv" :disabled="busy" @change="catalogFile = $event.target.files?.[0] || null" />
          </label>
          <div class="info-strip catalog-format">
            <span><strong>必填列</strong> <code>item_id,name</code></span>
            <span><strong>可选列</strong> <code>image_url,available</code></span>
            <small>图片使用 HTTPS URL；可售状态填 true 或 false。上传后会替换当前数据集已有目录。</small>
          </div>
          <p v-if="catalogError" class="error-message" role="alert">{{ catalogError }}</p>
        </div>
        <div v-else-if="['import', 'server-import'].includes(dialog.kind)" class="modal-body">
          <template v-if="dialog.kind === 'import'">
          <div class="upload-zone">
            <span class="dataset-icon"
              ><AppIcon name="Upload" :size="27"
            /></span>
            <h3>导入行为数据</h3>
            <p>网页上传最多 100 MB，支持 CSV 和 Parquet。</p>
            <button
              class="button primary"
              :disabled="busy"
              @click="importInput?.click()"
            >
              选择文件</button
            ><button class="text-button" @click="run(downloadTemplate)">
              下载模板<AppIcon name="Download" :size="13" /></button
            ><input
              ref="importInput"
              type="file"
              accept=".csv,.parquet"
              hidden
              @change="readFile"
            />
          </div>
          <details v-if="!busy" class="paste-details">
            <summary>或粘贴 CSV 内容</summary>
            <label class="form-field"
              >行为数据<textarea
                v-model="pasteCSV"
                rows="4"
                placeholder="user_id,item_id,category_id,behavior_type,timestamp"
              ></textarea></label
            ><button
              class="button"
              @click="checkText(pasteCSV, '粘贴的行为数据.csv')"
            >
              使用此内容
            </button>
          </details>
          </template>
          <template v-else>
            <p class="section-note">
              将 CSV 或 Parquet 放到服务器的个人收件目录
              <code>backend/instance/inbox/accounts/{{ personal.id }}/</code>。
            </p>
            <label class="form-field">
              文件名
              <input
                v-model="serverForm.relative_path"
                :disabled="busy"
                list="server-inbox-files"
                maxlength="300"
                placeholder="例如 cleaned-events.parquet"
                @input="resetImportPreview"
              />
              <datalist id="server-inbox-files">
                <option v-for="file in serverFiles" :key="file.relative_path" :value="file.relative_path">
                  {{ number(file.bytes) }} 字节
                </option>
              </datalist>
            </label>
            <button class="button" :disabled="busy || importInspecting || !serverForm.relative_path.trim()" @click="inspectServerSource">
              预览字段
            </button>
          </template>
          <p v-if="importError" class="error-message" role="alert">
            {{ importError }}
          </p>
          <p v-if="importInspecting" role="status">正在识别表头和预览样本…</p>
          <div v-if="importPreview" class="import-mapping">
            <h3>确认字段映射</h3>
            <p class="muted small">{{ importName }} · {{ importPreview.columns.length }} 列</p>
            <label v-for="field in importFields" :key="field.key" class="form-field import-map-row">
              <span>{{ field.label }}{{ field.required ? '（必需）' : '' }}</span>
              <select v-model="importMapping[field.key]" :disabled="busy" :required="field.required"
                :aria-invalid="Boolean(mappingError(field))"
                :aria-describedby="mappingError(field) ? 'import-map-error-' + field.key : undefined">
                <option value="">{{ field.required ? '选择源列' : '留空' }}</option>
                <option v-for="column in importPreview.columns" :key="column" :value="column">{{ column }}</option>
              </select>
              <small v-if="mappingError(field)" :id="'import-map-error-' + field.key" class="field-error">{{ mappingError(field) }}</small>
              <small v-if="importMapping[field.key]" class="muted">
                示例 {{ importPreview.sample[0]?.[importMapping[field.key]] || '空值' }}
              </small>
            </label>
            <p v-if="!importMappingValid" class="error-message" role="status">请选择全部必需字段，每个源列只能使用一次。</p>
            <label class="form-field">
              数据集名称
              <input v-model.trim="importSettings.name" :disabled="busy" maxlength="100" placeholder="留空时使用文件名" />
            </label>
            <label class="inline-actions"><input v-model="importSettings.activate" type="checkbox" :disabled="busy" />导入成功后切换为当前数据集</label>
            <label class="inline-actions"><input v-model="importSkipInvalid" type="checkbox" :disabled="busy" />跳过无效记录并记录原因</label>
            <div v-if="importSkipInvalid" class="quality-limits">
              <label class="form-field">
                最多跳过（条）
                <input v-model.number="importLimits.rows" type="number" min="0" max="10000" step="1" :disabled="busy" />
              </label>
              <label class="form-field">
                最高坏行比例（%）
                <input v-model.number="importLimits.percent" type="number" min="0" max="100" step="0.01" :disabled="busy" />
              </label>
              <p class="muted small">任一上限超出，整批停止发布。错误明细可在后台任务下载。</p>
              <p v-if="!importLimitsValid" class="error-message" role="alert">请输入 0–10,000 条及 0–100% 之间的上限。</p>
            </div>
          </div>
          <p class="section-note">
            系统会去除字段首尾空白，统一已知的行为类型和时间格式。重复事件会保留。默认遇到无效行时整批停止，勾选后可跳过并在后台任务中查看原因。
          </p>
        </div>
        <form v-else-if="dialog.kind === 'account'" id="account-form" class="modal-body" @submit.prevent="saveAccount">
          <label class="form-field"
            >账号<input
              v-model="accountForm.id"
              :disabled="dialog.editing"
              v-bind="errorAttrs('username')"
              pattern="[a-z][a-z0-9_\x2d]{2,29}"
              required
              placeholder="小写字母开头，3–30 位字母、数字、下划线或短横线"
              maxlength="30" /></label
          ><label class="form-field"
            >显示名称<input
              v-model="accountForm.name"
              v-bind="errorAttrs('name')"
              required
              maxlength="40" /></label
          ><label v-if="!dialog.editing" class="form-field"
            >初始密码<input
              v-model="accountForm.password"
              type="password"
              autocomplete="new-password"
              v-bind="errorAttrs('password')"
              required
              minlength="10"
              maxlength="128"
              placeholder="至少 10 个字符" /></label
          ><label class="form-field"
            >角色<select v-model="accountForm.role_id" v-bind="errorAttrs('role_id')">
              <option value="admin">管理员</option>
              <option value="developer">开发者</option>
              <option value="analyst">分析员</option>
              <option value="viewer">访客</option>
            </select></label
          ><label class="checkbox-field"
            ><input
              v-model="accountForm.enabled"
              type="checkbox"
            />启用账号</label
          >
          <p v-if="accountError" id="modal-form-error" class="error-message" role="alert" tabindex="-1">
            {{ accountError }}
          </p>
          <p class="section-note">
            密码加密保存，不提供原密码查询。请为每位成员单独创建账号。
          </p>
        </form>
        <form v-else-if="dialog.kind === 'password'" id="password-form" class="modal-body" @submit.prevent="savePassword">
          <label v-if="!dialog.account" class="form-field"
            >当前密码<input
              v-model="passwordForm.current_password"
              type="password"
              v-bind="errorAttrs('current_password')"
              required
              autocomplete="current-password" /></label
          ><label class="form-field"
            >新密码<input
              v-model="passwordForm.password"
              type="password"
              v-bind="errorAttrs('password')"
              required
              minlength="10"
              maxlength="128"
              autocomplete="new-password"
              placeholder="至少 10 个字符"
          /></label>
          <p v-if="accountError" id="modal-form-error" class="error-message" role="alert" tabindex="-1">
            {{ accountError }}
          </p>
          <p class="section-note">保存后，该账号的所有已有登录会立即失效。</p>
        </form>
        <footer class="modal-footer">
          <button class="button" :disabled="confirming || (busy && dialog.kind !== 'import')" @click="closeDialog">
            {{
              busy && dialog.kind === 'import'
                ? '转到后台运行'
                : ['user', 'recommendation'].includes(dialog.kind)
                  ? '关闭'
                  : '取消'
            }}</button
          ><button v-if="dialog.kind === 'confirm'" type="button" class="button primary" :class="{ 'danger-button': dialog.danger }" :disabled="confirming || busy" @click="confirmDialog">
            {{ confirming ? '正在处理…' : dialog.label }}</button
          ><button
            v-if="dialog.kind === 'user' && dialogUser && can('推荐查看')"
            class="button primary"
            @click="recommendForUser(dialog.user)"
          >
            <AppIcon name="Sparkles" :size="15" />为该用户生成推荐</button
          ><button
            v-if="dialog.kind === 'import'"
            class="button primary"
            :disabled="busy || importInspecting || !importMapReady || !importPreview?.upload_id"
            @click="applyImport"
          >
            确认导入</button
          ><button
            v-if="dialog.kind === 'server-import'"
            class="button primary"
            :disabled="busy || importInspecting || !importMapReady"
            @click="applyServerImport"
          >
            提交导入</button
          ><button
            v-if="dialog.kind === 'catalog'"
            class="button primary"
            :disabled="busy || !catalogFile"
            @click="applyCatalog"
          >
            更新商品目录</button
          ><button
            v-if="dialog.kind === 'account'"
            class="button primary"
            :disabled="busy"
            type="submit"
            form="account-form"
          >
            保存</button
          ><button
            v-if="dialog.kind === 'password'"
            class="button primary"
            :disabled="busy"
            type="submit"
            form="password-form"
          >
            保存密码
          </button>
        </footer>
      </section>
    </div>
    <ToastMessage :toast="toast" @dismiss="dismissToast" />
  </Teleport>
</template>
