# 家族族谱 · 跨设备同步配置教程（Supabase）

> 目标：电脑上增删人物，手机打开网页能看到同一份族谱。
> 全程免费，只需要注册一个 Supabase 账号。跟着做约 10 分钟。

---

## 目录
1. 先理解三个东西
2. 注册并创建 Supabase 项目
3. 复制 URL 和 anon key
4. 建表 + 权限（粘贴 SQL）
5. 关闭邮箱确认（省一步）
6. 在网站上开启同步（电脑端）
7. 在手机上开启同步
8. 验证是否真的同步了
9. 常见错误对照表
10. 安全与维护建议

---

## 1. 先理解三个东西

| 名词 | 是什么 | 你需要做什么 |
|---|---|---|
| **项目 URL** | 你的云端数据库地址，形如 `https://abcd1234.supabase.co` | 建好项目后复制 |
| **anon key** | 前端用的"公开钥匙"，权限由行级规则限制 | 建好项目后复制 |
| **同步账号** | 你自己设的邮箱 + 密码，用来区分"谁能读写自己的数据" | 在网站里注册一次 |

数据流程：网页 → 用同步账号登录 → 拿到令牌 → 把整份族谱存成一行 JSON → 另一台设备登录同一账号 → 读回这行 JSON。

> 我们在数据库里做了**行级权限**：每行数据绑定 `auth.uid()`，所以别人即使拿到你的 URL 和 anon key，也读不到你的族谱内容。

---

## 2. 注册并创建 Supabase 项目

1. 浏览器打开 <https://supabase.com> → 右上角 **Start your project** → 用 GitHub 或邮箱注册 / 登录。
2. 进入控制台后点 **New project**（首次会让你先建一个 Organization，按提示填个名字即可）。
3. 表单填写：
   - **Name**：随便填，例如 `family-tree`
   - **Database Password**：设置一个强密码并**记下来**（这个密码是数据库管理员密码，日常同步用不到，但重置数据库时需要）
   - **Region**：选 **Southeast Asia (Singapore)** 或 **Northeast Asia (Tokyo)**（离国内最近，速度较快）
   - **Plan**：Free
4. 点 **Create new project**，等 1～2 分钟，直到项目状态变成绿色 **Active**。

---

## 3. 复制 URL 和 anon key

进入项目后，左下角齿轮 **Project Settings（项目设置）**，然后二选一找到钥匙页：

- 旧界面：**Settings → API**，页面上有 `Project URL` 和 `anon public`
- 新界面：**Project Settings → API Keys**，切到 **Legacy API keys** 标签页，就能看到 `anon` 这串；
  新标签 **API Keys** 里的 `Publishable key`（形如 `sb_publishable_...`）同样可以用

需要复制两样：

- **Project URL**，形如 `https://abcd1234.supabase.co`（在同一页的 **Project URL / API Settings** 里）
- **anon public**（或 Publishable key）这一长串

⚠️ 注意：
- 不要复制 `service_role` / `secret` 那串！它是管理员钥匙，泄露后别人能删你的库。
- anon key 本身是可以公开的（它只代表"匿名身份"），真正的保护靠第 4 步的行级权限。

---

## 4. 建表 + 权限（粘贴 SQL）

1. 左侧菜单点 **SQL Editor** → **New query**。
2. 把下面**全部内容**粘贴进去，点右下角 **Run**（或按 `Ctrl + Enter`）：

```sql
-- 一张表就够：每个账号一行，存放整份族谱
create table if not exists public.family_tree (
  user_id uuid primary key default auth.uid(),
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- 开启行级权限（RLS）
alter table public.family_tree enable row level security;

-- 只允许"本人"读、写、改自己那一行
create policy "own row select" on public.family_tree
  for select using (auth.uid() = user_id);

create policy "own row insert" on public.family_tree
  for insert with check (auth.uid() = user_id);

create policy "own row update" on public.family_tree
  for update using (auth.uid() = user_id);
```

3. 看到 **Success. No rows returned** 即成功。
4. 左侧 **Table Editor** 里应该能看到一个叫 `family_tree` 的空表。

> 如果提示 `policy already exists`，说明之前建过，可以忽略；想重建就先执行
> `drop table if exists public.family_tree cascade;` 再跑上面整段。

---

## 5. 关闭邮箱确认（省一步）

默认情况下，注册后要先去邮箱点确认链接才能登录。下面三种方式任选一种：

**方式 A（推荐，最省事）**：左侧 **Authentication** → **Users**，在用户列表里找到刚注册的邮箱，
点该行右侧的 **⋯** → **Confirm email**（有的版本显示为 `Confirm` / 绿色对勾按钮）。
确认后立刻就能登录，不需要收邮件。

**方式 B**：左侧 **Authentication** → **Sign In / Providers** → **Email**，
如果页面里有 `Confirm email`（或 `Enable email confirmations`）开关，把它关掉并 **Save**。
注意：**新版界面这一项可能已经不存在**（你截图里就是没有的），找不到就跳过，用方式 A 或 C。

**方式 C**：不改设置，注册后去邮箱找 Supabase 发来的确认邮件，点里面的链接，
再回网站点「登录并开启同步」。

> 提示：如果注册时提示"注册成功，请到邮箱点击确认链接"，说明确认邮件已发出；
> 没收到就回到 Supabase 的 **Authentication → Users**，用方式 A 手动确认即可。

