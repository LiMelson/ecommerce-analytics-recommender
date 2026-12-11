# 后端服务 · v0.2

FastAPI API + MySQL 业务库 + ClickHouse 行为分析库 + 独立任务 worker。后端提供账号管理、私有数据集、入库清洗、导出、统计、画像和推荐服务接入。离线训练与数据组的抽样流程见仓库根目录。

## 环境与配置

需要 Python 3.11、MySQL 8、Docker Desktop（Linux containers）。当前依赖已锁定在 `requirements.txt`，其中包含测试和代码检查工具；`requirements.in` 记录直接依赖。前端使用 Node.js 24 与 Vue 3。

在仓库根目录安装依赖：

```powershell
python -m venv backend/.venv
backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt
cd backend
.venv/Scripts/python.exe -m app.cli init-config
```

编辑本地 `backend/.env` 的 `MYSQL_HOST/PORT/USER/PASSWORD/DATABASE`，默认项目数据库为 `commerce_insights`。初始化会按名称创建项目数据库并运行 Alembic，不修改其他数据库；连接账号需要相应建库、建表权限。ClickHouse 密码由 init-config 随机生成，不要手填公开默认密码。

`.env`、首次管理员密码、数据库文件、收件文件、导出和日志均被 Git 忽略。不要复制个人 `.env` 给组员，每位成员配置自己的开发环境。

## 启动（Windows）

先打开 Docker Desktop，确认本机 MySQL 已启动。推荐训练和推理共用独立 Python 环境。在仓库根目录首次配置：

```powershell
py -3.12 -m venv recommendation/.venv
& ./recommendation/.venv/Scripts/python.exe -m pip install -r recommendation/requirements-http.txt
```

已有推荐环境可在 `backend/.env` 中用 `RECOMMENDER_PYTHON` 指定其 Python 可执行文件。在仓库根目录启动：

```powershell
./scripts/start-local.ps1
```

脚本启动 ClickHouse、API、导入导出 worker、训练 worker 和本地推荐服务；若 5173 未占用还会启动前端。缺少推荐环境时，数据导入和统计仍可使用，训练任务等待训练 worker。脚本仅记录自己创建的进程。

- 前端：<http://127.0.0.1:5173/>
- API 文档：<http://127.0.0.1:8000/api/docs>
- 健康检查：<http://127.0.0.1:8000/api/health>
- 首次管理员：`admin`；随机密码保存在 `backend/instance/first-admin.txt`。重复初始化不重置管理员密码。
- 新用户可通过 `POST /api/v1/auth/register` 注册分析员账号，服务端会建立登录会话。

```powershell
./scripts/stop-local.ps1
```

停止脚本只停止它记录且验证过的本项目进程，MySQL 和 ClickHouse 保持运行，数据不删除。

## 分别启动服务（各开一个终端）

在根目录启动 ClickHouse：

```sh
docker compose --env-file backend/.env -f infra/compose.yaml up -d --wait
```

进入 backend 并激活虚拟环境后：

