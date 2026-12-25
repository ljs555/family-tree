import { useState, useCallback } from 'react'
import { findUser, registerUser, verifyUser, ensureTree } from './store'
import Captcha from './Captcha'

// 生成随机 4 位数字验证码
function genCaptcha() {
  return String(Math.floor(1000 + Math.random() * 9000))
}

export default function Login({ onLogin }) {
  const [mode, setMode] = useState('login') // 'login' | 'register'
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [captchaInput, setCaptchaInput] = useState('')
  const [captcha, setCaptcha] = useState(genCaptcha)
  const [error, setError] = useState('')

  const isExisting = account.trim() ? !!findUser(account.trim()) : false

  const refreshCaptcha = useCallback(() => {
    setCaptcha(genCaptcha())
    setCaptchaInput('')
  }, [])

  const onAccountInput = (e) => {
    setAccount(e.target.value.replace(/\s/g, '').slice(0, 20))
    setError('')
  }

  const switchMode = (m) => {
    setMode(m)
    setError('')
    setCaptchaInput('')
    setConfirmPwd('')
  }

  const submit = () => {
    const acc = account.trim()
    if (!acc) {
      setError('请输入账号')
      return
    }
    if (!password) {
      setError('请输入密码')
      return
    }
    if (captchaInput !== captcha) {
      setError('图片验证码错误')
      refreshCaptcha()
      return
    }

    if (mode === 'register') {
      if (password.length < 6) {
        setError('密码至少 6 位')
        return
      }
      if (password !== confirmPwd) {
        setError('两次输入的密码不一致')
        return
      }
      if (findUser(acc)) {
        setError('该账号已注册，请直接登录')
        return
      }
      // 注册新账号
      registerUser(acc, password)
      ensureTree(acc, { seed: false })
      onLogin(acc)
    } else {
      // 登录
      if (!findUser(acc)) {
        setError('账号不存在，请先注册')
        return
      }
      if (!verifyUser(acc, password)) {
        setError('密码错误')
        refreshCaptcha()
        return
      }
      ensureTree(acc, { seed: false })
      onLogin(acc)
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo">📜</div>
        <h2>家族族谱</h2>
        <p className="login-sub">账号密码登录，每人维护自己的族谱</p>

        <div className="mode-tabs">
          <button
            type="button"
            className={mode === 'login' ? 'mode-tab active' : 'mode-tab'}
            onClick={() => switchMode('login')}
          >
            登录
          </button>
          <button
            type="button"
            className={mode === 'register' ? 'mode-tab active' : 'mode-tab'}
            onClick={() => switchMode('register')}
          >
            注册
          </button>
        </div>

        <label className="login-field">
          <span>账号</span>
          <input
            type="text"
            placeholder="请输入账号（字母/数字）"
            value={account}
            onChange={onAccountInput}
          />
        </label>

        <label className="login-field">
          <span>密码</span>
          <input
            type="password"
            placeholder="请输入密码"
            value={password}
            onChange={(e) => { setPassword(e.target.value); setError('') }}
          />
        </label>

        {mode === 'register' && (
          <label className="login-field">
            <span>确认密码</span>
            <input
              type="password"
              placeholder="请再次输入密码"
              value={confirmPwd}
              onChange={(e) => setConfirmPwd(e.target.value)}
            />
          </label>
        )}

        <label className="login-field">
          <span>图片验证码</span>
          <div className="captcha-row">
            <input
              type="text"
              inputMode="numeric"
              placeholder="4 位验证码"
              value={captchaInput}
              maxLength={4}
              onChange={(e) => { setCaptchaInput(e.target.value.replace(/\D/g, '')); setError('') }}
            />
            <Captcha code={captcha} onRefresh={refreshCaptcha} />
          </div>
        </label>

        {error && <div className="login-error">{error}</div>}

        <button className="btn-login" onClick={submit}>
          {mode === 'login' ? '登录' : '注册'}
        </button>

        <p className="login-foot">
          {mode === 'login'
            ? isExisting
              ? '检测到该账号已注册，可直接登录'
              : '还没有账号？点击上方「注册」创建'
            : '注册后即可创建属于你的族谱'}
        </p>
      </div>
    </div>
  )
}
