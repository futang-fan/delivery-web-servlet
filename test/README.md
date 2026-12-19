# DeliveryWeb 测试脚本

零依赖自动化测试（Node 18+ 原生 `fetch`，无需 npm install），覆盖鉴权、会话和业务可靠性回归。

## 前置条件

### 无 Maven 的隔离完整回归（Windows）

已安装 JDK 9+、Node 18+、Tomcat 9 和 MySQL 8 时，可直接执行：

```powershell
./test/run-reliability.ps1 -TomcatHome 'D:\Dev\Tools\apache-tomcat-9.0.31' -MysqlHome 'D:\Dev\Databases\MySQL\MySQL Server 8.0'
```

把安装路径换为自己的路径。脚本使用 `javac --release 8` 编译，保留 JDK 8 目标兼容性；依次运行静态检查、鉴权、58项会话回归、默认冒烟、27项可靠性回归及支付模式冒烟，任一失败立即报错。无需 IDEA、Maven 或修改本地数据库配置。

脚本在 `out/reliability-run-*` 中创建临时数据库与 Tomcat 部署，固定绑定 `127.0.0.1:13306` 和 `127.0.0.1:18080`，使用专用库 `DeliveryWeb_reliability`；测试 MySQL 使用空密码 root，仅用于这个临时本机实例。端口占用时直接停止，不接管已有实例。结束时关闭本次启动的进程，保留产物与日志供排查；不连接或复位原项目数据库。

可靠性回归覆盖：同令牌并发下单、并发加购、重复取消、资料编辑保留实时库存、库存调整冲突、库存整数溢出、过期支付取消、支付等行锁跨过截止时间、支付与取消竞争、库存不足事务回滚、最后一件库存竞争。测试自行清理专用菜品和订单。

支付/取消竞争后先结束测试订单并恢复统一库存基线，再运行缺货回滚用例。该用例要求缺货菜品 ID 较大（服务按 ID 升序扣减），检查精确业务错误、两个菜品库存及订单主表/明细数量，避免鉴权失败或系统异常被误算成回滚成功；随后补货，用原购物车和新令牌重试并取消，验证没有残留扣减。库存不足发生在订单插入前，因此该用例不声称覆盖订单插入之后的故障回滚。历史单次失败没有原始诊断可供定因，后续通过不能作为生产缺陷已修复的证据。

SQL 查询通过 `mysql-client.mjs` 将客户端 stdout 直接重定向到临时文件，避免 Windows 下捕获 stdout 偶发为空导致 `Number('') === 0` 的假失败；每次使用独立临时文件并在成功/失败后删除，不重试 SQL。数字读取严格拒绝空输出、非整数及超出安全范围的值。离线运行 `node test/mysql-client-test.mjs` 可验证子进程 stdout 直接写入文件时正确读取结果、清理文件、传播客户端错误及数字校验，隔离入口也会运行此检查。

### 已有部署上的鉴权与冒烟测试

1. Tomcat 已启动且应用部署于 `/DeliveryWeb`（IDEA 运行配置或 war 部署均可）；
2. `sql/init.sql` 已执行（种子账号 `admin / customer1 / shop1 / rider1`，密码均 `123456`）；
3. 安装 Node.js 18+（`node -v` 验证）。

## 运行方式

```powershell
# 默认基地址 http://localhost:8080/DeliveryWeb
node test/auth-test.mjs
node test/smoke-test.mjs

# 自定义基地址（如 war 部署到其他端口/上下文）
node test/smoke-test.mjs http://localhost:9090/DeliveryWeb

# 冒烟测试含支付链路（会留下一笔 PENDING_ACCEPT 订单并消耗 1 件库存）
node test/smoke-test.mjs --with-pay
```

退出码：`0` 全部通过，`1` 存在失败项。

### 会话专项回归

```powershell
node test/session-test.mjs http://localhost:8080/DeliveryWeb
```

使用管理员创建专用临时骑手，验证多个独立会话在禁用后重新启用、改密、匿名密码重置及并发改密后均失效；覆盖账户接口、业务接口和页面，确认其他账号不受影响、失败改密不退出、手机号修改保持登录。保留匿名 current 的 HTTP 200 + 业务未登录约定。完成后禁用临时账号并退出测试会话，不修改种子账号密码。建议在上述隔离测试入口运行。

### 辅助静态检查（不依赖 Tomcat / MySQL，无需先启动服务）

```powershell
# 前端静态校验：抽取 14 页内联 module 脚本 + common.js 逐个 node --check，
# 并对 common.js 中无 DOM 依赖的纯函数段跑 18 条断言（倒计时/取餐码/库存状态/快捷区间）
node test/dw-syntax-check.mjs

# 无用样式交叉比对：扫描 style.css 的 class 选择器与全部页面引用，输出 UNUSED 计数
node test/check-unused-css.mjs
```