```sh
python -m app.cli init
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

另一个终端同样进入 backend、使用同一个虚拟环境：

```sh
python -m app.worker
```

Linux/macOS 可用 `.venv/bin/python` 替代 Windows 的 `.venv/Scripts/python.exe`。API 查询与导入任务分进程执行，关闭网页不取消后台任务。健康检查只检测数据库，不检测 worker；若任务一直 queued，检查 worker 是否运行。

手动启动训练时，在 backend 目录用后端环境运行 `python -m app.worker --training`，并在 `.env` 中设置 `RECOMMENDER_PYTHON`。从仓库根目录用推荐环境运行 `python -m recommendation.http_service`。自定义 `INSTANCE_DIR` 时，推理服务的 `--trained-models` 参数指向同一目录下的 `recommendation` 子目录。

## 数据导入

接受标准 UTF-8 CSV 或 Parquet，字段为 `user_id,item_id,category_id,behavior_type,timestamp`，category_id 可选。行为仅接受 `pv/fav/cart/buy`。时间使用秒、毫秒或明确带时区的 ISO 时间。完整约定见 [数据与算法交付约定](../docs/数据与算法交付约定.md)。

- 网页上传上限默认 100 MB；先入队，后台逐批校验、入库和生成汇总。
- 网页上传一次文件即可预览和确认字段映射。暂存引用两小时内有效，只能由上传账号确认一次。系统归一化已知行为编码和时间格式。默认遇到无效行即停止。开启跳过后，默认最多容忍 100 条且占比不超过 5%，两项均可按本批次调整。超限批次不发布、不训练，已遇到的坏行和原因可从任务中心下载。保留重复事件。
- 大文件放进 `backend/instance/inbox/accounts/<账号>/`，在“数据管理 → 后台任务 → 导入服务器文件”预览和映射。可信本机 CLI 从 `backend/instance/inbox/` 严格导入到内置 `admin`，命令为 `python -m app.cli import-file 文件名.parquet --name 数据版本名称`。
- “数据管理 → 我的数据集”可切换本人已入库的版本。统计、推荐候选、行为、导出及任务均按账号授权。失败版本不发布，已写入的失败数据暂留在 ClickHouse，供排错和后续统一清理。
- 在 backend 目录执行 `python -m app.cli create-developer` 可创建本机 `developer` 账号。初始密码保存在本地 `instance/first-developer.txt`，账号管理入口在“系统管理 → 账号管理”。
- 任务超过十分钟未更新，且领取它的工作进程已失联或不再处理该任务时，工作进程会把中断任务标记为失败。对早期未记录进程的任务，管理员可在任务中心结束过期任务。
- 中断或遇到服务故障的导入和导出可在任务中心重试。导入重用仍保留且未变动的原文件和清洗配置，创建独立版本。导出沿用原数据集和筛选条件。数据校验失败后根据提示修正文件，再重新上传。训练中断后可在推荐页重新发起训练。
- 导出为后台任务，最多 100 万条，训练不通过网页导出全量记录。

导入成功时同时创建独立的训练任务。训练进程按数据集从 ClickHouse 读取清洗后的事件，以固定 ItemCF 配置计算相似商品，内置同一批数据的热门兜底。试加载和试推荐通过后，模型发布到本地 `instance/recommendation/`，并记录在 MySQL。数据分析在入库完成后即可使用。“智能推荐”按当前数据集自动选择已发布模型，显示排队、训练、失败或可推荐状态。旧数据集可在推荐页点击「训练此数据集」。

训练评估按时间划分历史和后续购买，用同批样本比较 ItemCF 与 Popular 的 Recall@10、NDCG@10 和商品覆盖率。样本不足时保留训练结果并标注评估状态。候选重训完成后可在模型历史中启用，也可以切回旧版本。训练从 ClickHouse 分块生成压缩 Parquet 临时快照，训练进程正常收尾时清理快照。模型卡片记录快照大小及生成、读取耗时，以及拟合耗时、评估耗时和训练进程峰值内存。

可为已入库数据集导入 UTF-8 商品目录 CSV，文件上限为 20 MB。必填列为 `item_id,name`，可选列为 `image_url,available`。图片填写 HTTPS 地址，`available` 可填 `true` 或 `false`，留空按可售处理。新目录替换该数据集的上一份目录。推荐跳过目录中明确不可售的商品，缺少目录条目的商品仍显示 ID。过滤后的结果可能不足 10 件。

有任务管理权限的账号可在任务中心查看服务状态、工作进程活跃状态、本人任务统计和本 API 进程最近 15 分钟的推荐耗时。推荐指标最多保留 4096 条请求样本，随 API 重启重置。

智能推荐会保存用户当次看到的排序、理由、商品信息及模型版本。在「推荐记录」可按当前数据集回看结果、下载 CSV，或人工标注「符合预期」「不符合预期」。记录和标注归属当前账号的私有数据集。人工标注用于项目验收和排查推荐结果，商城点击、加购、购买仍使用各自的行为日志。

保留原前端虚构数据用于联调，可在根目录显式运行：

```sh
node frontend/scripts/export-demo.mjs
cd backend
python -m app.cli import-file demo.csv --name 虚构演示样本 --demo
```

该数据不是 Kaggle 真实记录，也不是训练结果；使用 `--demo` 后界面会标注虚构样本。

## 数据库与版本

- MySQL：账号、角色、会话、数据集、任务、操作日志、留言、模型登记、推荐记录和活动版本设置。
- ClickHouse：行为明细、日统计、小时统计、用户汇总和购买排行；数据导入完成后生成，页面无需反复全表计算。
- 文件：清洗和训练 Parquet 由数据组管理；上传暂存、导出和密码文件保留本地。

MySQL 结构由 `migrations/versions/` 中的冻结迁移维护。修改 ORM 后须新建 Alembic 迁移，不改历史迁移。ClickHouse 初始结构在 `app/analytics.py` 的 DDL 中；后续结构升级应单独编写版本迁移，不能只修改已部署表的 CREATE IF NOT EXISTS。

参考建表 SQL 与架构见 [数据库设计](../docs/数据库设计.md)。跨库不使用分布式事务，采用“先写分析库、成功后通过 MySQL 发布”的方式，查询只接受 ready 版本。

## 验证

在 backend 目录，使用虚拟环境执行：

```powershell
.venv/Scripts/python.exe -m pytest -q
.venv/Scripts/ruff.exe check app tests migrations
.venv/Scripts/ruff.exe format --check app tests migrations
$env:RUN_DB_TESTS='1'
.venv/Scripts/python.exe -m pytest -q tests/test_integration.py
```

真实数据库测试使用随机 `commerce_test_*` 库，结束时仅删除自己创建的隔离测试库，不读取或清空项目行为数据。另设 `RUN_SCALE_TESTS=1` 才执行百万条虚构数据负载测试；它较慢，非每次修改都需要运行。结果保存本机 `instance/scale-report.json`，范围与限制见 [后端验收记录](../docs/后端验收记录.md)。

## 当前边界

算法代码、预训练模型和推理服务的启动方式见[推荐模块](../recommendation/README.md)。在本地 `.env` 配置 `RECOMMENDER_URL`，登记和启用与网站入库版本兼容的模型。

如果预训练资产用训练文件标识绑定数据，在核对同源导出记录后，将 `RECOMMENDER_DATASET_BINDINGS` 配置为一个 JSON 对象，键为网站入库文件的 SHA-256，值为模型注册表里的 `dataset_id`。后端只对已入库且哈希匹配的文件使用该映射，推理响应校验通过后，返回给网页的仍是网站的数据版本 ID。修改配置后重启 API。

当前为单机、单 API 进程、单 worker 的本地开发部署。ClickHouse 容器内存限制 3 GiB，查询线程、执行时间和内存也有限制，并启用聚合及排序溢写磁盘。百万级验证不等于亿级容量保证；全量采用前必须按真实数据、磁盘、基数与查询范围继续压测。

本地服务默认只监听回环地址。正式部署还需 HTTPS、专用数据库账号、共享限流、反向代理请求体限制、备份与监控；API 已实现 Cookie 会话、CSRF、来源校验及账号权限控制。
