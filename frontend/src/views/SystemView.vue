<script setup>
import { ref } from 'vue';
import DataTable from '../components/DataTable.vue';
import AppIcon from '../components/AppIcon.vue';
import ListPager from '../components/ListPager.vue';
import ListStatus from '../components/ListStatus.vue';
import EmptyState from '../components/EmptyState.vue';
const messageInput = ref(null);
import { useWorkspace } from '../workspaceContext.js';

const {
  loading,
  can,
  run,
  personal,
  current,
  page,
  listState,
  filteredLogs,
  logModule,
  logPage,
  logTotal,
  messages,
  messagePage,
  messageTotal,
  messageForm,
  messagePosting,
  messageError,
  accounts,
  accountPage,
  accountTotal,
  permissions,
  rolePermissions,
  roleIds,
  roleEditing,
  postMessage,
  toggleMessage,
  editAccount,
  confirmAccount,
  toggleRoleEditing,
  savePersonal,
  showPassword,
  changeListPage,
  changeLogModule,
  loadRoles,
  loadLogs,
  loadMessages,
  loadAccounts,
} = useWorkspace();

const logStatusColors = new Map([['成功', 'success'], ['失败', 'danger'], ['演示', 'warning']]);
</script>

<template>
  <template v-if="current === 'logs'">
    <section class="panel table-panel">
      <div class="panel-heading">
        <h2>操作日志</h2>
        <label class="compact-select"
          >模块<select :value="logModule" @change="changeLogModule($event.target.value)">
            <option>全部模块</option>
            <option>系统</option>
            <option>数据管理</option>
            <option>智能推荐</option>
            <option>系统管理</option>
          </select></label
        >
      </div>
      <ListStatus v-bind="listState.logs" :empty="!filteredLogs.length ? '该模块暂无操作记录。' : ''" @retry="loadLogs" />
      <DataTable caption="操作日志" wide bounded v-if="filteredLogs.length && !listState.logs.loading && !listState.logs.error">
        <thead>
          <tr>
            <th scope="col">操作时间</th>
            <th scope="col">模块</th>
            <th scope="col">操作</th>
            <th scope="col">状态</th>
            <th scope="col">详情</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="log in filteredLogs" :key="log.id">
            <td class="muted nowrap">{{ log.time }}</td>
            <td>{{ log.module }}</td>
            <td>{{ log.action }}</td>
            <td>
              <span
                class="badge"
                :class="logStatusColors.get(log.status) || 'neutral'"
                >{{ log.status }}</span
              >
            </td>
            <td class="muted">{{ log.detail }}</td>
          </tr>
        </tbody>
      </DataTable>
      <ListPager
        :page="logPage"
        :total="logTotal"
        :loading="listState.logs.loading"
        @change="changeListPage('logs', $event)"
      />
      <p class="section-note">
        每个账号可查看自己的记录，拥有账号管理权限的成员也可查看系统管理记录。
      </p>
    </section>
  </template>

  <template v-else-if="current === 'messages'">
    <div class="message-layout">
      <form class="panel message-editor" @submit.prevent="postMessage">
        <div class="panel-heading">
          <h2>发布留言</h2>
          <AppIcon name="MessageSquare" :size="18" />
        </div>
        <label class="form-field"
          >留言类型<select v-model="messageForm.type">
            <option>功能建议</option>
            <option>问题反馈</option>
            <option>项目待办</option>
            <option>数据说明</option>
          </select></label
        ><label class="form-field"
          >留言内容<textarea
            ref="messageInput" v-model="messageForm.content"
            maxlength="500"
            rows="7"
            required
            :disabled="messagePosting"
            :aria-invalid="Boolean(messageError)"
            :aria-describedby="messageError ? 'message-error' : undefined"
            placeholder="写下对数据分析、推荐功能或页面交互的建议…"
          ></textarea
          ><span class="input-count"
            >{{ messageForm.content.length }} / 500</span
          ></label
        ><p v-if="messageError" id="message-error" class="error-message" role="alert">{{ messageError }}</p>
        <button class="button primary" type="submit" :disabled="messagePosting">
          <AppIcon name="Plus" :size="15" />发布留言
        </button>
        <p class="section-note">留言保存到数据库。</p>
      </form>
      <section class="message-list">
        <ListStatus class="panel" v-bind="listState.messages" @retry="loadMessages" />
        <EmptyState v-if="!messages.length && !listState.messages.loading && !listState.messages.error" class="panel" icon="MessageSquare" title="暂无留言" description="发布一条建议或问题反馈，方便小组跟进。">
          <button type="button" class="button" @click="messageInput?.focus()">写一条留言</button>
        </EmptyState>
        <template v-if="!listState.messages.loading && !listState.messages.error">
        <article
          v-for="message in messages"
          :key="message.id"
          class="panel message-card"
        >
          <div class="message-head">
            <span class="avatar avatar-small">{{
              message.name.slice(0, 1)
            }}</span>
            <div>
              <strong>{{ message.name }}</strong
              ><small>{{ message.time }}</small>
            </div>
            <span class="badge blue">{{ message.type }}</span>
          </div>
          <p>{{ message.content }}</p>
          <button
            class="text-button"
            :class="{ 'is-resolved': message.done }"
            v-if="message.author_id === personal.id || can('账号管理')"
            @click="run(() => toggleMessage(message))"
          >
            <AppIcon
              :name="message.done ? 'CircleCheck' : 'Check'"
              :size="14"
            />{{ message.done ? '已处理 · 撤回标记' : '标记为已处理' }}
          </button>
        </article>
        </template>
        <ListPager
          :page="messagePage"
          :total="messageTotal"
          :loading="listState.messages.loading"
          @change="changeListPage('messages', $event)"
        />
      </section>
    </div>
  </template>

  <template v-else-if="current === 'accounts'">
    <div class="info-strip">
      <AppIcon name="Info" :size="16" /><span
        >系统账号用于登录和权限管理，与行为数据中的匿名用户 ID
        分开。停用账号或修改角色会立即使其已有登录失效。</span
      >
    </div>
    <section class="panel table-panel">
      <div class="panel-heading">
        <h2>系统账号</h2>
        <span class="muted small">{{ accountTotal }} 个系统账号</span>
      </div>
      <ListStatus v-bind="listState.accounts" :empty="!accounts.length ? '暂无系统账号。' : ''" @retry="loadAccounts" />

      <DataTable caption="系统账号" wide bounded sticky-actions v-if="accounts.length && !listState.accounts.loading && !listState.accounts.error">
        <thead>
          <tr>
            <th scope="col">账号</th>
            <th scope="col">显示名称</th>
            <th scope="col">角色</th>
            <th scope="col">状态</th>
            <th scope="col">创建日期</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="account in accounts" :key="account.id">
            <td class="mono">{{ account.id }}</td>
            <td>{{ account.name }}</td>
            <td>
              <span class="badge blue">{{ account.role }}</span>
            </td>
            <td>
              <span
                class="badge"
                :class="account.enabled ? 'teal' : 'gray'"
                >{{ account.enabled ? '启用' : '停用' }}</span
              >
            </td>
            <td class="muted">{{ account.created }}</td>
            <td>
              <div class="inline-actions">
                <button
                  class="text-button"
                  @click="editAccount(account)"
                >
                  编辑</button
                ><button
                  class="text-button"
                  @click="showPassword(account)"
                >
                  重置密码</button
                ><button
                  class="text-button muted"
                  :disabled="account.id === personal.id"
                  @click="confirmAccount(account)"
                >
                  {{ account.enabled ? '停用' : '启用' }}
                </button>
              </div>
            </td>
          </tr>
        </tbody>
      </DataTable>
      <ListPager
        :page="accountPage"
        :total="accountTotal"
        :loading="listState.accounts.loading"
        @change="changeListPage('accounts', $event)"
      />
    </section>
  </template>

  <template v-else-if="current === 'roles'">
    <section class="panel table-panel">
      <div class="panel-heading">
        <h2>角色权限矩阵</h2>
        <button class="button" :disabled="listState.roles.loading || Boolean(listState.roles.error) || !permissions.length" @click="toggleRoleEditing">
          <AppIcon
            :name="roleEditing ? 'Check' : 'Pencil'"
            :size="14"
          />{{ roleEditing ? '保存权限配置' : '编辑配置' }}
        </button>
      </div>
      <ListStatus v-bind="listState.roles" :empty="!permissions.length ? '暂无角色权限配置。' : ''" @retry="loadRoles" />
      <DataTable caption="角色权限矩阵" wide bounded sticky-first v-if="permissions.length && !listState.roles.loading && !listState.roles.error">
        <thead>
          <tr>
            <th scope="col">功能权限</th>
            <th scope="col"
              v-for="role in Object.keys(rolePermissions)"
              :key="role"
            >
              {{ role }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="permission in permissions" :key="permission">
            <td>{{ permission }}</td>
            <td
              v-for="(allowed, role) in rolePermissions"
              :key="role"
            >
              <input
                v-if="roleEditing"
                :disabled="
                  ['admin', 'developer'].includes(roleIds[role]) ||
                  permission === '数据概览'
                "
                v-model="rolePermissions[role]"
                type="checkbox"
                :value="permission"
                :aria-label="`${role}的${permission}权限`"
              /><AppIcon
                v-else-if="allowed.includes(permission)"
                name="CircleCheck"
                class="permission-check"
                :size="17"
              /><span v-else class="muted">—</span>
            </td>
          </tr>
        </tbody>
      </DataTable>
      <p class="section-note">
        权限保存后由服务端实时校验。管理员保留全部权限；所有角色保留数据概览权限。
      </p>
    </section>
  </template>

  <template v-else-if="current === 'personal'">
    <div class="personal-layout">
      <section class="panel personal-summary">
        <span class="avatar avatar-large">{{
          personal.name.slice(0, 1)
        }}</span>
        <h2>{{ personal.name }}</h2>
        <span class="badge blue">{{ personal.role }}</span>
        <div class="personal-meta">
          <p>
            <AppIcon name="UserRound" :size="15" />{{ personal.id }}
          </p>
          <p><AppIcon name="Users" :size="15" />{{ personal.team }}</p>
        </div>
      </section>
      <section class="panel personal-form">
        <div class="panel-heading">
          <h2>基本资料</h2>
          <span class="muted small">资料保存到数据库</span>
        </div>
        <form @submit.prevent="run(savePersonal)">
          <label class="form-field"
            >显示名称<input
              v-model="personal.name"
              maxlength="40"
              required /></label
          ><label class="form-field"
            >邮箱<input v-model="personal.email" type="email" maxlength="254" /></label
          ><label class="form-field"
            >所属团队<input
              v-model="personal.team"
              maxlength="80" /></label
          ><label class="form-field"
            >备注<textarea
              v-model="personal.note"
              rows="3"
              maxlength="500"
            ></textarea></label
          ><button type="submit" class="button primary">保存资料</button
          ><button type="button" class="button" @click="showPassword()">
            修改密码
          </button>
        </form>
      </section>
    </div>
  </template>
</template>
