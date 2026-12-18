# 错题系统 · 浏览器前端

独立浏览器版，不依赖 DSH 侧边栏，也不需要 AI agent 在后台。

## 单独启动

双击：

```text
桌面\启动错题系统.cmd
```

或：

```text
cuoti-web\start-cuoti.cmd
```

它会自动检查并启动 MongoDB（本地 27017）和 Node 后端（8788），然后打开浏览器。冷启动已测试：Mongo 和后端都停止时，双击即可恢复。

不使用 AI 分析时，不需要配置大模型；录入、学生、检索、组卷照常可用。分析模式需要先在设置里配置支持视觉的模型。

左侧竖向导航：`错题系统` 是总览入口，下面依次是 `学生`、`题库`、`录入`、`组卷`、`报告`、`AI 设置`；`录入` 下分 `错题` / `同类型题`，`组卷` 下分 `开始组卷` / `组卷历史`，`报告` 下分 `生成报告` / `报告历史`；三个分组每次打开/刷新页面都默认收起，点标题可临时展开/收起；搜索框在顶部、深浅色按钮左边；`帮助` 在右上角刷新右边。

完整教师使用文档：[使用文档.md](使用文档.md)  
云服务器部署：[CLOUD.md](CLOUD.md)  
手机录入 API：[API.md](API.md)  
安卓 APK：`../cuoti-android`

AI 开发交接：[AGENTS.md](AGENTS.md)

## 预览

![总览 · 暖纸浅色](screenshots/overview.png)

![总览 · 深色](screenshots/overview-dark.png)

![学生列表与学生详情](screenshots/students.png)

学生页支持按全部 / 七年级 / 八年级 / 九年级筛选，列表固定按最近错题排序。

![学生页搜索结果](screenshots/student-search.png)

![错题页筛选](screenshots/errors.png)

![手机录入](screenshots/intake.png)

![模型设置](screenshots/settings.png)

![组卷](screenshots/compose.png)

![题卡](screenshots/card.png)

![带图题卡](screenshots/card-image.png)

## 启动

```powershell
.\start.ps1
```

或者：

```powershell
node server.js
```

然后打开：

```text
http://127.0.0.1:8787
```

## 手机访问（同一 Wi-Fi）

电脑和手机连同一个 Wi-Fi，双击：

```text
cuoti-web\start-lan.cmd
```

或者：

```powershell
powershell -ExecutionPolicy Bypass -File .\start-lan.ps1 -Port 8788
```

它会启动一个局域网服务，并打印类似：

```text
电脑本机：http://127.0.0.1:8788
手机访问：http://10.27.194.227:8788
```

手机浏览器打开打印出来的那个地址即可。

手机浏览器里所有页面都能用：学生、错题、手机录入、组卷、历史、结果回写和导出 PDF。PDF 在手机上会走浏览器下载。

可以把这个地址“添加到主屏幕”，但它本质还是连接电脑上的数据服务，电脑上的服务必须一直开着。普通局域网是 `http://`，浏览器不允许完整 PWA 安装/离线缓存；想要真正的手机 App 体验，需要用 Tailscale 或 Cloudflare Tunnel 提供 HTTPS。

如果手机打不开，用管理员 PowerShell 执行一次：

```powershell
New-NetFirewallRule -DisplayName "Cuoti Web 8788" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8788 -Profile Private
```

注意：

- 电脑上的服务要一直开着；
- 手机和电脑必须同一 Wi-Fi；
- 访客网络/AP 隔离会导致手机访问不了；
- 公网访问建议 Tailscale 或 Cloudflare Tunnel，不要直接暴露端口。

![手机布局](screenshots/mobile.png)

## 存储模式

设置 MongoDB 后，**新学生、新题卡、复习次数直接写 MongoDB，不再生成 Markdown 题卡**：

```text
MONGODB_URI=mongodb://127.0.0.1:27017/cuoti
MONGODB_DB=cuoti
```

第一次连接空库时，会从旧 Markdown 导入一次作为迁移；之后不再读写题卡 Markdown。旧文件可以保留作归档，也可以在确认迁移完成后自行删除。

没有 `MONGODB_URI` 时才使用文件模式：

```text
错题库/学生/日期/题卡.md
```

Mongo 模式下数据全部在文档库里：

- `students`：学生；
- `cards`：题卡、正文、标签、图片 Data URL；
- `papers`：组卷记录和结果；
- `documents`：学生档案、画像、学情摘要，以及静态说明文档副本；
- `snapshots`：看板快照。

网页不再生成题卡/卷子 Markdown，数据目录也不再保留业务 Markdown。说明/标准/模板同样存入 `documents`，Skill 使用自身 `assets` 中的程序文件。

后端直接提供 Mongo 版统计：

```text
GET /api/reports/weekly?student=王小明
GET /api/reports/profile?student=王小明
GET /api/documents?student=王小明
```

网页服务和 DSH Skill 也可以共用：

```text
~/.cuoti-system/mongo.json
```

Skill 查询：

```bash
python scripts/db.py configure --uri "mongodb://127.0.0.1:27017/cuoti" --db cuoti
python scripts/db.py status --json
python scripts/db.py students --json
python scripts/db.py cards --student "王小明" --json
python scripts/db.py search --query "全等" --json
```

