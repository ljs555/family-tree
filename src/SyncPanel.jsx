import { useState } from 'react'
import { SETUP_SQL } from './sync'

// 跨设备同步面板（Supabase）：放在「设置中心」里
// 未登录时只是本地存储；登录后每次保存都会自动上传，另一台设备打开时自动拉取最新版本。
export default function SyncPanel({ cfg, status, busy, onLogin, onPush, onPull, onDisconnect }) {
  const [url, setUrl] = useState(cfg?.url || '')
  const [anonKey, setAnonKey] = useState(cfg?.anonKey || '')
  const [email, setEmail] = useState(cfg?.email || '')
  const [password, setPassword] = useState('')
  const [showGuide, setShowGuide] = useState(false)

  const canSubmit = url.trim() && anonKey.trim() && email.trim() && password.trim()

  return (
    <div className="sync-panel">
      <div className="sync-head">
        <h3>跨设备同步</h3>
        <span className={`sync-badge ${cfg ? 'on' : 'off'}`}>{cfg ? '已开启' : '未开启'}</span>
      </div>

      {cfg ? (
        <>
          <p className="sync-line">
            已登录：<code>{cfg.email}</code>
          </p>
          <p className="sync-hint">
            电脑上增删人物后会自动上传；手机用同一账号登录后，打开页面即自动拉取最新族谱。
          </p>
          <div className="sync-actions">
            <button className="btn-primary" disabled={busy} onClick={() => onPush?.()}>
              立即上传
            </button>
            <button className="btn-ghost" disabled={busy} onClick={() => onPull?.()}>
              立即拉取
            </button>
            <button className="btn-danger" disabled={busy} onClick={() => onDisconnect?.()}>
              断开同步
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="sync-hint">
            开启后电脑和手机看到同一份族谱。数据存在你自己的 Supabase 数据库里，
            只有本账号能读写（行级权限按账号隔离）。
          </p>
          <div className="sync-form">
            <input
              className="sync-field"
              value={url}
              placeholder="项目 URL，如 https://abcd1234.supabase.co"
              onChange={(e) => setUrl(e.target.value)}
            />
            <input
              className="sync-field"
              value={anonKey}
              placeholder="anon public key（Supabase 项目设置 → API）"
              onChange={(e) => setAnonKey(e.target.value)}
            />
            <input
              className="sync-field"
              value={email}
              placeholder="同步账号邮箱"
              onChange={(e) => setEmail(e.target.value)}
            />
            <input
              className="sync-field"
              type="password"
              value={password}
              placeholder="同步账号密码（至少 6 位）"
              onChange={(e) => setPassword(e.target.value)}
            />
            <div className="sync-actions">
              <button
                className="btn-primary"
                disabled={busy || !canSubmit}
                onClick={() => onLogin?.({ url, anonKey, email, password, mode: 'signin' })}
              >
                {busy ? '处理中…' : '登录并开启同步'}
              </button>
              <button
                className="btn-ghost"
                disabled={busy || !canSubmit}
                onClick={() => onLogin?.({ url, anonKey, email, password, mode: 'signup' })}
              >
                首次使用：注册账号
              </button>
            </div>
          </div>
          <button className="sync-guide-toggle" onClick={() => setShowGuide((v) => !v)}>
            {showGuide ? '收起 Supabase 配置步骤 ▲' : '怎么配置 Supabase？▼'}
          </button>
          {showGuide && (
            <div className="sync-guide">
              <ol className="sync-steps">
                <li>打开 supabase.com 注册并新建一个项目（区域选新加坡/东京，速度较快）</li>
                <li>项目设置 → API，复制 <code>Project URL</code> 和 <code>anon public</code> 两串内容填到上面</li>
                <li>左侧 SQL Editor → 新建查询，粘贴下面的 SQL 并点 Run，建表与权限</li>
                <li>Authentication → Providers，确认 Email 已启用（建议关闭邮箱确认，登录更方便）</li>
                <li>点「首次使用：注册账号」，注册成功后点「登录并开启同步」</li>
              </ol>
              <pre className="sync-sql">{SETUP_SQL}</pre>
            </div>
          )}
        </>
      )}

      {status && <p className="sync-status">{status}</p>}
    </div>
  )
}