期望输出结尾分别为 `ALL_SYNTAX_OK` + `ALL_HELPERS_OK`、`UNUSED=0`。

## 覆盖范围

| 脚本 | 覆盖点 |
|---|---|
| `auth-test.mjs` | 未登录 401（shop/order/admin/cart 四类前缀）；错误密码与不存在用户拒绝；四角色登录与角色断言；顾客/商家/管理员/骑手越权 403（管理端、订单令牌）；商家/顾客/骑手各自合法接口 200；退出登录后会话失效 401 |
| `smoke-test.mjs` | 10 个静态资源与页面可访问（含 vue.esm、style.css、login-bg.svg、error.html 错误页）；未登录拦截；customer1 登录；店铺/菜品/地址列表有数据；订单 A 加购→令牌→创建→幂等重放拒→**顾客 2 越权访问他人订单详情被拒（IDOR 归属校验）**→取消/支付；订单 B 支付→拒单（原因必填+退款记录+库存恢复，默认）或接单+备餐（`--with-pay`）+详情明细快照；订单 C（两模式均跑）：履约全链→退款闭环；订单 D：确认收货→评价（越界/重复拒）→exists/by-shop/详情聚合；管理员：用户列表脱敏→创建骑手→禁用/启用→禁自己拒→强制休息→重复拒→自恢复；订单查询筛选+统计概览+销量排行；收尾购物车清空 |

## 定时扫描与页面的可选手工验证

`reliability-test.mjs` 已在隔离数据库中覆盖过期支付取消及库存恢复，无需修改源码等待15分钟。以下仅用于额外观察定时扫描和页面展示。

1. 临时将 `Constants.ORDER_TIMEOUT_MINUTES` 改为 `1` 并重启 Tomcat；
2. 顾客下单不支付（P04 提交后不点支付），等待 ≥ 70 秒；
3. 刷新 P05 我的订单（惰性检查）或等待定时器扫描（Tomcat 日志输出“超时取消未支付订单 1 笔”），订单应变为已取消且菜品库存恢复；
4. 验证完毕将阈值改回 `15` 并重启。

## 数据影响说明

- `auth-test.mjs`：除登录/退出外，会临时禁用并恢复 `customer1`，同时撤销其原有登录会话；并非只读。测试中断时需检查账号是否已恢复，建议在隔离库运行；
- `smoke-test.mjs` 默认链路：订单 A 创建后取消、订单 B 支付后拒单，两者均恢复库存，仅留下 CANCELLED/REJECTED 订单与一条 SHOP_AGREED 退款记录，可反复执行；
- `smoke-test.mjs --with-pay`：订单 A 支付后留 PENDING_ACCEPT，订单 B 接单+备餐完成后留 PENDING_DELIVERY 订单与一条 PENDING 配送记录（可供 D7 骑手链路测试复用），并消耗 2 件库存；重复执行多次后如报“库存不足”，重跑 `init.sql` 复位种子数据即可。

## 文件说明

| 文件 | 职责 |
|---|---|
| `lib.mjs` | Cookie 罐（维持 Session）、`request/api/login` 客户端、`check/summary` 断言计数 |
| `mysql-client.mjs` / `mysql-client-test.mjs` | 隔离 MySQL 结果文件读取与离线回归，防止空 stdout 被误读为库存 0 |
| `smoke-test.mjs` | 冒烟测试主流程 |
| `auth-test.mjs` | 鉴权矩阵测试 |
| `session-test.mjs` | 多会话禁用、改密及密码重置回归；创建临时骑手，结束后禁用 |
| `reliability-test.mjs` | 库存、下单及支付并发回归，仅允许指定的本机隔离环境；失败时输出库存回滚诊断 |
| `run-reliability.ps1` | 编译源码、准备隔离数据库与 Tomcat、运行已有回归并关闭临时服务 |
| `dw-syntax-check.mjs` | 前端静态校验：抽取 `webapp/pages/` 下 14 页（`error.html` 无内联脚本，跳过）的内联 `module` 脚本与 `common.js`，逐个 `node --check`；再截取 `common.js` 中无 DOM 依赖的纯函数段，断言 `DEFAULT_ORDER_TIMEOUT_MINUTES` / `parseDateTime` / `payDeadline` / `formatCountdown` / `pickupCode` / `stockState` / `quickRange` 共 18 条 |
| `check-unused-css.mjs` | 无用样式交叉比对：提取 `webapp/common/style.css` 全部 class 选择器，与页面 HTML 及 `common.js` 文本比对，列出未被引用的 class 并输出 `TOTAL/UNUSED` 计数 |

> 两个辅助脚本均为**纯静态分析**，不访问网络与数据库，可在服务未启动时独立运行；执行过程中会在工程根目录 `out/check/` 下写入 `chk-*.mjs` 中间产物，可随时删除。