查看状态：

```text
GET /api/mongo/status
```

手动同步：

```text
POST /api/mongo/sync
```

也可以运行：

```bash
npm run mongo:sync
```

## 数据

读取 `~/.cuoti-system/config.json` 指向的错题库。组卷页会写入重组卷记录，并在录入结果时回写复习次数。当前指向：

```text
F:\错题系统样例
```

## 功能

- 明暗切换：右上角按钮切换深色/浅色，选择保存在浏览器 localStorage；
- 总览：统计、8 周趋势、专题/错因、最近错题；
- 录入：电脑/手机拍题或粘贴原题，选学生，也可以现场新增学生；专题、知识点、错因、难度、标签、备注全部可以不填，只填题目也能保存为「待分析」；点「分析题目」只是给草稿，不强制采用；「模型设置」页可以让用户自己填写兼容 OpenAI 的多模态模型地址、模型名和密钥；不配置 AI 时用本地规则；
- 学生：左侧学生列表（默认每页 6 人，可切换 6/12/24/48）+ 右侧学生详情（统计、复习次数、解析进度、常错专题、错题记录、画像分析；记录默认每页 5 道，可切换 5/10/20）、检索、按年级筛选；
- 错题：全部错题表（默认每页 10 道，可切换 5/10/20/50，含复习次数），按年级筛选，点行看题卡；
- 组卷：学生是筛选项，默认「全部学生 · 同类型」，也可选具体学生；卷名默认「日期 · 题数」，可手动修改，用于历史区分；右侧筛选/勾题，顶部「已选题目」框显示当前卷子；左侧实时渲染试卷；换筛选条件不会清空左侧已选题；题目上可直接上移/下移/移除；支持智能推荐、去重、保存历史、独立载入原卷；录入结果会回写复习次数；答案可放最后、只给提示或不带；导出 PDF 时 A4 分页、页眉页码、题目不跨页、答案另页，保存位置由用户选择；
- 题库：统一管理错题与同类型题，支持类型列/类型筛选、按年级和标签筛选；同类型题可不指定学生，并可与错题多对多关联；
- 同类型题：错题卡里点“AI 找同类型题”，AI 按新场景返回题目、解答和图片，预览后写入题库并自动关联原错题；题目/解答图片分别保存并在题卡分组显示；
- 同类型题分析：同类型题卡里点“AI 分析”，按“同类型题分析”场景做普通题目分析，只给思路、步骤和答案，不总结错因；预览后可写回题卡；
- 直接录入：左侧“录入”下分“错题 / 同类型题”二级导航；同类型题可以不选学生、不关联错题直接保存，支持题目/解答图片，并可用“同类型题分析”AI 填充答案和思路；
- 题库状态：题库列表的“状态”列只有待分析 / 已分析，和复习次数共用“开启改动 / 锁定”开关，错题和同类型题都会立即保存；
- 学习报告：报告结果采用总览、指标、发现、建议、下一步布局；所有报告内容可编辑，可保存报告（MongoDB `documents`），在“报告 → 报告历史”中查看、修改或删除，并导出 PDF；
- 题库筛选：支持年级、类型、状态、专题、知识点、错因、标签筛选，多个条件叠加，并与搜索和分页一起生效；
- 标签：每个标签最多 7 个字（超过自动截断），题库表格新增“标签”列；
- 题库日期排序：“日期”表头右侧提供 ↑ / ↓ 小箭头，可切换日期正序 / 倒序，筛选、搜索和分页沿用当前排序；
- 二级导航：组卷下有“开始组卷 / 组卷历史”，报告下有“生成报告 / 报告历史”。组卷历史可以查看和删除试卷，查看弹窗里可以“编辑试卷”；报告历史可以查看、修改和删除报告；查看报告/查看试卷使用独立弹窗；已保存报告在编辑弹窗点“应用修改”后会自动保存，不再显示“更新到报告库”按钮。
- 宽屏布局：主要页面最大宽度 1480px；报告生成页桌面端按约 9:11 分配选题和预览两栏；查看报告/查看试卷使用 1180px 弹窗。
- 录入标题：顶栏按当前类型显示“错题录入 / 同类型题录入”，内容区不重复类型大标题。
- 组卷与题卡：学情周报、组卷文档等非题卡 Markdown 不再被当作错题导入；生成的试卷按右侧“已选题目”的顺序排列。
- 题卡：正文、同类型题/关联错题、复习次数、题卡图片（同目录自动显示，或 Markdown 图片，点击放大）、左侧题卡导航栏（按日期分组、搜索筛选、点击跳转、上一张/下一张）；
- 帮助：快速上手、难度标定、错因分类、老师手册。

## 说明

- 这是浏览器前端，不是 DSH 插件；DSH 侧边栏版本仍然保留。
- 前端是原生 HTML/CSS/JS，没有构建步骤。
- 后端 `server.js` 使用 `lib/data.js` 读取错题，使用 `lib/paper.js` 保存重组卷和回写复习次数；目录自包含，不依赖 DSH 插件目录。
- 题卡图片通过 `/api/asset` 按题卡目录读取，只允许图片文件，不能读取目录外文件。
- 深色/浅色两套都是固定实色、不透明，不跟随 DSH 主题背景。
