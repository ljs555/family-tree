// 备份文件加密：用浏览器内置 WebCrypto 做密码加密（AES-GCM 256 + PBKDF2 派生密钥）
// 作用：导出的 JSON 即使被转发、放进网盘，没有密码也解不开，避免族谱（含在世人物信息）外泄。
// 依赖全部是浏览器原生能力，不引入第三方库；加密后的文件仍是普通 JSON，便于长期保存。

const ITERATIONS = 150000 // PBKDF2 迭代次数：越大越难暴力破解，15 万在手机上也只需几百毫秒
const SALT_LEN = 16
const IV_LEN = 12

const enc = new TextEncoder()
const dec = new TextDecoder()

function toBase64(bytes) {
  let bin = ''
  const arr = new Uint8Array(bytes)
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i])
  return btoa(bin)
}

function fromBase64(str) {
  const bin = atob(str)
  const arr = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i)
  return arr
}

// 用密码 + 盐 派生出 AES-GCM 密钥
async function deriveKey(password, salt) {
  const baseKey = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

// 加密：把任意对象变成可保存的加密信封
export async function encryptBackup(payload, password) {
  if (!password || password.length < 6) throw new Error('密码至少 6 位')
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN))
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN))
  const key = await deriveKey(password, salt)
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    enc.encode(JSON.stringify(payload))
  )
  return {
    format: 'family-tree-encrypted-backup',
    version: 1,
    algo: 'AES-GCM-256',
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS },
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(cipher),
    createdAt: new Date().toISOString(),
  }
}

// 判断一个解析后的对象是不是加密备份
export function isEncryptedBackup(obj) {
  return !!obj && obj.format === 'family-tree-encrypted-backup' && typeof obj.data === 'string'
}

// 解密：密码错误或文件被篡改都会抛错（AES-GCM 自带完整性校验）
export async function decryptBackup(envelope, password) {
  const salt = fromBase64(envelope.salt)
  const iv = fromBase64(envelope.iv)
  const key = await deriveKey(password, salt)
  let plain
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, fromBase64(envelope.data))
  } catch (e) {
    throw new Error('密码不对，或备份文件已损坏')
  }
  return JSON.parse(dec.decode(plain))
}