---

## 6. 在网站上开启同步（电脑端）

1. 打开你的族谱网站并登录（admin / 123456）。
2. 左侧导航点 **设置中心** → 找到 **跨设备同步** 卡片。
3. 依次粘贴/填写四项：
   - 项目 URL：`https://xxxx.supabase.co`
   - anon public key
   - 同步账号邮箱（自己编一个，例如 `me@family.com`；不必是真实邮箱，但关闭邮箱确认时建议用真实邮箱以防忘记密码）
   - 同步账号密码（至少 6 位）
4. **首次使用**：先点 **「首次使用：注册账号」**，看到提示"注册成功…"后；
5. 再点 **「登录并开启同步」**。

成功标志：
- 徽章由灰色「未开启」变成绿色 **「已开启」**
- 下方提示：**「同步已开启，当前族谱已上传云端」**
- 此时去 Supabase 的 **Table Editor → family_tree**，能看到一行数据，`data` 列里就是你的族谱 JSON。

---

## 7. 在手机上开启同步

1. 手机浏览器打开同一个网址（`https://ljs555.github.io/family-tree/`）。
2. 登录（admin / 123456）→ 设置中心 → 跨设备同步。
3. 填**同样的四项**（URL、anon key、同一个邮箱、同一个密码）。
4. **只需点「登录并开启同步」**（不要点注册，账号已存在）。
5. 登录成功后会自动判断：云端数据比手机上的新 → 拉取云端；否则上传手机数据。

> 建议把 URL / key / 邮箱 / 密码记在手机备忘录里，换浏览器或清缓存后还要再填一次。

---

## 8. 验证是否真的同步了

按顺序做一遍，四步都对才算成功：

1. **电脑端**：族谱总览 → 添加一个人物（如「测试同步」）→ 保存。
2. **看提示**：右下角出现「已同步到云端 15:42」之类的时间提示。
3. **Supabase**：Table Editor → family_tree → 点开 `data` 列，搜索「测试同步」，能搜到即上传成功。
4. **手机端**：完全关掉标签页，重新打开网址 → 登录 → 页签人数与电脑一致，且能找到「测试同步」。

反向再测一次（手机改、电脑看），双向都通就完全 OK。

---

## 9. 常见错误对照表

| 报错 / 现象 | 原因 | 解决 |
|---|---|---|
| `relation "public.family_tree" does not exist` | SQL 没跑成功 | 回到 SQL Editor 重新执行第 4 步整段 SQL |
| `new row violates row-level security policy` | RLS 开了但策略没建 / 没登录成功 | 重跑第 4 步的三条 `create policy`；确认已「登录并开启同步」 |
| `读取云端失败（HTTP 403）` / `permission denied for table family_tree` | 表建好了，但没给登录用户授予表权限 | 在 SQL Editor 执行：`grant usage on schema public to anon, authenticated; grant all on table public.family_tree to authenticated; grant all on table public.family_tree to anon;` |
| `Invalid API key` / 401 | anon key 复制错或多了空格 | 重新从 Project Settings → API 复制，注意别带换行 |
| `Email not confirmed` | 没关闭邮箱确认，也没点邮件链接 | 去邮箱点确认链接；或按第 5 步关闭确认后重新注册 |
| `同步登录已过期，请到设置中心重新登录` | 长期未使用，刷新令牌失效 | 设置中心断开同步 → 重新填密码登录 |
| 提示"注册成功，请到邮箱点击确认链接" | 项目要求邮箱确认 | 同上，点邮件里的链接后再登录 |
| 手机能登录但数据仍是旧的 | 本地时间戳比云端新（本地被判定为"更新"） | 设置中心点 **「立即拉取」** 强制用云端覆盖 |
| 电脑改完手机没变 | 手机页面一直开着（只在打开时拉取） | 手机上把页面刷新一次，或点「立即拉取」 |
| Supabase 项目打不开 / 报 paused | 免费版项目连续 7 天无访问会暂停 | 登录 Supabase 控制台点 **Restore project**，恢复后数据仍在 |

---

## 10. 安全与维护建议

- **定期导出备份**：侧栏「备份」→ 得到 JSON 文件，另存到电脑/网盘。云端只是中转，本地 + 备份才是底线。
- **不要把备份 JSON 提交到 GitHub**：仓库里已用 `.gitignore` 拦 *.json 备份，别手动改动它。
- **不要泄露 service_role key**：那串能绕过所有权限；网站上只填 anon / publishable key。
- **同步账号用独立密码**：别和登录族谱的 admin/123456 相同。
- **只读成员不需要同步权限**：lushi 账号在网页里没有设置中心操作入口时，无需给它配 Supabase。
- **换设备 / 重装浏览器**：重新在设置中心填一次四项即可，云端数据不会丢。
- **想彻底关闭同步**：设置中心点「断开同步」，本机数据保留，云端数据仍在（想删就去 Supabase 删那一行或整张表）。

---

## 附：一句话原理

> 网站把整份族谱打包成 `{updatedAt, trees}` 的 JSON，用你的账号令牌 upsert 到 Supabase 的 `family_tree` 表里；另一台设备打开时读取同一行，比较 `updatedAt`，谁新用谁。
